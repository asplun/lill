import{r as E,j as f}from"./vendor-react-BVYPzKp3.js";import{E as re}from"./home-shared-baKZ3u4f.js";import"./vendor-motion-BFY178ZW.js";function se(t){const r=t.trim().split(/\s+/).filter(Boolean);if(!r.length)return["BOHE"];if(r.length===1)return[r[0]];if(r.join(" ").length>16&&r.length>=4){const u=Math.ceil(r.length/3);return[r.slice(0,u).join(" "),r.slice(u,u*2).join(" "),r.slice(u*2).join(" ")].filter(Boolean)}let i=1,c=1/0;for(let u=1;u<r.length;u+=1){const R=r.slice(0,u).join(" ").length,I=r.slice(u).join(" ").length,y=Math.max(R,I)*10+Math.abs(R-I);y<c&&(c=y,i=u)}return[r.slice(0,i).join(" "),r.slice(i).join(" ")].filter(Boolean)}function le(t){const r=t.split(/[?#]/)[0].toLowerCase();return/\.(mp4|webm|mov|m4v|ogv)$/.test(r)}const ce=`
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`,ue=`
precision highp float;

varying vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uResolution;
uniform vec2 uMediaSize;
uniform float uTime;
uniform vec2 uPointer;
uniform float uDark;
uniform float uMobile;
uniform float uReady;

float hash11(float p) {
  p = fract(p * 0.1031);
  p *= p + 33.33;
  p *= p + p;
  return fract(p);
}

float sampleLuma(vec2 uv) {
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return 1.0;
  vec3 c = texture2D(uTex, uv).rgb;
  return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

void main() {
  if (uReady < 0.5) {
    gl_FragColor = vec4(0.0);
    return;
  }

  vec2 res = max(uResolution, vec2(1.0));
  float aspect = res.x / res.y;
  float mediaAspect = max(0.2, uMediaSize.x / max(uMediaSize.y, 1.0));

  // 高精细连续水平雕版扫描线（桌面 ~112 行、移动端 ~72 行），猫体保留全分辨率水平细节（不再做粗方块马赛克）
  float rows = mix(clamp(floor(res.y / 6.4), 102.0, 124.0), clamp(floor(res.y / 4.4), 66.0, 82.0), uMobile);
  float rowId = floor(vUv.y * rows);
  float rowY = (rowId + 0.5) / rows;
  float cellY = fract(vUv.y * rows) - 0.5;

  // 仅用于右侧暗幕与地影边缘的轻微阶梯化，猫体本身保持全水平分辨率细节
  float cols = floor(rows * aspect * 1.48);
  float qx = (floor(vUv.x * cols) + 0.5) / cols;

  // 极轻微行向活态微闪（< 0.6px，绝不糊脸）
  float jSeed = rowId * 19.19 + floor(uTime * 10.0);
  float jNorm = ((hash11(jSeed) * 2.0 - 1.0) * 0.55 + sin(uTime * 4.5 + rowId * 0.4) * 0.45) * (0.55 / max(res.x, 1.0));

  // 将高细节 24fps 真动画毛绒小胖猫视频精准落位在右侧舞台（保留上方清爽留白与轻柔鼠标视差）
  float scale = mix(1.14, 1.22, uMobile);
  vec2 offset = vec2(mix(-0.02, 0.0, uMobile), mix(-0.025, -0.02, uMobile)) + uPointer * vec2(0.012, -0.007) * (1.0 - uMobile);
  vec2 centered = vec2(vUv.x + jNorm - 0.5, rowY - 0.5) - offset;
  if (mediaAspect > aspect) {
    centered.y *= mediaAspect / aspect;
  } else {
    centered.x *= aspect / mediaAspect;
  }
  vec2 uv = centered / scale + 0.5;

  float luma = sampleLuma(uv);
  // 精细邻域探测，用于识别白猫绒边以遮挡背后的右侧暗幕
  float dx = 2.0 / max(res.x, 1.0);
  float dy = 1.2 / max(rows, 1.0);
  float minNeigh = min(
    min(sampleLuma(uv + vec2(dx * 2.5, 0.0)), sampleLuma(uv - vec2(dx * 2.5, 0.0))),
    min(sampleLuma(uv + vec2(0.0, dy)), sampleLuma(uv - vec2(0.0, dy)))
  );
  float minWide = min(
    min(sampleLuma(uv + vec2(dx * 7.0, 0.0)), sampleLuma(uv - vec2(dx * 7.0, 0.0))),
    min(sampleLuma(uv + vec2(0.0, dy * 2.4)), sampleLuma(uv - vec2(0.0, dy * 2.4)))
  );

  // 猫身像素（排除背景纯白 1.0）
  bool inFrame = uv.x >= 0.0 && uv.x <= 1.0 && uv.y >= 0.0 && uv.y <= 1.0;
  float catSolid = inFrame ? (1.0 - smoothstep(0.955, 0.992, min(luma, minNeigh))) : 0.0;
  float catHalo = inFrame ? (1.0 - smoothstep(0.950, 0.990, minWide)) : 0.0;

  // ── 1) 高细节猫体扫描线厚度：白毛轻盈细线保留绒毛层次，眼鼻/:3嘴角/耳窝/爪趾清晰锐利 ──
  float catThick = 0.0;
  if (uDark < 0.5) {
    if (luma < 0.25) {
      // 亮黑圆眼（含眼内微高光点自动透白！）与小巧心形鼻
      catThick = mix(0.48, 0.31, clamp(luma / 0.25, 0.0, 1.0));
    } else if (luma < 0.52) {
      // 耳窝阴影、:3 嘴角细线、爪趾缝与微阴影
      catThick = mix(0.31, 0.175, (luma - 0.25) / 0.27);
    } else {
      // 蓬松白毛柔和立体层次（最大 35% 黑线、65%+ 明亮白隙，毛绒细节饱满不糊不灰）
      catThick = smoothstep(0.955, 0.52, luma) * 0.175;
    }
  } else {
    // 夜间模式：月白细腻横条呈现完整毛绒立体感，亮黑眼鼻保持深黑空洞与微高光
    if (catSolid > 0.1) {
      if (luma < 0.22) {
        catThick = 0.02;
      } else {
        catThick = smoothstep(0.22, 0.95, luma) * 0.235;
      }
    }
  }

  // ── 2) 右上摄影棚暗幕线条（精确还原原片 2px/10px = 20% 线宽 + 阶梯参差左缘）──
  float rowRand = hash11(rowId * 2.37 + 5.13);
  float rowJitter = (rowRand - 0.5) * 0.055;
  float curtainEdge = 0.58
    - 0.16 * smoothstep(0.44, 0.92, rowY)
    + 0.15 * smoothstep(0.52, 0.34, rowY)
    + 0.025 * sin(rowY * 5.0 + uTime * 0.6)
    + rowJitter;
  curtainEdge = mix(curtainEdge, curtainEdge + 0.09, uMobile);
  float inCurtain = step(curtainEdge, qx);
  float curtainBand = smoothstep(0.35, 0.42, rowY) * (1.0 - smoothstep(0.92, 0.96, rowY));
  // 猫身及白色绒边清晰切开暗幕，形成原片标志性的亮白猫耳/白尾剪影
  float curtainMask = inCurtain * curtainBand * (1.0 - clamp(catSolid * 1.15 + catHalo * 0.50, 0.0, 1.0));
  float curtainThick = mix(0.098, 0.078, uDark) * curtainMask;

  // ── 3) 脚底窄带水平地影向右贯通视口边缘（精确对齐爪底水平基线）──
  float floorBand = smoothstep(0.110, 0.132, rowY) * (1.0 - smoothstep(0.175, 0.200, rowY));
  float floorStart = mix(0.43, 0.35, uMobile) + (rowRand - 0.5) * 0.04;
  float floorMask = step(floorStart, qx) * floorBand * (1.0 - catSolid * 0.90);
  float floorThick = mix(0.102, 0.078, uDark) * floorMask * (0.72 + 0.28 * (1.0 - abs(rowY - 0.154) / 0.048));

  float halfThick = max(catThick, max(curtainThick, floorThick));

  float aa = max(0.028, 0.52 * rows / res.y);
  float bar = 1.0 - smoothstep(halfThick - aa, halfThick + aa, abs(cellY));
  if (halfThick < 0.015) bar = 0.0;

  vec3 inkColor = mix(vec3(0.055, 0.060, 0.072), vec3(0.90, 0.915, 0.95), uDark);
  // 白猫亮面在浅色模式下自带柔白底层以遮住背景暗幕，背景区域全透明透出水波
  vec3 bodyBase = mix(vec3(0.985, 0.987, 0.990), vec3(0.095, 0.100, 0.115), uDark);
  float bodyBgAlpha = (uDark < 0.5 ? catSolid * 0.92 : catSolid * 0.82) * step(0.18, rowY);

  float outAlpha = clamp(max(bodyBgAlpha, bar), 0.0, 1.0);
  vec3 outColor = mix(bodyBase, inkColor, clamp(bar / max(outAlpha, 1e-4), 0.0, 1.0));

  float edgeFade = smoothstep(0.0, 0.015, vUv.y) * smoothstep(1.0, 0.985, vUv.y);
  outAlpha *= edgeFade;

  gl_FragColor = vec4(outColor * outAlpha, outAlpha);
}
`;function ie(t,r,m){const i=t.createShader(r);return i?(t.shaderSource(i,m),t.compileShader(i),t.getShaderParameter(i,t.COMPILE_STATUS)?i:(t.deleteShader(i),null)):null}function me(t,r){const m=ie(t,t.VERTEX_SHADER,ce),i=ie(t,t.FRAGMENT_SHADER,r);if(!m||!i)return m&&t.deleteShader(m),i&&t.deleteShader(i),null;const c=t.createProgram();return c?(t.attachShader(c,m),t.attachShader(c,i),t.linkProgram(c),t.deleteShader(m),t.deleteShader(i),t.getProgramParameter(c,t.LINK_STATUS)?c:(t.deleteProgram(c),null)):(t.deleteShader(m),t.deleteShader(i),null)}function ne(){const t=document.documentElement.getAttribute("data-theme");return t==="dark"?!0:t==="light"?!1:!!(window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches)}function pe({title:t,subtitle:r,bio:m,mediaUrl:i}){const c=E.useRef(null),u=E.useRef(null),R=E.useMemo(()=>se(t),[t]),I=E.useMemo(()=>Math.max(...R.map(n=>n.length),4),[R]),y=E.useMemo(()=>{const n=r.trim(),d=m.trim();return n&&d&&n.length<18&&d!==n?`${n} ${d}`:n||d},[r,m]),j=E.useMemo(()=>{const n=(i||"").trim();return n||re("/brand/bohe-scan-cat.mp4?v=2.21.0")},[i]),z=E.useMemo(()=>re("/brand/bohe-scan-cat.webp?v=2.21.0"),[]);E.useEffect(()=>{const n=u.current,d=c.current;if(!n||!d)return;const w={alpha:!0,antialias:!1,depth:!1,stencil:!1,premultipliedAlpha:!0,preserveDrawingBuffer:!1,powerPreference:"default"},e=n.getContext("webgl2",w)||n.getContext("webgl",w);if(!e)return;const l=me(e,ue);if(!l)return;const C=e.createBuffer();e.bindBuffer(e.ARRAY_BUFFER,C),e.bufferData(e.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,-1,1,1,-1,1,1]),e.STATIC_DRAW);const h={aPos:e.getAttribLocation(l,"aPos"),uTex:e.getUniformLocation(l,"uTex"),uResolution:e.getUniformLocation(l,"uResolution"),uMediaSize:e.getUniformLocation(l,"uMediaSize"),uTime:e.getUniformLocation(l,"uTime"),uPointer:e.getUniformLocation(l,"uPointer"),uDark:e.getUniformLocation(l,"uDark"),uMobile:e.getUniformLocation(l,"uMobile"),uReady:e.getUniformLocation(l,"uReady")},M=e.createTexture();e.bindTexture(e.TEXTURE_2D,M),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_WRAP_S,e.CLAMP_TO_EDGE),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_WRAP_T,e.CLAMP_TO_EDGE),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_MIN_FILTER,e.LINEAR),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_MAG_FILTER,e.LINEAR);const v=!!(window.matchMedia&&window.matchMedia("(prefers-reduced-motion: reduce)").matches);let s=null,_=!1,$=!1,A=768,S=560,L=1,k=1,P=ne()?1:0,U=P,Y=0,X=0,W=0,H=0,D=!0,B=!document.hidden,p=0,x=!1,g=0,F=0;const N=o=>{if(!(x||!M))try{e.bindTexture(e.TEXTURE_2D,M),e.pixelStorei(e.UNPACK_FLIP_Y_WEBGL,1),e.texImage2D(e.TEXTURE_2D,0,e.RGBA,e.RGBA,e.UNSIGNED_BYTE,o),$=!0}catch{}},T=o=>{x||(s&&_&&s.readyState>=2&&s.videoWidth>0&&(A=s.videoWidth,S=s.videoHeight,N(s)),e.viewport(0,0,L,k),e.clearColor(0,0,0,0),e.clear(e.COLOR_BUFFER_BIT),e.bindBuffer(e.ARRAY_BUFFER,C),e.useProgram(l),e.enableVertexAttribArray(h.aPos),e.vertexAttribPointer(h.aPos,2,e.FLOAT,!1,0,0),e.activeTexture(e.TEXTURE0),e.bindTexture(e.TEXTURE_2D,M),e.uniform1i(h.uTex,0),e.uniform2f(h.uResolution,L,k),e.uniform2f(h.uMediaSize,A,S),e.uniform1f(h.uTime,o),e.uniform2f(h.uPointer,W,H),e.uniform1f(h.uDark,U),e.uniform1f(h.uMobile,window.innerWidth<=760?1:0),e.uniform1f(h.uReady,$?1:0),e.drawArrays(e.TRIANGLES,0,6))};if(le(j)){const o=new Image;o.crossOrigin="anonymous",o.decoding="async",o.onload=()=>{x||_||(A=o.naturalWidth||1024,S=o.naturalHeight||1024,N(o),T(g))},o.src=z;const a=document.createElement("video");a.crossOrigin="anonymous",a.muted=!0,a.defaultMuted=!0,a.loop=!0,a.playsInline=!0,a.setAttribute("playsinline",""),a.setAttribute("webkit-playsinline",""),a.autoplay=!v,a.preload="auto";const b=()=>{x||a.videoWidth>0&&(A=a.videoWidth,S=a.videoHeight,_=!0,N(a),T(g),!v&&D&&B&&a.play().catch(()=>{}))};a.addEventListener("loadeddata",b),a.addEventListener("canplay",b),a.onerror=()=>{_=!1},s=a,a.src=j,a.load()}else{const o=new Image;o.crossOrigin="anonymous",o.decoding="async",o.onload=()=>{x||(A=o.naturalWidth||1024,S=o.naturalHeight||1024,N(o),T(g))},o.src=j}const q=()=>{const o=d.getBoundingClientRect(),a=Math.min(window.devicePixelRatio||1,1.5),b=Math.max(2,Math.round(o.width*a)),oe=Math.max(2,Math.round(o.height*a));(b!==L||oe!==k)&&(L=b,k=oe,n.width=L,n.height=k)},O=()=>{if(p&&(cancelAnimationFrame(p),p=0),s&&!s.paused)try{s.pause()}catch{}F=0},J=o=>{if(p=0,x||!D||!B)return;const a=F?Math.min(.05,Math.max(.001,(o-F)/1e3)):.016;F=o,g+=a,W+=(Y-W)*Math.min(1,a*5),H+=(X-H)*Math.min(1,a*5),U+=(P-U)*Math.min(1,a*10),T(g),v||(p=requestAnimationFrame(J))},G=()=>{if(!(x||p||!D||!B)){if(v){U=P,T(0);return}s&&_&&s.paused&&s.play().catch(()=>{}),F=0,p=requestAnimationFrame(J)}};q(),T(0),G();const K=new ResizeObserver(()=>{q(),(v||!p)&&T(v?0:g)});K.observe(d);const Q=new IntersectionObserver(o=>{D=o.some(a=>a.isIntersecting),D?G():O()},{threshold:.02});Q.observe(d);const Z=()=>{B=!document.hidden,B?G():O()};document.addEventListener("visibilitychange",Z);const ee=o=>{if(o.pointerType!=="mouse")return;const a=o.clientX/Math.max(window.innerWidth,1)*2-1,b=o.clientY/Math.max(window.innerHeight,1)*2-1;Y=Math.max(-1,Math.min(1,a)),X=Math.max(-1,Math.min(1,b))},te=()=>{Y=0,X=0};window.addEventListener("pointermove",ee,{passive:!0}),document.addEventListener("mouseleave",te,{passive:!0});const ae=new MutationObserver(()=>{P=ne()?1:0,(v||!p)&&(U=P,T(v?0:g))});return ae.observe(document.documentElement,{attributes:!0,attributeFilter:["data-theme"]}),()=>{if(x=!0,O(),K.disconnect(),Q.disconnect(),ae.disconnect(),document.removeEventListener("visibilitychange",Z),window.removeEventListener("pointermove",ee),document.removeEventListener("mouseleave",te),s){try{s.pause(),s.removeAttribute("src"),s.load()}catch{}s=null}try{M&&e.deleteTexture(M),e.deleteBuffer(C),e.deleteProgram(l)}catch{}}},[j,z]);let V=0;return f.jsxs("div",{className:"px-hero",style:{"--px-title-scale":Math.min(1,7.6/I)},"data-px-hero":!0,children:[f.jsxs("div",{className:"px-hero__copy",children:[f.jsxs("h1",{id:"intro-title",className:"px-hero__title",children:[f.jsx("span",{className:"px-hero__sr",children:t}),f.jsx("span",{className:"px-hero__title-lines","aria-hidden":"true",children:R.map((n,d)=>f.jsx("span",{className:"px-hero__line",children:Array.from(n).map((w,e)=>{const l=V;return V+=1,f.jsx("span",{className:`px-glyph${w===" "?" is-space":""}`,style:{"--gi":l},children:w===" "?" ":w},`${e}-${w}`)})},`${d}-${n}`))})]}),y?f.jsx("div",{className:"px-hero__bottom",children:f.jsx("p",{className:"px-hero__desc",children:y})}):null]}),f.jsx("div",{className:"px-hero__art",ref:c,"aria-hidden":"true",children:f.jsx("canvas",{className:"px-cat-canvas",ref:u})})]})}export{pe as HeroPixelScan};
