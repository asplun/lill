/* blackH · 玻璃光弧开关引擎
   移植自 Zsolt Kacso "Glass Light Toggle" 的实现思路（公开演示 experiments.thisiswhitespace.com/glass-light-toggle）：
   - WebGL2 单一 fragment shader 负责所有光学效果：折射玻璃、磨砂、色散、沿玻璃外缘绕行的灯带、光晕与阴影；
   - 日月像素图标由 CPU 用逐像素弹簧模拟，按角度配对后随滑块进度 p 连续变形，再上传为纹理透过玻璃采样；
   - 滑块位置、灯带相位、像素全部是弹簧/连续状态，可拖动、可中断、可回弹。
   为适配本站顶栏，把原全屏画布改为每个开关独立的透明小画布（无页面背景，只输出开关本体与光晕）。 */
(function () {
  'use strict';

  const TRACK = { w: 432, h: 224, r: 72 };
  const PAD = 13;
  const KNOB_HALF = (TRACK.h - PAD * 2) / 2; // 99
  const KNOB_R = 58;
  const GRID = 17, C0 = 8, PITCH = 5.7, PSIZE = 4.6;
  const MARGIN = 180;
  const BOX = { w: TRACK.w + MARGIN * 2, h: TRACK.h + MARGIN * 2 };
  const CX = BOX.w / 2, CY = BOX.h / 2;
  const INNER = TRACK.w / 2 - PAD - KNOB_HALF;
  const LEFT_X = CX - INNER;
  const RIGHT_X = CX + INNER;

  const P = {
    moonColor: '#6f86ff',
    sunColor: '#ffa82e',
    intensity: 1.89,
    lightWidth: 0.92,
    refraction: 40,
    frost: 0.76,
    swirl: 1.62,
    burst: 0.38,
    glow: 0.64,
    stiffness: 129,
  };
  const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const rnd = (a, b) => a + Math.random() * (b - a);
  const smooth = (a, b, x) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  const easeIO = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const clamp01 = (x) => Math.min(1, Math.max(0, x));

  function buildMoon() {
    const out = [];
    for (let y = 0; y < GRID; y++) {
      for (let x = 0; x < GRID; x++) {
        const dx = x - C0, dy = y - C0;
        const inMain = dx * dx + dy * dy <= 6.6 * 6.6;
        const sx = x - 11.3, sy = y - 5.6;
        const inShadow = sx * sx + sy * sy <= 5.4 * 5.4;
        if (inMain && !inShadow) out.push({ x, y, b: 1, kind: 'lit' });
        else if (inMain && inShadow && (x + y) % 2 === 0) out.push({ x, y, b: 0.2, kind: 'earth' });
      }
    }
    for (const c of out) {
      if ((c.x === 3 && c.y === 9) || (c.x === 6 && c.y === 12) || (c.x === 4 && c.y === 12)) c.b = 0.5;
    }
    const stars = [[15, 1, 1], [14, 1, 0.45], [16, 1, 0.45], [15, 0, 0.45], [15, 2, 0.45], [11, 0, 0.75], [16, 5, 0.6]];
    for (const [x, y, b] of stars) out.push({ x, y, b, kind: 'star' });
    return out;
  }

  function buildSun() {
    const m = new Map();
    const add = (x, y, b, kind, ang = 0) => {
      const k = x + ',' + y;
      if (!m.has(k)) m.set(k, { x, y, b, kind, ang });
    };
    for (let y = 0; y < GRID; y++) {
      for (let x = 0; x < GRID; x++) {
        const dx = x - C0, dy = y - C0;
        if (dx * dx + dy * dy <= 3.7 * 3.7) add(x, y, 1, 'core');
      }
    }
    for (let a = 0; a < 8; a++) {
      const ang = (a * Math.PI) / 4;
      const rs = a % 2 ? [5.9, 7.2] : [5.6, 6.6, 7.6];
      for (const r of rs) {
        add(Math.round(C0 + Math.cos(ang) * r), Math.round(C0 + Math.sin(ang) * r), 1, 'ray', ang);
      }
    }
    return [...m.values()];
  }

  const MOON = buildMoon();
  const SUN = buildSun();
  const angKey = (c) => {
    const a = Math.atan2(c.y - C0, c.x - C0);
    return ((a + Math.PI * 0.75 + Math.PI * 2) % (Math.PI * 2)) + Math.hypot(c.x - C0, c.y - C0) * 1e-3;
  };

  // Pair moon pixels with sun pixels by sweeping angle, so the morph reads as one coherent swirl.
  function makePixels() {
    const A = [...MOON].sort((p, q) => angKey(p) - angKey(q));
    const B = [...SUN].sort((p, q) => angKey(p) - angKey(q));
    const pairs = [];
    const big = A.length >= B.length ? A : B;
    const small = big === A ? B : A;
    let last = -1;
    for (let i = 0; i < big.length; i++) {
      const j = Math.floor((i * small.length) / big.length);
      const first = j !== last;
      last = j;
      const s = { ...small[j], b: first ? small[j].b : 0 };
      pairs.push(big === A ? [big[i], s] : [s, big[i]]);
    }
    return pairs.map(([a, b]) => {
      const lead = 1 - a.x / (GRID - 1);
      return {
        a, b,
        delay: 0.04 + lead * 0.26 + rnd(0, 0.06),
        curl: rnd(-1, 1) * 16 + (a.y - C0) * 0.9,
        lift: rnd(2, 12),
        k: rnd(260, 460),
        drag: rnd(0.004, 0.016),
        phase: rnd(0, Math.PI * 2),
        tw: rnd(1.5, 3.2),
        x: 0, y: 0, vx: 0, vy: 0, inited: false,
      };
    });
  }

  const VS = `#version 300 es
in vec2 a; void main(){ gl_Position = vec4(a,0.,1.); }`;

  const FS = `#version 300 es
precision highp float;
out vec4 o;
uniform vec2 uRes; uniform float uDpr; uniform float uScale;
uniform vec2 uC; uniform vec2 uTH; uniform float uTR;
uniform vec2 uK; uniform vec2 uKH; uniform float uKR;
uniform float uTheme, uTime, uLed, uLift;
uniform vec4 uBox;
uniform sampler2D uPix, uGlow;

uniform vec3 uLight;
uniform float uTheta, uHalfW, uRefract, uFrost, uGlowAmt, uMode, uStripLen;
uniform vec2 uStrip;
#define AMBER uLight
#define PEACH mix(uLight, vec3(1.0), 0.32)
float gPixA = 0.;

void over(inout vec3 c, inout float a, vec3 c2, float a2){
  a2 = clamp(a2, 0., 1.);
  float na = a2 + a * (1. - a2);
  c = na > 1e-5 ? (c2 * a2 + c * a * (1. - a2)) / na : c2;
  a = na;
}

// One glow model for both themes. On dark, light adds. On a bright surface adding does
// nothing, so emit as a saturated tint with the same falloff: same perceived strength.
vec3 glow(vec3 col, float amt){
  vec3 dark = col + uLight * amt;
  vec3 lit  = mix(col, uLight * 1.04 + 0.03, clamp(1. - exp(-amt * 1.3), 0., 0.88));
  return mix(dark, lit, uTheme);
}

float sdRB(vec2 p, vec2 b, float r){ vec2 q = abs(p) - b + r; return length(max(q,0.)) + min(max(q.x,q.y),0.) - r; }
float hash(vec2 p){ p = fract(p*vec2(443.897,441.423)); p += dot(p, p.yx+19.19); return fract((p.x+p.y)*p.x); }

float tex(sampler2D s, vec2 p){
  vec2 uv = (p - uBox.xy) / uBox.zw;
  if (uv.x < 0. || uv.y < 0. || uv.x > 1. || uv.y > 1.) return 0.;
  return texture(s, uv).a;
}

// The light strip hugs the glass from outside and travels around its perimeter.
float ledSd(vec2 p){
  if (uMode > 0.5) {
    float rad = sdRB(p - uC, uTH, uTR) + 6.5;
    float tang = max(length(p - uStrip) - uStripLen, 0.);
    return length(vec2(rad, tang)) - 1.5;
  }
  vec2 q = p - uK;
  float sk = sdRB(q, uKH, uKR);
  float a = atan(q.y, q.x);
  float da = abs(atan(sin(a - uTheta), cos(a - uTheta)));
  float tang = max(da - uHalfW, 0.) * 104.;
  float rad = sk - 6.5;
  return length(vec2(rad, tang)) - 1.5;
}

float ledFloor(vec2 p){
  float ls = max(ledSd(p), 0.);
  return (exp(-ls/14.)*0.85 + exp(-ls/55.)*0.32) * uLed;
}

vec3 floorScene(vec2 p, float frost, vec2 ca){
  float th = uTheme;
  vec3 base = mix(vec3(0.030), vec3(0.900), th);
  base *= 1. + (p.y - uC.y)/uTH.y * mix(0.05, 0.012, th);

  float g = ledFloor(p);
  base = glow(base, g*0.55);

  vec3 a;
  a.r = mix(tex(uPix, p - ca), tex(uGlow, p - ca)*1.35, frost);
  a.g = mix(tex(uPix, p     ), tex(uGlow, p     )*1.35, frost);
  a.b = mix(tex(uPix, p + ca), tex(uGlow, p + ca)*1.35, frost);
  float lum = dot(base, vec3(0.299, 0.587, 0.114));
  float inkT = smoothstep(0.40, 0.56, lum);
  vec3 pc = mix(vec3(1.0, 0.965, 0.925), vec3(0.11, 0.105, 0.10), inkT);
  pc = mix(pc + AMBER*g*0.9, pc + vec3(0.25,0.08,0.0)*g, th);
  gPixA = clamp(a.g, 0., 1.);
  vec3 col = mix(base, pc, clamp(a, 0., 1.));
  col += vec3(1.0, 0.78, 0.55) * tex(uGlow, p) * uGlowAmt * (1. - th);
  return col;
}

void main(){
  vec2 praw = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) / uDpr;
  vec2 rawC = uC * uScale;
  vec2 p = uC + (praw - rawC) / uScale; // design space
  float th = uTheme;
  vec3 col = vec3(0.0);
  float alpha = 0.0;
  float edge = min(min(p.x, uBox.z - p.x), min(p.y, uBox.w - p.y));
  float edgeF = smoothstep(0., 40., edge);

  float st = sdRB(p - uC, uTH, uTR);

  // ---- track
  if (st < 2.) {
    vec3 tc = floorScene(p, 0., vec2(0.));
    float rim = 1. - smoothstep(0., 1.3, abs(st + 0.75));
    float bottom = smoothstep(-uTH.y*0.6, uTH.y, p.y - uC.y);
    tc += rim * mix(mix(0.035, 0.09, bottom), mix(-0.07, 0.07, bottom), th);
    over(col, alpha, tc, 1. - smoothstep(-0.6, 0.6, st));
  }

  // ---- glass knob
  float sk = sdRB(p - uK, uKH, uKR);
  if (sk < 2.) {
    vec2 e = vec2(0.5, 0.);
    vec2 n = vec2(sdRB(p + e.xy - uK, uKH, uKR) - sdRB(p - e.xy - uK, uKH, uKR),
                  sdRB(p + e.yx - uK, uKH, uKR) - sdRB(p - e.yx - uK, uKH, uKR));
    n = n / max(length(n), 1e-4);
    float d = max(-sk, 0.);
    float t = clamp(d / 26., 0., 1.);
    float slope = pow(1. - t, 2.6);

    // refraction: bevel bends rays inward, centre magnifies slightly
    vec2 off = -n * slope * uRefract - (p - uK) * 0.055;
    float frost = 0.06 + uFrost * slope;
    vec3 g = floorScene(p + off, frost, n * slope * 3.2 + (p - uK) * 0.006);

    float vy = clamp((p.y - (uK.y - uKH.y)) / (2. * uKH.y), 0., 1.);
    vec3 dGlass = g * 0.84 + vec3(0.135) * (1. - vy * 0.55);
    vec3 lGlass = mix(g, vec3(0.99), 0.5 * (1. - gPixA * 0.8));
    vec3 kc = mix(dGlass, lGlass, th);

    // LED light entering the glass from below and scattering inside it
    float lq = max(ledSd(p), 0.);
    float sc = (exp(-lq / 24.) * 0.8 + exp(-lq / 64.) * 0.2) * uLed;
    kc = glow(kc, sc * 0.8);
    // light trapped in the bevel (total internal reflection), strongest near the source
    float rg = exp(-d / 2.2) * exp(-lq / 40.) * uLed;
    kc = glow(kc, rg * 1.3);

    // specular
    vec2 Ld = normalize(vec2(-0.35, -1.0));
    float ndl = dot(n, Ld);
    kc += pow(max(ndl, 0.), 2.) * exp(-d / 1.25) * mix(0.42, 0.7, th);
    kc += max(ndl, 0.) * slope * mix(0.07, 0.16, th);
    kc *= 1. - max(-ndl, 0.) * slope * mix(0.28, 0.07, th);
    kc += exp(-d / 0.7) * mix(0.07, 0.12, th);

    over(col, alpha, kc, 1. - smoothstep(-0.7, 0.7, sk));
  }

  // ---- the light source itself
  float lsd = ledSd(p);
  float lm = 1. - smoothstep(-0.6, 0.6, lsd);
  vec3 lc = mix(uLight * 1.05, mix(uLight, vec3(1.0), 0.65), smoothstep(-0.2, -1.4, lsd));
  over(col, alpha, lc * (0.8 + 0.35 * uLed), lm);
  float halo = exp(-max(lsd, 0.) / 4.5) * 0.55 * uLed * (1. - lm);
  over(col, alpha, mix(uLight, vec3(1.0), 0.45), clamp(halo, 0., 0.82) * edgeF);

  col += (hash(gl_FragCoord.xy + fract(uTime) * 91.7) - 0.5) * 0.022;
  o = vec4(clamp(col, 0., 1.), clamp(alpha, 0., 1.));
}`;

  function compileShader(gl, type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(s);
      gl.deleteShader(s);
      throw new Error(log || 'shader compile failed');
    }
    return s;
  }

  function create(sw, opts) {
    if (!sw || sw._glCtrl) return sw ? sw._glCtrl : null;
    const btn = sw.closest('[data-theme-toggle]') || sw;
    const canvas = document.createElement('canvas');
    canvas.className = 'theme-switch__gl';
    canvas.setAttribute('aria-hidden', 'true');
    const gl = canvas.getContext('webgl2', {
      alpha: true,
      antialias: false,
      premultipliedAlpha: false,
      powerPreference: 'low-power',
    });
    if (!gl) return null;

    let prog, U;
    try {
      const vs = compileShader(gl, gl.VERTEX_SHADER, VS);
      const fs = compileShader(gl, gl.FRAGMENT_SHADER, FS);
      prog = gl.createProgram();
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) || 'link failed');
      gl.useProgram(prog);
    } catch (err) {
      if (window.console && console.warn) console.warn('[blackH] glass toggle WebGL init failed:', err.message || err);
      return null;
    }

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const aLoc = gl.getAttribLocation(prog, 'a');
    gl.enableVertexAttribArray(aLoc);
    gl.vertexAttribPointer(aLoc, 2, gl.FLOAT, false, 0, 0);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);

    U = {};
    const names = ['uScale', 'uMode', 'uStrip', 'uStripLen', 'uLight', 'uTheta', 'uHalfW', 'uRefract', 'uFrost', 'uGlowAmt', 'uRes', 'uDpr', 'uC', 'uTH', 'uTR', 'uK', 'uKH', 'uKR', 'uTheme', 'uTime', 'uLed', 'uLift', 'uBox', 'uPix', 'uGlow'];
    for (const n of names) U[n] = gl.getUniformLocation(prog, n);

    function mkTex(unit) {
      const t = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    }
    const texPix = mkTex(0), texGlow = mkTex(1);
    gl.uniform1i(U.uPix, 0);
    gl.uniform1i(U.uGlow, 1);

    const pcan = document.createElement('canvas');
    const pctx = pcan.getContext('2d');
    const gcan = document.createElement('canvas');
    const gctx = gcan.getContext('2d');
    const HAS_FILTER = typeof gctx.filter === 'string' && ((gctx.filter = 'blur(1px)'), gctx.filter === 'blur(1px)');
    gctx.filter = 'none';

    const moonRGB = hex(P.moonColor), sunRGB = hex(P.sunColor);
    const pixels = makePixels();

    let S = 1, dpr = 1, q = 1, lastW = 0, lastDpr = 0;
    let running = false, raf = 0, lastT = performance.now();

    const state = {
      p: 0, v: 0, target: 0,
      dragging: false, dragStartX: 0, dragStartP: 0, moved: 0, lastX: 0, lastT: 0, dragV: 0,
      hover: 0, hoverT: 0, press: 0, pressT: 0, led: 1, kick: 0, dir: 1, sp: 0, spv: 0,
      maxV: 0, suppressClick: false, suppressTimer: 0, preview: null,
    };

    function reducedMotion() {
      return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    }

    function readTrackWidth() {
      const raw = getComputedStyle(sw).getPropertyValue('--ts-w');
      const w = parseFloat(raw);
      if (w > 0) return w;
      const rect = sw.getBoundingClientRect();
      /* 仅接受合理控件宽度；未套样式时 box 可能为 0 或被子画布撑大，绝不能拿它当设计宽度 */
      if (rect.width >= 20 && rect.width <= 96) return rect.width;
      return 52;
    }

    function resize() {
      const tw = readTrackWidth();
      // 渲染分辨率高于物理像素做超采样：细 LED 线、玻璃边高光与像素边缘更干净
      const rd = Math.min(3, Math.max(2, (window.devicePixelRatio || 1) * 1.5));
      if (tw === lastW && rd === lastDpr && canvas.width) return;
      lastW = tw;
      lastDpr = rd;
      S = tw / TRACK.w;
      dpr = rd;
      q = S * dpr;
      const cssW = BOX.w * S;
      const cssH = BOX.h * S;
      canvas.style.width = cssW.toFixed(2) + 'px';
      canvas.style.height = cssH.toFixed(2) + 'px';
      canvas.width = Math.max(1, Math.round(cssW * dpr));
      canvas.height = Math.max(1, Math.round(cssH * dpr));
      pcan.width = Math.max(1, Math.round(BOX.w * q));
      pcan.height = Math.max(1, Math.round(BOX.h * q));
      gcan.width = Math.max(2, Math.round((BOX.w * q) / 2));
      gcan.height = Math.max(2, Math.round((BOX.h * q) / 2));
      gl.viewport(0, 0, canvas.width, canvas.height);
    }

    function pixelTarget(px, p, time) {
      const t = Math.min(1, Math.max(0, (p - px.delay) / 0.62));
      const e = easeIO(t);
      const ox = (px.a.x - C0) * PITCH, oy = (px.a.y - C0) * PITCH;
      const tx = (px.b.x - C0) * PITCH, ty = (px.b.y - C0) * PITCH;
      const dx = tx - ox, dy = ty - oy, len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len, ny = dx / len;
      const arc = Math.sin(Math.PI * e);
      let x = ox + dx * e + nx * px.curl * P.swirl * arc;
      let y = oy + dy * e + ny * px.curl * P.swirl * arc;
      const r = Math.hypot(x, y) || 1;
      x += (x / r) * px.lift * arc * 1.4 * P.burst;
      y += (y / r) * px.lift * arc * 1.4 * P.burst;

      let ba = px.a.b, bb = px.b.b;
      if (px.a.kind === 'star') ba *= 0.45 + 0.55 * Math.pow(Math.sin(time * px.tw + px.phase), 2);
      if (px.b.kind === 'ray') bb *= 0.78 + 0.22 * (0.5 + 0.5 * Math.sin(time * 2.2 - px.b.ang));
      const bright = (ba + (bb - ba) * e) * (1 + 0.3 * arc);
      const size = PSIZE * (1 - 0.45 * arc);
      return { x, y, bright, size };
    }

    function simulate(dt, time) {
      const s = state;
      const pc = clamp01(s.p);
      const over = Math.max(-s.p, s.p - 1, 0);
      if (s.dragging && s.preview && opts && opts.onPreview) {
        const want = pc > 0.5 ? 'light' : 'dark';
        if (want !== s.preview) {
          s.preview = want;
          opts.onPreview(want);
        }
      }

      // knob spring (scrubbed directly while dragging)
      if (!s.dragging) {
        const k = P.stiffness, c = 2 * Math.sqrt(k) * 0.6;
        const steps = 4, h = dt / steps;
        for (let i = 0; i < steps; i++) {
          const a = -k * (s.p - s.target) - c * s.v;
          s.v += a * h;
          s.p += s.v * h;
        }
      }
      s.hover += (s.hoverT - s.hover) * Math.min(1, dt * 10);
      s.press += (s.pressT - s.press) * Math.min(1, dt * 18);
      s.kick *= Math.exp(-dt * 3.5);
      s.led = 1 + s.hover * 0.08 + Math.min(Math.abs(s.v) * 0.05, 0.18) + s.kick * 0.12;

      const speed = Math.abs(s.v);
      const stretch = Math.min(speed * 6.5, 16);
      let khx = KNOB_HALF + stretch - over * 110;
      let khy = Math.min(KNOB_HALF - stretch * 0.45 + over * 30, KNOB_HALF + 5);
      const squeeze = 1 - s.press * 0.035;
      khx *= squeeze;
      khy *= squeeze;
      let kx = LEFT_X + (RIGHT_X - LEFT_X) * pc;
      if (s.p > 1) kx += over * 110;
      else if (s.p < 0) kx -= over * 110;
      const theme = smooth(0.18, 0.82, pc);

      // light orbit (latched direction + lagging critically damped follow)
      {
        const goal = easeIO(pc), k = 70, c = 2 * Math.sqrt(k);
        s.spv += (-k * (s.sp - goal) - c * s.spv) * dt;
        s.sp += s.spv * dt;
      }
      const sp = clamp01(s.sp);
      if (sp < 0.015) s.dir = 1;
      else if (sp > 0.985) s.dir = -1;
      const HALF = Math.PI / 2;
      const theta = s.dir > 0 ? HALF - Math.PI * sp : -HALF - Math.PI * (1 - sp);

      // pixels spring toward their continuous morph path
      const kvx = s.v * (RIGHT_X - LEFT_X);
      let maxPxV = 0;
      for (let i = 0; i < pixels.length; i++) {
        const px = pixels[i];
        const tg = pixelTarget(px, pc, time);
        const rx = tg.x, ry = tg.y;
        if (!px.inited) {
          px.x = rx; px.y = ry; px.vx = 0; px.vy = 0; px.inited = true;
        }
        const kk = px.k, cc = 2 * Math.sqrt(kk) * 0.72;
        px.vx += (-kk * (px.x - rx) - cc * px.vx) * dt;
        px.vy += (-kk * (px.y - ry) - cc * px.vy) * dt;
        px.x += px.vx * dt;
        px.y += px.vy * dt;
        const pv = Math.hypot(px.vx, px.vy);
        if (pv > maxPxV) maxPxV = pv;
        const drag = Math.max(-14, Math.min(14, -kvx * px.drag));
        px.sx = kx + px.x + drag;
        px.sy = CY + px.y;
        px.bright = tg.bright;
        px.size = tg.size;
      }
      s.maxV = maxPxV;
      s._pc = pc;
      s._kx = kx;
      s._khx = khx;
      s._khy = khy;
      s._theme = theme;
      s._theta = theta;
      s._time = time;
    }

    function uploadAndDraw() {
      const s = state;
      const q_ = q;
      pctx.setTransform(1, 0, 0, 1, 0, 0);
      pctx.clearRect(0, 0, pcan.width, pcan.height);
      pctx.setTransform(q_, 0, 0, q_, 0, 0);
      pctx.fillStyle = '#fff';
      pctx.globalCompositeOperation = 'source-over';
      for (let i = 0; i < pixels.length; i++) {
        const px = pixels[i];
        if (px.bright <= 0.002) continue;
        pctx.globalAlpha = Math.min(1, px.bright);
        const sz = px.size;
        pctx.fillRect(px.sx - sz / 2, px.sy - sz / 2, sz, sz);
      }
      pctx.globalAlpha = 1;

      gctx.setTransform(1, 0, 0, 1, 0, 0);
      gctx.clearRect(0, 0, gcan.width, gcan.height);
      if (HAS_FILTER) {
        gctx.filter = 'blur(' + (2 * q_) + 'px)';
        gctx.drawImage(pcan, 0, 0, gcan.width, gcan.height);
        gctx.filter = 'none';
      } else {
        const r = 1.5 * q_;
        for (let i = 0; i < 8; i++) {
          const a = (i * Math.PI) / 4;
          gctx.globalAlpha = 0.16;
          gctx.drawImage(pcan, Math.cos(a) * r, Math.sin(a) * r, gcan.width, gcan.height);
        }
        gctx.globalAlpha = 1;
      }

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texPix);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, pcan);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, texGlow);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, gcan);

      gl.uniform2f(U.uRes, canvas.width, canvas.height);
      gl.uniform1f(U.uDpr, dpr);
      gl.uniform1f(U.uScale, S);
      gl.uniform2f(U.uC, CX, CY);
      gl.uniform2f(U.uTH, TRACK.w / 2, TRACK.h / 2);
      gl.uniform1f(U.uTR, TRACK.r);
      gl.uniform2f(U.uK, s._kx, CY);
      gl.uniform2f(U.uKH, s._khx, s._khy);
      gl.uniform1f(U.uKR, Math.min(KNOB_R, s._khx - 1, s._khy - 1));
      gl.uniform1f(U.uTheme, s._theme);
      gl.uniform1f(U.uTime, s._time);
      gl.uniform1f(U.uLed, s.led * P.intensity);
      gl.uniform3f(
        U.uLight,
        moonRGB[0] + (sunRGB[0] - moonRGB[0]) * s._theme,
        moonRGB[1] + (sunRGB[1] - moonRGB[1]) * s._theme,
        moonRGB[2] + (sunRGB[2] - moonRGB[2]) * s._theme
      );
      gl.uniform1f(U.uTheta, s._theta);
      gl.uniform1f(U.uHalfW, P.lightWidth);
      gl.uniform1f(U.uMode, 0);
      gl.uniform2f(U.uStrip, 0, 0);
      gl.uniform1f(U.uStripLen, P.lightWidth * 130);
      gl.uniform1f(U.uRefract, P.refraction);
      gl.uniform1f(U.uFrost, P.frost);
      gl.uniform1f(U.uGlowAmt, P.glow);
      gl.uniform1f(U.uLift, s.hover * (1 - s.press));
      gl.uniform4f(U.uBox, 0, 0, BOX.w, BOX.h);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    function settled() {
      const s = state;
      const spGoal = easeIO(clamp01(s.p));
      return (
        !s.dragging &&
        Math.abs(s.p - s.target) < 0.0015 &&
        Math.abs(s.v) < 0.012 &&
        Math.abs(s.sp - spGoal) < 0.002 &&
        Math.abs(s.spv) < 0.012 &&
        Math.abs(s.hover - s.hoverT) < 0.002 &&
        Math.abs(s.press - s.pressT) < 0.004 &&
        s.kick < 0.05 &&
        s.maxV < 0.3
      );
    }

    let destroyed = false;
    let resizeObs = null;

    function frame(now) {
      if (destroyed) { running = false; raf = 0; return; }
      const dt = Math.min(1 / 30, Math.max(0, (now - lastT) / 1000));
      lastT = now;
      const time = now / 1000;
      simulate(dt, time);
      uploadAndDraw();
      if (settled()) {
        running = false;
        raf = 0;
        return;
      }
      raf = requestAnimationFrame(frame);
    }

    function start() {
      if (running || destroyed) return;
      running = true;
      lastT = performance.now();
      raf = requestAnimationFrame(frame);
    }

    function snapNow() {
      const s = state;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      running = false;
      s.p = s.target;
      s.v = 0;
      s.sp = easeIO(clamp01(s.p));
      s.spv = 0;
      s.dir = s.p > 0.5 ? -1 : 1;
      s.hover = s.hoverT;
      s.press = 0;
      s.pressT = 0;
      s.kick = 0;
      s.dragging = false;
      s.maxV = 0;
      for (let i = 0; i < pixels.length; i++) pixels[i].inited = false;
      const now = performance.now();
      simulate(0, now / 1000);
      uploadAndDraw();
    }

    function setTheme(theme, snap) {
      const t = theme === 'dark' ? 0 : 1;
      const changed = t !== state.target;
      state.target = t;
      if (snap || reducedMotion()) {
        snapNow();
        return;
      }
      if (!changed && Math.abs(state.p - t) < 0.0005 && Math.abs(state.v) < 0.005) return;
      if (changed) state.kick = 1;
      start();
    }

    // ---------------------------------------------------------------- input
    function travelCss() {
      const rect = sw.getBoundingClientRect();
      return Math.max(1, rect.width * ((RIGHT_X - LEFT_X) / TRACK.w));
    }

    function onEnter(e) {
      if (e.pointerType && e.pointerType !== 'mouse') return;
      state.hoverT = 1;
      start();
    }

    function onLeave() {
      state.hoverT = 0;
      start();
    }

    function onDown(e) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (!sw.contains(e.target)) return;
      state.pressT = 1;
      state.dragging = true;
      state.preview = clamp01(state.p) > 0.5 ? 'light' : 'dark';
      state.dragStartX = e.clientX;
      state.dragStartP = state.p;
      state.moved = 0;
      state.lastT = performance.now();
      state.dragV = 0;
      state.lastX = e.clientX;
      try { sw.setPointerCapture(e.pointerId); } catch (err) {}
      start();
    }

    function onMove(e) {
      if (!state.dragging) return;
      const dx = e.clientX - state.dragStartX;
      state.moved = Math.max(state.moved, Math.abs(dx));
      let p = state.dragStartP + dx / travelCss();
      if (p > 1) p = 1 + (p - 1) * 0.22;
      if (p < 0) p = p * 0.22;
      const t = performance.now();
      const ddt = Math.max(1, t - state.lastT) / 1000;
      state.dragV = state.dragV * 0.6 + ((p - state.p) / ddt) * 0.4;
      state.v = state.dragV;
      state.p = p;
      state.lastT = t;
      start();
    }

    function onUp(e) {
      if (!state.dragging) return;
      state.pressT = 0;
      const moved = state.moved;
      const pNow = state.p;
      state.dragging = false;
      state.preview = null;
      try {
        if (sw.hasPointerCapture && sw.hasPointerCapture(e.pointerId)) sw.releasePointerCapture(e.pointerId);
      } catch (err) {}
      if (moved >= 4) {
        // suppress the trailing click so a drag never also counts as a click
        state.suppressClick = true;
        clearTimeout(state.suppressTimer);
        state.suppressTimer = setTimeout(() => { state.suppressClick = false; }, 80);
        const targetP = pNow + state.dragV * 0.15 > 0.5 ? 1 : 0;
        if (opts && opts.onCommit) opts.onCommit(targetP ? 'light' : 'dark');
        else start();
        state.kick = 0.6;
      } else {
        start();
      }
    }

    function onClickCapture(e) {
      if (!state.suppressClick) return;
      state.suppressClick = false;
      clearTimeout(state.suppressTimer);
      e.preventDefault();
      e.stopImmediatePropagation();
    }

    sw.appendChild(canvas);
    sw.classList.add('is-gl');
    sw.style.touchAction = 'none';
    sw.style.userSelect = 'none';
    sw.style.webkitUserSelect = 'none';
    sw.addEventListener('pointerenter', onEnter);
    sw.addEventListener('pointerleave', onLeave);
    sw.addEventListener('pointerdown', onDown);
    sw.addEventListener('pointermove', onMove);
    sw.addEventListener('pointerup', onUp);
    sw.addEventListener('pointercancel', onUp);
    btn.addEventListener('click', onClickCapture, true);

    function onResize() {
      const prev = lastW;
      const prevDpr = lastDpr;
      resize();
      if (lastW !== prev || lastDpr !== prevDpr) {
        for (let i = 0; i < pixels.length; i++) pixels[i].inited = false;
        snapNow();
      }
    }
    window.addEventListener('resize', onResize);
    if (typeof ResizeObserver !== 'undefined') {
      try {
        resizeObs = new ResizeObserver(function () { onResize(); });
        resizeObs.observe(sw);
      } catch (_) { resizeObs = null; }
    }
    function onKeyDown(e) {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        if (opts && opts.onCommit) opts.onCommit(e.key === 'ArrowRight' ? 'light' : 'dark');
      }
    }
    btn.addEventListener('keydown', onKeyDown);

    resize();
    snapNow();

    function destroy() {
      if (destroyed) return;
      destroyed = true;
      running = false;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      clearTimeout(state.suppressTimer);
      if (resizeObs) { try { resizeObs.disconnect(); } catch (_) {} resizeObs = null; }
      window.removeEventListener('resize', onResize);
      sw.removeEventListener('pointerenter', onEnter);
      sw.removeEventListener('pointerleave', onLeave);
      sw.removeEventListener('pointerdown', onDown);
      sw.removeEventListener('pointermove', onMove);
      sw.removeEventListener('pointerup', onUp);
      sw.removeEventListener('pointercancel', onUp);
      btn.removeEventListener('click', onClickCapture, true);
      btn.removeEventListener('keydown', onKeyDown);
      try {
        const lose = gl.getExtension('WEBGL_lose_context');
        if (lose) lose.loseContext();
      } catch (_) {}
      if (canvas.parentNode) canvas.remove();
      sw.classList.remove('is-gl');
      if (sw._glCtrl === ctrl) sw._glCtrl = null;
    }

    const ctrl = {
      setTheme,
      snapNow,
      isReady: true,
      destroy,
    };
    sw._glCtrl = ctrl;
    return ctrl;
  }

  window.BHGlassToggle = { create };
})();
