/* blackH · 豆瓣 & 番剧双模板运行时 + 1:1 源码移植 iPhone Duo WebGL2 平面磨砂折屏引擎 v3.0.0
   源码对照：
   - chuspeeism/iphone-duo/main.js: screenShader(固定前视平面射线重投影 + 渐进模糊 + 距离暗化) + foldShader(Hermite 柔性中轴折痕)
   - akashtdev/iphone-duo-animation/src/device/foldable.ts & wipe.ts: 平面投影 + 对角双高斯玻璃高光 + SDF 圆角裁切
   - elijah-semyonov/DuoLikeAnimation/Shaders/DuoFold.metal: Vogel-disk 黄金角旋转磨砂核 + 距离衰减 */
(function () {
  'use strict';

  var PI = Math.PI;
  var HALF_PI = PI * 0.5;
  var RIM_PX = 2.5;
  var BEZEL_PX = 7.0;
  var PAD_PX = RIM_PX + BEZEL_PX; // 9.5px (2.5px 银钛外框 + 7px 纯黑 OLED 框)

  var reducedMotion = function () {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  };

  function isDarkTheme() {
    return document.documentElement.getAttribute('data-theme') === 'dark';
  }

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function clamp(v, lo, hi) {
    if (isNaN(v)) return lo;
    return v < lo ? lo : v > hi ? hi : v;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function smoothstep(e0, e1, x) {
    var t = clamp((x - e0) / (e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
  }

  function easeOutCubic(t) {
    t = clamp(t, 0, 1);
    return 1 - Math.pow(1 - t, 3);
  }

  function easeInOutCubic(t) {
    t = clamp(t, 0, 1);
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  /* Apple iPhone Duo 标志性展开节奏：缓慢沉稳翻过中轴，后半段柔缓落平并留出平面磨砂清焦尾韵 */
  function easeDuoUnfold(t) {
    t = clamp(t, 0, 1);
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    var s = t < 0.42
      ? 0.5 * Math.pow(t / 0.42, 1.65)
      : 0.5 + 0.5 * (1 - Math.pow(Math.max(0, 1 - (t - 0.42) / 0.58), 2.55));
    return clamp(s, 0, 1);
  }

  /* 翻页对称曲线：不急不躁的 Apple 光学翻页节奏 */
  function easeDuoFlip(t) {
    t = clamp(t, 0, 1);
    var u = Math.pow(t, 0.92);
    return 0.5 - 0.5 * Math.cos(PI * u);
  }

  /* ==========================================================================
     2D Canvas 高清贴图绘制器（左海报屏 & 右 BOHE 详情屏，零跨域污染、零闪烁对齐 DOM）
     ========================================================================== */
  function roundRectPath(ctx, x, y, w, h, r) {
    r = Math.min(r, w * 0.5, h * 0.5);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawCoverImg(ctx, img, x, y, w, h) {
    if (!img || !img.complete || !img.naturalWidth || !img.naturalHeight) return false;
    var iw = img.naturalWidth;
    var ih = img.naturalHeight;
    var scale = Math.max(w / iw, h / ih);
    var dw = iw * scale;
    var dh = ih * scale;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.drawImage(img, x + (w - dw) * 0.5, y + (h - dh) * 0.5, dw, dh);
    ctx.restore();
    return true;
  }

  function wrapLines(ctx, text, maxW, maxLines) {
    var str = String(text || '').replace(/\s+/g, ' ').trim();
    if (!str) return [];
    var lines = [];
    var cur = '';
    for (var i = 0; i < str.length; i++) {
      var ch = str[i];
      var next = cur + ch;
      if (ctx.measureText(next).width > maxW && cur.length > 0) {
        lines.push(cur);
        cur = ch === ' ' ? '' : ch;
        if (lines.length >= maxLines) {
          var last = lines[maxLines - 1];
          while (last.length > 1 && ctx.measureText(last + '…').width > maxW) {
            last = last.slice(0, -1);
          }
          lines[maxLines - 1] = last + '…';
          return lines;
        }
      } else {
        cur = next;
      }
    }
    if (cur) lines.push(cur);
    return lines;
  }

  function fontSpec(px, mono) {
    if (mono) return '400 ' + px + 'px ui-monospace, "SF Mono", Menlo, monospace';
    return '400 ' + px + 'px "DingTalk JinBuTi", -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  }

  function normCmp(s) {
    return String(s || '').replace(/[\s/·•,，。:：\-—]+/g, '').toLowerCase();
  }

  /* 彻底去重整理条目视图数据：绝不在同屏重复显示年份、类型、进度、演职/简介 */
  function dedupItemView(item, kind) {
    var typeLabel = String(item.typeLabel || (kind === 'bangumi' ? '番剧' : '影视')).trim();
    var year = String(item.year || '').trim();
    var statusLabel = String(item.statusLabel || '').trim();
    var progress = String(item.progress || '').trim();
    var date = String(item.date || '').trim();
    if (date === year) date = '';

    // 顶行极简元信息：类型 · 年份 · 状态（不重复来源标签）
    var metaParts = [];
    if (typeLabel) metaParts.push(typeLabel);
    if (year) metaParts.push(year);
    if (statusLabel) metaParts.push(statusLabel);
    var metaLine = metaParts.join(' · ');

    // 评分
    var scoreNum = parseFloat(item.score || '');
    var hasScore = !isNaN(scoreNum) && scoreNum > 0;
    var scoreStr = hasScore ? String(item.score).trim() : '';
    var starsCount = hasScore ? clamp(Math.round(scoreNum / 2), 1, 5) : 0;
    var starsStr = starsCount > 0 ? '★'.repeat(starsCount) + '☆'.repeat(5 - starsCount) : '';

    // 标签：拆开空格分隔类型词，剔除纯年份、类型名、状态名与含中点的外国导演/人名（人名留给演职行，不重复），最多 4 枚
    var rawTags = Array.isArray(item.tags) ? item.tags : [];
    var seenTag = {};
    var cleanTags = [];
    rawTags.forEach(function (t) {
      var raw = String(t || '').trim();
      if (!raw || raw.indexOf('·') !== -1) return;
      var pieces = raw.indexOf(' ') !== -1 && raw.length <= 24 ? raw.split(/\s+/) : [raw];
      pieces.forEach(function (part) {
        var s = part.trim();
        if (!s || /^\d{4}$/.test(s)) return;
        if (s === year || s === typeLabel || s === statusLabel || s === progress) return;
        var k = s.toLowerCase();
        if (seenTag[k]) return;
        seenTag[k] = true;
        if (cleanTags.length < 4) cleanTags.push(s);
      });
    });

    // 演职 / 副标题：仅按 `/` 或带空格的 ` · ` 拆分（保留 `扎克·施奈德` 内部中点不拆散），并剔除已展示的年份/类型/标签片段
    var rawSub = String(item.subtitle || '').trim();
    var subParts = rawSub ? rawSub.split(/\s*\/\s*|\s+·\s+/) : [];
    var filteredSub = [];
    var seenSub = {};
    subParts.forEach(function (seg) {
      var s = seg.trim();
      if (!s) return;
      if (s === year || s === typeLabel || s === statusLabel || s === progress) return;
      var words = s.split(/\s+/).filter(Boolean);
      var allInTags = words.length > 0 && words.every(function (w) { return !!seenTag[w.toLowerCase()]; });
      if (allInTags) return;
      var k = s.toLowerCase();
      if (seenSub[k]) return;
      seenSub[k] = true;
      filteredSub.push(s);
    });
    var credits = filteredSub.join(' · ');

    // 简介：如果和副标题/演职串实质相同，绝不重复显示！
    var rawSummary = String(item.summary || '').trim();
    var nSub = normCmp(rawSub);
    var nSum = normCmp(rawSummary);
    var summary = '';
    if (rawSummary && nSum !== nSub && !(nSub.length > 8 && nSum.indexOf(nSub) !== -1 && nSum.length <= nSub.length + 6)) {
      summary = rawSummary;
    }

    // 我的短评：不与简介或副标题重复
    var rawComment = String(item.comment || '').trim();
    var nCmt = normCmp(rawComment);
    var comment = (rawComment && nCmt !== nSum && nCmt !== nSub) ? rawComment : '';

    var origTitle = String(item.origTitle || '').trim();
    if (origTitle === String(item.title || '').trim()) origTitle = '';

    return {
      metaLine: metaLine,
      origTitle: origTitle,
      hasScore: hasScore,
      scoreStr: scoreStr,
      starsStr: starsStr,
      recordDate: date,
      tags: cleanTags,
      credits: credits,
      comment: comment,
      summary: summary,
      progress: progress,
      progressPct: clamp(Number(item.progressPct || 0), 0, 100)
    };
  }

  function paintLeftCanvas(item, img, panelW, panelH, dpr, kind, dark) {
    var cw = Math.max(2, Math.round(panelW * dpr));
    var ch = Math.max(2, Math.round(panelH * dpr));
    var canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    var ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);

    var accent = kind === 'bangumi'
      ? (dark ? '#fb7ea2' : '#df4f7c')
      : (dark ? '#5ec489' : '#2c7a50');

    ctx.fillStyle = '#14161a';
    ctx.fillRect(0, 0, panelW, panelH);

    if (!drawCoverImg(ctx, img, 0, 0, panelW, panelH)) {
      var grad = ctx.createLinearGradient(0, 0, panelW, panelH);
      grad.addColorStop(0, dark ? '#242731' : '#d8dce4');
      grad.addColorStop(1, dark ? '#14161c' : '#b8beca');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, panelW, panelH);
      ctx.fillStyle = dark ? 'rgba(255,255,255,0.72)' : 'rgba(22,23,26,0.68)';
      ctx.font = fontSpec(18, false);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      var tlines = wrapLines(ctx, item.title || '', panelW - 40, 3);
      tlines.forEach(function (ln, li) {
        ctx.fillText(ln, panelW * 0.5, panelH * 0.5 + (li - (tlines.length - 1) * 0.5) * 24);
      });
      ctx.textAlign = 'left';
    }

    // 纯净全幅海报：仅番剧有进度时在底部保留细进度条
    if (item.progress) {
      var botH = 82;
      var bg = ctx.createLinearGradient(0, panelH - botH, 0, panelH);
      bg.addColorStop(0, 'rgba(10,12,16,0)');
      bg.addColorStop(0.58, 'rgba(10,12,16,0.56)');
      bg.addColorStop(1, 'rgba(10,12,16,0.84)');
      ctx.fillStyle = bg;
      ctx.fillRect(0, panelH - botH, panelW, botH);

      ctx.textBaseline = 'middle';
      ctx.font = fontSpec(11.5, false);
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.fillText(String(item.progress), 18, panelH - 31);

      var pct = clamp(Number(item.progressPct || 0), 0, 100);
      roundRectPath(ctx, 18, panelH - 19, panelW - 36, 3, 1.5);
      ctx.fillStyle = 'rgba(255,255,255,0.24)';
      ctx.fill();
      if (pct > 0) {
        roundRectPath(ctx, 18, panelH - 19, Math.max(4, (panelW - 36) * pct / 100), 3, 1.5);
        ctx.fillStyle = accent;
        ctx.fill();
      }
    }

    return canvas;
  }

  function paintRightCanvas(item, img, idx, total, panelW, panelH, dpr, kind, dark, cachedReviews) {
    var cw = Math.max(2, Math.round(panelW * dpr));
    var ch = Math.max(2, Math.round(panelH * dpr));
    var canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    var ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);

    var view = dedupItemView(item, kind);
    var accent = kind === 'bangumi'
      ? (dark ? '#fb7ea2' : '#df4f7c')
      : (dark ? '#5ec489' : '#2c7a50');
    var amber = dark ? '#f3c460' : '#c98617';
    var ink = dark ? '#f3f4f6' : '#16171a';
    var muted = dark ? 'rgba(243,244,246,0.68)' : '#555760';
    var soft = dark ? 'rgba(243,244,246,0.44)' : '#8d909a';
    var surface = dark ? 'rgba(255,255,255,0.05)' : 'rgba(22,23,26,0.032)';
    var lineCol = dark ? 'rgba(255,255,255,0.085)' : 'rgba(22,23,26,0.075)';

    ctx.fillStyle = dark ? '#15161b' : '#f8f9fb';
    ctx.fillRect(0, 0, panelW, panelH);

    if (img && img.complete && img.naturalWidth > 0) {
      ctx.save();
      ctx.globalAlpha = dark ? 0.14 : 0.08;
      drawCoverImg(ctx, img, -24, -24, panelW + 48, panelH + 48);
      ctx.restore();
    }
    var veil = ctx.createLinearGradient(0, 0, panelW * 0.4, panelH);
    if (dark) {
      veil.addColorStop(0, 'rgba(20,21,27,0.74)');
      veil.addColorStop(0.55, 'rgba(20,21,27,0.91)');
      veil.addColorStop(1, 'rgba(18,19,24,0.97)');
    } else {
      veil.addColorStop(0, 'rgba(255,255,255,0.72)');
      veil.addColorStop(0.55, 'rgba(248,249,251,0.91)');
      veil.addColorStop(1, 'rgba(246,247,250,0.97)');
    }
    ctx.fillStyle = veil;
    ctx.fillRect(0, 0, panelW, panelH);

    var padL = 24;
    var padR = 20;
    var innerW = panelW - padL - padR;
    var footH = 54;

    // 1) 顶栏：一行克制元信息 + 关闭圆钮
    ctx.textBaseline = 'middle';
    ctx.beginPath();
    ctx.arc(padL + 3, 30, 3, 0, PI * 2);
    ctx.fillStyle = accent;
    ctx.fill();
    ctx.font = fontSpec(11.5, false);
    ctx.fillStyle = muted;
    ctx.fillText(view.metaLine, padL + 13, 30);

    roundRectPath(ctx, panelW - padR - 28, 16, 28, 28, 14);
    ctx.fillStyle = dark ? 'rgba(36,38,46,0.82)' : 'rgba(255,255,255,0.76)';
    ctx.fill();
    ctx.strokeStyle = lineCol;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.strokeStyle = ink;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(panelW - padR - 18, 26);
    ctx.lineTo(panelW - padR - 10, 34);
    ctx.moveTo(panelW - padR - 10, 26);
    ctx.lineTo(panelW - padR - 18, 34);
    ctx.stroke();

    // 2) 大标题 + 原名
    var y = 60;
    ctx.textBaseline = 'top';
    ctx.font = fontSpec(23, false);
    ctx.fillStyle = ink;
    wrapLines(ctx, item.title || '', innerW, 2).forEach(function (ln) {
      ctx.fillText(ln, padL, y);
      y += 29;
    });
    if (view.origTitle) {
      ctx.font = fontSpec(12, false);
      ctx.fillStyle = soft;
      var ol = wrapLines(ctx, view.origTitle, innerW, 1)[0];
      if (ol) { ctx.fillText(ol, padL, y + 1); y += 19; }
    }

    y += 10;

    // 3) 单行精致评分与日期带
    if (view.hasScore || view.recordDate) {
      if (view.hasScore) {
        ctx.font = fontSpec(24, true);
        ctx.fillStyle = ink;
        ctx.fillText(view.scoreStr, padL, y);
        var sw = ctx.measureText(view.scoreStr).width;
        ctx.font = fontSpec(11.5, false);
        ctx.fillStyle = amber;
        ctx.fillText(view.starsStr, padL + sw + 9, y + 8);
      }
      if (view.recordDate) {
        ctx.font = fontSpec(11.5, true);
        ctx.fillStyle = soft;
        ctx.textAlign = 'right';
        ctx.fillText(view.recordDate, panelW - padR, y + 8);
        ctx.textAlign = 'left';
      }
      y += 34;
      ctx.fillStyle = lineCol;
      ctx.fillRect(padL, y, innerW, 1);
      y += 14;
    }

    // 4) 精炼标签（已剔除年份和类型）
    if (view.tags.length && y < panelH - footH - 40) {
      var tx = padL;
      ctx.font = fontSpec(11, false);
      view.tags.forEach(function (tg) {
        var tw = Math.ceil(ctx.measureText(tg).width) + 18;
        if (tx + tw > padL + innerW) return;
        roundRectPath(ctx, tx, y, tw, 22, 11);
        ctx.fillStyle = surface;
        ctx.fill();
        ctx.fillStyle = muted;
        ctx.fillText(tg, tx + 9, y + 4.5);
        tx += tw + 6;
      });
      y += 33;
    }

    // 5) 演职 / 地区单行轻注
    if (view.credits && y < panelH - footH - 34) {
      ctx.font = fontSpec(12.5, false);
      ctx.fillStyle = muted;
      wrapLines(ctx, view.credits, innerW, 2).forEach(function (ln) {
        ctx.fillText(ln, padL, y);
        y += 20;
      });
      y += 8;
    }

    // 6) 我的短评（细竖线引文）
    if (view.comment && y < panelH - footH - 44) {
      ctx.font = fontSpec(13, false);
      var clines = wrapLines(ctx, view.comment, innerW - 14, 3);
      var ch2 = clines.length * 21 + 8;
      ctx.fillStyle = accent;
      ctx.fillRect(padL, y + 2, 2, ch2 - 4);
      ctx.fillStyle = ink;
      clines.forEach(function (ln, li) { ctx.fillText(ln, padL + 12, y + 4 + li * 21); });
      y += ch2 + 12;
    }

    // 7) 独立剧情简介（仅当与演职不重复时绘制）
    if (view.summary && y < panelH - footH - 44) {
      ctx.font = fontSpec(13, false);
      ctx.fillStyle = ink;
      var maxLn = Math.max(1, Math.min(5, Math.floor((panelH - footH - 22 - y) / 22)));
      wrapLines(ctx, view.summary, innerW, maxLn).forEach(function (ln) {
        ctx.fillText(ln, padL, y);
        y += 22;
      });
      y += 12;
    }

    // 8) 若已预热热评且有空间，预览前 1-2 条热评使动画落定零跳变
    if (Array.isArray(cachedReviews) && cachedReviews.length && y < panelH - footH - 76) {
      ctx.fillStyle = lineCol;
      ctx.fillRect(padL, y, innerW, 1);
      y += 12;
      ctx.font = fontSpec(11.5, false);
      ctx.fillStyle = soft;
      ctx.fillText('热评', padL, y);
      y += 22;
      for (var ri = 0; ri < Math.min(2, cachedReviews.length); ri++) {
        var rv = cachedReviews[ri];
        if (y > panelH - footH - 52) break;
        ctx.font = fontSpec(12, false);
        var rlines = wrapLines(ctx, rv.text || rv.content || '', innerW - 24, 2);
        var rh = 28 + rlines.length * 19 + 8;
        if (y + rh > panelH - footH - 6) break;
        roundRectPath(ctx, padL, y, innerW, rh, 12);
        ctx.fillStyle = surface;
        ctx.fill();
        ctx.font = fontSpec(11, false);
        ctx.fillStyle = ink;
        ctx.fillText(String(rv.user || rv.author || '').slice(0, 14), padL + 12, y + 10);
        ctx.font = fontSpec(12, false);
        ctx.fillStyle = muted;
        rlines.forEach(function (ln, li) { ctx.fillText(ln, padL + 12, y + 27 + li * 19); });
        y += rh + 10;
      }
    }

    // 9) 极简底栏
    var fy = panelH - footH;
    ctx.fillStyle = dark ? 'rgba(20,21,27,0.84)' : 'rgba(248,249,251,0.86)';
    ctx.fillRect(0, fy, panelW, footH);
    ctx.fillStyle = lineCol;
    ctx.fillRect(0, fy, panelW, 1);

    if (item.url) {
      var ctaLabel = kind === 'bangumi' ? '前往观看' : '前往豆瓣';
      ctx.font = fontSpec(11.5, false);
      var ctaW = Math.ceil(ctx.measureText(ctaLabel).width) + 28;
      roundRectPath(ctx, padL, fy + 12, ctaW, 30, 15);
      ctx.fillStyle = ink;
      ctx.fill();
      ctx.fillStyle = dark ? '#16171a' : '#ffffff';
      ctx.textBaseline = 'middle';
      ctx.fillText(ctaLabel, padL + 14, fy + 27);
    }

    var posText = String(idx + 1).padStart(2, '0') + ' / ' + String(Math.max(1, total)).padStart(2, '0');
    var nextBtnX = panelW - padR - 28;
    var prevBtnX = nextBtnX - 84;
    [prevBtnX, nextBtnX].forEach(function (bx, bi) {
      roundRectPath(ctx, bx, fy + 13, 28, 28, 14);
      ctx.fillStyle = dark ? 'rgba(36,38,46,0.82)' : 'rgba(255,255,255,0.78)';
      ctx.fill();
      ctx.strokeStyle = lineCol;
      ctx.stroke();
      ctx.strokeStyle = ink;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      if (bi === 0) {
        ctx.moveTo(bx + 16, fy + 22.5);
        ctx.lineTo(bx + 11.5, fy + 27);
        ctx.lineTo(bx + 16, fy + 31.5);
      } else {
        ctx.moveTo(bx + 12, fy + 22.5);
        ctx.lineTo(bx + 16.5, fy + 27);
        ctx.lineTo(bx + 12, fy + 31.5);
      }
      ctx.stroke();
    });
    ctx.font = fontSpec(11, true);
    ctx.fillStyle = muted;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(posText, prevBtnX + 56, fy + 27);
    ctx.textAlign = 'left';

    return canvas;
  }

  function combineSpreadCanvas(leftCanvas, rightCanvas) {
    var c = document.createElement('canvas');
    c.width = leftCanvas.width + rightCanvas.width;
    c.height = Math.max(leftCanvas.height, rightCanvas.height);
    var ctx = c.getContext('2d');
    ctx.drawImage(leftCanvas, 0, 0);
    ctx.drawImage(rightCanvas, leftCanvas.width, 0);
    return c;
  }

  /* ==========================================================================
     WebGL2 iPhone Duo 平面磨砂折屏渲染器（1:1 移植源码 GLSL ES 3.00）
     ========================================================================== */
  var DUO_VS = [
    '#version 300 es',
    'precision highp float;',
    'in vec3 aPos;',
    'in vec2 aUv;',
    'uniform vec2 uViewport;',
    'uniform vec2 uDeviceCenter;',
    'uniform float uScale;',
    'uniform float uEyeZ;',
    'uniform float uFoldAngle;',
    'uniform int uBendMode;',   // 0=static flat, 1=flexible Hermite inner screen, 2=rigid cover/flip leaf
    'uniform float uFlipDir;',  // +1=right-to-left (next), -1=left-to-right (prev / outer cover)
    'uniform float uCreaseW;',  // flexible half-width at crease (0.022 * W, chuspeeism/main.js:231)
    'out vec3 vLocalPos;',
    'out vec2 vFlatPos;',
    'out vec2 vPanelUv;',
    '',
    '// Exact hinge rotation (chuspeeism/main.js:224-228)',
    'vec2 rotateHinge(vec2 xz, float ang, float dir) {',
    '  float c = cos(ang);',
    '  float s = sin(ang) * dir;',
    '  return vec2(c * xz.x - s * xz.y, s * xz.x + c * xz.y);',
    '}',
    '',
    '// Exact flexible OLED Hermite bend strip (chuspeeism/main.js:230-243)',
    'vec2 bendStrip(vec3 p, float ang) {',
    '  float hw = uCreaseW;',
    '  if (p.x >= hw) return vec2(p.x, p.z);',
    '  if (p.x <= -hw) return rotateHinge(p.xz, ang, -1.0);',
    '  float t = (p.x + hw) / (2.0 * hw);',
    '  float t2 = t * t;',
    '  float t3 = t2 * t;',
    '  vec2 a = rotateHinge(vec2(-hw, p.z), ang, -1.0);',
    '  vec2 b = vec2(hw, p.z);',
    '  vec2 ta = 2.0 * hw * vec2(cos(ang), -sin(ang));',
    '  vec2 tb = vec2(2.0 * hw, 0.0);',
    '  return (2.0*t3 - 3.0*t2 + 1.0)*a + (t3 - 2.0*t2 + t)*ta + (-2.0*t3 + 3.0*t2)*b + (t3 - t2)*tb;',
    '}',
    '',
    'void main() {',
    '  vFlatPos = aPos.xy;',
    '  vPanelUv = aUv;',
    '  vec3 pos = aPos;',
    '  if (uBendMode == 1) {',
    '    vec2 folded = bendStrip(aPos, uFoldAngle);',
    '    pos = vec3(folded.x, aPos.y, folded.y);',
    '  } else if (uBendMode == 2) {',
    '    vec2 folded = rotateHinge(aPos.xz, uFoldAngle, uFlipDir);',
    '    pos = vec3(folded.x, aPos.y, folded.y);',
    '  }',
    '  vLocalPos = pos;',
    '  vec3 worldPos = vec3(pos.xy * uScale + uDeviceCenter, pos.z * uScale);',
    '  float persp = uEyeZ / max(24.0, uEyeZ - worldPos.z);',
    '  vec2 screenPx = worldPos.xy * persp;',
    '  gl_Position = vec4(screenPx.x * 2.0 / uViewport.x, screenPx.y * 2.0 / uViewport.y, 0.0, 1.0);',
    '}'
  ].join('\n');

  var DUO_FS = [
    '#version 300 es',
    'precision highp float;',
    'uniform sampler2D uTex;',
    'uniform vec2 uTexPixel;',
    'uniform float uMaxLod;',
    'uniform vec4 uFrame;',        // (minX, minY, width, height) of active UI plane at z=0
    'uniform vec4 uPanelRect;',    // (minX, minY, panelW, panelH) in flat panel coords for SDF bezel
    'uniform vec4 uInsetBezel;',   // (L, R, T, B)
    'uniform vec4 uInsetScreen;',  // (L, R, T, B)
    'uniform vec2 uGradient;',     // (hingeU, outerU)
    'uniform float uFoldAngle;',
    'uniform float uBlurMotion;',  // 0..1 optical frosted blur intensity (lags foldAngle for F07->F10 resolve tail)
    'uniform int uMode;',          // 0=inner-full, 1=outer-cover, 2=flip-front, 3=flip-back, 4=static-flat, 5=titanium-edge, 6=soft-shadow
    'uniform float uEyeZ;',
    'uniform float uRoundSide;',   // 0=all, -1=left outer, +1=right outer, -2=outer cover(L=32,R=6)
    'uniform float uBezelAlpha;',  // 0..1 smooth transition from poster card to hardware bezel
    'uniform float uIsDark;',
    'uniform float uShadowAmt;',   // cast shadow strength near crease on flat base
    'in vec3 vLocalPos;',
    'in vec2 vFlatPos;',
    'in vec2 vPanelUv;',
    'out vec4 fragColor;',
    '',
    'const float PI = 3.14159265359;',
    'const float HALF_PI = 1.57079632679;',
    '',
    '// Exact B-spline bicubic mipmap filter (akashtdev/iphone-duo-animation/src/device/wipe.ts:95-131)',
    'float w0(float a) { return (1.0/6.0)*(a*(a*(-a + 3.0) - 3.0) + 1.0); }',
    'float w1(float a) { return (1.0/6.0)*(a*a*(3.0*a - 6.0) + 4.0); }',
    'float w2(float a) { return (1.0/6.0)*(a*(a*(-3.0*a + 3.0) + 3.0) + 1.0); }',
    'float w3(float a) { return (1.0/6.0)*(a*a*a); }',
    'float g0(float a) { return w0(a) + w1(a); }',
    'float g1(float a) { return w2(a) + w3(a); }',
    'float h0(float a) { return -1.0 + w1(a) / (w0(a) + w1(a)); }',
    'float h1(float a) { return 1.0 + w3(a) / (w2(a) + w3(a)); }',
    '',
    'vec3 sampleBicubicLod(sampler2D tex, vec2 uv, int lvl) {',
    '  vec2 sz = vec2(textureSize(tex, lvl));',
    '  vec4 ts = vec4(1.0 / sz.x, 1.0 / sz.y, sz.x, sz.y);',
    '  vec2 p = uv * ts.zw + 0.5;',
    '  vec2 iuv = floor(p);',
    '  vec2 fuv = fract(p);',
    '  float g0x = g0(fuv.x), g1x = g1(fuv.x);',
    '  float h0x = h0(fuv.x), h1x = h1(fuv.x);',
    '  float h0y = h0(fuv.y), h1y = h1(fuv.y);',
    '  vec2 p0 = clamp((vec2(iuv.x + h0x, iuv.y + h0y) - 0.5) * ts.xy, 0.0, 1.0);',
    '  vec2 p1 = clamp((vec2(iuv.x + h1x, iuv.y + h0y) - 0.5) * ts.xy, 0.0, 1.0);',
    '  vec2 p2 = clamp((vec2(iuv.x + h0x, iuv.y + h1y) - 0.5) * ts.xy, 0.0, 1.0);',
    '  vec2 p3 = clamp((vec2(iuv.x + h1x, iuv.y + h1y) - 0.5) * ts.xy, 0.0, 1.0);',
    '  float fl = float(lvl);',
    '  return (g0(fuv.y) * (g0x * textureLod(tex, p0, fl) + g1x * textureLod(tex, p1, fl))',
    '        + g1(fuv.y) * (g0x * textureLod(tex, p2, fl) + g1x * textureLod(tex, p3, fl))).rgb;',
    '}',
    '',
    'vec3 sampleBiTri(sampler2D tex, vec2 uv, int l0, int l1, float fr) {',
    '  return mix(sampleBicubicLod(tex, uv, l0), sampleBicubicLod(tex, uv, l1), fr);',
    '}',
    '',
    'vec3 sampleFrosted(sampler2D tex, vec2 uv, float lod) {',
    '  if (lod < 0.04) return textureLod(tex, clamp(uv, 0.0, 1.0), 0.0).rgb;',
    '  float clampedLod = min(lod, uMaxLod);',
    '  int l0 = int(floor(clampedLod));',
    '  int l1 = min(l0 + 1, int(uMaxLod));',
    '  float fr = fract(clampedLod);',
    '  // C1-continuous trilinear-bicubic + 4-way soft Gaussian cross -> ZERO mip seam, ZERO noise, pure Apple frosted glass',
    '  vec3 center = sampleBiTri(tex, uv, l0, l1, fr);',
    '  vec2 stepUv = uTexPixel * pow(2.0, clampedLod) * 0.58;',
    '  vec3 crossSum = sampleBiTri(tex, uv + vec2( stepUv.x,  0.0), l0, l1, fr)',
    '                + sampleBiTri(tex, uv + vec2(-stepUv.x,  0.0), l0, l1, fr)',
    '                + sampleBiTri(tex, uv + vec2( 0.0,  stepUv.y), l0, l1, fr)',
    '                + sampleBiTri(tex, uv + vec2( 0.0, -stepUv.y), l0, l1, fr);',
    '  return center * 0.36 + crossSum * 0.16;',
    '}',
    '',
    'float sdRoundedRect(vec2 p, vec2 b, float rLeft, float rRight) {',
    '  float r = (p.x < 0.0) ? rLeft : rRight;',
    '  vec2 q = abs(p) - b + r;',
    '  return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;',
    '}',
    '',
    'float sdInsetBox(vec2 flatP, vec4 rect, vec4 ins, float rL, float rR) {',
    '  vec2 mn = rect.xy + vec2(ins.x, ins.w);',
    '  vec2 mx = rect.xy + rect.zw - vec2(ins.y, ins.z);',
    '  vec2 c = (mn + mx) * 0.5;',
    '  vec2 b = (mx - mn) * 0.5;',
    '  return sdRoundedRect(flatP - c, b, rL, rR);',
    '}',
    '',
    'void main() {',
    '  // Pass 6: Soft studio ambient drop shadow under device',
    '  if (uMode == 6) {',
    '    float rL = (uRoundSide < -0.5 || abs(uRoundSide) < 0.5) ? 32.0 : 4.0;',
    '    float rR = (uRoundSide > 0.5 || abs(uRoundSide) < 0.5) ? 32.0 : 4.0;',
    '    if (uRoundSide < -1.5) { rL = 32.0; rR = 6.0; }',
    '    float d = sdInsetBox(vFlatPos, uPanelRect, vec4(0.0), rL, rR);',
    '    float spread = 46.0;',
    '    float sh = exp(-max(0.0, d) / spread) * smoothstep(spread * 1.4, 0.0, d);',
    '    float a = sh * (uIsDark > 0.5 ? 0.34 : 0.15) * uBezelAlpha;',
    '    vec3 col = uIsDark > 0.5 ? vec3(0.02, 0.024, 0.035) : vec3(0.07, 0.086, 0.125);',
    '    fragColor = vec4(col * a, a);',
    '    return;',
    '  }',
    '',
    '  // Pass 5: 3D Grade-5 Brushed Titanium Side Wall (visible sweeping past 90 deg)',
    '  if (uMode == 5) {',
    '    float vy = vPanelUv.y;',
    '    vec3 c0 = uIsDark > 0.5 ? vec3(0.24, 0.26, 0.31) : vec3(0.66, 0.69, 0.74);',
    '    vec3 c1 = uIsDark > 0.5 ? vec3(0.48, 0.51, 0.58) : vec3(0.95, 0.96, 0.98);',
    '    vec3 c2 = uIsDark > 0.5 ? vec3(0.16, 0.18, 0.22) : vec3(0.50, 0.53, 0.59);',
    '    float wave = 0.5 + 0.5 * sin(vy * 9.5 + 0.8);',
    '    vec3 metal = mix(mix(c0, c2, smoothstep(0.35, 0.62, vy)), c1, pow(wave, 2.2) * 0.85);',
    '    float sheen = pow(max(0.0, sin(uFoldAngle)), 1.4);',
    '    metal += vec3(0.14) * sheen * (1.0 - abs(vPanelUv.x - 0.5) * 1.6);',
    '    float edgeFade = smoothstep(0.0, 0.05, vy) * smoothstep(1.0, 0.95, vy);',
    '    float alpha = edgeFade * uBezelAlpha;',
    '    fragColor = vec4(metal * alpha, alpha);',
    '    return;',
    '  }',
    '',
    '  // Hardware rounded SDF masks (matching CSS 2.5px titanium + 7px OLED black + 23px inner screen)',
    '  float rOut = mix(14.0, 32.0, uBezelAlpha);',
    '  float rBez = mix(14.0, 29.5, uBezelAlpha);',
    '  float rScr = mix(14.0, 23.0, uBezelAlpha);',
    '  float rHingeOut = 6.0 * uBezelAlpha;',
    '  float rHingeBez = 4.0 * uBezelAlpha;',
    '  float rHingeScr = 2.0 * uBezelAlpha;',
    '',
    '  float rOutL = rOut, rOutR = rOut;',
    '  float rBezL = rBez, rBezR = rBez;',
    '  float rScrL = rScr, rScrR = rScr;',
    '  if (uRoundSide < -1.5) {',
    '    rOutL = rOut; rOutR = rHingeOut;',
    '    rBezL = rBez; rBezR = rHingeBez;',
    '    rScrL = rScr; rScrR = rHingeScr;',
    '  } else if (uRoundSide < -0.5) {',
    '    rOutL = rOut; rOutR = 0.0;',
    '    rBezL = rBez; rBezR = 0.0;',
    '    rScrL = rScr; rScrR = 0.0;',
    '  } else if (uRoundSide > 0.5) {',
    '    rOutL = 0.0; rOutR = rOut;',
    '    rBezL = 0.0; rBezR = rBez;',
    '    rScrL = 0.0; rScrR = rScr;',
    '  }',
    '',
    '  vec4 insB = uInsetBezel * uBezelAlpha;',
    '  vec4 insS = uInsetScreen * uBezelAlpha;',
    '  float dOuter  = sdInsetBox(vFlatPos, uPanelRect, vec4(0.0), rOutL, rOutR);',
    '  float dBezel  = sdInsetBox(vFlatPos, uPanelRect, insB, rBezL, rBezR);',
    '  float dScreen = sdInsetBox(vFlatPos, uPanelRect, insS, rScrL, rScrR);',
    '',
    '  float pxAA = max(fwidth(dOuter), 0.75);',
    '  float outerAlpha = smoothstep(pxAA, -pxAA, dOuter);',
    '  if (outerAlpha < 0.004) discard;',
    '',
    '  // ==========================================================================',
    '  // CORE iPhone Duo FIXED-PLANE OPTICAL FROSTED-GLASS SHADER',
    '  // (chuspeeism/main.js raycast + akashtdev/wipe.ts bicubic mipmap blur + F06-F10 resolve tail)',
    '  // ==========================================================================',
    '  float depth = (0.0 - uEyeZ) / min(-24.0, vLocalPos.z - uEyeZ);',
    '  vec2 projected = vLocalPos.xy * depth;',
    '  vec2 sourceUV = (projected - uFrame.xy) / uFrame.zw;',
    '',
    '  float edge = 0.0;',
    '  if (uMode != 4) {',
    '    edge = (sourceUV.x - uGradient.x) / (uGradient.y - uGradient.x);',
    '  }',
    '',
    '  float motion = clamp(uBlurMotion, 0.0, 1.0);',
    '  float sideMask = (uMode == 0) ? smoothstep(0.0, 0.09, edge) : 1.0;',
    '  float edgePos = clamp(edge, 0.0, 1.0);',
    '',
    '  // Silky progressive frosted blur: hinge stays sharp, outer 88% blooms into creamy bokeh',
    '  // As motion settles -> 0, focus wave sweeps smoothly outward from hinge to far edge (F07->F10!)',
    '  float spatial = pow(edgePos, 0.72);',
    '  float blurFactor = clamp(motion * (0.30 + 0.88 * spatial), 0.0, 1.0) * smoothstep(0.0, 0.16, motion) * sideMask;',
    '  float lod = blurFactor * 5.6;',
    '',
    '  vec2 aa = max(fwidth(sourceUV), uTexPixel * 0.5);',
    '  vec2 footprint = max(aa, uTexPixel * pow(2.0, min(lod, uMaxLod)) * 0.85);',
    '  vec2 cov = smoothstep(-footprint, footprint, sourceUV) * (1.0 - smoothstep(vec2(1.0) - footprint, vec2(1.0) + footprint, sourceUV));',
    '  vec3 scrCol = sampleFrosted(uTex, sourceUV, lod) * cov.x * cov.y;',
    '',
    '  // Luminous frosted-glass frostiness (keeps colors creamy & alive like F06-F09, never muddy gray)',
    '  float frostLift = blurFactor * (uIsDark > 0.5 ? 0.04 : 0.085);',
    '  scrCol = mix(scrCol, scrCol * 1.04 + vec3(0.96, 0.97, 1.0) * 0.22, frostLift);',
    '',
    '  // Gentle angle-proportional optical dimming at steep tilt only (no harsh black bar when settling flat!)',
    '  float tilt = sin(clamp(uFoldAngle, 0.0, PI));',
    '  float darkGrad = smoothstep(0.28, 1.0, edgePos);',
    '  float dim = tilt * pow(darkGrad, 1.45) * 0.54 * sideMask;',
    '  if (uMode != 4) {',
    '    scrCol *= (1.0 - dim);',
    '  }',
    '',
    '  // Diagonal dual-Gaussian specular glass glint (akashtdev/foldable.ts:103-112)',
    '  if (motion > 0.02 && uMode != 4) {',
    '    float along = vPanelUv.x + (vPanelUv.y - 0.5) * 0.18;',
    '    float sweep = (uMode == 1 || uMode == 2)',
    '      ? mix(1.22, -0.22, smoothstep(0.06, 0.88, motion))',
    '      : mix(-0.22, 1.22, smoothstep(0.06, 0.88, 1.0 - motion));',
    '    float off = along - sweep;',
    '    float band = 0.72 * exp(-off * off / 0.026) + 0.28 * exp(-off * off / 0.0022);',
    '    float glint = sin(PI * clamp(motion, 0.0, 1.0)) * (0.45 + 0.55 * tilt);',
    '    scrCol = mix(scrCol, vec3(1.0, 0.992, 0.978), 0.18 * glint * band * sideMask);',
    '  }',
    '',
    '  // Flexible crease curvature micro-shading on continuous inner screen',
    '  if (uMode == 0) {',
    '    float cd = abs(vLocalPos.x) / max(12.0, uFrame.z * 0.032);',
    '    float creaseShade = exp(-cd * cd) * (0.04 + 0.14 * tilt);',
    '    scrCol *= (1.0 - creaseShade);',
    '  }',
    '',
    '  // Soft cast shadow on stationary flat base half underneath lifting/descending glass',
    '  if (uMode == 4 && uShadowAmt > 0.001) {',
    '    float distHinge = abs(vLocalPos.x) / max(1.0, uPanelRect.z);',
    '    float shGrad = exp(-distHinge * 2.8) * uShadowAmt;',
    '    scrCol *= (1.0 - shGrad);',
    '  }',
    '',
    '  // Composite Hardware Frame: Brushed Titanium Rim -> Pure OLED Black Bezel -> Active Screen',
    '  float diag = clamp((vPanelUv.x * 0.65 + (1.0 - vPanelUv.y) * 0.35), 0.0, 1.0);',
    '  vec3 tiLight = mix(vec3(0.84, 0.86, 0.89), vec3(0.56, 0.59, 0.64), sin(diag * PI) * 0.75);',
    '  vec3 tiDark  = mix(vec3(0.30, 0.32, 0.37), vec3(0.15, 0.16, 0.20), sin(diag * PI) * 0.75);',
    '  vec3 tiCol = uIsDark > 0.5 ? tiDark : tiLight;',
    '  vec3 bezelCol = uIsDark > 0.5 ? vec3(0.035, 0.039, 0.051) : vec3(0.051, 0.055, 0.071);',
    '',
    '  float inBezel  = smoothstep(pxAA, -pxAA, dBezel);',
    '  float inScreen = smoothstep(pxAA, -pxAA, dScreen);',
    '  vec3 finalCol = mix(tiCol, bezelCol, inBezel);',
    '  finalCol = mix(finalCol, scrCol, inScreen);',
    '',
    '  fragColor = vec4(finalCol * outerAlpha, outerAlpha);',
    '}'
  ].join('\n');

  function compileShader(gl, type, src) {
    var sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      console.warn('[blackH DuoGL] shader error:', gl.getShaderInfoLog(sh));
      gl.deleteShader(sh);
      return null;
    }
    return sh;
  }

  function createGridMesh(gl, x0, x1, y0, y1, cols, z) {
    var verts = [];
    var indices = [];
    for (var i = 0; i <= cols; i++) {
      var u = i / cols;
      var x = lerp(x0, x1, u);
      verts.push(x, y0, z, u, 0);
      verts.push(x, y1, z, u, 1);
    }
    for (var j = 0; j < cols; j++) {
      var a = j * 2;
      indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
    return buildVao(gl, verts, indices);
  }

  function createEdgeWallMesh(gl, edgeX, y0, y1, thick) {
    var verts = [
      edgeX, y0, 0,      0, 0,
      edgeX, y0, -thick, 1, 0,
      edgeX, y1, 0,      0, 1,
      edgeX, y1, -thick, 1, 1
    ];
    var indices = [0, 1, 2, 2, 1, 3];
    return buildVao(gl, verts, indices);
  }

  function buildVao(gl, verts, indices) {
    var vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    var vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
    var ebo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ebo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(indices), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 20, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 20, 12);
    gl.bindVertexArray(null);
    return { vao: vao, vbo: vbo, ebo: ebo, count: indices.length };
  }

  function deleteMesh(gl, m) {
    if (!m) return;
    gl.deleteVertexArray(m.vao);
    gl.deleteBuffer(m.vbo);
    gl.deleteBuffer(m.ebo);
  }

  function createDuoGL(canvas) {
    var gl = canvas.getContext('webgl2', { alpha: true, antialias: true, premultipliedAlpha: true, depth: false });
    if (!gl) return null;

    var vs = compileShader(gl, gl.VERTEX_SHADER, DUO_VS);
    var fs = compileShader(gl, gl.FRAGMENT_SHADER, DUO_FS);
    if (!vs || !fs) return null;

    var prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.bindAttribLocation(prog, 0, 'aPos');
    gl.bindAttribLocation(prog, 1, 'aUv');
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.warn('[blackH DuoGL] link error:', gl.getProgramInfoLog(prog));
      gl.deleteProgram(prog);
      return null;
    }

    var loc = {};
    [
      'uViewport', 'uDeviceCenter', 'uScale', 'uEyeZ', 'uFoldAngle', 'uBlurMotion',
      'uBendMode', 'uFlipDir', 'uCreaseW', 'uTex', 'uTexPixel', 'uMaxLod',
      'uFrame', 'uPanelRect', 'uInsetBezel', 'uInsetScreen', 'uGradient',
      'uMode', 'uRoundSide', 'uBezelAlpha', 'uIsDark', 'uShadowAmt'
    ].forEach(function (name) {
      loc[name] = gl.getUniformLocation(prog, name);
    });

    var meshes = null;
    var meshW = 0;
    var meshH = 0;
    var textures = [];

    function ensureMeshes(W, H) {
      if (meshes && Math.abs(meshW - W) < 0.5 && Math.abs(meshH - H) < 0.5) return;
      if (meshes) {
        Object.keys(meshes).forEach(function (k) { deleteMesh(gl, meshes[k]); });
      }
      meshW = W;
      meshH = H;
      var hw = W * 0.5;
      var hh = H * 0.5;
      var padSh = 64;
      meshes = {
        full: createGridMesh(gl, -hw, hw, -hh, hh, 56, 0),
        left: createGridMesh(gl, -hw, 0, -hh, hh, 24, 0),
        right: createGridMesh(gl, 0, hw, -hh, hh, 24, 0),
        shadowFull: createGridMesh(gl, -hw - padSh, hw + padSh, -hh - padSh, hh + padSh, 2, 0),
        shadowRight: createGridMesh(gl, -padSh, hw + padSh, -hh - padSh, hh + padSh, 2, 0),
        edgeLeft: createEdgeWallMesh(gl, -hw, -hh + 32, hh - 32, 11),
        edgeRight: createEdgeWallMesh(gl, hw, -hh + 32, hh - 32, 11)
      };
    }

    function uploadTexture(srcCanvas) {
      var tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, srcCanvas);
      gl.generateMipmap(gl.TEXTURE_2D);
      textures.push(tex);
      var maxLod = Math.max(1, Math.floor(Math.log2(Math.min(srcCanvas.width, srcCanvas.height))) - 1);
      return { tex: tex, w: srcCanvas.width, h: srcCanvas.height, maxLod: maxLod };
    }

    function clearTextures() {
      textures.forEach(function (t) { gl.deleteTexture(t); });
      textures = [];
    }

    function resize(vw, vh, dpr) {
      var bw = Math.max(2, Math.round(vw * dpr));
      var bh = Math.max(2, Math.round(vh * dpr));
      if (canvas.width !== bw || canvas.height !== bh) {
        canvas.width = bw;
        canvas.height = bh;
      }
      gl.viewport(0, 0, bw, bh);
    }

    function drawMesh(m, opts) {
      gl.uniform1f(loc.uFoldAngle, opts.foldAngle || 0);
      gl.uniform1f(loc.uBlurMotion, opts.blurMotion != null ? opts.blurMotion : 0);
      gl.uniform1i(loc.uBendMode, opts.bendMode || 0);
      gl.uniform1f(loc.uFlipDir, opts.flipDir || -1);
      gl.uniform1i(loc.uMode, opts.mode);
      gl.uniform1f(loc.uRoundSide, opts.roundSide || 0);
      gl.uniform1f(loc.uBezelAlpha, opts.bezelAlpha != null ? opts.bezelAlpha : 1);
      gl.uniform1f(loc.uShadowAmt, opts.shadowAmt || 0);
      if (opts.frame) gl.uniform4fv(loc.uFrame, opts.frame);
      if (opts.panelRect) gl.uniform4fv(loc.uPanelRect, opts.panelRect);
      if (opts.insetBezel) gl.uniform4fv(loc.uInsetBezel, opts.insetBezel);
      if (opts.insetScreen) gl.uniform4fv(loc.uInsetScreen, opts.insetScreen);
      if (opts.gradient) gl.uniform2fv(loc.uGradient, opts.gradient);
      if (opts.texObj) {
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, opts.texObj.tex);
        gl.uniform1i(loc.uTex, 0);
        gl.uniform2f(loc.uTexPixel, 1 / opts.texObj.w, 1 / opts.texObj.h);
        gl.uniform1f(loc.uMaxLod, opts.texObj.maxLod || 6.0);
      }
      gl.bindVertexArray(m.vao);
      gl.drawElements(gl.TRIANGLES, m.count, gl.UNSIGNED_SHORT, 0);
    }

    function beginFrame(vw, vh, dpr, W, H, centerX, centerY, scale, dark) {
      resize(vw, vh, dpr);
      ensureMeshes(W, H);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.CULL_FACE);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(prog);
      gl.uniform2f(loc.uViewport, vw, vh);
      gl.uniform2f(loc.uDeviceCenter, centerX, centerY);
      gl.uniform1f(loc.uScale, scale);
      gl.uniform1f(loc.uEyeZ, 2.53 * W); // exact eyeZ/W = 40/15.8 from chuspeeism/main.js
      gl.uniform1f(loc.uCreaseW, 0.022 * W); // exact halfWidth/W = 0.35/15.8 from chuspeeism/main.js
      gl.uniform1f(loc.uIsDark, dark ? 1.0 : 0.0);
    }

    /* 渲染：开盖 / 合盖（foldAngle: PI = 闭合在右半屏, 0 = 展开平铺双屏） */
    function renderFold(params) {
      var W = params.W, H = params.H;
      var hw = W * 0.5, hh = H * 0.5;
      var ang = params.foldAngle;
      var bz = params.bezelAlpha;
      beginFrame(params.vw, params.vh, params.dpr, W, H, params.cx, params.cy, params.scale, params.dark);

      if (ang > HALF_PI) {
        // 1) 右半屏静止底屏（随着封面从 180°→90° 抬起立刻清晰显露，F01-F03）
        drawMesh(meshes.shadowRight, {
          mode: 6, bendMode: 0, roundSide: 1, bezelAlpha: bz,
          panelRect: [0, -hh, hw, H]
        });
        var coverOpenAmt = clamp((PI - ang) / HALF_PI, 0, 1);
        drawMesh(meshes.right, {
          mode: 4, bendMode: 0, roundSide: 1, bezelAlpha: bz,
          shadowAmt: (1 - coverOpenAmt) * 0.45,
          texObj: params.rightTex,
          frame: [0, -hh + PAD_PX, hw - PAD_PX, H - PAD_PX * 2],
          panelRect: [0, -hh, hw, H],
          insetBezel: [0, RIM_PX, RIM_PX, RIM_PX],
          insetScreen: [0, PAD_PX, PAD_PX, PAD_PX],
          gradient: [0, 1]
        });

        // 2) 3D 拉丝银钛金属侧壁（过 90° 前显露厚度）
        if (Math.sin(ang) > 0.06) {
          drawMesh(meshes.edgeLeft, {
            mode: 5, bendMode: 2, flipDir: -1, foldAngle: ang, bezelAlpha: bz
          });
        }

        // 3) 外屏翻盖（固定平面射线重投影 + 双三次 Mipmap 柔焦磨砂 + 对角高光）
        drawMesh(meshes.left, {
          mode: 1, bendMode: 2, flipDir: -1, foldAngle: ang,
          blurMotion: params.outerBlur != null ? params.outerBlur : smoothstep(0.0, 1.0, coverOpenAmt),
          roundSide: -2, bezelAlpha: bz,
          texObj: params.outerTex,
          frame: [0, -hh + PAD_PX, hw - PAD_PX, H - PAD_PX * 2],
          panelRect: [-hw, -hh, hw, H],
          insetBezel: [RIM_PX, 3.5, RIM_PX, RIM_PX],
          insetScreen: [PAD_PX, 10.5, PAD_PX, PAD_PX],
          gradient: [0, 1]
        });
      } else {
        // 1) 展平中的柔阴影
        drawMesh(meshes.shadowFull, {
          mode: 6, bendMode: 0, roundSide: 0, bezelAlpha: bz,
          panelRect: [-hw, -hh, W, H]
        });

        // 2) 3D 银钛金属侧壁（90°→0° 逐渐隐入机身）
        if (Math.sin(ang) > 0.08) {
          drawMesh(meshes.edgeLeft, {
            mode: 5, bendMode: 2, flipDir: -1, foldAngle: ang, bezelAlpha: bz
          });
        }

        // 3) 完整柔性连续内屏（Hermite 中轴曲率 + 左半屏双三次 Mipmap 奶油磨砂从铰链向外清焦！F04-F10）
        drawMesh(meshes.full, {
          mode: 0, bendMode: 1, flipDir: -1, foldAngle: ang,
          blurMotion: params.innerBlur != null ? params.innerBlur : smoothstep(0.0, 1.0, clamp(ang / HALF_PI, 0, 1)),
          roundSide: 0, bezelAlpha: bz,
          texObj: params.spreadTex,
          frame: [-hw + PAD_PX, -hh + PAD_PX, W - PAD_PX * 2, H - PAD_PX * 2],
          panelRect: [-hw, -hh, W, H],
          insetBezel: [RIM_PX, RIM_PX, RIM_PX, RIM_PX],
          insetScreen: [PAD_PX, PAD_PX, PAD_PX, PAD_PX],
          gradient: [0.5, 0.0] // exact chuspeeism/main.js:72
        });
      }
      gl.bindVertexArray(null);
    }

    /* 渲染：对称 180° 平面磨砂双面翻页（dir = +1 下一页自右向左 / dir = -1 上一页自左向右） */
    function renderFlip(params) {
      var W = params.W, H = params.H;
      var hw = W * 0.5, hh = H * 0.5;
      var ang = params.flipAngle; // 0 -> PI
      var dir = params.dir;       // +1 next, -1 prev
      beginFrame(params.vw, params.vh, params.dpr, W, H, 0, 0, 1, params.dark);

      // 0) 机身柔阴影
      drawMesh(meshes.shadowFull, {
        mode: 6, bendMode: 0, roundSide: 0, bezelAlpha: 1,
        panelRect: [-hw, -hh, W, H]
      });

      // 1) 底层静止左半屏 + 底层静止右半屏（z=0，清晰平铺等待显露/接住翻页）
      var liftShadow = Math.sin(ang) * 0.34;
      drawMesh(meshes.left, {
        mode: 4, bendMode: 0, roundSide: -1, bezelAlpha: 1,
        shadowAmt: (dir > 0 && ang >= HALF_PI) || (dir < 0 && ang < HALF_PI) ? liftShadow : 0.04,
        texObj: params.baseLeftTex,
        frame: [-hw + PAD_PX, -hh + PAD_PX, hw - PAD_PX, H - PAD_PX * 2],
        panelRect: [-hw, -hh, hw, H],
        insetBezel: [RIM_PX, 0, RIM_PX, RIM_PX],
        insetScreen: [PAD_PX, 0, PAD_PX, PAD_PX],
        gradient: [1, 0]
      });
      drawMesh(meshes.right, {
        mode: 4, bendMode: 0, roundSide: 1, bezelAlpha: 1,
        shadowAmt: (dir > 0 && ang < HALF_PI) || (dir < 0 && ang >= HALF_PI) ? liftShadow : 0.04,
        texObj: params.baseRightTex,
        frame: [0, -hh + PAD_PX, hw - PAD_PX, H - PAD_PX * 2],
        panelRect: [0, -hh, hw, H],
        insetBezel: [0, RIM_PX, RIM_PX, RIM_PX],
        insetScreen: [0, PAD_PX, PAD_PX, PAD_PX],
        gradient: [0, 1]
      });

      // 2) 翻页活页 3D 银钛侧壁（掠过 90° 时呈现金属边厚度）
      var leafMesh = dir > 0 ? meshes.right : meshes.left;
      var edgeMesh = dir > 0 ? meshes.edgeRight : meshes.edgeLeft;
      if (Math.sin(ang) > 0.08) {
        drawMesh(edgeMesh, {
          mode: 5, bendMode: 2, flipDir: dir, foldAngle: ang, bezelAlpha: 1
        });
      }

      // 3) 翻页磨砂玻璃活页（0→90° 正面抬起固定平面渐进磨砂；90°→180° 背面降落从铰链向外清焦！）
      var isFront = ang < HALF_PI;
      var panelRect = dir > 0 ? [0, -hh, hw, H] : [-hw, -hh, hw, H];
      var insB = dir > 0 ? [0, RIM_PX, RIM_PX, RIM_PX] : [RIM_PX, 0, RIM_PX, RIM_PX];
      var insS = dir > 0 ? [0, PAD_PX, PAD_PX, PAD_PX] : [PAD_PX, 0, PAD_PX, PAD_PX];
      var roundSide = dir > 0 ? 1 : -1;

      var targetOnRight = (dir > 0 && isFront) || (dir < 0 && !isFront);
      var targetFrame = targetOnRight
        ? [0, -hh + PAD_PX, hw - PAD_PX, H - PAD_PX * 2]
        : [-hw + PAD_PX, -hh + PAD_PX, hw - PAD_PX, H - PAD_PX * 2];
      var targetGrad = targetOnRight ? [0.0, 1.0] : [1.0, 0.0];

      drawMesh(leafMesh, {
        mode: isFront ? 2 : 3,
        bendMode: 2,
        flipDir: dir,
        foldAngle: ang,
        blurMotion: params.blurMotion != null ? params.blurMotion : (isFront ? smoothstep(0, 1, ang / HALF_PI) : smoothstep(0, 1, (PI - ang) / HALF_PI)),
        roundSide: roundSide,
        bezelAlpha: 1,
        texObj: isFront ? params.turnFrontTex : params.turnBackTex,
        frame: targetFrame,
        panelRect: panelRect,
        insetBezel: insB,
        insetScreen: insS,
        gradient: targetGrad
      });

      gl.bindVertexArray(null);
    }

    function destroy() {
      clearTextures();
      if (meshes) {
        Object.keys(meshes).forEach(function (k) { deleteMesh(gl, meshes[k]); });
        meshes = null;
      }
      gl.deleteProgram(prog);
    }

    return {
      uploadTexture: uploadTexture,
      clearTextures: clearTextures,
      renderFold: renderFold,
      renderFlip: renderFlip,
      destroy: destroy
    };
  }

  /* ==========================================================================
     Folio 静态交互 DOM（与 WebGL2 硬件框体像素 1:1 严格对齐）
     ========================================================================== */
  function buildFolioDom(kind) {
    var el = document.createElement('div');
    el.className = 'bh-duo-folio' + (kind === 'bangumi' ? ' is-bangumi' : ' is-douban');
    el.hidden = true;
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', kind === 'bangumi' ? '番剧详情' : '豆瓣条目详情');
    var ctaText = kind === 'bangumi' ? '前往观看' : '前往豆瓣';
    el.innerHTML =
      '<div class="bh-duo-bg" aria-hidden="true"><img data-f-bg alt=""></div>' +
      '<button type="button" class="bh-duo-dismiss" data-f-close aria-label="收起详情"></button>' +
      '<canvas class="bh-duo-gl" data-f-gl aria-hidden="true"></canvas>' +
      '<button type="button" class="bh-duo-side-nav bh-duo-side-nav--prev" data-f-prev aria-label="上一部">' +
        '<svg class="bohe-icon" viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12.5 5L7.5 10l5 5"></path></svg>' +
      '</button>' +
      '<button type="button" class="bh-duo-side-nav bh-duo-side-nav--next" data-f-next aria-label="下一部">' +
        '<svg class="bohe-icon" viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M7.5 5l5 5-5 5"></path></svg>' +
      '</button>' +
      '<div class="bh-duo-device" data-f-device>' +
        '<div class="bh-duo-bezel">' +
          '<div class="bh-duo-spread">' +
            '<div class="bh-duo-half-left">' +
              '<div class="bh-duo-art">' +
                '<img data-f-cover alt="">' +
                '<div class="bh-duo-art__bottom" data-f-art-bottom hidden>' +
                  '<div class="bh-duo-art__prog">' +
                    '<span data-f-prog-text></span>' +
                    '<div class="bh-duo-art__track"><i data-f-prog-bar style="width:0%"></i></div>' +
                  '</div>' +
                '</div>' +
              '</div>' +
            '</div>' +
            '<div class="bh-duo-half-right">' +
              '<img class="bh-duo-screen-aura" data-f-aura alt="" aria-hidden="true">' +
              '<div class="bh-duo-detail-inner">' +
                '<div class="bh-duo-head">' +
                  '<span class="bh-duo-meta-line"><i class="bh-duo-meta-dot" aria-hidden="true"></i><span data-f-meta></span></span>' +
                  '<button type="button" class="bh-duo-close" data-f-close aria-label="关闭">' +
                    '<svg class="bohe-icon" viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round">' +
                      '<path d="M5 5l10 10M15 5L5 15"></path>' +
                    '</svg>' +
                  '</button>' +
                '</div>' +
                '<div class="bh-duo-scroll">' +
                  '<div class="bh-duo-title-group">' +
                    '<h2 class="bh-duo-title" data-f-title></h2>' +
                    '<p class="bh-duo-orig" data-f-orig hidden></p>' +
                  '</div>' +
                  '<div class="bh-duo-rating-row" data-f-rating-row hidden>' +
                    '<div class="bh-duo-score-group" data-f-score-group hidden>' +
                      '<strong class="bh-duo-score-num" data-f-score></strong>' +
                      '<span class="bh-duo-stars" data-f-stars></span>' +
                    '</div>' +
                    '<span class="bh-duo-record-date" data-f-date hidden></span>' +
                  '</div>' +
                  '<div class="bh-duo-tags" data-f-tags hidden></div>' +
                  '<p class="bh-duo-credits" data-f-credits hidden></p>' +
                  '<blockquote class="bh-duo-note" data-f-comment hidden></blockquote>' +
                  '<p class="bh-duo-summary" data-f-summary hidden></p>' +
                  '<section class="bh-duo-reviews" data-f-reviews-wrap hidden>' +
                    '<div class="bh-duo-reviews__head"><span>热评</span><em data-f-rev-count></em></div>' +
                    '<div class="bh-duo-rev-list" data-f-reviews-list></div>' +
                  '</section>' +
                '</div>' +
                '<div class="bh-duo-foot">' +
                  '<a class="bh-duo-cta" data-f-url href="#" target="_blank" rel="noopener noreferrer" hidden>' +
                    '<span>' + ctaText + '</span>' +
                    '<svg class="bohe-icon" viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">' +
                      '<path d="M6 14L14 6M8 6h6v6"></path>' +
                    '</svg>' +
                  '</a>' +
                  '<div class="bh-duo-pager">' +
                    '<button type="button" data-f-prev aria-label="上一部">' +
                      '<svg class="bohe-icon" viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12.5 5.5L8 10l4.5 4.5"></path></svg>' +
                    '</button>' +
                    '<span data-f-pos>01 / 01</span>' +
                    '<button type="button" data-f-next aria-label="下一部">' +
                      '<svg class="bohe-icon" viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M7.5 5.5L12 10l-4.5 4.5"></path></svg>' +
                    '</button>' +
                  '</div>' +
                '</div>' +
              '</div>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>';
    return el;
  }

  function groupItems(list, mode, kind) {
    var buckets = new Map();
    list.forEach(function (item) {
      var key = '';
      var label = '';
      if (mode === 'year') {
        var y = String(item.year || (item.date || '').slice(0, 4) || '').trim();
        key = /^\d{4}$/.test(y) ? y : '0000';
        label = key === '0000' ? '未标注年份' : key + ' 年';
      } else if (mode === 'month') {
        var ym = String(item.date || '').slice(0, 7);
        if (/^\d{4}-\d{2}$/.test(ym)) {
          key = ym;
          label = ym.replace('-', ' · ');
        } else {
          var y2 = String(item.year || '').trim();
          key = /^\d{4}$/.test(y2) ? y2 + '-00' : '0000-00';
          label = /^\d{4}$/.test(y2) ? y2 + ' 年' : '更早记录';
        }
      } else {
        key = item.type || (kind === 'bangumi' ? 'anime' : 'movie');
        label = item.typeLabel || (key === 'book' ? '读书' : key === 'music' ? '音乐' : key === 'drama' ? '国创 · 追剧' : key === 'anime' ? '番剧' : '电影');
      }
      if (!buckets.has(key)) buckets.set(key, { key: key, label: label, items: [] });
      buckets.get(key).items.push(item);
    });
    var groups = Array.from(buckets.values());
    if (mode === 'year' || mode === 'month') {
      groups.sort(function (a, b) { return b.key.localeCompare(a.key); });
    }
    return groups;
  }

  function mountStage(stage) {
    if (!stage || stage.__bhDuoCleanup) return stage && stage.__bhDuoCleanup;

    var kind = stage.getAttribute('data-bh-duo') === 'bangumi' ? 'bangumi' : 'douban';
    var defaultGroup = stage.getAttribute('data-default-group') || 'cat';
    var motionMode = stage.getAttribute('data-duo-motion') || 'grand';

    var shelfEl = stage.querySelector('[data-duo-shelf]');
    var totalEl = stage.querySelector('[data-duo-total]');
    var refreshBtn = stage.querySelector('[data-duo-refresh]');
    var searchInput = stage.querySelector('[data-duo-search]');
    var typeWrap = stage.querySelector('[data-duo-types]');
    var statusWrap = stage.querySelector('[data-duo-statuses]');
    var groupWrap = stage.querySelector('[data-duo-group]');

    var state = {
      items: [],
      filtered: [],
      type: 'all',
      status: 'all',
      group: ['cat', 'year', 'month'].indexOf(defaultGroup) !== -1 ? defaultGroup : 'cat',
      query: '',
      destroyed: false
    };

    var folio = buildFolioDom(kind);
    folio.__bhOwnerStage = stage;
    document.body.appendChild(folio);

    var device = folio.querySelector('[data-f-device]');
    var glCanvas = folio.querySelector('[data-f-gl]');
    var bgImg = folio.querySelector('[data-f-bg]');
    var auraImg = folio.querySelector('[data-f-aura]');
    var coverImg = folio.querySelector('[data-f-cover]');
    var fArtBottom = folio.querySelector('[data-f-art-bottom]');
    var fProgText = folio.querySelector('[data-f-prog-text]');
    var fProgBar = folio.querySelector('[data-f-prog-bar]');
    var fMeta = folio.querySelector('[data-f-meta]');
    var fTitle = folio.querySelector('[data-f-title]');
    var fOrig = folio.querySelector('[data-f-orig]');
    var fRatingRow = folio.querySelector('[data-f-rating-row]');
    var fScoreGroup = folio.querySelector('[data-f-score-group]');
    var fScore = folio.querySelector('[data-f-score]');
    var fStars = folio.querySelector('[data-f-stars]');
    var fDate = folio.querySelector('[data-f-date]');
    var fTags = folio.querySelector('[data-f-tags]');
    var fCredits = folio.querySelector('[data-f-credits]');
    var fComment = folio.querySelector('[data-f-comment]');
    var fSummary = folio.querySelector('[data-f-summary]');
    var fReviewsWrap = folio.querySelector('[data-f-reviews-wrap]');
    var fRevCount = folio.querySelector('[data-f-rev-count]');
    var fReviewsList = folio.querySelector('[data-f-reviews-list]');
    var fScroll = folio.querySelector('.bh-duo-scroll');
    var fUrl = folio.querySelector('[data-f-url]');
    var fPos = folio.querySelector('[data-f-pos]');
    var prevBtns = Array.prototype.slice.call(folio.querySelectorAll('[data-f-prev]'));
    var nextBtns = Array.prototype.slice.call(folio.querySelectorAll('[data-f-next]'));
    var closeBtns = Array.prototype.slice.call(folio.querySelectorAll('[data-f-close]'));

    var currentIdx = -1;
    var currentCard = null;
    var glEngine = null;
    var glInitTried = false;
    var animRaf = 0;
    var animFinish = null;
    var fallbackTimer = 0;
    var reviewCache = {};
    var imgCache = {};
    var abortCtrl = null;

    function getGL() {
      if (window.innerWidth <= 760) return null; // 移动端走清爽上下屏，避免竖屏裁切
      if (!glInitTried) {
        glInitTried = true;
        try { glEngine = createDuoGL(glCanvas); } catch (_) { glEngine = null; }
      }
      return glEngine;
    }

    function preloadCover(item) {
      if (!item || !item.cover) return null;
      if (imgCache[item.cover]) return imgCache[item.cover];
      var im = new Image();
      im.decoding = 'async';
      im.src = item.cover;
      imgCache[item.cover] = im;
      return im;
    }

    function getBestCoverImg(idx, card) {
      var item = state.filtered[idx];
      if (!item || !item.cover) return null;
      if (card) {
        var ci = card.querySelector('.bh-mcard__img');
        if (ci && ci.complete && ci.naturalWidth > 0) return ci;
      }
      var c2 = cardForIdx(idx);
      if (c2) {
        var ci2 = c2.querySelector('.bh-mcard__img');
        if (ci2 && ci2.complete && ci2.naturalWidth > 0) return ci2;
      }
      if (coverImg && coverImg.getAttribute('src') === item.cover && coverImg.complete && coverImg.naturalWidth > 0) {
        return coverImg;
      }
      var cached = preloadCover(item);
      return cached && cached.complete && cached.naturalWidth > 0 ? cached : null;
    }

    function preloadNeighbors(idx) {
      if (!state.filtered.length) return;
      var n = state.filtered.length;
      var nextItem = state.filtered[(idx + 1) % n];
      var prevItem = state.filtered[(idx - 1 + n) % n];
      preloadCover(nextItem);
      preloadCover(prevItem);
      fetchReviews(nextItem, true);
      fetchReviews(prevItem, true);
    }

    function syncGroupButtons() {
      if (!groupWrap) return;
      Array.prototype.forEach.call(groupWrap.querySelectorAll('[data-group]'), function (btn) {
        var on = btn.getAttribute('data-group') === state.group;
        btn.classList.toggle('is-active', on);
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    }
    syncGroupButtons();

    function updateTabCounts() {
      if (totalEl) {
        totalEl.textContent = state.items.length ? (state.items.length + ' 部') : '';
      }
      if (statusWrap) {
        var byType = state.items.filter(function (it) {
          return state.type === 'all' || it.type === state.type;
        });
        var counts = { all: byType.length, doing: 0, done: 0, mark: 0 };
        byType.forEach(function (it) { if (counts[it.status] !== undefined) counts[it.status]++; });
        Array.prototype.forEach.call(statusWrap.querySelectorAll('[data-status]'), function (btn) {
          var st = btn.getAttribute('data-status');
          var base = btn.getAttribute('data-base-label') || btn.textContent.replace(/\s+\d+$/, '').trim();
          btn.setAttribute('data-base-label', base);
          btn.innerHTML = esc(base) + (counts[st] ? '<em>' + counts[st] + '</em>' : '');
        });
      }
    }

    function applyFilterAndRender() {
      var q = state.query.trim().toLowerCase();
      state.filtered = state.items.filter(function (it) {
        if (state.type !== 'all' && it.type !== state.type) return false;
        if (state.status !== 'all' && it.status !== state.status) return false;
        if (q) {
          var hay = [it.title, it.origTitle, it.subtitle, it.comment, (it.tags || []).join(' '), it.year, it.progress].join(' ').toLowerCase();
          if (hay.indexOf(q) === -1) return false;
        }
        return true;
      });
      updateTabCounts();
      renderShelf();
    }

    function cardHtml(item, globalIdx) {
      var cover = item.cover || '';
      var score = String(item.score || '').trim();
      var isDoing = item.status === 'doing';
      var pct = Number(item.progressPct || 0);
      var subLine = item.progress || item.year || '';
      return (
        '<button type="button" class="bh-mcard" data-card-idx="' + globalIdx + '">' +
          '<div class="bh-mcard__poster">' +
            (cover
              ? '<img class="bh-mcard__img" src="' + esc(cover) + '" alt="' + esc(item.title) + '" loading="lazy" decoding="async">'
              : '<div class="bh-mcard__fallback">' + esc(item.title) + '</div>') +
            '<span class="bh-mcard__spine" aria-hidden="true"></span>' +
            (isDoing ? '<span class="bh-mcard__live">' + esc(item.statusLabel || '在看') + '</span>' : '') +
            (pct > 0 && item.progress
              ? '<div class="bh-mcard__bar"><i style="width:' + Math.min(100, Math.max(0, pct)) + '%"></i></div>'
              : '') +
          '</div>' +
          '<div class="bh-mcard__info">' +
            '<div class="bh-mcard__row">' +
              '<span class="bh-mcard__title">' + esc(item.title) + '</span>' +
              (score ? '<span class="bh-mcard__rate">' + esc(score) + '</span>' : '') +
            '</div>' +
            (subLine ? '<span class="bh-mcard__sub">' + esc(subLine) + '</span>' : '') +
          '</div>' +
        '</button>'
      );
    }

    function renderShelf() {
      if (!shelfEl) return;
      if (!state.filtered.length) {
        shelfEl.innerHTML =
          '<div class="bh-media-empty">' +
            '<p>当前筛选下没有匹配的条目。</p>' +
            '<button type="button" class="bh-media-empty__btn" data-duo-reset>显示全部</button>' +
          '</div>';
        return;
      }
      var indexMap = new Map();
      state.filtered.forEach(function (it, i) { indexMap.set(it, i); });
      var groups = groupItems(state.filtered, state.group, kind);
      var html = groups.map(function (g) {
        var cards = g.items.map(function (it) { return cardHtml(it, indexMap.get(it)); }).join('');
        return (
          '<section class="bh-media-group">' +
            '<header class="bh-media-group__head">' +
              '<span class="bh-media-group__title">' + esc(g.label) + '</span>' +
              '<span class="bh-media-group__count">' + g.items.length + '</span>' +
            '</header>' +
            '<div class="bh-media-grid">' + cards + '</div>' +
          '</section>'
        );
      }).join('');
      shelfEl.innerHTML = html;
    }

    function renderReviews(list) {
      if (!fReviewsWrap || !fReviewsList) return;
      if (!Array.isArray(list) || !list.length) {
        fReviewsWrap.hidden = true;
        fReviewsList.innerHTML = '';
        return;
      }
      fReviewsWrap.hidden = false;
      if (fRevCount) fRevCount.textContent = String(list.length);
      fReviewsList.innerHTML = list.map(function (r) {
        var n = Math.max(0, Math.min(5, Number(r.stars != null ? r.stars : (r.rating || 0))));
        var stars = n > 0 ? '★'.repeat(n) + '☆'.repeat(5 - n) : '';
        var author = r.user || r.author || (kind === 'bangumi' ? 'B站观众' : '豆瓣友邻');
        var body = r.text != null ? r.text : (r.content || '');
        var meta = [r.date, r.likes ? '赞 ' + r.likes : ''].filter(Boolean).join(' · ');
        return (
          '<article class="bh-duo-rev">' +
            '<div class="bh-duo-rev__top">' +
              '<span class="bh-duo-rev__author"><strong>' + esc(author) + '</strong>' +
              (stars ? '<span class="bh-duo-rev__stars">' + stars + '</span>' : '') + '</span>' +
              (meta ? '<span class="bh-duo-rev__meta">' + esc(meta) + '</span>' : '') +
            '</div>' +
            '<p class="bh-duo-rev__text">' + esc(body) + '</p>' +
          '</article>'
        );
      }).join('');
    }

    function reviewCacheKey(item) {
      return kind + '|' + (item.id || '') + '|' + (item.type || '') + '|' + (item.url || '');
    }

    function fetchReviews(item, silent) {
      if (!item || (!item.id && !item.url)) {
        if (!silent) renderReviews([]);
        return;
      }
      var cacheKey = reviewCacheKey(item);
      if (Object.prototype.hasOwnProperty.call(reviewCache, cacheKey)) {
        if (!silent) renderReviews(reviewCache[cacheKey]);
        return;
      }
      if (!silent && fReviewsWrap && fReviewsList) {
        fReviewsWrap.hidden = false;
        fReviewsList.innerHTML = '<div class="bh-duo-rev-loading">正在同步精选热评…</div>';
      }
      var qs = 'kind=' + encodeURIComponent(kind)
        + '&id=' + encodeURIComponent(item.id || '')
        + '&type=' + encodeURIComponent(item.type || '')
        + '&url=' + encodeURIComponent(item.url || '');
      fetch('/api/v1/media/reviews?' + qs, { credentials: 'same-origin' })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (body) {
          var list = body && body.data && Array.isArray(body.data.reviews) ? body.data.reviews : [];
          reviewCache[cacheKey] = list;
          if (!silent && !state.destroyed && currentIdx >= 0 && state.filtered[currentIdx] === item) {
            renderReviews(list);
          }
        })
        .catch(function () {
          reviewCache[cacheKey] = [];
          if (!silent && !state.destroyed && currentIdx >= 0 && state.filtered[currentIdx] === item) {
            renderReviews([]);
          }
        });
    }

    function fillFolio(idx) {
      var item = state.filtered[idx];
      if (!item) return;
      currentIdx = idx;
      var view = dedupItemView(item, kind);
      var cover = item.cover || '';
      if (bgImg) bgImg.src = cover;
      if (auraImg) auraImg.src = cover;
      if (coverImg) { coverImg.src = cover; coverImg.alt = item.title || ''; }

      var hasProg = !!view.progress;
      if (fArtBottom) fArtBottom.hidden = !hasProg;
      if (fProgText) fProgText.textContent = view.progress;
      if (fProgBar) fProgBar.style.width = view.progressPct + '%';

      if (fMeta) fMeta.textContent = view.metaLine;
      if (fTitle) fTitle.textContent = item.title || '';
      if (fOrig) { fOrig.textContent = view.origTitle; fOrig.hidden = !view.origTitle; }

      var showRatingRow = view.hasScore || !!view.recordDate;
      if (fRatingRow) fRatingRow.hidden = !showRatingRow;
      if (fScoreGroup) fScoreGroup.hidden = !view.hasScore;
      if (fScore) fScore.textContent = view.scoreStr;
      if (fStars) fStars.textContent = view.starsStr;
      if (fDate) { fDate.textContent = view.recordDate; fDate.hidden = !view.recordDate; }

      if (fTags) {
        fTags.hidden = !view.tags.length;
        fTags.innerHTML = view.tags.map(function (t) { return '<span>' + esc(t) + '</span>'; }).join('');
      }
      if (fCredits) { fCredits.textContent = view.credits; fCredits.hidden = !view.credits; }
      if (fComment) { fComment.textContent = view.comment; fComment.hidden = !view.comment; }
      if (fSummary) { fSummary.textContent = view.summary; fSummary.hidden = !view.summary; }

      if (fUrl) { fUrl.href = item.url || '#'; fUrl.hidden = !item.url; }
      if (fPos) {
        var total = state.filtered.length || 1;
        fPos.textContent = String(idx + 1).padStart(2, '0') + ' / ' + String(total).padStart(2, '0');
      }
      if (fScroll) fScroll.scrollTop = 0;
      fetchReviews(item);
      preloadNeighbors(idx);
    }

    function cardForIdx(idx) {
      return stage.querySelector('[data-card-idx="' + idx + '"]');
    }

    function liftCard(target) {
      currentCard = target || null;
      Array.prototype.forEach.call(stage.querySelectorAll('.bh-mcard'), function (c) {
        c.classList.toggle('is-lifted', c === target);
      });
    }

    function cardInView(card) {
      if (!card) return false;
      var r = card.getBoundingClientRect();
      return r.width > 0 && r.bottom > 0 && r.top < window.innerHeight && r.right > 0 && r.left < window.innerWidth;
    }

    function stopAnim(commit) {
      if (animRaf) {
        cancelAnimationFrame(animRaf);
        animRaf = 0;
      }
      window.clearTimeout(fallbackTimer);
      fallbackTimer = 0;
      if (commit && typeof animFinish === 'function') {
        var fn = animFinish;
        animFinish = null;
        fn();
      } else {
        animFinish = null;
      }
      folio.classList.remove('is-gl-active');
      if (glEngine) glEngine.clearTextures();
    }

    function computeStartTransform(card, W, H) {
      var vw = window.innerWidth;
      var vh = window.innerHeight;
      var hw = W * 0.5;
      if (!card || !cardInView(card)) {
        return { cx: -hw * 0.5, cy: -vh * 0.05, s: 0.65 };
      }
      var poster = card.querySelector('.bh-mcard__poster') || card;
      var k = poster.getBoundingClientRect();
      var s = clamp(Math.min(k.width / hw, k.height / H), 0.08, 1.1);
      // 闭合单屏占右半机身 [+0, +hw]，其中心在局部坐标 (+hw/2, 0)
      // 在 WebGL 中，屏幕中心为 (0,0)，+Y 向上，因此 card 中心转为 WebGL 像素坐标：
      var kcx = (k.left + k.width * 0.5) - vw * 0.5;
      var kcy = vh * 0.5 - (k.top + k.height * 0.5);
      return {
        cx: kcx - (hw * 0.5) * s,
        cy: kcy,
        s: s
      };
    }

    function finishClose() {
      stopAnim(false);
      folio.classList.remove('is-open', 'is-closing', 'is-still', 'is-fallback', 'is-gl-active');
      folio.hidden = true;
      liftCard(null);
      document.documentElement.classList.remove('bh-duo-locked');
    }

    function openFolio(idx, card) {
      if (idx < 0 || idx >= state.filtered.length) return;
      stopAnim(false);
      folio.classList.remove('is-open', 'is-closing', 'is-still', 'is-fallback', 'is-gl-active');
      fillFolio(idx);
      liftCard(card);
      document.documentElement.classList.add('bh-duo-locked');
      folio.hidden = false;

      if (reducedMotion() || motionMode === 'off') {
        folio.classList.add('is-still', 'is-open');
        return;
      }

      var gl = getGL();
      if (!gl) {
        folio.classList.add('is-fallback');
        void folio.offsetWidth;
        folio.classList.add('is-open');
        return;
      }

      var rect = device.getBoundingClientRect();
      var W = rect.width;
      var H = rect.height;
      if (W < 40 || H < 40) {
        folio.classList.add('is-open');
        return;
      }

      var item = state.filtered[idx];
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      var dark = isDarkTheme();
      var panelW = W * 0.5 - PAD_PX;
      var panelH = H - PAD_PX * 2;
      var img = getBestCoverImg(idx, card);

      var leftC = paintLeftCanvas(item, img, panelW, panelH, dpr, kind, dark);
      var rightC = paintRightCanvas(item, img, idx, state.filtered.length, panelW, panelH, dpr, kind, dark, reviewCache[reviewCacheKey(item)]);
      var spreadC = combineSpreadCanvas(leftC, rightC);

      gl.clearTextures();
      var outerTex = gl.uploadTexture(leftC);
      var rightTex = gl.uploadTexture(rightC);
      var spreadTex = gl.uploadTexture(spreadC);

      var startTf = computeStartTransform(card, W, H);
      var hw = W * 0.5;
      // 对齐 iPhone Duo 原视频 ~2.0s 沉稳节奏（1.95s 完整展开 + 落平后光学清焦尾韵）
      var duration = motionMode === 'soft' ? 1200 : 1950;
      var t0 = performance.now();

      folio.classList.add('is-gl-active');
      void folio.offsetWidth;
      folio.classList.add('is-open');

      animFinish = function () {
        folio.classList.remove('is-gl-active');
        gl.clearTextures();
      };

      var tick = function (now) {
        if (state.destroyed) return;
        var u = clamp((now - t0) / duration, 0, 1);

        // 阶段 1 (0..0.22): 闭合机身从海报原位沉稳抬起至视口正中
        // 阶段 2 (0.12..0.78): 封面自 180° → 0° 舒展翻开（1.22s 纯展开过程）
        // 阶段 3 (0.72..1.00): 展平后左屏奶油磨砂由铰链向外优雅清焦（对齐原视频 F07->F10！）
        var liftT = easeOutCubic(clamp(u / 0.22, 0, 1));
        var foldU = clamp((u - 0.12) / 0.66, 0, 1);
        var unfoldT = easeDuoUnfold(foldU);
        var foldAngle = PI * (1 - unfoldT);

        // 外屏模糊（180°→90°）：随抬起迅速柔和晕开
        var outerProg = clamp((PI - foldAngle) / HALF_PI, 0, 1);
        var outerBlur = smoothstep(0.0, 0.9, outerProg);

        // 内屏模糊（90°→0° 并在落平后保持 480ms 优雅清焦尾韵！）
        var innerAngleBlur = smoothstep(0.0, 1.0, clamp(foldAngle / HALF_PI, 0, 1));
        var settleTail = 1 - easeOutCubic(clamp((u - 0.66) / 0.34, 0, 1));
        var innerBlur = Math.max(innerAngleBlur, settleTail * 0.82);

        var midCx = -hw * 0.5;
        var cx = lerp(lerp(startTf.cx, midCx, liftT), 0, unfoldT);
        var cy = lerp(startTf.cy, 0, liftT);
        var sc = lerp(startTf.s, 1.0, easeOutCubic(clamp(u / 0.28, 0, 1)));
        var bezelAlpha = smoothstep(0.0, 0.18, u);

        gl.renderFold({
          vw: window.innerWidth,
          vh: window.innerHeight,
          dpr: dpr,
          W: W,
          H: H,
          cx: cx,
          cy: cy,
          scale: sc,
          foldAngle: foldAngle,
          outerBlur: outerBlur,
          innerBlur: innerBlur,
          bezelAlpha: bezelAlpha,
          dark: dark,
          outerTex: outerTex,
          rightTex: rightTex,
          spreadTex: spreadTex
        });

        if (u < 1) {
          animRaf = requestAnimationFrame(tick);
        } else {
          animRaf = 0;
          var done = animFinish;
          animFinish = null;
          if (done) done();
        }
      };

      tick(t0);
    }

    function closeFolio() {
      if (folio.hidden || folio.classList.contains('is-closing')) return;
      stopAnim(true);
      if (reducedMotion() || folio.classList.contains('is-still')) {
        finishClose();
        return;
      }

      var target = cardForIdx(currentIdx);
      if (target && !cardInView(target)) {
        try { target.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' }); }
        catch (_) { target.scrollIntoView(); }
      }
      liftCard(target);

      var gl = getGL();
      if (!gl || folio.classList.contains('is-fallback')) {
        folio.classList.add('is-closing');
        folio.classList.remove('is-open');
        fallbackTimer = window.setTimeout(finishClose, 320);
        return;
      }

      var rect = device.getBoundingClientRect();
      var W = rect.width;
      var H = rect.height;
      if (W < 40 || H < 40) {
        finishClose();
        return;
      }

      var item = state.filtered[currentIdx];
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      var dark = isDarkTheme();
      var panelW = W * 0.5 - PAD_PX;
      var panelH = H - PAD_PX * 2;
      var img = getBestCoverImg(currentIdx, target);

      var leftC = paintLeftCanvas(item, img, panelW, panelH, dpr, kind, dark);
      var rightC = paintRightCanvas(item, img, currentIdx, state.filtered.length, panelW, panelH, dpr, kind, dark, reviewCache[reviewCacheKey(item)]);
      var spreadC = combineSpreadCanvas(leftC, rightC);

      gl.clearTextures();
      var outerTex = gl.uploadTexture(leftC);
      var rightTex = gl.uploadTexture(rightC);
      var spreadTex = gl.uploadTexture(spreadC);

      var endTf = computeStartTransform(target, W, H);
      var hw = W * 0.5;
      var duration = motionMode === 'soft' ? 820 : 1180;
      var t0 = performance.now();

      folio.classList.add('is-gl-active', 'is-closing');
      folio.classList.remove('is-open');

      animFinish = finishClose;

      var tick = function (now) {
        if (state.destroyed) return;
        var u = clamp((now - t0) / duration, 0, 1);

        var foldU = clamp((u - 0.04) / 0.68, 0, 1);
        var foldT = easeInOutCubic(foldU);
        var foldAngle = PI * foldT;

        var innerBlur = smoothstep(0.0, 0.85, clamp(foldAngle / HALF_PI, 0, 1));
        var outerBlur = smoothstep(0.0, 0.9, clamp((PI - foldAngle) / HALF_PI, 0, 1));

        var landU = clamp((u - 0.54) / 0.46, 0, 1);
        var landT = easeInOutCubic(landU);

        var midCx = -hw * 0.5;
        var cx = lerp(lerp(0, midCx, foldT), endTf.cx, landT);
        var cy = lerp(0, endTf.cy, landT);
        var sc = lerp(1.0, endTf.s, landT);
        var bezelAlpha = 1 - smoothstep(0.78, 1.0, u);

        gl.renderFold({
          vw: window.innerWidth,
          vh: window.innerHeight,
          dpr: dpr,
          W: W,
          H: H,
          cx: cx,
          cy: cy,
          scale: sc,
          foldAngle: foldAngle,
          outerBlur: outerBlur,
          innerBlur: innerBlur,
          bezelAlpha: bezelAlpha,
          dark: dark,
          outerTex: outerTex,
          rightTex: rightTex,
          spreadTex: spreadTex
        });

        if (u < 1) {
          animRaf = requestAnimationFrame(tick);
        } else {
          animRaf = 0;
          var done = animFinish;
          animFinish = null;
          if (done) done();
        }
      };

      tick(t0);
    }

    function stepFolio(delta) {
      if (!state.filtered.length || folio.hidden || folio.classList.contains('is-closing')) return;
      stopAnim(true);
      var total = state.filtered.length;
      var nextIdx = (currentIdx + delta + total) % total;
      if (nextIdx === currentIdx) return;

      var oldIdx = currentIdx;
      var oldItem = state.filtered[oldIdx];
      var newItem = state.filtered[nextIdx];
      var nextCard = cardForIdx(nextIdx);

      var gl = getGL();
      if (reducedMotion() || motionMode === 'off' || folio.classList.contains('is-still') || !gl) {
        fillFolio(nextIdx);
        liftCard(nextCard);
        return;
      }

      var rect = device.getBoundingClientRect();
      var W = rect.width;
      var H = rect.height;
      if (W < 40 || H < 40) {
        fillFolio(nextIdx);
        liftCard(nextCard);
        return;
      }

      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      var dark = isDarkTheme();
      var panelW = W * 0.5 - PAD_PX;
      var panelH = H - PAD_PX * 2;
      var oldImg = getBestCoverImg(oldIdx, currentCard);
      var newImg = getBestCoverImg(nextIdx, nextCard);

      var oldLeftC = paintLeftCanvas(oldItem, oldImg, panelW, panelH, dpr, kind, dark);
      var oldRightC = paintRightCanvas(oldItem, oldImg, oldIdx, total, panelW, panelH, dpr, kind, dark, reviewCache[reviewCacheKey(oldItem)]);
      var newLeftC = paintLeftCanvas(newItem, newImg, panelW, panelH, dpr, kind, dark);
      var newRightC = paintRightCanvas(newItem, newImg, nextIdx, total, panelW, panelH, dpr, kind, dark, reviewCache[reviewCacheKey(newItem)]);

      // 立即更新底层 DOM，等 WebGL2 翻页落定时无缝接棒（0ms 延迟）
      fillFolio(nextIdx);
      liftCard(nextCard);

      gl.clearTextures();
      var dir = delta > 0 ? 1 : -1;
      var baseLeftTex = gl.uploadTexture(dir > 0 ? oldLeftC : newLeftC);
      var baseRightTex = gl.uploadTexture(dir > 0 ? newRightC : oldRightC);
      var turnFrontTex = gl.uploadTexture(dir > 0 ? oldRightC : oldLeftC);
      var turnBackTex = gl.uploadTexture(dir > 0 ? newLeftC : newRightC);

      // 沉稳从容的对称翻页节奏（1.05s 180° 翻转 + 0.30s 落平后奶油磨砂清焦尾韵）
      var duration = motionMode === 'soft' ? 920 : 1350;
      var t0 = performance.now();

      folio.classList.add('is-gl-active');

      animFinish = function () {
        folio.classList.remove('is-gl-active');
        gl.clearTextures();
      };

      var tick = function (now) {
        if (state.destroyed) return;
        var u = clamp((now - t0) / duration, 0, 1);
        var swingU = clamp(u / 0.78, 0, 1);
        var flipAngle = PI * easeDuoFlip(swingU);

        var blurMotion;
        if (flipAngle < HALF_PI) {
          blurMotion = smoothstep(0.0, 0.9, clamp(flipAngle / HALF_PI, 0, 1));
        } else {
          var backAngleBlur = smoothstep(0.0, 1.0, clamp((PI - flipAngle) / HALF_PI, 0, 1));
          var landTail = 1 - easeOutCubic(clamp((u - 0.68) / 0.32, 0, 1));
          blurMotion = Math.max(backAngleBlur, landTail * 0.78);
        }

        gl.renderFlip({
          vw: window.innerWidth,
          vh: window.innerHeight,
          dpr: dpr,
          W: W,
          H: H,
          dir: dir,
          flipAngle: flipAngle,
          blurMotion: blurMotion,
          dark: dark,
          baseLeftTex: baseLeftTex,
          baseRightTex: baseRightTex,
          turnFrontTex: turnFrontTex,
          turnBackTex: turnBackTex
        });

        if (u < 1) {
          animRaf = requestAnimationFrame(tick);
        } else {
          animRaf = 0;
          var done = animFinish;
          animFinish = null;
          if (done) done();
        }
      };

      tick(t0);
    }

    function loadData(forceRefresh) {
      if (abortCtrl) { try { abortCtrl.abort(); } catch (_) {} }
      abortCtrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      if (refreshBtn) refreshBtn.classList.add('is-spinning');
      var url = '/api/v1/media?kind=' + encodeURIComponent(kind) + (forceRefresh ? '&refresh=1' : '');
      fetch(url, { credentials: 'same-origin', signal: abortCtrl ? abortCtrl.signal : undefined })
        .then(function (res) { return res.ok ? res.json() : null; })
        .then(function (body) {
          if (state.destroyed) return;
          var data = body && body.data ? body.data : {};
          state.items = Array.isArray(data.items) ? data.items : [];
          applyFilterAndRender();
          // 空闲预热前 4 张条目的精选热评，点开即秒显
          window.setTimeout(function () {
            if (state.destroyed) return;
            state.filtered.slice(0, 4).forEach(function (it) { fetchReviews(it, true); });
          }, 500);
        })
        .catch(function (err) {
          if (state.destroyed || (err && err.name === 'AbortError')) return;
          if (shelfEl) {
            shelfEl.innerHTML = '<div class="bh-media-empty"><p>暂时无法连接数据源，请稍后重试。</p><button type="button" class="bh-media-empty__btn" data-duo-retry>重新加载</button></div>';
          }
        })
        .finally(function () {
          if (refreshBtn) refreshBtn.classList.remove('is-spinning');
        });
    }

    var onStageClick = function (e) {
      var typeBtn = e.target.closest('[data-duo-types] [data-type]');
      if (typeBtn) {
        state.type = typeBtn.getAttribute('data-type') || 'all';
        Array.prototype.forEach.call(typeWrap.querySelectorAll('[data-type]'), function (b) {
          var on = b === typeBtn;
          b.classList.toggle('is-active', on);
          b.setAttribute('aria-selected', on ? 'true' : 'false');
        });
        applyFilterAndRender();
        return;
      }
      var stBtn = e.target.closest('[data-duo-statuses] [data-status]');
      if (stBtn) {
        state.status = stBtn.getAttribute('data-status') || 'all';
        Array.prototype.forEach.call(statusWrap.querySelectorAll('[data-status]'), function (b) {
          var on = b === stBtn;
          b.classList.toggle('is-active', on);
          b.setAttribute('aria-selected', on ? 'true' : 'false');
        });
        applyFilterAndRender();
        return;
      }
      var grpBtn = e.target.closest('[data-duo-group] [data-group]');
      if (grpBtn) {
        state.group = grpBtn.getAttribute('data-group') || 'cat';
        syncGroupButtons();
        renderShelf();
        return;
      }
      if (e.target.closest('[data-duo-refresh]') || e.target.closest('[data-duo-retry]')) {
        loadData(true);
        return;
      }
      if (e.target.closest('[data-duo-reset]')) {
        state.type = 'all';
        state.status = 'all';
        state.query = '';
        if (searchInput) searchInput.value = '';
        if (typeWrap) Array.prototype.forEach.call(typeWrap.querySelectorAll('[data-type]'), function (b) {
          var on = b.getAttribute('data-type') === 'all';
          b.classList.toggle('is-active', on);
          b.setAttribute('aria-selected', on ? 'true' : 'false');
        });
        if (statusWrap) Array.prototype.forEach.call(statusWrap.querySelectorAll('[data-status]'), function (b) {
          var on = b.getAttribute('data-status') === 'all';
          b.classList.toggle('is-active', on);
          b.setAttribute('aria-selected', on ? 'true' : 'false');
        });
        applyFilterAndRender();
        return;
      }
      var card = e.target.closest('[data-card-idx]');
      if (card) {
        var idx = parseInt(card.getAttribute('data-card-idx'), 10);
        if (!isNaN(idx)) openFolio(idx, card);
      }
    };

    var searchTimer = 0;
    var onSearchInput = function () {
      window.clearTimeout(searchTimer);
      searchTimer = window.setTimeout(function () {
        state.query = searchInput ? searchInput.value : '';
        applyFilterAndRender();
      }, 140);
    };

    var onKeyDown = function (e) {
      if (state.destroyed || folio.hidden) return;
      if (e.key === 'Escape') { e.preventDefault(); closeFolio(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); stepFolio(-1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); stepFolio(1); }
    };

    var touchStartX = 0;
    var touchStartY = 0;
    var onTouchStart = function (e) {
      if (!e.touches || !e.touches.length) return;
      touchStartX = e.touches[0].clientX;
      touchStartY = e.touches[0].clientY;
    };
    var onTouchEnd = function (e) {
      if (!e.changedTouches || !e.changedTouches.length || folio.hidden) return;
      var dx = e.changedTouches[0].clientX - touchStartX;
      var dy = e.changedTouches[0].clientY - touchStartY;
      if (Math.abs(dx) > 54 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        stepFolio(dx < 0 ? 1 : -1);
      }
    };

    stage.addEventListener('click', onStageClick);
    if (searchInput) searchInput.addEventListener('input', onSearchInput);
    closeBtns.forEach(function (b) { b.addEventListener('click', closeFolio); });
    prevBtns.forEach(function (b) { b.addEventListener('click', function () { stepFolio(-1); }); });
    nextBtns.forEach(function (b) { b.addEventListener('click', function () { stepFolio(1); }); });
    device.addEventListener('touchstart', onTouchStart, { passive: true });
    device.addEventListener('touchend', onTouchEnd, { passive: true });
    document.addEventListener('keydown', onKeyDown);

    loadData(false);

    var cleanup = function () {
      if (state.destroyed) return;
      state.destroyed = true;
      stopAnim(false);
      if (glEngine) {
        try { glEngine.destroy(); } catch (_) {}
        glEngine = null;
      }
      window.clearTimeout(searchTimer);
      if (abortCtrl) { try { abortCtrl.abort(); } catch (_) {} }
      stage.removeEventListener('click', onStageClick);
      if (searchInput) searchInput.removeEventListener('input', onSearchInput);
      document.removeEventListener('keydown', onKeyDown);
      document.documentElement.classList.remove('bh-duo-locked');
      if (folio && folio.parentNode) folio.parentNode.removeChild(folio);
      delete stage.__bhDuoCleanup;
    };

    stage.__bhDuoCleanup = cleanup;
    return cleanup;
  }

  function sweepOrphanFolios() {
    Array.prototype.forEach.call(document.querySelectorAll('.bh-duo-folio'), function (el) {
      if (!el.__bhOwnerStage || !el.__bhOwnerStage.isConnected) {
        el.remove();
      }
    });
  }

  function mountAll() {
    sweepOrphanFolios();
    var stages = Array.prototype.slice.call(document.querySelectorAll('[data-bh-duo]'));
    var cleanups = stages.map(mountStage).filter(Boolean);
    return function () {
      cleanups.forEach(function (fn) { try { fn(); } catch (_) {} });
      sweepOrphanFolios();
    };
  }

  window.BHMediaDuo = { mount: mountAll, sweep: sweepOrphanFolios };

  if (!window.__BH_PJAX_DEFER_AUTO__) {
    var autoStart = function () {
      var fn = mountAll();
      if (window.BHPjax && typeof window.BHPjax.track === 'function') {
        window.BHPjax.track(fn);
      }
    };
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', autoStart, { once: true });
    } else {
      autoStart();
    }
  }
})();
