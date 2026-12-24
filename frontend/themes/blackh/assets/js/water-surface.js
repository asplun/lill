/**
 * blackH · 全站内页「白纸上的水」鼠标水波层（v2.5.4）
 *
 * 与首页 HomeWater / FluidRipples wake 完全同源的物理与着色：
 * - 固定视口透明 WebGL2 叠加层（z-index:-1），置于页面纸面之上、内容之下；
 * - 每帧推进 5px 网格阻尼有限差分波场（bohe-wake.ts 逐参数同款），指针滑过沿速度注入波脊，
 *   空白处点击产生与首屏一致的 clickLight 水纹脉冲；
 * - 着色输出预乘 alpha 的明暗叠加（暗部乘法衰减 / 亮脊白化），自动适配纯白纸与任何浅色底；
 * - 滚动/失焦/离页即清场，静止时零 rAF 开销；仅桌面精细指针 + 非减动效启用。
 */
(function () {
  'use strict';

  var mq = window.matchMedia('(min-width: 761px) and (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)');
  if (!mq.matches) return;

  var VERTEX = '#version 300 es\nprecision highp float;\nout vec2 vUv;\nvoid main() {\n  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);\n  vUv = p;\n  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);\n}';

  var FRAGMENT = '#version 300 es\nprecision highp float;\nin vec2 vUv;\nout vec4 fragColor;\nuniform vec2 uResolution, uWakeTexel;\nuniform bool uTapActive;\nuniform vec3 uTap[4];\nuniform sampler2D uNoise;\n' +
    'float wakeHeight(vec2 at) {\n' +
    '  vec2 packedHeight=texture(uNoise,at).rg;\n' +
    '  return (dot(packedHeight,vec2(65280.0,255.0))-32768.0)/16000.0;\n' +
    '}\n' +
    'float clickLight(vec2 uv, vec3 pulse) {\n' +
    '  float age=pulse.z+.020;\n' +
    '  if(age>=1.4) return 0.0;\n' +
    '  vec2 offset=(uv-pulse.xy)*uResolution*(900.0/uResolution.y);\n' +
    '  float r=length(offset);\n' +
    '  if(r>280.0) return 0.0;\n' +
    '  vec2 outward=offset/max(1.0,r);\n' +
    '  float lift=smoothstep(0.003,0.090,age);\n' +
    '  float front=23.0+156.0*age+7.0*smoothstep(.02,.14,age)-40.0*max(0.0,age-.18);\n' +
    '  float spread=15.0+7.0*age;\n' +
    '  float fromFront=r-front;\n' +
    '  float wing=fromFront/(fromFront<0.0 ? spread*.55 : spread);\n' +
    '  float shoulder=(fromFront+16.0)/(spread*.54);\n' +
    '  float angle=dot(outward,vec2(.66,.75));\n' +
    '  float crest=-(.027*angle+.005)*exp(-.5*wing*wing)+.012*angle*exp(-.5*shoulder*shoulder);\n' +
    '  float hollow=(r-23.0)/(20.0+5.0*age);\n' +
    '  float center=-.012*exp(-.5*hollow*hollow)*exp(-.90*age);\n' +
    '  float tail=1.0-smoothstep(.78,1.4,age);\n' +
    '  return lift*tail*(center+crest*exp(-1.9*max(0.0,age-.12)));\n' +
    '}\n' +
    'void main() {\n' +
    '  vec2 uv=vec2(vUv.x,1.0-vUv.y);\n' +
    '  vec2 east=vec2(uWakeTexel.x,0.0), north=vec2(0.0,uWakeTexel.y);\n' +
    '  vec2 slope=vec2(wakeHeight(uv+east)-wakeHeight(uv-east),wakeHeight(uv+north)-wakeHeight(uv-north));\n' +
    '  vec3 normal=normalize(vec3(-2.45*slope,1.0));\n' +
    '  const vec3 light=vec3(-.40,-.44,.804);\n' +
    '  float trace=texture(uNoise,uv).b;\n' +
    '  float relief=clamp((dot(normal,light)-light.z)*.125,-.071,.023);\n' +
    '  float travel=relief-trace*.056;\n' +
    '  travel+=max(0.0,-travel-.021)*.76*smoothstep(.16,.41,trace);\n' +
    '  float shade=travel;\n' +
    '  if(uTapActive) for(int i=0;i<4;i++) shade+=clickLight(uv,uTap[i]);\n' +
    '  float dark=max(0.0,-shade);\n' +
    '  float lit=max(0.0,shade);\n' +
    '  float a=clamp(max(dark*1.04,lit*25.0),0.0,0.90);\n' +
    '  float white=step(dark,lit);\n' +
    '  fragColor=vec4(vec3(white)*a,a);\n' +
    '}';

  var CELL = 5, STEP = 1000 / 60, REST_MS = 2100;
  var occupied = 'a, button, input, label, select, textarea, summary, [role], [contenteditable], h1, h2, h3, p, time, small, img, picture, video, svg';

  function createWake(width, height) {
    var cols = Math.max(8, Math.min(360, Math.ceil(width / CELL)));
    var rows = Math.max(8, Math.min(240, Math.ceil(height / CELL)));
    var size = cols * rows;
    var level = new Float32Array(size);
    var old = new Float32Array(size);
    var tint = new Float32Array(size);
    var nextTint = new Float32Array(size);
    var recentPressure = new Float32Array(size);
    var pixels = new Uint8Array(size * 4);
    var last = 0, carry = 0, expires = 0;

    function clear() {
      level.fill(0); old.fill(0); tint.fill(0); nextTint.fill(0); recentPressure.fill(0);
      carry = last = expires = 0;
    }

    function advance(now) {
      if (!expires) return;
      if (now >= expires) { clear(); return; }
      carry += last ? Math.min(Math.max(0, now - last), STEP * 4) : STEP;
      last = now;
      while (carry >= STEP - 0.001) {
        for (var y = 1; y < rows - 1; y++) {
          var end = (y + 1) * cols - 1;
          for (var i = y * cols + 1; i < end; i++) {
            var h = level[i];
            var laplace = level[i - 1] + level[i + 1] + level[i - cols] + level[i + cols] - 4 * h;
            old[i] = (h + 0.955 * (h - old[i]) + 0.215 * laplace) * 0.995;
            var diffuse = tint[i - 1] + tint[i + 1] + tint[i - cols] + tint[i + cols];
            nextTint[i] = (0.64 * tint[i] + 0.09 * diffuse) * 0.974;
            recentPressure[i] *= 0.86;
          }
        }
        var swap = level; level = old; old = swap;
        swap = tint; tint = nextTint; nextTint = swap;
        carry -= STEP;
      }
    }

    function disturb(now, ax, ay, bx, by, speed) {
      var x0 = ax * cols, y0 = ay * rows, x1 = bx * cols, y1 = by * rows;
      var dx = x1 - x0, dy = y1 - y0, span2 = dx * dx + dy * dy;
      if (span2 < 0.005) return;
      if (!expires) last = now - STEP;
      expires = now + REST_MS;
      var gain = Math.min(1, Math.sqrt(speed / 3600));
      var radius = 4.2 + 0.6 * gain;
      var radius2 = radius * radius;
      var minX = Math.max(1, Math.floor(Math.min(x0, x1) - radius));
      var maxX = Math.min(cols - 2, Math.ceil(Math.max(x0, x1) + radius));
      var minY = Math.max(1, Math.floor(Math.min(y0, y1) - radius));
      var maxY = Math.min(rows - 2, Math.ceil(Math.max(y0, y1) + radius));
      var kick = (0.057 + gain * 0.043) * Math.min(1, Math.sqrt(span2) * 0.65);
      for (var y = minY; y <= maxY; y++) {
        for (var x = minX; x <= maxX; x++) {
          var u = x + 0.5 - x0, v = y + 0.5 - y0;
          var t = span2 ? Math.max(0, Math.min(1, (u * dx + v * dy) / span2)) : 0;
          var d = 1 - ((u - t * dx) * (u - t * dx) + (v - t * dy) * (v - t * dy)) / radius2;
          if (d <= 0) continue;
          var idx = y * cols + x;
          var pressure = kick * d * d;
          var allowance = 0.096 + 0.105 * (1 - gain);
          var impulse = Math.min(pressure, Math.max(0, allowance - recentPressure[idx]));
          recentPressure[idx] += impulse;
          old[idx] -= impulse;
          tint[idx] = Math.min(0.86, tint[idx] + 2.35 * pressure);
        }
      }
    }

    function encode() {
      for (var i = 0, j = 0; i < size; i++, j += 4) {
        var h = 32768 + Math.round(16000 * Math.max(-2, Math.min(2, level[i])));
        pixels[j] = h >> 8;
        pixels[j + 1] = h & 255;
        pixels[j + 2] = Math.round(255 * tint[i]);
      }
      return pixels;
    }

    return { cols: cols, rows: rows, advance: advance, disturb: disturb, encode: encode, clear: clear, get active() { return expires !== 0; } };
  }

  var host = document.createElement('div');
  host.className = 'bohe-page-water';
  host.setAttribute('aria-hidden', 'true');
  host.style.display = 'none';
  var canvas = document.createElement('canvas');
  host.appendChild(canvas);
  document.body.insertBefore(host, document.body.firstChild);

  var gl = null;

  var program = null, texture = null, uResolution = null, uWakeTexel = null, uNoise = null, uTapActive = null, uTap = null;
  var lost = false, frame = 0, dirty = true;
  var width = 1, height = 1;
  var wake = null;
  var taps = new Float32Array(12);
  var births = [-Infinity, -Infinity, -Infinity, -Infinity];
  var tapSlot = 0, tapUntil = -Infinity, tapWasActive = false;

  function compileShader(kind, source) {
    var shader = gl.createShader(kind);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) { gl.deleteShader(shader); return null; }
    return shader;
  }

  function initGL() {
    if (!gl) {
      gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'low-power' });
      if (!gl) return false;
      gl.clearColor(0, 0, 0, 0);
    }
    var vs = compileShader(gl.VERTEX_SHADER, VERTEX);
    var fs = compileShader(gl.FRAGMENT_SHADER, FRAGMENT);
    if (!vs || !fs) { if (vs) gl.deleteShader(vs); if (fs) gl.deleteShader(fs); return false; }
    var prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { gl.deleteProgram(prog); return false; }
    program = prog;
    uResolution = gl.getUniformLocation(program, 'uResolution');
    uWakeTexel = gl.getUniformLocation(program, 'uWakeTexel');
    uNoise = gl.getUniformLocation(program, 'uNoise');
    uTapActive = gl.getUniformLocation(program, 'uTapActive');
    uTap = gl.getUniformLocation(program, 'uTap[0]');
    texture = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    lost = false;
    return true;
  }

  function request(invalidate) {
    if (invalidate) dirty = true;
    if (!active) return;
    if (!frame && !lost && !document.hidden && program) frame = requestAnimationFrame(render);
  }

  function measure() {
    var wCss = Math.max(1, host.clientWidth);
    var hCss = Math.max(1, host.clientHeight);
    if (!wake || wCss !== width || hCss !== height) {
      wake = createWake(wCss, hCss);
      if (texture && !lost) {
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, wake.cols, wake.rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, wake.encode());
      }
    }
    width = wCss;
    height = hCss;
    var scale = Math.min(window.devicePixelRatio || 1, 1);
    var limit = Math.min(1, Math.sqrt(1000000 / (width * height * scale * scale)), 4096 / (Math.max(width, height) * scale));
    var w = Math.max(1, Math.floor(width * scale * limit));
    var h = Math.max(1, Math.floor(height * scale * limit));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    request(true);
  }

  function render(now) {
    frame = 0;
    if (!active || lost || !program) return;
    var active = !!wake && wake.active;
    if (active) wake.advance(now);
    var showTaps = now < tapUntil;
    if (dirty || active || showTaps || tapWasActive) {
      gl.useProgram(program);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      if (active || dirty) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, wake.cols, wake.rows, gl.RGBA, gl.UNSIGNED_BYTE, wake.encode());
      gl.uniform2f(uResolution, width, height);
      gl.uniform2f(uWakeTexel, 1 / wake.cols, 1 / wake.rows);
      gl.uniform1i(uNoise, 0);
      gl.uniform1i(uTapActive, showTaps ? 1 : 0);
      if (showTaps) {
        for (var i = 0; i < 4; i++) taps[i * 3 + 2] = Math.min(2, Math.max(0, (now - births[i]) / 1000));
        gl.uniform3fv(uTap, taps);
      }
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      dirty = false;
      tapWasActive = showTaps;
    }
    if ((wake && wake.active) || now < tapUntil) frame = requestAnimationFrame(render);
  }

  var activated = false;
  var active = false;
  var musicEpoch = 0;
  var musicWaitTimer = 0;
  var musicWaitHandler = null;
  var input = { x: 0, y: 0, at: 0, active: false };
  var clickStart = null;

  function resetWake() {
    if (wake) wake.clear();
    births[0] = births[1] = births[2] = births[3] = -Infinity;
    tapUntil = -Infinity;
    if (wake && texture && !lost) {
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, wake.cols, wake.rows, gl.RGBA, gl.UNSIGNED_BYTE, wake.encode());
    }
    request(true);
  }

  function clearPointer() {
    input.active = false;
    clickStart = null;
  }

  function isBlank(target) {
    return target instanceof Element && !target.closest(occupied);
  }

  function move(event) {
    if (!active || event.pointerType !== 'mouse') return;
    var w = host.clientWidth, h = host.clientHeight;
    if (event.clientX < 0 || event.clientX >= w || event.clientY < 0 || event.clientY >= h) { clearPointer(); return; }
    var samples = event.getCoalescedEvents ? event.getCoalescedEvents() : null;
    var count = samples && samples.length ? samples.length : 1;
    for (var i = 0; i < count; i++) {
      var s = samples && samples.length ? samples[i] : event;
      var x = s.clientX, y = s.clientY, at = s.timeStamp;
      if (clickStart && Math.hypot(x - clickStart.x, y - clickStart.y) > 5) clickStart = null;
      if (input.active) {
        var distance = Math.hypot(x - input.x, y - input.y);
        if (distance) {
          if (wake) wake.disturb(window.performance.now(), input.x / w, input.y / h, x / w, y / h,
            1000 * distance / Math.max(8, Math.min(48, at - input.at)));
          request(false);
        }
      } else input.active = true;
      input.x = x;
      input.y = y;
      input.at = at;
    }
  }

  function onScroll() {
    if (!active) return;
    if (wake && wake.active) resetWake();
    else if (births.some(function (b) { return b > -Infinity; })) resetWake();
    clickStart = null;
  }

  function onPointerOut(event) {
    if (!event.relatedTarget) clearPointer();
  }

  function press(event) {
    clickStart = null;
    if (!active || event.pointerType !== 'mouse' || event.button !== 0 || !isBlank(event.target)) return;
    var sel = window.getSelection && window.getSelection();
    if (sel && !sel.isCollapsed) return;
    clickStart = { x: event.clientX, y: event.clientY };
  }

  function release() { /* clickStart cleared on click/out */ }

  function click(event) {
    var start = clickStart;
    clickStart = null;
    if (!active || !start || !event.detail || !isBlank(event.target)) return;
    var sel = window.getSelection && window.getSelection();
    if (sel && !sel.isCollapsed) return;
    if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 5) return;
    var now = window.performance.now();
    births[tapSlot] = now;
    taps[tapSlot * 3] = event.clientX / host.clientWidth;
    taps[tapSlot * 3 + 1] = event.clientY / host.clientHeight;
    tapSlot = (tapSlot + 1) % 4;
    tapUntil = now + 1400;
    request(true);
  }

  function onVisibility() {
    if (document.hidden) {
      if (frame) { cancelAnimationFrame(frame); frame = 0; }
    } else if (active) request(true);
  }

  function onLost(event) {
    event.preventDefault();
    lost = true;
    if (frame) { cancelAnimationFrame(frame); frame = 0; }
  }

  function onRestored() {
    if (initGL()) measure();
  }

  function ensureListeners() {
    if (activated) return;
    if (!initGL()) return;
    activated = true;
    window.addEventListener('pointermove', move, { passive: true });
    window.addEventListener('pointerout', onPointerOut);
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', clearPointer);
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', function () { clearPointer(); if (active) measure(); }, { passive: true });
    window.addEventListener('blur', clearPointer);
    document.addEventListener('visibilitychange', onVisibility);
    document.addEventListener('pointerdown', press, { capture: true });
    document.addEventListener('click', click);
    canvas.addEventListener('webglcontextlost', onLost);
    canvas.addEventListener('webglcontextrestored', onRestored);
  }

  function setActive(on) {
    if (on) {
      if (active) { measure(); return; }
      ensureListeners();
      if (!activated) return;
      active = true;
      host.style.display = '';
      measure();
      request(true);
    } else {
      if (!active) return;
      active = false;
      clearPointer();
      if (frame) { cancelAnimationFrame(frame); frame = 0; }
      if (wake) wake.clear();
      births[0] = births[1] = births[2] = births[3] = -Infinity;
      tapUntil = -Infinity;
      host.style.display = 'none';
    }
  }

  function idleActivate() {
    if (typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(function () { if (!isHomePage()) setActive(true); }, { timeout: 700 });
    } else {
      setTimeout(function () { if (!isHomePage()) setActive(true); }, 120);
    }
  }

  function isHomePage() {
    if (document.body && document.body.classList.contains('bh-home')) return true;
    if (document.getElementById('root')) return true;
    var app = document.getElementById('lill-app');
    if (app && app.getAttribute('data-page') === 'index') return true;
    return false;
  }

  function cancelMusicWait() {
    musicEpoch++;
    clearTimeout(musicWaitTimer);
    musicWaitTimer = 0;
    if (musicWaitHandler) {
      window.removeEventListener('bh:mp-intro-done', musicWaitHandler);
      musicWaitHandler = null;
    }
  }

  function waitForMusicIntro() {
    cancelMusicWait();
    var epoch = musicEpoch;
    var run = function () {
      if (epoch !== musicEpoch) return;
      cancelMusicWait();
      if (activated) setActive(true);
      else idleActivate();
    };
    musicWaitHandler = run;
    window.addEventListener('bh:mp-intro-done', run, { once: true });
    musicWaitTimer = setTimeout(run, 6000);
  }

  function syncPage() {
    if (isHomePage()) {
      cancelMusicWait();
      setActive(false);
      return;
    }
    if (document.body && document.body.classList.contains('bh-music')) {
      var mpEl = document.querySelector('[data-mp]');
      if (mpEl && !mpEl.classList.contains('is-booting') && !mpEl.classList.contains('is-intro')) {
        cancelMusicWait();
        if (activated) setActive(true);
        else idleActivate();
      } else {
        waitForMusicIntro();
      }
      return;
    }
    cancelMusicWait();
    if (activated) setActive(true);
    else idleActivate();
  }

  window.BHWater = { sync: syncPage, setActive: setActive, isActive: function () { return active; } };
  window.addEventListener('bh:pjax:enter', function () { requestAnimationFrame(syncPage); });
  syncPage();
})();
