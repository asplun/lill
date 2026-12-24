import{r as P,j as ce}from"./vendor-react-BVYPzKp3.js";import{U as be}from"./home-shared-baKZ3u4f.js";const Ee=`
attribute vec2 a_position;
varying vec2 v_uv;
void main() {
  v_uv = a_position * .5 + .5;
  gl_Position = vec4(a_position, 0., 1.);
}`,_e=`
#ifdef USE_CHROMATIC_DERIVATIVES
#extension GL_OES_standard_derivatives : enable
#endif
#ifdef USE_CHROMATIC_TEXTURE_LOD
#extension GL_EXT_shader_texture_lod : enable
#endif
precision highp float;
varying vec2 v_uv;
uniform vec2 u_size;
uniform vec2 u_resolution;
uniform vec2 u_grid;
uniform float u_gap;
uniform float u_time;
uniform float u_phase;
uniform float u_feather;
uniform float u_projectionScale;
uniform float u_centerProjectionScale;
uniform float u_borderRadius;
uniform float u_intensity;
uniform float u_grain;
uniform float u_spread;
uniform float u_seed;
uniform vec3 u_color;
uniform float u_colorMode;
uniform vec3 u_color2;
uniform vec3 u_color3;
uniform sampler2D u_field;
uniform float u_hover;
uniform float u_hoverEffect;
uniform vec2 u_hoverPosition;

float hash(vec3 p) {
  p = fract(p * .1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}
vec3 hsv(vec3 c) {
  vec3 p = abs(fract(c.xxx + vec3(0., 2./3., 1./3.)) * 6. - 3.);
  return c.z * mix(vec3(1.), clamp(p - 1., 0., 1.), c.y);
}
vec3 rgbToHsv(vec3 c) {
  vec4 k = vec4(0., -1./3., 2./3., -1.);
  vec4 p = mix(vec4(c.bg, k.wz), vec4(c.gb, k.xy), step(c.b, c.g));
  vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
  float d = q.x - min(q.w, q.y);
  return vec3(abs(q.z + (q.w - q.y) / (6. * d + 1.e-8)), d / (q.x + 1.e-8), q.x);
}
mat2 rotate(float a) { return mat2(cos(a), -sin(a), sin(a), cos(a)); }

vec3 rotatedField(vec2 source, float t, float tile) {
  vec2 uv = source * vec2(3.14159265, 1.57079633);
  vec3 sphere = vec3(cos(uv.y) * sin(uv.x), sin(uv.y), cos(uv.y) * cos(uv.x));
  sphere.xy = rotate(sin(t * .22 + tile * 3.1) * .55) * sphere.xy;
  sphere.yz = rotate(sin(t * .18 + tile * 2.4) * .55) * sphere.yz;
  sphere.xz = rotate(t * .16 + tile * 6.28) * sphere.xz;
  vec2 fieldUv = vec2(atan(sphere.x, sphere.z) / 6.283185 + .5, asin(clamp(sphere.y, -1., 1.)) / 3.141593 + .5);
#ifdef USE_CHROMATIC_TEXTURE_LOD
  // Longitude wraps from 1 to 0 on the back meridian. Implicit derivatives see
  // that as a full-texture jump and pick the smallest mip, drawing dotted seams,
  // so select the mip from the wrapped (true) longitude change instead.
  vec2 dx = dFdx(fieldUv);
  vec2 dy = dFdy(fieldUv);
  dx.x -= floor(dx.x + .5);
  dy.x -= floor(dy.x + .5);
  return texture2DGradEXT(u_field, fieldUv, dx, dy).rgb;
#else
  return texture2D(u_field, fieldUv).rgb;
#endif
}
vec3 blurredField(vec2 source, float t, float tile) {
  // Blur the rotated field in the unprojected plane so compressed edges
  // remain soft after projection.
  float b = .045;
  vec3 c = rotatedField(source, t, tile) * .28;
  c += (rotatedField(source + vec2(b,0), t, tile) + rotatedField(source - vec2(b,0), t, tile)
    + rotatedField(source + vec2(0,b), t, tile) + rotatedField(source - vec2(0,b), t, tile)) * .12;
  c += (rotatedField(source + vec2(b,b), t, tile) + rotatedField(source - vec2(b,b), t, tile)
    + rotatedField(source + vec2(b,-b), t, tile) + rotatedField(source + vec2(-b,b), t, tile)) * .06;
  return c;
}
vec2 projectedSource(vec2 p, float fov) {
  vec2 angle = p * fov;
  float longitude = clamp(angle.x, -1.565, 1.565);
  float latitude = clamp(angle.y, -1.565, 1.565);
  return vec2(tan(longitude), tan(latitude) / max(.005, cos(longitude))) / tan(fov);
}
vec2 contourExtent() {
  vec2 halfSize = max(vec2(2.), (u_size / u_grid - u_gap) * .5);
  return halfSize / min(halfSize.x, halfSize.y);
}
float contourRadius(vec2 p) {
  // Intersect a ray with circular corners in physical coordinates. A wide
  // button retains straight sides and round end caps instead of becoming an ellipse.
  vec2 direction = abs(p) / max(length(p), .000001);
  vec2 extent = contourExtent();
  vec2 center = extent - u_borderRadius;
  if (direction.y * extent.x <= direction.x * center.y)
    return extent.x / max(direction.x, .000001);
  if (direction.x * extent.y <= direction.y * center.x)
    return extent.y / max(direction.y, .000001);
  float cross = direction.x * center.y - direction.y * center.x;
  return dot(direction, center)
    + sqrt(max(u_borderRadius * u_borderRadius - cross * cross, 0.));
}
float contourBoundary(vec2 p) {
  if (u_borderRadius < 0.) return max(abs(p.x), abs(p.y));
  vec2 physical = p * contourExtent();
  return length(physical) / max(contourRadius(physical), .000001);
}
vec2 materialSource(vec2 p, float fov, float centerFov) {
  if (u_borderRadius >= 0.) {
    // Project from the actual contour instead of clipping a square field.
    // Every point on the rounded/circular edge reaches the same source rim.
    float radius = contourBoundary(p);
    float angle = mix(centerFov, fov, smoothstep(.8, .95, radius));
    float projected = tan(min(radius * angle, 1.565)) / tan(angle);
    return p / max(length(p), .000001) * projected;
  }
  // The face can keep its own projection, which sets how the central gradient
  // moves, while the rim reflections keep the outer projection.
  float rim = smoothstep(.8, .95, max(abs(p.x), abs(p.y)));
  return mix(projectedSource(p, centerFov), projectedSource(p, fov), rim);
}
float projectedBoundary(vec2 p, float fov, float centerFov) {
  vec2 source = materialSource(p, fov, centerFov);
  return u_borderRadius < 0. ? max(abs(source.x), abs(source.y)) : length(source);
}
void main() {
  vec2 cellSize = u_size / u_grid;
  vec2 pixel = vec2(v_uv.x, 1. - v_uv.y) * u_size;
  vec2 id = floor(pixel / cellSize);
  vec2 halfSize = max(vec2(2.), (cellSize - u_gap) * .5);
  vec2 p = (mod(pixel, cellSize) - cellSize * .5) / halfSize;
  float tile = fract(dot(id, vec2(.754877666, .569840296)) + u_seed * .1031);
  float t = u_time + u_phase * 6.283185;
  if (u_hoverEffect > 1.5 && u_hoverEffect < 2.5) t += u_hover * 1.25;

  // Inverse of AE's Plane to Sphere: a 174 degree flat plane is mapped into
  // an equirectangular 360 x 180 degree frame. Most source pixels compress
  // into the perimeter; the colored rim is the projected field itself.
  float fov = radians(u_projectionScale * .5);
  float centerFov = radians(u_centerProjectionScale * .5);
  vec2 source = materialSource(p, fov, centerFov);
  float boundary = u_borderRadius < 0. ? max(abs(source.x), abs(source.y)) : length(source);
  float boxBoundary = contourBoundary(p);
  float edgeWidth;
  float boxWidth;
#ifdef USE_CHROMATIC_DERIVATIVES
  edgeWidth = fwidth(boundary);
  boxWidth = fwidth(boxBoundary);
#else
  // Match one framebuffer pixel even on devices without shader derivatives.
  vec2 dp = u_size / u_resolution / halfSize;
  vec2 dx = vec2(dp.x * .5, 0.);
  vec2 dy = vec2(0., dp.y * .5);
  edgeWidth = abs(projectedBoundary(p + dx, fov, centerFov) - projectedBoundary(p - dx, fov, centerFov))
    + abs(projectedBoundary(p + dy, fov, centerFov) - projectedBoundary(p - dy, fov, centerFov));
  boxWidth = abs(contourBoundary(p + dx) - contourBoundary(p - dx))
    + abs(contourBoundary(p + dy) - contourBoundary(p - dy));
#endif
  edgeWidth = max(edgeWidth, .0001);
  boxWidth = max(boxWidth, .0001);
  float feather = clamp(u_feather / 360., .001, 1.);
  // Integrate coverage across the pixel footprint instead of cutting a
  // subpixel contour. Feather still controls the material's inner softness.
  float opacity = 1. - smoothstep(1. - feather - edgeWidth * .5, 1. + edgeWidth * .5, boundary);
  opacity *= 1. - smoothstep(1. - boxWidth * .5, 1. + boxWidth * .5, boxBoundary);

  // Rotate the already colored, softened source as a panoramic field, just
  // as VR Rotate Sphere precedes the Plane to Sphere adjustment layer.
  vec2 sampleSource = source;
  if (u_hoverEffect > 2.5) sampleSource -= u_hoverPosition * u_hover * .18;
  vec3 sourceColor = blurredField(sampleSource, t, tile);
  float intensity = u_intensity;
  if (u_hoverEffect > .5 && u_hoverEffect < 1.5) intensity *= 1. + u_hover * .3;
  if (u_hoverEffect > 2.5) {
    vec2 light = p - u_hoverPosition;
    intensity *= 1. + u_hover * .4 * exp(-dot(light, light) * 3.);
  }
  vec3 sourceHsv = rgbToHsv(sourceColor);
  vec3 base = rgbToHsv(u_color);
  float hue = sourceHsv.x + base.x - .81 + tile * u_spread + t * .075;
  vec3 color = hsv(vec3(hue, sourceHsv.y * base.y, min(1., sourceHsv.z * 1.75 * intensity * base.z)));
  if (u_colorMode < 2.5) {
    vec3 palette = u_color;
    if (u_colorMode > .5) {
      // Change the whole material's tint over time. Spatial coordinates
      // affect the reflections, never the selected palette's color.
      float flow = .5 - .5 * cos((tile * u_spread + t * .075) * 6.283185);
      palette = mix(u_color, u_color2, flow);
      if (u_colorMode > 1.5) {
        palette = flow < .5
          ? mix(u_color, u_color2, flow * 2.)
          : mix(u_color2, u_color3, flow * 2. - 1.);
      }
    }
    vec3 paletteHsv = rgbToHsv(palette);
    color = hsv(vec3(paletteHsv.xy, min(1., sourceHsv.z * 1.75 * intensity * paletteHsv.z)));
  }
  color += (hash(vec3(floor(pixel * 1.5), u_seed)) - .5) * u_grain * (.1 + length(color) * .15);
  gl_FragColor = vec4(max(color, 0.) * opacity, opacity);
}`,ve=128,ie={hue:{mean:.83,deviation:.05},saturation:{mean:.988,deviation:.03},value:[[0,.024],[.05,.078],[.25,.157],[.5,.243],[.75,.325],[.9,.4],[.97,.459],[.995,.506],[1,.533]]};function de(t,a,n){let c=t*374761393+a*668265263+n*2147483647|0;return c=Math.imul(c^c>>>13,1274126177),c^=c>>>16,(c>>>0)/4294967295}function ge(t,a,n,c){const s=Math.floor(t),r=Math.floor(a),u=t-s,i=a-r,b=u*u*u*(u*(u*6-15)+10),g=i*i*i*(i*(i*6-15)+10),E=x=>(x%n+n)%n,m=de(E(s),r,c),d=de(E(s+1),r,c),f=de(E(s),r+1,c),e=de(E(s+1),r+1,c);return m+(d-m)*b+(f-m)*g+(m-d-f+e)*b*g}function fe(t,a,n,c){const s=new Float32Array(t*t);for(let r=0;r<t;r++)for(let u=0;u<t;u++){let i=0,b=1,g=0;for(let E=0;E<n;E++){const m=a<<E;i+=b*ge(u/t*m,r/t*(m/2),m,c+E*97),g+=b,b*=.5}s[r*t+u]=i/g}return s}function ye(t,a){const n=Array.from(t.keys()).sort((s,r)=>t[s]-t[r]),c=new Float32Array(t.length);return n.forEach((s,r)=>{const u=r/(t.length-1);let i=1;for(;i<a.length-1&&a[i][0]<u;)i++;const[b,g]=a[i-1],[E,m]=a[i];c[s]=g+(u-b)/Math.max(1e-6,E-b)*(m-g)}),c}function xe(t,a,n){let c=0;for(const i of t)c+=i;const s=c/t.length;let r=0;for(const i of t)r+=(i-s)**2;const u=Math.sqrt(r/t.length)||1;return t.map(i=>a+(i-s)/u*n)}function Me(t,a,n){const c=Math.floor(t*6),s=t*6-c,r=n*(1-a),u=n*(1-s*a),i=n*(1-(1-s)*a);switch((c%6+6)%6){case 0:return[n,i,r];case 1:return[u,n,r];case 2:return[r,n,i];case 3:return[r,u,n];case 4:return[i,r,n];default:return[n,r,u]}}let he=null;function Re(){if(he)return he;const t=ve,a=ye(fe(t,4,4,11),ie.value),n=xe(fe(t,3,3,29),ie.hue.mean,ie.hue.deviation),c=xe(fe(t,5,2,53),ie.saturation.mean,ie.saturation.deviation),s=new Uint8Array(t*t*4);for(let r=0;r<t*t;r++){const[u,i,b]=Me((n[r]%1+1)%1,Math.min(1,Math.max(.8,c[r])),a[r]);s[r*4]=Math.round(u*255),s[r*4+1]=Math.round(i*255),s[r*4+2]=Math.round(b*255),s[r*4+3]=255}return he=s,s}const Te=["fixed","gradient-2","gradient-3","spectrum"],Se=["none","brighten","flow","spotlight"],pe={color:"#b126ff",colorMode:"spectrum",color2:"#ff177c",color3:"#35d3ff",fixedColor:!1,speed:.7,paused:!1,phase:0,feather:95,projectionScale:174,intensity:1.15,grain:.035,seed:7},A=(t,a,n,c)=>Math.min(c,Math.max(n,Number.isFinite(t)?t:a)),me=t=>{let a=t.replace(/^#/,"");return/^[\da-f]{3}$/i.test(a)&&(a=Array.from(a,n=>n+n).join("")),/^[\da-f]{6}$/i.test(a)||(a="b126ff"),[0,2,4].map(n=>parseInt(a.slice(n,n+2),16)/255)};function Ae({columns:t=1,rows:a=1,gap:n=0,colorSpread:c=0,centerProjectionScale:s,borderRadius:r,hoverEffect:u="none",...i}){const b=P.useRef(null),g=P.useRef(null),E=()=>({...pe,...Object.fromEntries(Object.entries(i).filter(([,d])=>d!==void 0)),colorMode:i.colorMode??(i.fixedColor?"fixed":"spectrum"),columns:t,rows:a,gap:n,colorSpread:c,centerProjectionScale:s,borderRadius:r,hoverEffect:u}),m=P.useRef(E());return P.useEffect(()=>{m.current=E(),g.current?.()}),P.useEffect(()=>{const d=b.current,f=d.parentElement instanceof HTMLButtonElement?d.parentElement:null,e=d.getContext("webgl",{alpha:!0,premultipliedAlpha:!0,antialias:!1});if(!e)return;let x=null,G=null,B=null,V=null,U=null,se=!1,h={},F=0,X=0,le=0,L=0,N=0,W=!1,q=!1,K=[0,0],$=!0,l=!1,y=!1,v=1,M=1;const S=matchMedia("(prefers-reduced-motion: reduce)"),z=(o,T)=>{const j=e.createShader(o);return e.shaderSource(j,T),e.compileShader(j),e.getShaderParameter(j,e.COMPILE_STATUS)?j:(e.deleteShader(j),null)},I=()=>{e.deleteBuffer(G),e.deleteProgram(x),e.deleteShader(B),e.deleteShader(V),e.deleteTexture(U),G=null,x=null,B=null,V=null,U=null},Y=()=>{B=z(e.VERTEX_SHADER,Ee);const o=!!e.getExtension("OES_standard_derivatives");y=o&&!!e.getExtension("EXT_shader_texture_lod");const T=(o?`#define USE_CHROMATIC_DERIVATIVES
`:"")+(y?`#define USE_CHROMATIC_TEXTURE_LOD
`:"");if(V=z(e.FRAGMENT_SHADER,T+_e),!B||!V){I();return}if(x=e.createProgram(),e.attachShader(x,B),e.attachShader(x,V),e.linkProgram(x),!e.getProgramParameter(x,e.LINK_STATUS)){I();return}e.useProgram(x),G=e.createBuffer(),e.bindBuffer(e.ARRAY_BUFFER,G),e.bufferData(e.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,-1,1,1,-1,1,1]),e.STATIC_DRAW);const j=e.getAttribLocation(x,"a_position");e.enableVertexAttribArray(j),e.vertexAttribPointer(j,2,e.FLOAT,!1,0,0),U=e.createTexture(),e.bindTexture(e.TEXTURE_2D,U),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_MIN_FILTER,e.LINEAR),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_MAG_FILTER,e.LINEAR),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_WRAP_S,e.REPEAT),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_WRAP_T,e.CLAMP_TO_EDGE),e.texImage2D(e.TEXTURE_2D,0,e.RGBA,1,1,0,e.RGBA,e.UNSIGNED_BYTE,new Uint8Array([20,0,35,255])),h=Object.fromEntries(["size","resolution","grid","gap","time","phase","feather","projectionScale","centerProjectionScale","borderRadius","intensity","grain","spread","seed","color","colorMode","color2","color3","field","hover","hoverEffect","hoverPosition"].map(ee=>[ee,e.getUniformLocation(x,`u_${ee}`)])),ue()},k=()=>!!x&&!l&&$&&!document.hidden&&!S.matches&&(!m.current.paused&&m.current.speed!==0||Math.abs(N-L)>.001),C=()=>{if(!x||l)return;const o=m.current,T=Math.round(A(o.columns,1,1,24)),j=Math.round(A(o.rows,1,1,24));e.viewport(0,0,d.width,d.height),e.uniform2f(h.size,v,M),e.uniform2f(h.resolution,d.width,d.height),e.uniform2f(h.grid,T,j),e.uniform1f(h.gap,A(o.gap,0,0,Math.max(0,Math.min(v/T,M/j)-4))),e.uniform1f(h.time,le),e.uniform1f(h.hover,f?.disabled||o.hoverEffect==="none"?0:L),e.uniform1f(h.hoverEffect,Math.max(0,Se.indexOf(o.hoverEffect))),e.uniform2f(h.hoverPosition,...K),e.uniform1f(h.phase,A(o.phase,0,-1e3,1e3)),e.uniform1f(h.feather,A(o.feather,95,0,100));const ee=A(o.projectionScale,174,90,179.5);e.uniform1f(h.projectionScale,ee),e.uniform1f(h.centerProjectionScale,A(o.centerProjectionScale??ee,ee,90,179.5)),e.uniform1f(h.borderRadius,o.borderRadius===void 0?-1:A(o.borderRadius,50,0,50)/50),e.uniform1f(h.intensity,A(o.intensity,1.15,0,3)),e.uniform1f(h.grain,A(o.grain,.035,0,.5)),e.uniform1f(h.spread,A(o.colorSpread,0,0,2)),e.uniform1f(h.seed,A(o.seed,7,0,65535)),e.uniform3fv(h.color,me(o.color)),e.uniform1f(h.colorMode,Te.indexOf(o.colorMode)),e.uniform3fv(h.color2,me(o.color2)),e.uniform3fv(h.color3,me(o.color3)),e.activeTexture(e.TEXTURE0),e.bindTexture(e.TEXTURE_2D,U),e.uniform1i(h.field,0),e.drawArrays(e.TRIANGLES,0,6)},J=o=>{if(F=0,!k()){X=0;return}if(X){const T=Math.min((o-X)/1e3,.1);m.current.paused||(le+=T*A(m.current.speed,.7,0,4)),L+=(N-L)*(1-Math.exp(-T*14)),Math.abs(N-L)<=.001&&(L=N)}X=o,C(),k()&&(F=requestAnimationFrame(J))},te=()=>{N=f&&!f.disabled&&m.current.hoverEffect!=="none"&&(W||q)?1:0,(S.matches||m.current.hoverEffect==="none"||f?.disabled)&&(L=N)},Q=()=>{te(),F||(X=0,C(),k()&&(F=requestAnimationFrame(J)))},re=o=>{o.pointerType!=="touch"&&(W=!0,Q())},D=()=>{W=!1,Q()},Z=()=>{q=!!f?.matches(":focus-visible"),q&&(K=[0,0]),Q()},oe=()=>{q=!1,Q()},w=o=>{if(!f||f.disabled||o.pointerType==="touch"||m.current.hoverEffect!=="spotlight")return;const T=f.getBoundingClientRect();K=[Math.max(-1,Math.min(1,(o.clientX-T.left)/Math.max(1,T.width)*2-1)),Math.max(-1,Math.min(1,(o.clientY-T.top)/Math.max(1,T.height)*2-1))],F||C()},_=()=>{cancelAnimationFrame(F),F=0,X=0,te(),C(),k()&&(F=requestAnimationFrame(J))},H=()=>{v=Math.max(1,d.clientWidth),M=Math.max(1,d.clientHeight);const o=Math.min(devicePixelRatio||1,2,Math.sqrt(15e5/(v*M)));d.width=Math.max(1,Math.round(v*o)),d.height=Math.max(1,Math.round(M*o)),_()},ne=o=>{o.preventDefault(),l=!0,cancelAnimationFrame(F),delete d.dataset.renderer},ae=()=>{l=!1,I(),Y(),H()};function ue(){se||l||!x||!U||(e.bindTexture(e.TEXTURE_2D,U),e.texImage2D(e.TEXTURE_2D,0,e.RGBA,ve,ve,0,e.RGBA,e.UNSIGNED_BYTE,Re()),y&&(e.generateMipmap(e.TEXTURE_2D),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_MIN_FILTER,e.LINEAR_MIPMAP_LINEAR)),d.dataset.renderer="webgl",_())}Y(),f?.addEventListener("pointerenter",re),f?.addEventListener("pointerleave",D),f?.addEventListener("pointercancel",D),f?.addEventListener("pointermove",w),f?.addEventListener("focus",Z),f?.addEventListener("blur",oe);const O=new ResizeObserver(H);O.observe(d);const R=new IntersectionObserver(([o])=>{$=o.isIntersecting,_()});return R.observe(d),document.addEventListener("visibilitychange",_),S.addEventListener("change",_),d.addEventListener("webglcontextlost",ne),d.addEventListener("webglcontextrestored",ae),g.current=_,H(),()=>{se=!0,g.current=null,cancelAnimationFrame(F),O.disconnect(),R.disconnect(),document.removeEventListener("visibilitychange",_),S.removeEventListener("change",_),d.removeEventListener("webglcontextlost",ne),d.removeEventListener("webglcontextrestored",ae),delete d.dataset.renderer,I(),f?.removeEventListener("pointerenter",re),f?.removeEventListener("pointerleave",D),f?.removeEventListener("pointercancel",D),f?.removeEventListener("pointermove",w),f?.removeEventListener("focus",Z),f?.removeEventListener("blur",oe)}},[]),ce.jsx("canvas",{ref:b,className:"chromatic-surface","aria-hidden":"true"})}const p={...pe,feather:100,projectionScale:174.7,intensity:1.4,grain:.105,borderRadius:50,hoverEffect:"brighten",entrance:"blur-up",entranceSpeed:1,entranceBlur:10,entranceDistance:20,entranceScale:.65};function Fe(t,a,n=!1){const c=Math.min(50,Math.max(0,Number.isFinite(a)?a:p.borderRadius)),s=i=>Math.SQRT2*(1-i/50)+i/50,r=s(c)/s(p.borderRadius),u=Math.min(179.5,Math.max(90,Number.isFinite(t)?t:174.7))*Math.PI/360;return Math.min(179.5,Math.max(90,Math.atan(Math.tan(u)*(n?1/r:r))*360/Math.PI))}const Le=P.forwardRef(function({children:a="Get started",className:n="",type:c="button",color:s=p.color,colorMode:r,color2:u=p.color2,color3:i=p.color3,fixedColor:b,speed:g,paused:E,phase:m,feather:d=p.feather,projectionScale:f=p.projectionScale,intensity:e=p.intensity,grain:x=p.grain,borderRadius:G=p.borderRadius,hoverEffect:B=p.hoverEffect,entrance:V=p.entrance,entranceSpeed:U=p.entranceSpeed,entranceBlur:se=p.entranceBlur,entranceDistance:h=p.entranceDistance,entranceScale:F=p.entranceScale,seed:X,style:le,...L},N){const W=P.useRef(null);P.useImperativeHandle(N,()=>W.current,[]),P.useEffect(()=>{const l=W.current,y=()=>{l.style.setProperty("--chromatic-button-short-side",`${Math.min(l.clientWidth,l.clientHeight)}px`)};y();const v=new ResizeObserver(y);return v.observe(l),()=>v.disconnect()},[]),P.useEffect(()=>{if(B!=="spotlight"||L.disabled)return;const l=W.current,y=matchMedia("(prefers-reduced-motion: reduce)"),v=[0,0],M=[0,0],S=[0,0];let z=0,I=0,Y=!1;const k=()=>Math.min(10,Math.min(l.clientWidth,l.clientHeight)*.18),C=()=>{cancelAnimationFrame(z),z=I=0,v.fill(0),M.fill(0),S.fill(0),l.style.removeProperty("--chromatic-pointer-transform")},J=w=>{if(z=0,y.matches||l.disabled||document.hidden){C();return}const _=I?Math.min((w-I)/1e3,1/30):1/60;I=w;const H=Math.max(1,Math.ceil(_*120)),ne=_/H;for(let O=0;O<H;O++)for(let R=0;R<2;R++)M[R]+=((S[R]-v[R])*220-M[R]*16)*ne,v[R]+=M[R]*ne;const ae=v.every((O,R)=>Math.abs(O-S[R])<.01&&Math.abs(M[R])<.05);if(ae&&(v.splice(0,2,...S),M.fill(0),S.every(O=>O===0))){C();return}const ue=Math.max(-1,Math.min(1,(Math.abs(v[0])-Math.abs(v[1]))/Math.max(1,k())));l.style.setProperty("--chromatic-pointer-transform",`translate(${v[0]}px, ${v[1]}px) scale(${1+ue*.025}, ${1-ue*.025})`),ae?I=0:z=requestAnimationFrame(J)},te=()=>{z||(z=requestAnimationFrame(J))},Q=w=>{w.pointerType!=="touch"&&!y.matches&&(Y=!0)},re=w=>{if(!Y||w.pointerType==="touch"||y.matches||l.disabled)return;const _=l.getBoundingClientRect(),H=[_.left+_.width/2-v[0],_.top+_.height/2-v[1]];S[0]=Math.max(-1,Math.min(1,(w.clientX-H[0])/Math.max(1,l.clientWidth/2)))*k(),S[1]=Math.max(-1,Math.min(1,(w.clientY-H[1])/Math.max(1,l.clientHeight/2)))*k(),te()},D=()=>{Y=!1,S.fill(0),te()},Z=()=>{Y=!1,C()},oe=()=>{document.hidden&&Z()};return l.addEventListener("pointerenter",Q),l.addEventListener("pointermove",re),l.addEventListener("pointerleave",D),l.addEventListener("pointercancel",D),y.addEventListener("change",Z),document.addEventListener("visibilitychange",oe),()=>{C(),l.removeEventListener("pointerenter",Q),l.removeEventListener("pointermove",re),l.removeEventListener("pointerleave",D),l.removeEventListener("pointercancel",D),y.removeEventListener("change",Z),document.removeEventListener("visibilitychange",oe)}},[B,L.disabled]);const q=Math.min(50,Math.max(0,Number.isFinite(G)?G:p.borderRadius)),K=Fe(f,q),$=(l,y,v,M)=>Math.min(M,Math.max(v,Number.isFinite(l)?l:y));return ce.jsxs("button",{...L,ref:W,type:c,"data-hover-effect":B,"data-entrance":V,className:`chromatic-button ${n}`.trim(),style:{"--chromatic-button-color":s,"--chromatic-button-radius":q/100,"--chromatic-entrance-speed":$(U,1,.1,4),"--chromatic-entrance-blur":`${$(se,10,0,40)}px`,"--chromatic-entrance-distance":`${$(h,20,0,120)}px`,"--chromatic-entrance-scale":$(F,.65,.05,1),...le},children:[ce.jsx(Ae,{color:s,colorMode:r,color2:u,color3:i,fixedColor:b,speed:g,paused:E,phase:m,feather:d,projectionScale:K,borderRadius:q,hoverEffect:B,centerProjectionScale:K-(p.projectionScale-pe.projectionScale),intensity:e,grain:x,seed:X}),ce.jsx("span",{className:"chromatic-button-content",children:a})]})}),Pe=P.forwardRef(function({className:a="",...n},c){return ce.jsx(Le,{ref:c,...be,className:`bohe-chromatic-cta ${a}`.trim(),...n})});export{Pe as B};
