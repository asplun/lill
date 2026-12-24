/* ==========================================================================
   blackH · 音乐页 3D 舞台（v4.0.0）

   1. 舞台框架与姿态 = Blo 源码（~/Documents/zhuti/blo/assets/js/music-stage.js）完整放大：
      - 透视相机 PerspectiveCamera(30, aspect, 0.1, 200) @ z = 22
      - 4 槽斜列唱片架 RACK（CUR = 2）：
        slot 0: { fx: .075, fy: .75,  fw: .145, z: -.9, rot: [-.22, -.39, -.08] }
        slot 1: { fx: .255, fy: .65,  fw: .265, z: -.4, rot: [-.29, -.55, -.16] }
        slot 2: { fx: .523, fy: .50,  fw: .365, z:  0,  rot: [-.31, -.45, -.20] }
        slot 3: { fx: .900, fy: .265, fw: .420, z: -.3, rot: [-.34, -.57, -.19] }
      - 播放态 PLAYER / playerPose()：
        桌面 { fx: .5, fy: .87, fw: .56, z: 0, rot: [-.34, -.43, -.30] }（底部居中半截盘）
        窄屏 <=900px: fy = max(.42, .63 - 76/h), fw = min(.66, .4/aspect)
      - 过渡时序 T：intro(950ms easeOutExpo) / enterTurn(320) / enterDelay(360) / enter(950) /
        returnTurn(280) / returnRack(650) / swapUp(245) / swapDown(695) / swapCommit(1220) /
        swapReveal(1400) / swapBack(630) / slide(320) / stagger([0,170,420]) / intro([540,600,650])
      - 播放自转：仅当 hasAudio && playing && swapStarted===null 时按 Blo 速率自转（0.000026 / 0.000012 rad/ms）；无音源严格静置不转
   2. 特效细节优化 = A24 源码（/tmp/a24src/layout.pretty.js）逐项嫁接至每张 Blo 光盘：
      - T_ / Q_ / Y_ / Z_ / J_ / $_ / __：物理材质 CD（clearcoat .8 / frontRough .42 / metalness .48 /
        frontNormal 划痕与光学纹 / 彩虹光背 backMat iridescence 1 + IOR 1.86 / 接缝法线焊接 Lathe 边缘）
      - 三段台阶半透明小孔 Hub（HOLE_R .095 / FROST_OUT .138 / MATRIX_OUT .197 / HUB_R .235 /
        boreGeometry HOLE_R-.0022 内凹暗灰孔壁零 z-fighting / hubDepthMesh 内阴影环 / 中心真镂空透白纸）
      - j_ / v_ 棚拍灯光 + 亮棚 PMREM + #f9f9fa 纸面背景 + transmissionResolutionScale 0.5
      - C_ / O_ / k_ / A_：10fps 抖动双环黑线扫弧（width .012 / jitter .028 / loops 2 / loopGap .045 /
        padding .06 / points 24 / sweep .68 / sweepJitter .4 / lag 15），常驻主动碟（非 hover）
      - V_：悬停倾斜 hoverTilt .21 + 扫拂推力 wipePush .012 / wipeSpin .009 + 按压 pressDepth .55 /
        pressTilt 1.5 + 5-DOF 阻尼推力弹簧（pushDamping 4.5 / pushReturn 3.4）+ 空格 180° 翻转看彩虹背面
      - W_ / S_：滚轮包络参数（noiseFloor .3 / stepThreshold 6 / eventCap 24 / envelopeTau 550）
   ========================================================================== */

import * as THREE from './vendor/three.module.min.js';

/* A24 sm / g_ 盘体与小孔比例 */
const SM = {
  holeSize: 0.095,
  hubSize: 0.235,
  texPrint: 0.35,
  texScratches: 0.36,
  texGrain: 0.59,
  texGloss: 1,
  frontRough: 0.42,
  backRough: 0.23,
  exposure: 0.88,
  environmentIntensity: 1,
};

const R = 1;
const SEGMENTS = 256;
const THICK = 0.014;
const FACE_Z = THICK / 2 + 0.0008;
const BACK_Z = -THICK / 2 - 0.0008;
const EDGE_BLEED = 0.026;
const EDGE_BEVEL = 1;
const FACE_R = R - EDGE_BLEED;
const HOLE_R = SM.holeSize;
const HUB_R = SM.hubSize;
const HUB_MATRIX_WIDTH = 0.42;
const HUB_FROSTED_EDGE = 0.54;
const FROST_OUT = HOLE_R + (HUB_R - HOLE_R) * 0.31;
const MATRIX_OUT = FROST_OUT + (HUB_R - HOLE_R) * HUB_MATRIX_WIDTH;

const PAPER_HEX = 0xf9f9fa;

/* Blo music-stage.js 4 槽斜列架态（按 A24 Q.gap=2.3 / d*0.35 间距比例拉开，相邻光盘留白 ~14-20% 盘径、绝不挤碰） */
export const RACK = [
  { fx: 0.055, fy: 0.76, fw: 0.115, z: -0.9, rot: [-0.22, -0.39, -0.08] },
  { fx: 0.235, fy: 0.65, fw: 0.215, z: -0.4, rot: [-0.29, -0.55, -0.16] },
  { fx: 0.515, fy: 0.50, fw: 0.315, z: 0, rot: [-0.31, -0.45, -0.20] },
  { fx: 0.915, fy: 0.26, fw: 0.340, z: -0.3, rot: [-0.34, -0.57, -0.19] },
];
export const PLAYER = { fx: 0.5, fy: 0.87, fw: 0.56, z: 0, rot: [-0.34, -0.43, -0.30] };
export const CURRENT_SLOT = 2;

/* Blo music-stage.js T 时序常量 */
export const TIMINGS = {
  enter: 950,
  enterTurn: 320,
  enterDelay: 360,
  returnTurn: 280,
  returnRack: 650,
  stagger: [0, 170, 420],
  intro: [540, 600, 650],
  swapUp: 245,
  swapDown: 695,
  swapCommit: 1220,
  swapReveal: 1400,
  swapBack: 630,
  slide: 320,
};

/* A24 C_ 黑线扫弧参数（10fps 真实蠕动，常驻主碟） */
export const SWEEP = {
  color: 0x000000,
  fps: 10,
  points: 24,
  jitter: 0.028,
  loops: 2,
  loopGap: 0.045,
  padding: 0.06,
  width: 0.012,
  sweep: 0.68,
  sweepJitter: 0.4,
  in: [0.3, 0.5, 0.72],
  out: [0.72, 0.5, 0.3],
  lag: 15,
};

/* A24 V_ 触感物理参数 */
const TACTILE = {
  hoverTilt: 0.21,
  wipePush: 0.012,
  wipePushMax: 0.5,
  wipeSpin: 0.009,
  wipeSpinMax: 0.4,
  wipeMinSpeed: 9,
  pushDamping: 4.5,
  pushReturn: 3.4,
  pressDepth: 0.55,
  pressTilt: 1.5,
};

/* A24 S_ 滚轮包络参数 */
export const WHEEL = {
  noiseFloor: 0.3,
  stepThreshold: 6,
  eventCap: 24,
  envelopeTau: 550,
  riseFactor: 1.2,
  tickGap: 34,
  tickRatio: 1,
  pauseGap: 130,
  idleReset: 150,
  minStepTick: 90,
  minStepFlick: 190,
  sustainDelay: 480,
  sustainRatio: 0.8,
};

const coverCache = new Map();
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;

function valueNoise(x, y) {
  const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return v - Math.floor(v);
}

/* ---------- A24 程序化粗糙度 / 法线 / 台阶贴图 ---------- */
function frontRoughTexture(size = 256) {
  const data = new Uint8ClampedArray(size * size * 4);
  const center = size / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = SM.frontRough;
      r += (valueNoise(x * 2.3, y * 2.3) - 0.5) * 0.35 * SM.texGrain;
      r += (valueNoise(x * 0.5, y * 0.5) - 0.5) * 0.3 * SM.texPrint;
      const dx = x - center;
      const dy = y - center;
      const radius = Math.sqrt(dx * dx + dy * dy) / (size * 0.5);
      r -= (Math.sin(radius * 14) * 0.5 + 0.5) * 0.5 * SM.texGloss;
      r = clamp(r, 0.02, 1);
      const i = (y * size + x) * 4;
      const v = r * 255;
      data[i] = data[i + 1] = data[i + 2] = v;
      data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.needsUpdate = true;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function backRoughTexture(size = 256) {
  const data = new Uint8ClampedArray(size * size * 4);
  const center = size / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x - center;
      const dy = y - center;
      const r = Math.sqrt(dx * dx + dy * dy) / (size * 0.5);
      const ang = Math.atan2(dy, dx);
      let v = SM.backRough + Math.sin(r * 90) * 0.045 + Math.cos(ang * 6) * 0.025;
      v = clamp(v, 0.06, 0.7);
      const i = (y * size + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = v * 255;
      data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.needsUpdate = true;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function writeNormals(heightMap, data, size) {
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const left = heightMap[y * size + Math.max(0, x - 1)];
      const right = heightMap[y * size + Math.min(size - 1, x + 1)];
      const up = heightMap[Math.max(0, y - 1) * size + x];
      const down = heightMap[Math.min(size - 1, y + 1) * size + x];
      let nx = left - right;
      let ny = up - down;
      let nz = 1;
      const inv = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
      nx *= inv;
      ny *= inv;
      nz *= inv;
      const i = (y * size + x) * 4;
      data[i] = (nx * 0.5 + 0.5) * 255;
      data[i + 1] = (ny * 0.5 + 0.5) * 255;
      data[i + 2] = (nz * 0.5 + 0.5) * 255;
      data[i + 3] = 255;
    }
  }
}

function frontNormalTexture(size = 256) {
  const data = new Uint8ClampedArray(size * size * 4);
  const heightMap = new Float32Array(size * size);
  const center = size / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x - center;
      const dy = y - center;
      const radius = Math.sqrt(dx * dx + dy * dy) + 0.0001;
      const optical = Math.sin(radius * 0.6) * 0.02;
      const ink = (valueNoise(x * 0.4, y * 0.4) - 0.5) * 0.5 * SM.texPrint;
      heightMap[y * size + x] = optical + ink;
    }
  }
  const scratches = Math.floor(30 * SM.texScratches);
  for (let s = 0; s < scratches; s++) {
    const angle = Math.random() * Math.PI * 2;
    const length = 30 + Math.random() * 220;
    const startX = Math.random() * size;
    const startY = Math.random() * size;
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    const depth = (Math.random() * 0.7 + 0.2) * SM.texScratches;
    for (let step = 0; step < length; step++) {
      const px = Math.round(startX + dx * step);
      const py = Math.round(startY + dy * step);
      if (px < 1 || py < 1 || px >= size - 1 || py >= size - 1) continue;
      heightMap[py * size + px] -= depth;
    }
  }
  const dust = Math.floor(500 * SM.texScratches);
  for (let d = 0; d < dust; d++) {
    const px = Math.floor(Math.random() * size);
    const py = Math.floor(Math.random() * size);
    heightMap[py * size + px] += (Math.random() - 0.5) * SM.texScratches * 1.2;
  }
  writeNormals(heightMap, data, size);
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.needsUpdate = true;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function backNormalTexture(size = 256) {
  const data = new Uint8ClampedArray(size * size * 4);
  const heightMap = new Float32Array(size * size);
  const center = size / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x - center;
      const dy = y - center;
      const radius = Math.sqrt(dx * dx + dy * dy);
      heightMap[y * size + x] = Math.sin(radius * 1.6) * 0.14;
    }
  }
  writeNormals(heightMap, data, size);
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.needsUpdate = true;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/* A24 Y_()：LatheGeometry 接缝法线焊接 */
function weldLathe(pts, segments) {
  const g = new THREE.LatheGeometry(pts, segments);
  g.computeVertexNormals();
  const norm = g.getAttribute('normal');
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  for (let i = 0; i < pts.length; i++) {
    const seam = segments * pts.length + i;
    a.fromBufferAttribute(norm, i).add(b.fromBufferAttribute(norm, seam)).normalize();
    norm.setXYZ(i, a.x, a.y, a.z);
    norm.setXYZ(seam, a.x, a.y, a.z);
  }
  norm.needsUpdate = true;
  return g;
}

/* A24 Z_()：三波台阶 lathe 环 */
function latheRing(inner, outer, thickness, roundness, segments) {
  const o = thickness / 2;
  const s = Math.max(0.002, inner);
  const c = Math.max(1e-4, outer - s);
  const sample = (idx) => {
    const t = idx / 5;
    return [s + c * t, o * (1 - roundness) + o * roundness * (0.6 + 0.4 * Math.cos(t * Math.PI * 3))];
  };
  const pts = [new THREE.Vector2(s, -o), new THREE.Vector2(s, o)];
  for (let i = 0; i <= 5; i++) {
    const [nx, ny] = sample(i);
    pts.push(new THREE.Vector2(nx, ny));
  }
  pts.push(new THREE.Vector2(outer, o * 0.92));
  pts.push(new THREE.Vector2(outer, -o * 0.92));
  for (let i = 5; i >= 0; i--) {
    const [nx, ny] = sample(i);
    pts.push(new THREE.Vector2(nx, -ny));
  }
  return weldLathe(pts, segments);
}

/* A24 q_() / J_() */
function planarUV(geo) {
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    uv.setXY(i, (pos.getX(i) / R) * 0.5 + 0.5, (pos.getY(i) / R) * 0.5 + 0.5);
  }
  uv.needsUpdate = true;
  return geo;
}

/* A24 matrix 银灰光轨纹理 */
function matrixLatheTexture(w = 512, h = 128) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#9fa8b4');
  grad.addColorStop(0.14, '#cfd6df');
  grad.addColorStop(0.42, '#e3e8ef');
  grad.addColorStop(0.76, '#c4ccd6');
  grad.addColorStop(1, '#929ba8');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  [0.14, 0.27, 0.4, 0.54, 0.68, 0.84].forEach((row, idx) => {
    const y = Math.round(row * h);
    ctx.fillStyle = 'rgba(42, 48, 58, ' + (0.38 - idx * 0.03).toFixed(3) + ')';
    ctx.fillRect(0, y, w, 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.58)';
    ctx.fillRect(0, y + 2, w, 1);
  });

  ctx.fillStyle = 'rgba(44, 52, 64, 0.3)';
  for (let x = 0; x < w; x += 5) {
    if ((x * 7) % 19 < 7) ctx.fillRect(x, h * 0.42, 2, h * 0.14);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

/* 盘心内孔台阶与倒角内阴影环贴图（仅覆盖 HOLE_R..HUB_R，中心小孔真镂空） */
function hubDepthOverlayTexture(size = 512) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const cx = size / 2;
  const f = (r) => (r / HUB_R) * (size / 2);

  ctx.strokeStyle = 'rgba(28, 34, 42, 0.36)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cx, f(HUB_R - 0.002), 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.68)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cx, f(MATRIX_OUT + 0.003), 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(34, 40, 50, 0.44)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(cx, cx, f(MATRIX_OUT), 0, Math.PI * 2);
  ctx.stroke();

  const innerShadow = ctx.createRadialGradient(
    cx - size * 0.012,
    cx - size * 0.012,
    f(HOLE_R * 0.96),
    cx,
    cx,
    f(FROST_OUT + 0.014)
  );
  innerShadow.addColorStop(0, 'rgba(28, 34, 44, 0.68)');
  innerShadow.addColorStop(0.28, 'rgba(54, 62, 74, 0.36)');
  innerShadow.addColorStop(0.62, 'rgba(130, 140, 152, 0.14)');
  innerShadow.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = innerShadow;
  ctx.beginPath();
  ctx.arc(cx, cx, f(FROST_OUT + 0.014), 0, Math.PI * 2);
  ctx.arc(cx, cx, f(HOLE_R), 0, Math.PI * 2, true);
  ctx.fill();

  ctx.strokeStyle = 'rgba(24, 30, 38, 0.62)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(cx, cx, f(HOLE_R + 0.002), 0, Math.PI * 2);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/* ---------- A24 O_ / k_ / A_：10fps 抖动双环黑线扫弧 ---------- */
function sweepRibbon(samples) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array((samples + 1) * 2 * 3), 3));
  const index = [];
  for (let i = 0; i < samples; i++) {
    const a = i * 2;
    index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  geo.setIndex(index);
  return geo;
}

function shapeSweep(mesh, cfg) {
  const attr = mesh.geometry.attributes.position;
  const n = attr.count / 2 - 1;
  const half = cfg.width * 0.5;
  const density = Math.max(1e-4, Math.abs(cfg.sweep) / (Math.PI * 2));
  const jit = Array.from({ length: cfg.points + 1 }, () => 1 + (Math.random() - 0.5) * 2 * cfg.jitter);
  for (let i = 0; i <= n; i++) {
    const s = i / n;
    const angle = cfg.start + s * cfg.sweep;
    const l = s * cfg.points * density;
    const a = Math.min(cfg.points, Math.floor(l));
    const b = Math.min(cfg.points, a + 1);
    const f = l - a;
    const p = f * f * (3 - 2 * f);
    const m = (jit[a] ?? 1) * (1 - p) + (jit[b] ?? 1) * p;
    const h = Math.min(1, Math.min(s, 1 - s) * 14 + 0.15);
    const r0 = cfg.radius * m - half * h;
    const r1 = cfg.radius * m + half * h;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    attr.setXYZ(i * 2, cos * r0, sin * r0, 0);
    attr.setXYZ(i * 2 + 1, cos * r1, sin * r1, 0);
  }
  attr.needsUpdate = true;
  mesh.geometry.computeBoundingSphere();
}

function createSweep() {
  const group = new THREE.Group();
  group.name = 'a24-sweep-lines';
  const material = new THREE.MeshBasicMaterial({
    color: SWEEP.color,
    side: THREE.DoubleSide,
    depthWrite: false,
    toneMapped: false,
  });
  const meshes = [];
  for (let i = 0; i < SWEEP.loops; i++) {
    const mesh = new THREE.Mesh(sweepRibbon(SWEEP.points * 3), material);
    mesh.renderOrder = 900;
    mesh.frustumCulled = false;
    mesh.position.z = FACE_Z + 0.015;
    meshes.push(mesh);
    group.add(mesh);
  }
  group.visible = false;

  let phase = 'hidden';
  let step = 0;
  let last = 0;
  let target = null;
  let fraction = 0;
  let drawCount = 0;
  const gap = 1000 / SWEEP.fps;
  const wp = new THREE.Vector3();
  const wq = new THREE.Quaternion();
  const ws = new THREE.Vector3();

  function draw(amount) {
    for (let i = 0; i < meshes.length; i++) {
      const frac = clamp(SWEEP.sweep * (1 + (Math.random() - 0.5) * SWEEP.sweepJitter), 0.12, 1) * amount;
      shapeSweep(meshes[i], {
        start: Math.random() * Math.PI * 2,
        sweep: Math.PI * 2 * frac,
        radius: R * (1 + SWEEP.padding + i * SWEEP.loopGap),
        width: R * SWEEP.width,
        jitter: SWEEP.jitter,
        points: SWEEP.points,
      });
    }
    group.visible = amount > 0.01;
    fraction = amount;
    drawCount += 1;
  }

  function follow(to, instant, dt) {
    if (!to) return;
    to.getWorldPosition(wp);
    to.getWorldQuaternion(wq);
    to.getWorldScale(ws);
    if (instant) {
      group.position.copy(wp);
      group.quaternion.copy(wq);
      group.scale.copy(ws);
      return;
    }
    const a = 1 - Math.exp(-SWEEP.lag * dt);
    group.position.lerp(wp, a);
    group.quaternion.slerp(wq, a);
    group.scale.lerp(ws, a);
  }

  return {
    group,
    get showing() { return phase !== 'hidden'; },
    get phase() { return phase; },
    get sweep() { return fraction; },
    get draws() { return drawCount; },
    update(to, now, dt, instant, still) {
      if (!to) {
        if (phase === 'hidden') return false;
        if (phase !== 'out') {
          phase = 'out';
          step = 0;
          last = now;
        }
        follow(target, instant, dt);
        if (now - last < gap) return false;
        last = now;
        const out = SWEEP.out[step];
        if (out === undefined || !target) {
          phase = 'hidden';
          target = null;
          group.visible = false;
          return false;
        }
        draw(out);
        step += 1;
        return true;
      }
      if (phase === 'hidden' || phase === 'out' || target !== to) {
        phase = 'in';
        target = to;
        last = now;
        step = 1;
        group.visible = true;
        follow(to, true, dt);
        draw(SWEEP.in[0]);
        return true;
      }
      follow(target, instant, dt);
      if (still) return false;
      if (now - last < gap) return false;
      last = now;
      const next = phase === 'in' ? SWEEP.in[step] : undefined;
      if (next === undefined) {
        phase = 'on';
        draw(1);
      } else {
        draw(next);
        step += 1;
      }
      return true;
    },
    dispose() {
      meshes.forEach((m) => m.geometry.dispose());
      material.dispose();
      group.removeFromParent();
    },
  };
}

/* ---------- 盘面印刷颗粒 + 预烘焙同心纹叠加层 + 上下弧标题绘制（高性能版） ---------- */
const FACE_TEX_SIZE = 768;

let grooveOverlayCanvas = null;
function getGrooveOverlayCanvas() {
  if (grooveOverlayCanvas) return grooveOverlayCanvas;
  const S = FACE_TEX_SIZE;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d');

  const gTile = document.createElement('canvas');
  gTile.width = gTile.height = 96;
  const gCtx = gTile.getContext('2d');
  const img = gCtx.createImageData(96, 96);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = 26 + ((i * 7919) % 34);
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  gCtx.putImageData(img, 0, 0);
  const pattern = ctx.createPattern(gTile, 'repeat');
  if (pattern) {
    ctx.globalAlpha = 0.048;
    ctx.fillStyle = pattern;
    ctx.fillRect(0, 0, S, S);
    ctx.globalAlpha = 1;
  }

  const center = S / 2;
  ctx.lineWidth = 1;
  for (let r = S * 0.13; r < S * 0.49; r += 3.5) {
    const a = (Math.sin(r * 0.038) * 0.5 + 0.5) * 0.042;
    ctx.strokeStyle = 'rgba(12,15,18,' + a.toFixed(3) + ')';
    ctx.beginPath();
    ctx.arc(center, center, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  grooveOverlayCanvas = c;
  return c;
}

const lumaCanvas = document.createElement('canvas');
lumaCanvas.width = lumaCanvas.height = 24;
const lumaCtx = lumaCanvas.getContext('2d', { willReadFrequently: true });
const lumaCache = new Map();

function bandLumasFromData(data) {
  const avgRow = (y0, y1) => {
    let sum = 0;
    let n = 0;
    for (let y = y0; y < y1; y++) {
      for (let x = 7; x < 17; x++) {
        const i = (y * 24 + x) * 4;
        sum += (data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114) / 255;
        n += 1;
      }
    }
    return n ? (sum / n) * 0.86 : 0.4;
  };
  return { top: avgRow(2, 6), bot: avgRow(19, 23) };
}

function rememberLumas(cacheKey, value) {
  if (!cacheKey) return value;
  if (lumaCache.size > 96) lumaCache.clear();
  lumaCache.set(cacheKey, value);
  return value;
}

function sampleImageBandLumas(img, cacheKey) {
  if (img && cacheKey && lumaCache.has(cacheKey)) return lumaCache.get(cacheKey);
  if (!img || !lumaCtx) return { top: 0.72, bot: 0.72 };
  try {
    lumaCtx.clearRect(0, 0, 24, 24);
    const scale = Math.max(24 / img.width, 24 / img.height);
    const w = img.width * scale;
    const h = img.height * scale;
    lumaCtx.drawImage(img, (24 - w) / 2, (24 - h) / 2, w, h);
    return rememberLumas(cacheKey, bandLumasFromData(lumaCtx.getImageData(0, 0, 24, 24).data));
  } catch (err) {
    return { top: 0.4, bot: 0.4 };
  }
}

/* 异步亮度采样：把大图缩放/读取移出主线程，避免封面到达时同步 drawImage/getImageData 长任务 */
function sampleImageBandLumasAsync(img, cacheKey) {
  if (img && cacheKey && lumaCache.has(cacheKey)) return Promise.resolve(lumaCache.get(cacheKey));
  if (!img) return Promise.resolve({ top: 0.72, bot: 0.72 });
  if (typeof createImageBitmap !== 'function') return Promise.resolve(sampleImageBandLumas(img, cacheKey));
  let task;
  try {
    const sw = img.naturalWidth || img.width || 1;
    const sh = img.naturalHeight || img.height || 1;
    const side = Math.max(1, Math.min(sw, sh));
    task = createImageBitmap(img, (sw - side) / 2, (sh - side) / 2, side, side, {
      resizeWidth: 24,
      resizeHeight: 24,
      resizeQuality: 'low',
    });
  } catch (_) {
    return Promise.resolve(sampleImageBandLumas(img, cacheKey));
  }
  return task
    .then((bitmap) => {
      let value = { top: 0.72, bot: 0.72 };
      try {
        lumaCtx.clearRect(0, 0, 24, 24);
        lumaCtx.drawImage(bitmap, 0, 0, 24, 24);
        value = bandLumasFromData(lumaCtx.getImageData(0, 0, 24, 24).data);
      } catch (_) {
        value = { top: 0.4, bot: 0.4 };
      } finally {
        if (bitmap && typeof bitmap.close === 'function') bitmap.close();
      }
      return rememberLumas(cacheKey, value);
    })
    .catch(() => sampleImageBandLumas(img, cacheKey));
}

const textWidthCache = new Map();
if (typeof document !== 'undefined' && document.fonts && document.fonts.ready) {
  document.fonts.ready.then(() => textWidthCache.clear());
}

function measureCachedCharWidth(ctx, font, ch) {
  const key = font + '\u0001' + ch;
  let w = textWidthCache.get(key);
  if (w === undefined) {
    w = ctx.measureText(ch).width;
    if (textWidthCache.size > 4096) textWidthCache.clear();
    textWidthCache.set(key, w);
  }
  return w;
}

function drawTopArcText(ctx, text, radius, fontSize, cx, cy, tracking, lightBg) {
  const chars = Array.from(String(text || '').trim()).slice(0, 22);
  if (!chars.length) return;
  ctx.save();
  const baseFont = '400 ' + fontSize + 'px "DingTalk JinBuTi", "PingFang SC", -apple-system, sans-serif';
  ctx.font = baseFont;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const widths = chars.map((ch) => measureCachedCharWidth(ctx, baseFont, ch) + tracking);
  const total = widths.reduce((a, b) => a + b, 0) - tracking;
  const maxArc = radius * 1.48;
  const scale = total > maxArc ? maxArc / total : 1;
  const actualFont = Math.max(26, Math.round(fontSize * scale));
  const font = '400 ' + actualFont + 'px "DingTalk JinBuTi", "PingFang SC", -apple-system, sans-serif';
  ctx.font = font;
  const w2 = chars.map((ch) => measureCachedCharWidth(ctx, font, ch) + tracking * scale);
  const t2 = w2.reduce((a, b) => a + b, 0) - tracking * scale;

  ctx.fillStyle = lightBg ? 'rgba(18, 20, 24, 0.96)' : 'rgba(252, 252, 250, 0.98)';
  ctx.strokeStyle = lightBg ? 'rgba(255, 255, 255, 0.55)' : 'rgba(8, 10, 14, 0.52)';
  ctx.lineWidth = Math.max(2.5, actualFont * 0.085);
  ctx.lineJoin = 'round';

  let cursor = -t2 / 2;
  for (let i = 0; i < chars.length; i++) {
    const cw = w2[i] - (i === chars.length - 1 ? 0 : tracking * scale);
    const mid = cursor + cw / 2;
    const ang = mid / radius;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(ang);
    ctx.strokeText(chars[i], 0, -radius);
    ctx.fillText(chars[i], 0, -radius);
    ctx.restore();
    cursor += w2[i];
  }
  ctx.restore();
}

function drawBottomArcText(ctx, text, radius, fontSize, cx, cy, tracking, lightBg) {
  const chars = Array.from(String(text || '').trim()).slice(0, 44);
  if (!chars.length) return;
  ctx.save();
  const baseFont = '400 ' + fontSize + 'px "DingTalk JinBuTi", "PingFang SC", -apple-system, sans-serif';
  ctx.font = baseFont;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const widths = chars.map((ch) => measureCachedCharWidth(ctx, baseFont, ch) + tracking);
  const total = widths.reduce((a, b) => a + b, 0) - tracking;
  const maxArc = radius * 1.38;
  const scale = total > maxArc ? maxArc / total : 1;
  const actualFont = Math.max(15, Math.round(fontSize * scale));
  const font = '400 ' + actualFont + 'px "DingTalk JinBuTi", "PingFang SC", -apple-system, sans-serif';
  ctx.font = font;
  const w2 = chars.map((ch) => measureCachedCharWidth(ctx, font, ch) + tracking * scale);
  const t2 = w2.reduce((a, b) => a + b, 0) - tracking * scale;

  ctx.fillStyle = lightBg ? 'rgba(18, 20, 24, 0.94)' : 'rgba(252, 252, 250, 0.96)';
  ctx.strokeStyle = lightBg ? 'rgba(255, 255, 255, 0.58)' : 'rgba(8, 10, 14, 0.55)';
  ctx.lineWidth = Math.max(2, actualFont * 0.11);
  ctx.lineJoin = 'round';

  let cursor = -t2 / 2;
  for (let i = 0; i < chars.length; i++) {
    const cw = w2[i] - (i === chars.length - 1 ? 0 : tracking * scale);
    const mid = cursor + cw / 2;
    const ang = -mid / radius;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(ang);
    ctx.strokeText(chars[i], 0, radius);
    ctx.fillText(chars[i], 0, radius);
    ctx.restore();
    cursor += w2[i];
  }
  ctx.restore();
}

const OUTLINE_N = 32;
const OUTLINE_COS = new Float32Array(OUTLINE_N);
const OUTLINE_SIN = new Float32Array(OUTLINE_N);
for (let k = 0; k < OUTLINE_N; k++) {
  const a = (k / OUTLINE_N) * Math.PI * 2;
  OUTLINE_COS[k] = Math.cos(a) * R;
  OUTLINE_SIN[k] = Math.sin(a) * R;
}

export function createDiscStage(canvas, opts = {}) {
  const narrowScreen = window.matchMedia('(max-width: 900px)');
  const reduceMotion = opts.reducedMotion || window.matchMedia('(prefers-reduced-motion: reduce)');

  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
  /* 生产模式跳过每次链接后的同步 info-log / link-status 回读，避免首帧着色器编译阻塞主线程 */
  renderer.debug.checkShaderErrors = false;
  const maxDpr = window.innerWidth >= 1100 ? 1.25 : 1.5;
  renderer.setPixelRatio(Math.min(maxDpr, window.devicePixelRatio || 1));
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = SM.exposure;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  let canvasCssW = canvas.clientWidth || 1;
  let canvasCssH = canvas.clientHeight || 1;
  let metricsCache = null;
  let glReady = true;
  let firstVisibleRenderDone = false;
  const firstRenderCbs = [];

  // 透明画布：纸面与鼠标水波由页面底层提供，3D 唱片/阴影直接叠在白纸水面上
  const scene = new THREE.Scene();

  /* Blo music-stage.js 精确相机：fov 30, z 22 */
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 200);
  camera.position.set(0, 0, 22);
  camera.lookAt(0, 0, 0);

  /* A24 j_ / v_ 棚拍布光 */
  scene.add(new THREE.AmbientLight(0xffffff, 0.32));
  const key = new THREE.DirectionalLight(0xfff9e8, 0.82);
  key.position.set(3.5, -8, 10);
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xffffff, 0.36);
  fill.position.set(-5, -2, 8);
  scene.add(fill);
  const rim = new THREE.DirectionalLight(0x499ff5, 0.72);
  rim.position.set(0, 3, -8);
  scene.add(rim);
  const topStrip = new THREE.DirectionalLight(0xffffff, 1.12);
  topStrip.position.set(0, 5.5, 6);
  scene.add(topStrip);

  /* A24 亮棚 PMREM 环境贴图 */
  const envTex = (() => {
    const W = 512;
    const H = 256;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const ctx = c.getContext('2d');
    const base = ctx.createLinearGradient(0, 0, 0, H);
    base.addColorStop(0, '#eef1f6');
    base.addColorStop(0.32, '#cfd5de');
    base.addColorStop(0.52, '#9fa8b5');
    base.addColorStop(0.68, '#727b89');
    base.addColorStop(1, '#c6ccd4');
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, W, H);

    const band = (cx, cy, rx, ry, color, alpha) => {
      ctx.save();
      ctx.translate(W * cx, H * cy);
      ctx.scale(rx, ry);
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      g.addColorStop(0, color);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = alpha;
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      ctx.globalAlpha = 1;
    };
    band(0.5, 0.22, W * 0.42, H * 0.09, 'rgba(255,255,255,1)', 1);
    band(0.5, 0.46, W * 0.65, H * 0.12, 'rgba(252,253,255,0.94)', 0.92);
    band(0.75, 0.62, W * 0.28, H * 0.16, 'rgba(255,249,232,1)', 0.65);
    band(0.22, 0.38, W * 0.24, H * 0.14, 'rgba(185,214,250,1)', 0.55);

    const t = new THREE.CanvasTexture(c);
    t.mapping = THREE.EquirectangularReflectionMapping;
    t.colorSpace = THREE.SRGBColorSpace;
    const pmrem = new THREE.PMREMGenerator(renderer);
    const out = pmrem.fromEquirectangular(t).texture;
    t.dispose();
    pmrem.dispose();
    return out;
  })();
  scene.environment = envTex;
  scene.environmentIntensity = SM.environmentIntensity;

  /* Blo 柔和盘底影（与白纸融合，增添悬浮体量感） */
  const shadowTex = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
    g.addColorStop(0, 'rgba(18, 22, 30, 0.24)');
    g.addColorStop(0.55, 'rgba(18, 22, 30, 0.10)');
    g.addColorStop(1, 'rgba(18, 22, 30, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();

  const roughTex = frontRoughTexture();
  const backRoughTex = backRoughTexture();
  const frontNormalTex = frontNormalTexture();
  const backNormalTex = backNormalTexture();
  const matrixTex = matrixLatheTexture(512, 128);
  const hubDepthTex = hubDepthOverlayTexture(512);

  /* A24 Q_ / X_ / Z_ / J_ 共享几何（优化段数，降 ~60% 三角面并保持平滑圆弧） */
  const edgeHalf = THICK / 2;
  const edgeT = 0.0015 + EDGE_BEVEL * Math.min(THICK * 0.55, 0.018);
  const edgeGeometry = weldLathe(
    [
      new THREE.Vector2(FACE_R, edgeHalf),
      new THREE.Vector2(R - edgeT, edgeHalf),
      new THREE.Vector2(R, edgeHalf - edgeT),
      new THREE.Vector2(R, -edgeHalf + edgeT),
      new THREE.Vector2(R - edgeT, -edgeHalf),
      new THREE.Vector2(FACE_R, -edgeHalf),
    ],
    96
  ).rotateX(Math.PI / 2);

  const faceGeometry = planarUV(new THREE.RingGeometry(HUB_R, FACE_R, 96, 1));
  const backGeometry = planarUV(new THREE.RingGeometry(HUB_R, FACE_R, 96, 1));

  const hubThickness = THICK * 1.9;
  const hubGeometry = latheRing(MATRIX_OUT, HUB_R, hubThickness, 0.22, 72).rotateX(Math.PI / 2);
  const matrixGeometry = latheRing(FROST_OUT, MATRIX_OUT, hubThickness * 0.84, 0.12, 64).rotateX(Math.PI / 2);
  const frostGeometry = latheRing(HOLE_R, FROST_OUT, hubThickness * 1.06, 0.4, 64).rotateX(Math.PI / 2);
  const boreGeometry = new THREE.CylinderGeometry(HOLE_R - 0.0022, HOLE_R - 0.0022, hubThickness * 1.04, 64, 1, true).rotateX(Math.PI / 2);

  const hubDepthGeo = new THREE.RingGeometry(HOLE_R, HUB_R, 64, 1);
  const hdPos = hubDepthGeo.attributes.position;
  const hdUv = hubDepthGeo.attributes.uv;
  for (let i = 0; i < hdPos.count; i++) {
    hdUv.setXY(i, hdPos.getX(i) / (HUB_R * 2) + 0.5, hdPos.getY(i) / (HUB_R * 2) + 0.5);
  }
  hdUv.needsUpdate = true;

  const pickGeometry = new THREE.CircleGeometry(R, 32);
  const shadowGeo = new THREE.PlaneGeometry(2.6, 2.6);

  /* A24 $_ / __ 物理材质 */
  const edgeMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.04,
    metalness: 0.55,
    clearcoat: 0.7,
    clearcoatRoughness: 0.05,
    envMapIntensity: 1.8,
    side: THREE.DoubleSide,
  });
  const backMat = new THREE.MeshPhysicalMaterial({
    color: 0x1a1e2a,
    roughness: SM.backRough,
    metalness: 1,
    roughnessMap: backRoughTex,
    clearcoat: 0.34,
    clearcoatRoughness: 0.06,
    iridescence: 1,
    iridescenceIOR: 1.86,
    iridescenceThicknessRange: [140, 900],
    normalMap: backNormalTex,
    normalScale: new THREE.Vector2(0.5, 0.5),
    envMapIntensity: 1.5,
  });
  /* 取消 transmission（消除每帧整屏二次透明重渲染 Pass），改用物理清漆半透聚碳酸酯 + 台阶阴影贴图 */
  const hubMat = new THREE.MeshPhysicalMaterial({
    color: 0xeef2f7,
    roughness: 0.26,
    metalness: 0.08,
    opacity: 0.64,
    clearcoat: 1,
    clearcoatRoughness: 0.05,
    envMapIntensity: 1.45,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const matrixMat = new THREE.MeshPhysicalMaterial({
    color: 0xd0d6df,
    map: matrixTex,
    roughness: 0.28,
    metalness: 0.82,
    clearcoat: 0.7,
    clearcoatRoughness: 0.12,
    envMapIntensity: 1.45,
    side: THREE.DoubleSide,
  });
  const frostMat = new THREE.MeshPhysicalMaterial({
    color: 0xdbe0e7,
    roughness: 0.25 + HUB_FROSTED_EDGE * 0.55,
    metalness: 0.08,
    opacity: 0.78,
    clearcoat: 0.45,
    clearcoatRoughness: 0.28,
    envMapIntensity: 1.0,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const boreMat = new THREE.MeshStandardMaterial({
    color: 0x5c6470,
    roughness: 0.62,
    metalness: 0.3,
    side: THREE.DoubleSide,
  });
  const hubDepthMat = new THREE.MeshBasicMaterial({
    map: hubDepthTex,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const pickMat = new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide, depthWrite: false });
  const shadowMat = new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false });

  /* A24 10fps 常驻黑线扫弧 */
  const sweep = createSweep();
  scene.add(sweep.group);

  let viewportWidth = 0;
  let viewportHeight = 0;
  let renderWidth = 0;

  function playerPose() {
    const h = viewportHeight || canvas.clientHeight || 520;
    return narrowScreen.matches
      ? { ...PLAYER, fy: Math.max(0.42, 0.63 - 76 / h), fw: Math.min(0.66, 0.4 / camera.aspect) }
      : PLAYER;
  }

  function playerRest() {
    return { ...solve(playerPose()), playerRest: true };
  }

  const FOV = () => (camera.fov * Math.PI) / 180;
  function solve(spec) {
    const dist = camera.position.z - spec.z;
    const h = 2 * dist * Math.tan(FOV() / 2);
    const w = h * camera.aspect;
    return {
      p: [(spec.fx - 0.5) * w, (0.5 - spec.fy) * h, spec.z],
      r: spec.rot,
      s: (spec.fw * w) / 2,
      o: 1,
    };
  }

  const CUR = CURRENT_SLOT;
  const discs = [];
  const spares = [];
  const others = () => discs.map((_, i) => i).filter((i) => i !== CUR);
  let incomingSelection = null;

  /* 在隐藏的启动阶段预热黑胶同心纹叠加画布，避免进入到百分比动画首帧时才一次性绘制造成掉帧 */
  getGrooveOverlayCanvas();

  /* 占位白盘贴图：让 faceMat 从一开始就带 map，着色器程序可提前并行编译且后续换图不重编译 */
  const faceBlankTexture = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 2;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#e7e6e2';
    ctx.fillRect(0, 0, 2, 2);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();

  function makeDisc(slot) {
    const group = new THREE.Group();
    const body = new THREE.Group();
    group.add(body);

    const faceMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      map: faceBlankTexture,
      roughness: SM.frontRough,
      metalness: 0.48,
      roughnessMap: roughTex,
      clearcoat: 0.8,
      clearcoatRoughness: 0.08,
      normalMap: frontNormalTex,
      normalScale: new THREE.Vector2(0.3, 0.3),
      envMapIntensity: 0.85,
    });

    const edge = new THREE.Mesh(edgeGeometry, edgeMat);
    body.add(edge);

    const face = new THREE.Mesh(faceGeometry, faceMat);
    face.position.z = FACE_Z;
    body.add(face);

    const back = new THREE.Mesh(backGeometry, backMat);
    back.position.z = BACK_Z;
    back.rotation.y = Math.PI;
    back.visible = false;
    body.add(back);

    const hub = new THREE.Mesh(hubGeometry, hubMat);
    body.add(hub);

    const matrix = new THREE.Mesh(matrixGeometry, matrixMat);
    body.add(matrix);

    const frost = new THREE.Mesh(frostGeometry, frostMat);
    body.add(frost);

    const bore = new THREE.Mesh(boreGeometry, boreMat);
    body.add(bore);

    const hubDepthFront = new THREE.Mesh(hubDepthGeo, hubDepthMat);
    hubDepthFront.position.z = hubThickness * 0.53 + 0.0012;
    body.add(hubDepthFront);

    const pick = new THREE.Mesh(pickGeometry, pickMat);
    pick.position.z = FACE_Z + 0.002;
    pick.userData.discGroup = group;
    body.add(pick);

    const shadow = new THREE.Mesh(shadowGeo, shadowMat);
    shadow.position.set(0.16, -0.5, -0.28);
    shadow.scale.set(1.15, 0.42, 1);
    group.add(shadow);

    group.userData = {
      slot,
      body,
      faceMat,
      face,
      back,
      pick,
      shadow,
      texture: null,
      hasTrack: false,
      o: 1,
      key: '',
      /* A24 5-DOF 触感弹簧状态 */
      hx: 0,
      hy: 0,
      px: 0,
      py: 0,
      pz: 0,
      prx: 0,
      pry: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      vrx: 0,
      vry: 0,
      press: 0,
      pressTx: 0,
      pressTy: 0,
      flipTarget: 0,
      flipAngle: 0,
    };
    group.visible = false;
    scene.add(group);
    return group;
  }

  for (let i = 0; i < RACK.length; i++) {
    const c = solve(RACK[i]);
    const g = makeDisc(i);
    g.position.set(c.p[0], c.p[1], c.p[2]);
    g.rotation.set(c.r[0], c.r[1], c.r[2]);
    g.scale.setScalar(c.s);
    g.userData.o = 1;
    discs.push(g);
  }

  /* 盘面纹理 LRU 缓存（28 张，滚轮反复切换 0ms 瞬切无重复绘制） */
  const faceTexCache = new Map();
  const MAX_FACE_CACHE = 28;
  const maxAniso = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  const composeQueue = new Map();
  let composeFrame = 0;

  function scheduleCompose(g, job) {
    if (disposed) return;
    const prev = composeQueue.get(g);
    if (prev && prev.kind === 'image' && job.kind !== 'image' && prev.versionKey === job.versionKey) return;
    if (prev && prev.kind === 'image' && job.kind === 'image' && prev.versionKey === job.versionKey) return;
    composeQueue.set(g, job);
    if (!composeFrame) composeFrame = requestAnimationFrame(flushComposeQueue);
  }

  function flushComposeQueue() {
    composeFrame = 0;
    if (disposed || !composeQueue.size) return;
    let bestG = null;
    let bestJob = null;
    let bestScore = -Infinity;
    for (const [g, job] of composeQueue) {
      /* 开场只处理当前入场盘，其余盘贴图等进入唱片架阶段再铺，避免抢占入场动画 */
      if (target === 'intro' && g !== discs[CUR] && job.kind !== 'image') continue;
      const score = (g === discs[CUR] ? 100 : 0) + (g.visible ? 40 : 0) + (job.kind === 'image' ? 25 : 0);
      if (score > bestScore) {
        bestScore = score;
        bestG = g;
        bestJob = job;
      }
    }
    if (!bestG) return;
    composeQueue.delete(bestG);
    if (bestG.userData.key === bestJob.versionKey) {
      composeFace(bestG, bestJob.img, bestJob.title, bestJob.artist, bestJob.trackIndex, bestJob.cacheKey, bestJob.luma);
    }
    if (composeQueue.size) composeFrame = requestAnimationFrame(flushComposeQueue);
  }

  function composeFace(g, img, title, artist, trackIndex, cacheKey, luma) {
    if (cacheKey && img && faceTexCache.has(cacheKey)) {
      const cachedTex = faceTexCache.get(cacheKey);
      faceTexCache.delete(cacheKey);
      faceTexCache.set(cacheKey, cachedTex);
      g.userData.faceMat.map = cachedTex;
      g.userData.faceMat.color.set(0xffffff);
      g.userData.faceMat.needsUpdate = true;
      return;
    }

    const S = FACE_TEX_SIZE;
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const ctx = c.getContext('2d');

    ctx.fillStyle = '#ecebe7';
    ctx.fillRect(0, 0, S, S);
    if (img) {
      const scale = Math.max(S / img.width, S / img.height);
      const w = img.width * scale;
      const h = img.height * scale;
      ctx.drawImage(img, (S - w) / 2, (S - h) / 2, w, h);
    } else {
      const gr = ctx.createRadialGradient(S * 0.5, S * 0.45, S * 0.12, S * 0.5, S * 0.5, S * 0.5);
      gr.addColorStop(0, '#f3f2ee');
      gr.addColorStop(1, '#deddd8');
      ctx.fillStyle = gr;
      ctx.fillRect(0, 0, S, S);
    }

    /* 轻微压暗让白色反色歌词和弧形字清晰 */
    ctx.fillStyle = 'rgba(0, 0, 0, 0.14)';
    ctx.fillRect(0, 0, S, S);

    /* Hub 外缘微凹环影 */
    const hubRingShadow = ctx.createRadialGradient(S / 2, S / 2, S * 0.118, S / 2, S / 2, S * 0.15);
    hubRingShadow.addColorStop(0, 'rgba(18, 22, 28, 0.36)');
    hubRingShadow.addColorStop(0.55, 'rgba(18, 22, 28, 0.12)');
    hubRingShadow.addColorStop(1, 'rgba(18, 22, 28, 0)');
    ctx.fillStyle = hubRingShadow;
    ctx.fillRect(0, 0, S, S);

    const { top: topLuma, bot: botLuma } = luma || sampleImageBandLumas(img, img ? cacheKey || '' : '');

    const topArcScrim = ctx.createLinearGradient(0, S * 0.04, 0, S * 0.34);
    if (topLuma > 0.58) {
      topArcScrim.addColorStop(0, 'rgba(249,249,250,0.44)');
      topArcScrim.addColorStop(1, 'rgba(249,249,250,0)');
    } else {
      topArcScrim.addColorStop(0, 'rgba(10,12,16,0.48)');
      topArcScrim.addColorStop(1, 'rgba(10,12,16,0)');
    }
    ctx.fillStyle = topArcScrim;
    ctx.fillRect(0, 0, S, S * 0.36);

    const botArcScrim = ctx.createLinearGradient(0, S * 0.72, 0, S * 0.98);
    if (botLuma > 0.58) {
      botArcScrim.addColorStop(0, 'rgba(249,249,250,0)');
      botArcScrim.addColorStop(1, 'rgba(249,249,250,0.54)');
    } else {
      botArcScrim.addColorStop(0, 'rgba(10,12,16,0)');
      botArcScrim.addColorStop(1, 'rgba(10,12,16,0.62)');
    }
    ctx.fillStyle = botArcScrim;
    ctx.fillRect(0, S * 0.7, S, S * 0.3);

    if (title) {
      drawTopArcText(ctx, title, S * 0.345, Math.round(S * 0.06), S / 2, S / 2, 3, topLuma > 0.58);
    }
    const num = String((trackIndex ?? 0) + 1).padStart(2, '0');
    const bottomCopy = num + '  ·  ' + (artist || 'BOHE') + '  ·  COMPACT DISC';
    drawBottomArcText(ctx, bottomCopy, S * 0.425, Math.round(S * 0.025), S / 2, S / 2, 2, botLuma > 0.58);

    ctx.drawImage(getGrooveOverlayCanvas(), 0, 0);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAniso;
    tex.generateMipmaps = true;

    const prevMap = g.userData.faceMat.map;
    if (cacheKey && img) {
      faceTexCache.set(cacheKey, tex);
      if (faceTexCache.size > MAX_FACE_CACHE) {
        const oldestKey = faceTexCache.keys().next().value;
        const oldestTex = faceTexCache.get(oldestKey);
        faceTexCache.delete(oldestKey);
        const inUse = discs.some((d) => d.userData.faceMat.map === oldestTex);
        if (oldestTex && !inUse) oldestTex.dispose();
      }
    } else if (prevMap && prevMap !== faceBlankTexture) {
      let cached = false;
      for (const v of faceTexCache.values()) {
        if (v === prevMap) { cached = true; break; }
      }
      if (!cached) prevMap.dispose();
    }

    g.userData.faceMat.map = tex;
    g.userData.faceMat.color.set(0xffffff);
    g.userData.faceMat.needsUpdate = true;
  }

  function applyArt(g, url, title, artist, trackIndex) {
    const key = (url || '') + '|' + (title || '') + '|' + (trackIndex ?? '');
    if (g.userData.key === key) return;
    g.userData.key = key;
    const base = { title, artist, trackIndex, versionKey: key };
    const placeholder = () => scheduleCompose(g, { ...base, kind: 'placeholder', img: null, cacheKey: '' });
    const queueImage = (img, luma) => {
      if (disposed || g.userData.key !== key) return;
      scheduleCompose(g, { ...base, kind: 'image', img, cacheKey: key, luma });
    };
    if (!url) {
      placeholder();
      return;
    }
    if (faceTexCache.has(key)) {
      composeQueue.delete(g);
      const cachedTex = faceTexCache.get(key);
      faceTexCache.delete(key);
      faceTexCache.set(key, cachedTex);
      const prevMap = g.userData.faceMat.map;
      if (prevMap && prevMap !== cachedTex && prevMap !== faceBlankTexture) {
        let prevCached = false;
        for (const v of faceTexCache.values()) {
          if (v === prevMap) { prevCached = true; break; }
        }
        if (!prevCached) prevMap.dispose();
      }
      g.userData.faceMat.map = cachedTex;
      g.userData.faceMat.color.set(0xffffff);
      g.userData.faceMat.needsUpdate = true;
      return;
    }
    placeholder();
    const cached = coverCache.get(url);
    if (cached && cached.complete && cached.naturalWidth > 0) {
      if (lumaCache.has(url)) queueImage(cached, lumaCache.get(url));
      else sampleImageBandLumasAsync(cached, url).then((luma) => queueImage(cached, luma));
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    img.onload = () => {
      if (coverCache.size >= 60) coverCache.delete(coverCache.keys().next().value);
      coverCache.set(url, img);
      if (disposed || g.userData.key !== key) return;
      sampleImageBandLumasAsync(img, url).then((luma) => queueImage(img, luma));
    };
    img.src = url;
  }

  function setArt(i, url, title, artist, trackIndex) {
    const g = discs[i];
    if (g) applyArt(g, url, title, artist, trackIndex);
  }

  function setRackArt(i, art) {
    const g = discs[i];
    if (!g) return;
    const wasOccupied = g.userData.hasTrack;
    g.userData.hasTrack = art !== null;
    if (!art) {
      g.userData.tw = null;
      g.visible = false;
      return;
    }
    if (!wasOccupied && target === 'rack') {
      const pose = solve(RACK[i]);
      g.position.set(...pose.p);
      g.rotation.set(...pose.r);
      g.scale.setScalar(pose.s);
      g.userData.o = 1;
    }
    applyArt(g, art[0], art[1], art[2], art[3]);
  }

  /* ---------- Blo 状态机与缓动 ---------- */
  let target = 'rack';
  let gen = 0;
  let swapStarted = null;
  let swapAngle = 0;
  let playing = false;
  let hasAudio = false;
  let disposed = false;
  let frame = 0;
  const timers = new Set();

  function schedule(callback, delay) {
    const id = setTimeout(() => {
      timers.delete(id);
      callback();
    }, delay);
    timers.add(id);
  }

  const EASE = (t) => (t >= 1 ? 1 : 1 - Math.pow(2, -7 * t));
  const ENTER_EASE = EASE;

  function move(g, cfg, dur, delay, ease = EASE) {
    if (!g) return;
    g.userData.tw = {
      p0: g.position.clone(),
      r0: { x: g.rotation.x, y: g.rotation.y, z: g.rotation.z },
      s0: g.scale.x,
      o0: g.userData.o === undefined ? 1 : g.userData.o,
      to: cfg,
      t0: performance.now() + (delay || 0),
      dur: dur || 620,
      ease,
    };
  }

  function tween(i, cfg, dur, delay, ease) {
    move(discs[i], cfg, dur, delay, ease);
  }

  function rackMove(g, pose, duration, direction) {
    move(g, pose, duration, 0, (t) => 1 - (1 - t) ** 2.7);
    if (!reduceMotion.matches) {
      g.userData.tw.turn = { yaw: direction * 0.24, roll: direction * 0.105 };
      g.userData.tw.faceStart = g.userData.face.rotation.z;
      g.userData.tw.faceTurn = direction * 0.72;
    }
  }

  function placeBelow(g, pose) {
    const below = solve({ ...PLAYER, fy: 1.55 });
    g.userData.tw = null;
    g.position.set(...below.p);
    g.rotation.set(...pose.r);
    g.scale.setScalar(pose.s);
    g.userData.o = 0;
    g.visible = false;
  }

  function intro() {
    target = 'intro';
    metricsCache = null;
    if (composeQueue.size && !composeFrame) composeFrame = requestAnimationFrame(flushComposeQueue);
    gen++;
    const d = discs[CUR];
    d.userData.tw = null;
    d.userData.flipTarget = 0;
    const iv = solve({ fx: 0.50, fy: 0.50, fw: 0.24, z: 2.2, rot: [-0.28, -0.50, -0.25] });
    const startY = solve({ fx: 0.50, fy: 0.96, fw: 0.24, z: 2.2, rot: iv.r }).p[1];
    d.position.set(iv.p[0], reduceMotion.matches ? iv.p[1] : startY, iv.p[2]);
    d.rotation.set(iv.r[0], -1.47, iv.r[2]);
    d.scale.setScalar(iv.s);
    d.userData.o = 1;
    d.visible = d.userData.hasTrack;
    others().forEach((i) => {
      const g = discs[i];
      g.userData.tw = null;
      const slot = RACK[i];
      const offstage = solve({ ...slot, fx: i > CUR ? 1 + slot.fw / 2 : -slot.fw / 2 });
      g.position.set(...offstage.p);
      g.rotation.set(...offstage.r);
      g.scale.setScalar(offstage.s * 0.7);
      g.userData.o = 0;
      g.visible = false;
    });
  }

  /* A24 dC() le.pose({ turn: lC(...), rise: uC(...) })：随真实加载进度 K∈[0,1] 同步抬升并转向中心入场盘 */
  function setIntroProgress(k) {
    if (target !== 'intro') return;
    metricsCache = null;
    const d = discs[CUR];
    if (!d) return;
    const clamped = clamp(k, 0, 1);
    const rise = 1 - Math.pow(1 - clamped, 3);
    const turn = 1 - Math.pow(1 - clamp(clamped / 0.8, 0, 1), 2.4);
    const iv = solve({ fx: 0.50, fy: 0.50, fw: 0.24, z: 2.2, rot: [-0.28, -0.50, -0.25] });
    const startY = solve({ fx: 0.50, fy: 0.96, fw: 0.24, z: 2.2, rot: iv.r }).p[1];
    d.position.set(iv.p[0], lerp(startY, iv.p[1], rise), iv.p[2]);
    d.rotation.set(iv.r[0], lerp(-1.47, iv.r[1], turn), iv.r[2]);
    d.scale.setScalar(iv.s);
    d.userData.o = 1;
    d.visible = d.userData.hasTrack;
  }

  function setMode(mode) {
    if (mode === target) return;
    const fromIntro = target === 'intro';
    const returning = mode === 'rack' && target === 'returning';
    const current = discs[CUR];
    target = mode;
    metricsCache = null;
    if (composeQueue.size && !composeFrame) composeFrame = requestAnimationFrame(flushComposeQueue);
    gen++;
    swapStarted = null;
    current.userData.flipTarget = 0;

    if (mode === 'player') {
      const pose = playerRest();
      if (reduceMotion.matches) {
        others().forEach((i) => {
          discs[i].userData.tw = null;
          discs[i].userData.o = 0;
        });
        tween(CUR, pose, 160, 0);
        return;
      }
      const transition = gen;
      others().forEach((i) => {
        if (!discs[i].userData.hasTrack) return;
        const slot = RACK[i];
        const direction = i < CUR ? -1 : 1;
        const offstage = solve({ ...slot, fx: i < CUR ? -slot.fw : 1.2 + slot.fw });
        rackMove(discs[i], { ...offstage, o: 0 }, TIMINGS.enterTurn, direction);
      });
      const settled = solve(RACK[CUR]);
      tween(CUR, { ...settled, r: [settled.r[0], -1.54, settled.r[2]], s: 0.025 * settled.s }, TIMINGS.enterTurn, 0, (t) => t * t * (3 - 2 * t));
      schedule(() => {
        if (transition !== gen || !canvas.isConnected) return;
        placeBelow(current, pose);
        current.rotation.y = -1.05;
        tween(CUR, pose, TIMINGS.enter, 0, ENTER_EASE);
      }, TIMINGS.enterDelay);
      return;
    }

    if (mode === 'intro') {
      intro();
      return;
    }

    if (mode === 'rack' && fromIntro) {
      discs.forEach((g, i) => {
        if (!g.userData.hasTrack) return;
        const order = i >= CUR ? 0 : CUR - i;
        tween(i, solve(RACK[i]), TIMINGS.intro[order], TIMINGS.stagger[order]);
      });
      return;
    }

    if (returning) {
      const pose = solve(RACK[CUR]);
      current.userData.tw = null;
      current.position.set(...pose.p);
      current.rotation.set(...pose.r);
      current.scale.setScalar(pose.s);
      current.userData.o = 1;
      current.visible = true;
      others().forEach((i) => {
        const g = discs[i];
        const slot = solve(RACK[i]);
        const direction = i < CUR ? -1 : 1;
        if (!g.userData.hasTrack) return;
        if (reduceMotion.matches) {
          g.position.set(...slot.p);
          g.rotation.set(...slot.r);
          g.scale.setScalar(slot.s);
          g.userData.o = 1;
          g.visible = true;
          return;
        }
        const order = i > CUR ? 0 : CUR - i;
        rackMove(g, slot, TIMINGS.intro[order], direction);
        g.userData.tw.t0 += TIMINGS.stagger[order];
      });
      return;
    }

    for (let i = 0; i < RACK.length; i++) {
      const g = discs[i];
      const pose = solve(RACK[i]);
      g.userData.tw = null;
      if (!g.userData.hasTrack) continue;
      if (reduceMotion.matches) {
        g.position.set(...pose.p);
        g.rotation.set(...pose.r);
        g.scale.setScalar(pose.s);
        g.userData.o = 1;
      } else {
        const direction = i < CUR ? -1 : i > CUR ? 1 : 0;
        g.position.set(pose.p[0] + direction * pose.s * 1.4, pose.p[1], pose.p[2]);
        g.rotation.set(pose.r[0], pose.r[1] + direction * 0.46, pose.r[2] + direction * 0.16);
        g.scale.setScalar(pose.s * (i === CUR ? 0.9 : 0.78));
        g.userData.o = 0.18;
        g.userData.face.rotation.z = direction * 0.55;
        const delay = i === 3 ? TIMINGS.stagger[0] : i === 0 ? TIMINGS.stagger[2] : i === CUR ? 0 : TIMINGS.stagger[1];
        rackMove(g, pose, i === CUR ? TIMINGS.intro[0] : TIMINGS.intro[1], direction || -1);
        g.userData.tw.t0 += delay;
      }
      g.visible = true;
    }
  }

  function beginReturn() {
    if (target !== 'player') return 0;
    target = 'returning';
    const transition = ++gen;
    swapStarted = null;
    others().forEach((i) => {
      discs[i].userData.tw = null;
      discs[i].userData.o = 0;
    });
    if (reduceMotion.matches) return 0;
    const current = discs[CUR];
    current.userData.tw = null;
    current.visible = true;
    current.userData.o = 1;
    tween(CUR, { ...playerRest(), s: 0.001, r: [-0.02, -1.54, 0] }, TIMINGS.returnTurn, 0, (t) => t * t * (3 - 2 * t));
    schedule(() => {
      if (transition !== gen || !canvas.isConnected) return;
      const slot = RACK[CUR];
      const below = solve({ ...slot, fy: 1.26 });
      current.position.set(...below.p);
      current.rotation.set(...below.r);
      current.scale.setScalar(below.s);
      current.userData.face.rotation.z = 0;
      tween(CUR, solve(slot), TIMINGS.returnRack, 0, (t) => 1 - (1 - t) ** 3.5);
    }, TIMINGS.returnTurn);
    return TIMINGS.returnTurn + TIMINGS.returnRack;
  }

  function setPlaying(v, audioAvailable) {
    playing = !!v;
    if (audioAvailable !== undefined) hasAudio = !!audioAvailable;
  }

  function setHasAudio(v) {
    hasAudio = !!v;
    if (!hasAudio) playing = false;
  }

  function snapTo(mode, angle) {
    target = mode;
    metricsCache = null;
    if (composeQueue.size && !composeFrame) composeFrame = requestAnimationFrame(flushComposeQueue);
    gen++;
    swapStarted = null;
    incomingSelection = null;
    if (mode === 'player') {
      const pose = playerRest();
      discs.forEach((g, i) => {
        g.userData.tw = null;
        g.userData.flipTarget = 0;
        g.userData.flipAngle = 0;
        if (i === CUR && g.userData.hasTrack) {
          g.position.set(...pose.p);
          g.rotation.set(...pose.r);
          g.scale.setScalar(pose.s);
          if (typeof angle === 'number' && Number.isFinite(angle)) {
            g.userData.face.rotation.z = angle;
          }
          g.userData.o = 1;
          g.visible = true;
        } else {
          const slot = RACK[i];
          const offstage = solve({ ...slot, fx: i < CUR ? -slot.fw : 1.2 + slot.fw });
          g.position.set(...offstage.p);
          g.rotation.set(...offstage.r);
          g.scale.setScalar(offstage.s);
          g.userData.o = 0;
          g.visible = false;
        }
      });
      scene.updateMatrixWorld(true);
      return;
    }
    discs.forEach((g, i) => {
      g.userData.tw = null;
      if (!g.userData.hasTrack) {
        g.userData.o = 0;
        g.visible = false;
        return;
      }
      const pose = solve(RACK[i]);
      g.position.set(...pose.p);
      g.rotation.set(...pose.r);
      g.scale.setScalar(pose.s);
      g.userData.o = 1;
      g.visible = true;
    });
    scene.updateMatrixWorld(true);
  }

  function swapTo(url, title, artist, trackIndex, commitTrack) {
    if (target !== 'player') return;
    const my = ++gen;
    swapStarted = performance.now();
    const active = () => my === gen && target === 'player';
    swapAngle = discs[CUR].userData.face.rotation.z;
    const pose = playerPose();
    const raised = solve({
      ...pose,
      fy: pose.fy - (narrowScreen.matches ? 0.05 : 0.025),
      fw: pose.fw * (narrowScreen.matches ? 1.16 : 1.29),
    });
    tween(CUR, raised, TIMINGS.swapUp, 0, (t) => 1 - (1 - t) ** 3);

    schedule(() => {
      if (!active()) return;
      const below = solve({ ...playerPose(), fy: narrowScreen.matches ? 1.12 : 1.45, fw: playerPose().fw * 0.82 });
      tween(CUR, { ...below, o: 0 }, TIMINGS.swapDown, 0, (t) => t ** 4.2);
    }, TIMINGS.swapUp);

    schedule(() => {
      if (!active()) return;
      const d = discs[CUR];
      d.userData.face.rotation.z = 0;
      setArt(CUR, url, title, artist, trackIndex);
      placeBelow(d, playerRest());
      commitTrack();
    }, TIMINGS.swapCommit);

    schedule(() => {
      if (!active()) return;
      swapStarted = null;
      tween(CUR, playerRest(), TIMINGS.swapBack, 0);
    }, TIMINGS.swapReveal);
  }

  function slide(step, incoming, commitTrack) {
    const duration = reduceMotion.matches ? 150 : TIMINGS.slide;
    const outgoing = [];
    const next = RACK.map((slot, i) => {
      const source = i + step;
      if (discs[source]) return discs[source];
      const g = spares.pop() || makeDisc(i);
      g.userData.flipTarget = 0;
      g.userData.flipAngle = 0;
      const art = incoming(i);
      g.userData.hasTrack = art !== null;
      if (!art) return g;
      const start = solve({ ...slot, fx: step > 0 ? 1 + slot.fw : -slot.fw });
      g.position.set(...start.p);
      g.rotation.set(start.r[0], start.r[1] + (step > 0 ? 0.85 : -0.85), start.r[2]);
      g.scale.setScalar(start.s);
      g.userData.o = 1;
      if (!reduceMotion.matches) g.userData.face.rotation.z = (step > 0 ? -1 : 1) * 0.32;
      applyArt(g, art[0], art[1], art[2], art[3]);
      return g;
    });

    discs.forEach((g, i) => {
      if (next.includes(g)) return;
      if (!g.userData.hasTrack) {
        outgoing.push(g);
        return;
      }
      const slot = RACK[i];
      rackMove(g, { ...solve({ ...slot, fx: step > 0 ? -slot.fw : 1.16 + slot.fw }), o: 0 }, duration, -Math.sign(step));
      outgoing.push(g);
    });
    next.forEach((g, i) => {
      if (!g.userData.hasTrack) return;
      rackMove(g, solve(RACK[i]), duration, -Math.sign(step));
      if (!reduceMotion.matches && g.userData.tw) {
        g.userData.tw.turn = { yaw: -Math.sign(step) * 0.34, roll: -Math.sign(step) * 0.11 };
        g.userData.tw.faceStart = g.userData.face.rotation.z;
        g.userData.tw.faceTurn = Math.sign(step) * 0.8;
      }
    });
    incomingSelection = next[CUR];

    schedule(() => {
      outgoing.forEach((g) => {
        scene.remove(g);
        g.userData.tw = null;
        g.visible = false;
        spares.push(g);
      });
      discs.splice(0, discs.length, ...next);
      incomingSelection = null;
      commitTrack();
    }, duration);
    next.forEach((g) => {
      if (!g.parent) scene.add(g);
    });
  }

  /* 跟手实时拖拽偏移（frac ∈ [-0.95, 0.95]：负值向左滑向下一首，正值向右滑向上一首） */
  function lerpRackSlot(slotA, slotB, t) {
    return {
      fx: lerp(slotA.fx, slotB.fx, t),
      fy: lerp(slotA.fy, slotB.fy, t),
      fw: lerp(slotA.fw, slotB.fw, t),
      z: lerp(slotA.z, slotB.z, t),
      rot: [
        lerp(slotA.rot[0], slotB.rot[0], t),
        lerp(slotA.rot[1], slotB.rot[1], t),
        lerp(slotA.rot[2], slotB.rot[2], t),
      ],
    };
  }

  function setRackDrag(frac) {
    if (target !== 'rack') return;
    const f = clamp(frac || 0, -0.95, 0.95);
    const dir = f < 0 ? -1 : 1; // f < 0: drag left -> each disc shifts toward slot i-1
    const t = Math.abs(f);
    discs.forEach((g, i) => {
      if (!g.userData.hasTrack) return;
      g.userData.tw = null;
      const curSlot = RACK[i];
      const nextIdx = i + dir;
      let dstSlot;
      if (nextIdx >= 0 && nextIdx < RACK.length) {
        dstSlot = RACK[nextIdx];
      } else {
        dstSlot = {
          ...curSlot,
          fx: dir < 0 ? -curSlot.fw * 0.85 : 1.08 + curSlot.fw * 0.65,
          fy: clamp(curSlot.fy + (dir < 0 ? 0.1 : -0.14), 0.14, 0.88),
        };
      }
      const posed = solve(lerpRackSlot(curSlot, dstSlot, t));
      g.position.set(...posed.p);
      g.rotation.set(...posed.r);
      g.scale.setScalar(posed.s);
      g.userData.o = nextIdx < 0 || nextIdx >= RACK.length ? clamp(1 - t * 0.85, 0.15, 1) : 1;
    });
  }

  function cancelRackDrag() {
    if (target !== 'rack') return;
    const duration = reduceMotion.matches ? 100 : 220;
    discs.forEach((g, i) => {
      if (!g.userData.hasTrack) return;
      rackMove(g, { ...solve(RACK[i]), o: 1 }, duration, 0);
    });
  }

  /* ---------- A24 触感交互（悬停倾斜 + 扫拂推力 + 按压深度 + 空格 180° 翻转） ---------- */
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const invWorld = new THREE.Matrix4();
  const localHit = new THREE.Vector3();
  let hoveredDisc = null;
  let pressedDisc = null;
  let lastPtrX = 0;
  let lastPtrY = 0;
  let lastPtrT = 0;
  let pendingPointer = null;
  let cachedCanvasRect = null;

  function hitTest(clientX, clientY) {
    const rect = cachedCanvasRect || renderer.domElement.getBoundingClientRect();
    cachedCanvasRect = rect;
    if (!rect.width || !rect.height) return null;
    pointer.set((2 * (clientX - rect.left)) / rect.width - 1, 1 - (2 * (clientY - rect.top)) / rect.height);
    raycaster.setFromCamera(pointer, camera);
    const pickables = discs.filter((g) => g.visible).map((g) => g.userData.pick);
    const hits = raycaster.intersectObjects(pickables, false);
    if (!hits.length) return null;
    const hit = hits[0];
    const disc = hit.object.userData.discGroup;
    const slot = discs.indexOf(disc);
    invWorld.copy(disc.matrixWorld).invert();
    localHit.copy(hit.point).applyMatrix4(invWorld);
    return { disc, slot, lx: clamp(localHit.x, -1, 1), ly: clamp(localHit.y, -1, 1) };
  }

  function flushPointerMove(clientX, clientY) {
    if (reduceMotion.matches) return;
    const now = performance.now();
    const dt = Math.max(8, now - (lastPtrT || now));
    const speedX = (clientX - (lastPtrX || clientX)) / dt;
    const speedY = (clientY - (lastPtrY || clientY)) / dt;
    const speedPx = Math.hypot(clientX - (lastPtrX || clientX), clientY - (lastPtrY || clientY));
    lastPtrX = clientX;
    lastPtrY = clientY;
    lastPtrT = now;

    const hit = hitTest(clientX, clientY);
    hoveredDisc = hit ? hit.disc : null;
    discs.forEach((g) => {
      if (hit && g === hit.disc) {
        g.userData.hx = hit.lx;
        g.userData.hy = hit.ly;
        if (speedPx > TACTILE.wipeMinSpeed && target === 'rack') {
          g.userData.vx = clamp(g.userData.vx + speedX * TACTILE.wipePush * 2.2, -TACTILE.wipePushMax, TACTILE.wipePushMax);
          g.userData.vy = clamp(g.userData.vy - speedY * TACTILE.wipePush * 2.2, -TACTILE.wipePushMax, TACTILE.wipePushMax);
          g.userData.vry = clamp(g.userData.vry + speedX * TACTILE.wipeSpin * 4.5, -TACTILE.wipeSpinMax, TACTILE.wipeSpinMax);
          g.userData.vrx = clamp(g.userData.vrx + speedY * TACTILE.wipeSpin * 4.5, -TACTILE.wipeSpinMax, TACTILE.wipeSpinMax);
        }
      } else {
        g.userData.hx *= 0.85;
        g.userData.hy *= 0.85;
      }
    });
  }

  function onPointerMove(clientX, clientY) {
    if (reduceMotion.matches) return;
    pendingPointer = { x: clientX, y: clientY };
  }

  function onPointerDown(clientX, clientY) {
    const hit = hitTest(clientX, clientY);
    pressedDisc = hit ? hit.disc : null;
    if (hit) {
      hit.disc.userData.press = 1;
      hit.disc.userData.pressTx = hit.lx;
      hit.disc.userData.pressTy = hit.ly;
    }
    return hit ? hit.slot : -1;
  }

  function onPointerUp() {
    if (pressedDisc) {
      pressedDisc.userData.press = 0;
      pressedDisc = null;
    }
  }

  function onPointerLeave() {
    hoveredDisc = null;
    onPointerUp();
  }

  function toggleFlip() {
    if (target !== 'rack') return false;
    const d = discs[CUR];
    if (!d) return false;
    d.userData.flipTarget = d.userData.flipTarget > 0.5 ? 0 : Math.PI;
    return d.userData.flipTarget > 0.5;
  }

  /* ---------- 主渲染循环 ---------- */
  const tmp = new THREE.Vector3();
  let lastFrame = 0;

  function tick(now) {
    if (disposed || document.hidden) {
      frame = 0;
      return;
    }
    const elapsed = Math.min(50, now - (lastFrame || now));
    const dt = Math.max(0.001, elapsed / 1000);
    lastFrame = now;
    let moved = false;

    if (pendingPointer) {
      const pt = pendingPointer;
      pendingPointer = null;
      flushPointerMove(pt.x, pt.y);
      moved = true;
    }

    for (const g of scene.children) {
      if (!g.userData || !g.userData.face) continue;
      const u = g.userData;
      const tw = u.tw;
      if (tw) {
        moved = true;
        const t = Math.min(1, Math.max(0, (now - tw.t0) / tw.dur));
        if (now >= tw.t0) {
          const e = tw.ease(t);
          const turn = tw.turn ? Math.sin(Math.PI * t) : 0;
          if (tw.faceTurn) u.face.rotation.z = tw.faceStart + tw.faceTurn * e;
          g.position.set(lerp(tw.p0.x, tw.to.p[0], e), lerp(tw.p0.y, tw.to.p[1], e), lerp(tw.p0.z, tw.to.p[2], e));
          g.rotation.set(
            lerp(tw.r0.x, tw.to.r[0], e),
            lerp(tw.r0.y, tw.to.r[1], e) + (tw.turn?.yaw ?? 0) * turn,
            lerp(tw.r0.z, tw.to.r[2], e) + (tw.turn?.roll ?? 0) * turn
          );
          g.scale.setScalar(Math.max(0.001, lerp(tw.s0, tw.to.s, e)));
          u.o = lerp(tw.o0, tw.to.o, e);
        }
        if (t >= 1) u.tw = null;
      }

      const nextVisible = u.hasTrack && (u.o || 0) > 0.02;
      if (g.visible !== nextVisible) {
        g.visible = nextVisible;
        moved = true;
      }

      /* A24 5-DOF 触感弹簧（作用于内层 body，不干扰 Blo 外层 group 补间） */
      const damp = Math.exp(-TACTILE.pushDamping * dt);
      const ret = Math.exp(-TACTILE.pushReturn * dt);
      u.vx *= damp;
      u.vy *= damp;
      u.vz *= damp;
      u.vrx *= damp;
      u.vry *= damp;
      u.px = (u.px + u.vx * dt) * ret;
      u.py = (u.py + u.vy * dt) * ret;
      u.pz = (u.pz + u.vz * dt) * ret;
      u.prx = (u.prx + u.vrx * dt) * ret;
      u.pry = (u.pry + u.vry * dt) * ret;

      const isHov = hoveredDisc === g && target === 'rack';
      const hoverFactor = 1 - Math.exp(-10 * dt);
      const targetRx = (isHov ? -u.hy * TACTILE.hoverTilt : 0) + (u.press ? -u.pressTy * TACTILE.hoverTilt * TACTILE.pressTilt * 0.45 : 0);
      const targetRy = (isHov ? u.hx * TACTILE.hoverTilt : 0) + (u.press ? u.pressTx * TACTILE.hoverTilt * TACTILE.pressTilt * 0.45 : 0);
      const targetPz = u.press ? -TACTILE.pressDepth * 0.14 : 0;

      const flipDelta = u.flipTarget - u.flipAngle;
      if (Math.abs(flipDelta) > 0.0005) moved = true;
      u.flipAngle += flipDelta * (1 - Math.exp(-9 * dt));
      if (u.back) u.back.visible = u.flipAngle > 0.06;
      u.body.position.x += (u.px * 0.18 - u.body.position.x) * hoverFactor;
      u.body.position.y += (u.py * 0.18 - u.body.position.y) * hoverFactor;
      u.body.position.z += (targetPz + u.pz * 0.16 - u.body.position.z) * hoverFactor;
      u.body.rotation.x += (targetRx + u.prx - u.body.rotation.x) * hoverFactor;
      u.body.rotation.y += (targetRy + u.pry + u.flipAngle - u.body.rotation.y) * hoverFactor;
      if (isHov || u.press
        || Math.abs(u.vx) + Math.abs(u.vy) + Math.abs(u.vz) + Math.abs(u.vrx) + Math.abs(u.vry) > 0.0004
        || Math.abs(u.px) + Math.abs(u.py) + Math.abs(u.pz) + Math.abs(u.prx) + Math.abs(u.pry) > 0.0004
        || Math.abs(u.body.position.x) + Math.abs(u.body.position.y) + Math.abs(u.body.position.z) > 0.0004
        || Math.abs(u.body.rotation.x) + Math.abs(u.body.rotation.y) > 0.0004) {
        moved = true;
      }

      /* Blo 播放态自转（严格仅在 hasAudio && playing 时旋转；无音源零假转） */
      if (g === discs[CUR] && target === 'player' && !reduceMotion.matches) {
        const age = swapStarted === null ? -1 : now - swapStarted;
        if (age >= 0 && age < TIMINGS.swapUp + TIMINGS.swapDown) {
          const phase = age / (TIMINGS.swapUp + TIMINGS.swapDown);
          u.face.rotation.z = swapAngle - 2.9 * phase ** 1.15;
        } else if (playing && hasAudio && swapStarted === null) {
          const turnRate = narrowScreen.matches ? 0.000012 : 0.000026;
          u.face.rotation.z -= elapsed * turnRate;
        }
      }
    }

    /* A24 10fps 黑线扫弧：仅唱片架常驻锚定主动碟（仅在需要时更新该碟矩阵，播放态跳过整场景遍历） */
    const activeDisc = target === 'rack' ? incomingSelection || discs[CUR] : null;
    const sweepTarget = activeDisc && activeDisc.visible && activeDisc.userData.hasTrack
      ? activeDisc.userData.body
      : null;
    if (activeDisc && sweepTarget) activeDisc.updateMatrixWorld(true);
    sweep.update(sweepTarget, now, dt, false, reduceMotion.matches);

    if (moved) metricsCache = null;
    if (glReady) {
      renderer.render(scene, camera);
      if (!firstVisibleRenderDone) {
        for (const g of discs) {
          if (!g.visible) continue;
          firstVisibleRenderDone = true;
          break;
        }
        if (firstVisibleRenderDone) {
          const callbacks = firstRenderCbs.splice(0);
          for (const cb of callbacks) {
            try { cb(); } catch (_) {}
          }
        }
      }
    } else {
      scene.updateMatrixWorld();
    }
    frame = requestAnimationFrame(tick);
  }

  function onVisibility() {
    if (disposed) return;
    if (document.hidden) {
      if (frame) { cancelAnimationFrame(frame); frame = 0; }
    } else if (!frame) {
      lastFrame = performance.now();
      frame = requestAnimationFrame(tick);
    }
  }
  document.addEventListener('visibilitychange', onVisibility);

  function resize(w, h) {
    cachedCanvasRect = null;
    const paintedWidth = canvas.clientWidth || w;
    const paintedHeight = canvas.clientHeight || h;
    if (!w || !h || !paintedWidth || (viewportWidth === w && viewportHeight === h && renderWidth === paintedWidth && canvasCssW === paintedWidth && canvasCssH === paintedHeight)) return;
    const scale = w / h / camera.aspect;
    viewportWidth = w;
    viewportHeight = h;
    renderWidth = paintedWidth;
    canvasCssW = paintedWidth;
    canvasCssH = paintedHeight;
    metricsCache = null;
    renderer.setSize(paintedWidth, h, false);
    camera.setViewOffset(w, h, 0, 0, paintedWidth, h);
    for (const g of scene.children) {
      if (!g.userData || !g.userData.face) continue;
      g.position.x *= scale;
      g.scale.multiplyScalar(scale);
      const tw = g.userData.tw;
      if (!tw) continue;
      tw.p0.x *= scale;
      tw.s0 *= scale;
      tw.to = tw.to.playerRest
        ? playerRest()
        : { ...tw.to, p: [tw.to.p[0] * scale, tw.to.p[1], tw.to.p[2]], s: tw.to.s * scale };
    }
    const disc = discs[CUR];
    if (target === 'player' && swapStarted === null && !disc.userData.tw) {
      const rest = playerRest();
      disc.position.set(...rest.p);
      disc.scale.setScalar(rest.s);
    }
  }

  function projectDisc(g) {
    tmp.set(0, 0, FACE_Z);
    g.userData.body.localToWorld(tmp).project(camera);
    return {
      x: (tmp.x * 0.5 + 0.5) * canvasCssW,
      y: (-tmp.y * 0.5 + 0.5) * canvasCssH,
      visible: g.visible,
    };
  }

  function ensureBounds(g, i) {
    const u = g.userData;
    if (!u._bounds) {
      const outline = new Array(OUTLINE_N);
      for (let k = 0; k < OUTLINE_N; k++) outline[k] = { x: 0, y: 0 };
      u._bounds = {
        i,
        left: 0,
        right: 0,
        top: 0,
        bottom: 0,
        w: 0,
        h: 0,
        cx: 0,
        cy: 0,
        hub: { x: 0, y: 0, visible: false },
        visible: false,
        record: g,
        outline,
      };
    }
    return u._bounds;
  }

  function discMetrics(g, i) {
    const W = canvasCssW || 1;
    const H = canvasCssH || 1;
    const box = ensureBounds(g, i);
    const pts = box.outline;
    let left = Infinity;
    let right = -Infinity;
    let top = Infinity;
    let bottom = -Infinity;
    for (let k = 0; k < OUTLINE_N; k++) {
      tmp.set(OUTLINE_COS[k], OUTLINE_SIN[k], FACE_Z);
      g.userData.body.localToWorld(tmp).project(camera);
      const px = (tmp.x * 0.5 + 0.5) * W;
      const py = (-tmp.y * 0.5 + 0.5) * H;
      pts[k].x = px;
      pts[k].y = py;
      if (px < left) left = px;
      if (px > right) right = px;
      if (py < top) top = py;
      if (py > bottom) bottom = py;
    }
    tmp.set(0, 0, FACE_Z);
    g.userData.body.localToWorld(tmp).project(camera);
    box.i = i;
    box.left = left;
    box.right = right;
    box.top = top;
    box.bottom = bottom;
    box.w = +((right - left) / W).toFixed(3);
    box.h = +((bottom - top) / H).toFixed(3);
    box.cx = +(((left + right) / 2) / W).toFixed(3);
    box.cy = +(((top + bottom) / 2) / H).toFixed(3);
    box.hub.x = (tmp.x * 0.5 + 0.5) * W;
    box.hub.y = (-tmp.y * 0.5 + 0.5) * H;
    box.hub.visible = g.visible;
    box.visible = g.visible;
    box.record = g;
    return box;
  }

  function metrics() {
    if (metricsCache) return metricsCache;
    metricsCache = discs.map((g, i) => {
      if (!g.visible) {
        const box = ensureBounds(g, i);
        box.visible = false;
        box.hub.visible = false;
        box.left = box.right = box.top = box.bottom = 0;
        box.w = box.h = box.cx = box.cy = 0;
        return box;
      }
      return discMetrics(g, i);
    });
    return metricsCache;
  }

  function onFirstRender(cb) {
    if (firstVisibleRenderDone) {
      cb();
      return;
    }
    firstRenderCbs.push(cb);
  }

  /* 开局计数器只需当前入场盘的中心与半径，避免每帧计算全部 4 张盘的 32 点轮廓 */
  function introAnchor(i) {
    const g = discs[i];
    if (!g || !g.visible) return null;
    const W = canvasCssW || 1;
    const H = canvasCssH || 1;
    g.updateMatrixWorld(true);
    tmp.set(0, 0, FACE_Z);
    g.userData.body.localToWorld(tmp).project(camera);
    const x = (tmp.x * 0.5 + 0.5) * W;
    const y = (-tmp.y * 0.5 + 0.5) * H;
    let radius = 0;
    for (let k = 0; k < OUTLINE_N; k += 4) {
      tmp.set(OUTLINE_COS[k], OUTLINE_SIN[k], FACE_Z);
      g.userData.body.localToWorld(tmp).project(camera);
      const px = (tmp.x * 0.5 + 0.5) * W;
      const py = (-tmp.y * 0.5 + 0.5) * H;
      const r = Math.hypot(px - x, py - y);
      if (r > radius) radius = r;
    }
    return { x, y, radius, visible: true };
  }

  const rackSelection = (settled) => (incomingSelection ? discMetrics(incomingSelection, CUR) : settled);

  function pick(clientX, clientY) {
    const hit = hitTest(clientX, clientY);
    return hit ? hit.slot : -1;
  }

  function getAngle() {
    return discs[CUR] ? discs[CUR].userData.face.rotation.z : 0;
  }

  function lineState() {
    return {
      showing: sweep.showing,
      phase: sweep.phase,
      sweep: sweep.sweep,
      draws: sweep.draws,
      visible: sweep.group.visible,
    };
  }

  function perfInfo() {
    return {
      pixelRatio: +renderer.getPixelRatio().toFixed(2),
      canvasW: canvas.width,
      canvasH: canvas.height,
      canvasPixelsM: +((canvas.width * canvas.height) / 1e6).toFixed(2),
      drawCalls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      hasTransmission: false,
      faceCacheSize: faceTexCache.size,
      outlinePoints: OUTLINE_N,
      precompiled: glReady,
    };
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    document.removeEventListener('visibilitychange', onVisibility);
    cancelAnimationFrame(frame);
    if (composeFrame) { cancelAnimationFrame(composeFrame); composeFrame = 0; }
    composeQueue.clear();
    timers.forEach((id) => clearTimeout(id));
    timers.clear();
    sweep.dispose();
    const geometries = new Set();
    const materials = new Set();
    const textures = new Set([roughTex, backRoughTex, frontNormalTex, backNormalTex, matrixTex, hubDepthTex, shadowTex, envTex, faceBlankTexture]);
    faceTexCache.forEach((t) => textures.add(t));
    faceTexCache.clear();
    const collect = (mesh) => {
      if (!mesh.isMesh) return;
      geometries.add(mesh.geometry);
      materials.add(mesh.material);
      if (mesh.material.map) textures.add(mesh.material.map);
    };
    scene.traverse(collect);
    spares.forEach((disc) => disc.traverse(collect));
    textures.forEach((t) => t.dispose());
    materials.forEach((m) => m.dispose());
    geometries.forEach((g) => g.dispose());
    renderer.dispose();
    renderer.forceContextLoss();
    scene.clear();
    discs.length = 0;
    spares.length = 0;
    incomingSelection = null;
  }

  frame = requestAnimationFrame(tick);

  return {
    intro,
    setIntroProgress,
    beginReturn,
    setMode,
    snapTo,
    getAngle,
    setPlaying,
    setHasAudio,
    swapTo,
    slide,
    setRackDrag,
    cancelRackDrag,
    setRackArt,
    resize,
    project: (i) => projectDisc(discs[i]),
    pick,
    metrics,
    introAnchor,
    onFirstRender,
    rackSelection,
    lineState,
    perfInfo,
    onPointerMove,
    onPointerDown,
    onPointerUp,
    onPointerLeave,
    toggleFlip,
    dispose,
    currentSlot: CUR,
    enterDuration: TIMINGS.enterDelay + TIMINGS.enter,
    get mode() { return target; },
    renderer,
    scene,
    camera,
  };
}
