import{r as Z,j as De}from"./vendor-react-BVYPzKp3.js";import{l as Ao}from"./liquid-glass-logo-video-CLfJR-wq.js";const Ot=32,ho=64,Rt=17,ko=25,So=2,xe=768,Ro=80,Fo=3,_o=2048,lt=85,Lo=1024,Pt=4;function Co(t){return new Promise(o=>{const c=new Image;c.crossOrigin="anonymous",c.decoding="async",c.onload=()=>o(c),c.onerror=()=>o(null),c.src=t})}const Ft=new Float32Array(256).map((t,o)=>{const c=o/255;return c<=.04045?c/12.92:((c+.055)/1.055)**2.4});function Io(t,o,c){const r=.2126*Ft[t]+.7152*Ft[o]+.0722*Ft[c];return r>.008856?1.16*Math.cbrt(r)-.16:9.033*r}const Jt=(t,o,c)=>{const r=Math.min(1,Math.max(0,(c-t)/(o-t)));return r*r*(3-2*r)};function zo(t,o){return t>=o?1-Jt(.12,.6,(t-o)/Math.max(1-o,.05)):1+2*Jt(.12,.6,(o-t)/Math.max(o,.05))}async function Po(t){const o=await Co(t);if(!o)return null;const c=o.naturalWidth||o.width||1,r=o.naturalHeight||o.height||1,d=Lo/Math.max(c,r),h=Math.max(1,Math.round(c*d)),s=Math.max(1,Math.round(r*d)),n=document.createElement("canvas");n.width=h,n.height=s;const e=n.getContext("2d",{willReadFrequently:!0});if(!e)return null;try{return e.drawImage(o,0,0,h,s),{width:h,height:s,data:e.getImageData(0,0,h,s).data}}catch{return null}}function Do({data:t,width:o,height:c}){const r=new Float32Array(o*c);let d=0;for(let y=0;y<c;y++)for(let F=0;F<o;F+=2)t[(y*o+F)*4+3]<128&&d++;const h=d<.001*(o*c/2);if(h){const y=[[],[],[]],F=Math.max(1,Math.floor((o+c)/512)),k=(g,I)=>{for(let x=0;x<3;x++)y[x].push(t[(I*o+g)*4+x])};for(let g=0;g<o;g+=F)k(g,0),k(g,c-1);for(let g=0;g<c;g+=F)k(0,g),k(o-1,g);const b=y.map(g=>g.sort((I,x)=>I-x)[g.length>>1]);for(let g=0;g<r.length;g++){const I=g*4,x=Math.max(Math.abs(t[I]-b[0]),Math.abs(t[I+1]-b[1]),Math.abs(t[I+2]-b[2]));r[g]=Math.min(1,Math.max(0,(x/255-.06)/.2))}}else for(let y=0;y<r.length;y++)r[y]=t[y*4+3]/255;let s=o,n=c,e=-1,u=-1;for(let y=0;y<c;y++)for(let F=0;F<o;F++)r[y*o+F]>=.5&&(F<s&&(s=F),F>e&&(e=F),y<n&&(n=y),y>u&&(u=y));if(e<s||u<n)return null;s=Math.max(0,s-1),n=Math.max(0,n-1),e=Math.min(o-1,e+1),u=Math.min(c-1,u+1);const a=e-s+1,f=u-n+1,i=new Float32Array(a*f),l=new Float32Array(a*f),m=new Float64Array(64);for(let y=0;y<f;y++)for(let F=0;F<a;F++){const k=y*a+F,b=(y+n)*o+F+s,g=b*4;i[k]=r[b],l[k]=Io(t[g],t[g+1],t[g+2]),i[k]>=.9&&m[Math.min(63,Math.floor(l[k]*64))]++}let _=0;for(let y=1;y<64;y++)m[y]>m[_]&&(_=y);let R=0,z=0;for(let y=Math.max(0,_-1);y<=Math.min(63,_+1);y++)R+=m[y],z+=m[y]*((y+.5)/64);const U=R?z/R:.5,P=y=>Math.min(t[y*4],t[y*4+1],t[y*4+2])/255;let E=0,C=0;for(let y=0;y<f;y++)for(let F=0;F<a;F++){const k=y*a+F;i[k]<.9||Math.abs(l[k]-U)>1.5/64||(E+=P((y+n)*o+F+s),C++)}E=C?E/C:0;const D=new Uint8Array(a*f);if(E<.8)for(let y=0;y<f;y++)for(let F=0;F<a;F++){const k=y*a+F,b=(P((y+n)*o+F+s)-E)/(1-E);D[k]=Math.round(Math.min(1,Math.max(0,b))*255)}const B=new Uint8Array(a*f);for(let y=0;y<B.length;y++)B[y]=h&&i[y]<.9?lt:Math.round(zo(l[y],U)*lt);return{data:i,width:a,height:f,tone:B,white:D}}const nt=new Map;function qo(t,o){nt.set(t,o),nt.size>6&&nt.delete(nt.keys().next().value)}function Oo(t){let o=nt.get(t);return o||(o=Po(t).then(c=>c?Do(c):null).catch(()=>null),qo(t,o)),o}function Uo(t){return{...t,minSpan:.3,bridge:.12}}function uo(t,{width:o,height:c}){const r=new Int32Array(o*c),d=[{top:0,bottom:0,area:0}],h=new Int32Array(o*c);for(let s=0;s<r.length;s++){if(r[s]||t[s]<.5)continue;const n=d.length,e={top:c,bottom:0,area:0};let u=0;for(h[u++]=s,r[s]=n;u;){const a=h[--u],f=a%o,i=(a-f)/o;e.area++,i<e.top&&(e.top=i),i>e.bottom&&(e.bottom=i);for(let l=-1;l<=1;l++)for(let m=-1;m<=1;m++){const _=f+m,R=i+l;if(_<0||R<0||_>=o||R>=c)continue;const z=R*o+_;!r[z]&&t[z]>=.5&&(r[z]=n,h[u++]=z)}}d.push(e)}for(let s=0;s<2;s++){const n=r.slice();for(let e=0;e<r.length;e++){if(r[e]||t[e]<=0)continue;const u=e%o,a=(e-u)/o;for(let f=0;f<4&&!n[e];f++){const i=u+(f===0?1:f===1?-1:0),l=a+(f===2?1:f===3?-1:0);i>=0&&l>=0&&i<o&&l<c&&r[l*o+i]&&(n[e]=r[l*o+i])}}r.set(n)}return{labels:r,boxes:d}}const Zt=160;function He(t,o,c){const d=new Float32Array(o*c),h=new Int32Array(o).fill(-1);for(let f=0;f<c;f++){const i=f*o;for(let l=0;l<o;l++){t[i+l]&&(h[l]=f);const m=f-h[l];d[i+l]=h[l]<0?1e20:m*m}}h.fill(c);for(let f=c-1;f>=0;f--){const i=f*o;for(let l=0;l<o;l++){if(t[i+l]&&(h[l]=f),h[l]===c)continue;const m=h[l]-f;d[i+l]=Math.min(d[i+l],m*m)}}const s=new Float64Array(o),n=new Float64Array(o),e=new Int32Array(o),u=new Float64Array(o+1),a=f=>{let i=0;e[0]=0,u[0]=-1/0,u[1]=1/0;for(let l=1;l<f;l++){let m=(s[l]+l*l-(s[e[i]]+e[i]*e[i]))/(2*(l-e[i]));for(;m<=u[i];)i--,m=(s[l]+l*l-(s[e[i]]+e[i]*e[i]))/(2*(l-e[i]));i++,e[i]=l,u[i]=m,u[i+1]=1/0}i=0;for(let l=0;l<f;l++){for(;u[i+1]<l;)i++;n[l]=(l-e[i])*(l-e[i])+s[e[i]]}};for(let f=0;f<c;f++){const i=f*o;for(let l=0;l<o;l++)s[l]=d[i+l];a(o);for(let l=0;l<o;l++)d[i+l]=n[l]}return d}function Bo(t,o,c){const r=o*c,d=new Uint8Array(r),h=new Int32Array(r);let s=0;const n=e=>{!d[e]&&t(e)&&(d[e]=1,h[s++]=e)};for(let e=0;e<o;e++)n(e),n((c-1)*o+e);for(let e=0;e<c;e++)n(e*o),n(e*o+o-1);for(;s;){const e=h[--s],u=e%o;u>0&&n(e-1),u<o-1&&n(e+1),e>=o&&n(e-o),e+o<r&&n(e+o)}return d}function No(t,{width:o},c){let r=t;for(let d=0;d<c;d++){const h=r.slice();for(let s=0;s<r.length;s++){if(r[s])continue;const n=s%o;(n>0&&r[s-1]||n<o-1&&r[s+1]||r[s-o]||r[s+o])&&(h[s]=1)}r=h}return r}function xt(t,o,c,r,d,h,s,n){const{width:e,height:u}=t,a=(n?.length??r-c)/d,f=1/u,i=new Float32Array(e),l=[];for(let m=0;m<d;m++){const _=(m+h.phase)*a,R=n?Math.min(n.length-1e-6,_):0,z=n?n[Math.floor(R)]+R%1:c+_,U=n?n[Math.floor(R)]:Math.min(u-1,Math.max(0,z-.5)),P=Math.floor(U),E=U-P,C=Math.min(u-1,P+1);for(let x=0;x<e;x++)i[x]=o(P*e+x)*(1-E)+o(C*e+x)*E;const D=h.band*a/2,B=Math.max(0,Math.ceil(U-D)),y=Math.min(u-1,Math.floor(U+D));for(let x=B;x<=y;x++)for(let A=0;A<e;A++){const v=o(x*e+A);v>i[A]&&(i[A]=v)}const F=[];let k=-1;const b=x=>{const A=x>0?i[x-1]:0,v=x<e?i[x]:0;return x-1+(.5-A)/(v-A||1)};for(let x=0;x<=e;x++){const A=x<e&&i[x]>=.5;A&&k<0?k=b(x):!A&&k>=0&&(F.push([k,b(x)]),k=-1)}const g=[];for(const x of F){const A=g[g.length-1];A&&x[0]-A[1]<h.bridge*a?A[1]=x[1]:g.push([x[0],x[1]])}if(s)for(const[x,A]of g)s.runs++,A-x<a&&s.thin++;const I=g.filter(([x,A])=>n||A-x>=h.minSpan*a).sort((x,A)=>A[1]-A[0]-(x[1]-x[0])).slice(0,Ot).sort((x,A)=>x[0]-A[0]).map(([x,A])=>({x:((x+A)/2+.5-e/2)*f,a:(A-x)/2*f}));I.length&&l.push({y:(u/2-z)*f,pitch:a*f,spans:I,line:z})}return l}function Qt(t,o,c,r,d,h){const s=xt(t,o,c,r,d,h);if(s.length===d)return s;const n=[];for(let e=c;e<r;e++){const u=(e+1)*t.width;for(let a=e*t.width;a<u;a++)if(!(o(a)<.5)){n.push(e);break}}return n.length?xt(t,o,c,r,d,h,void 0,n):s}function Go({width:t,height:o},c,r){const d=t/xe;return[{shift:0,field:c},{shift:-1,field:r},{shift:0,field:r},{shift:1,field:r}].map(({shift:h,field:s})=>{const n=new Float64Array(o*xe),e=new Int32Array(xe),u=new Int32Array(xe),a=new Float64Array(xe);for(let f=0;f<xe;f++){const i=(f+.5)*d+h,l=Math.min(t-1,Math.max(0,i-.5)),m=Math.floor(l);e[f]=m,u[f]=Math.min(t-1,m+1),a[f]=l-m}for(let f=0;f<o;f++){const i=f*t,l=f*xe;for(let m=0;m<xe;m++)n[l+m]=s[i+e[m]]*(1-a[m])+s[i+u[m]]*a[m]}return n})}function Ho(t,o,c,r,d,h,s,n,e,u,a){const{width:f,height:i}=t,l=o.line,m=Math.ceil(f/2),_=Math.ceil(i/2),R=f/xe,z=h/s,U=2*h/i,[P,E,C,D]=r,B=F=>{const k=Math.min(i-1,Math.max(0,F-.5)),b=Math.floor(k);return[b*xe,Math.min(i-1,b+1)*xe,k-b]},y=(F,k,[b,g,I])=>F[b+k]*(1-I)+F[g+k]*I;for(let F=0;F<s;F++){const k=l+((F+.5)/s-.5)*h,b=Math.max(0,Math.floor(k-z/2)),g=Math.min(i,Math.ceil(k+z/2)),I=B(k-1),x=B(k),A=B(k+1),v=Math.min(_-1,Math.max(0,Math.floor(k/2)));for(let M=0;M<xe;M++){const w=(M+.5)*R;let q=0,O=0;if(d){const fe=Math.floor(M*R),Me=Math.min(f,Math.ceil((M+1)*R));for(let he=b;he<g;he++)for(let Ce=fe;Ce<Me;Ce++){const Ie=he*f+Ce;c.value[Ie]<.5||(q+=d(Ie),O++)}}const Q=e+(F*xe+M)*4;n[Q]=O?q/O:1,n[Q+1]=Math.max(-U,Math.min(U,y(P,M,x)/i));const H=y(D,M,x)-y(E,M,x),ee=y(C,M,A)-y(C,M,I),be=Math.sqrt(H*H+ee*ee)||1;n[Q+2]=H/be,n[Q+3]=ee/be;const ce=Math.min(m-1,Math.max(0,Math.floor(w/2)));u[a+F*xe+M]=c.thickness[v*m+ce]/i}}}let _t=null;function Xo(t){return _t?.coverage!==t&&(_t={coverage:t,outlines:new Map,pieces:new Map,glass:new Map,bodies:new Map,layouts:new Map}),_t}function eo(t,o,c,r,d){const h=new Uint8Array(t.length),s=new Int32Array(t.length),n=new Int32Array(d);let e=0;const u=a=>{!h[a]&&t[a]===r&&(h[a]=1,s[e++]=a)};for(let a=0;a<t.length;a++){if(h[a]||t[a]!==r)continue;let f=0;for(u(a);e;){const i=s[--e];f<d&&(n[f]=i),f++;const l=i%o;l>0&&u(i-1),l<o-1&&u(i+1),i>=o&&u(i-o),i+o<t.length&&u(i+o)}if(f<d)for(let i=0;i<f;i++)t[n[i]]=1-r}}function Wo(t,o,c,{width:r,height:d}){const s=new Float32Array(c.length).fill(25),n=a=>t[a]>=.5==!!o[a]?t[a]:o[a],e=(a,f)=>(.5-a)/(f-a),u=([a,f],[i,l])=>{const m=i-a,_=l-f,R=m*m+_*_;if(R===0)return;const z=Math.max(0,Math.ceil(Math.min(a,i)-5)),U=Math.min(r-1,Math.floor(Math.max(a,i)+5)),P=Math.max(0,Math.ceil(Math.min(f,l)-5)),E=Math.min(d-1,Math.floor(Math.max(f,l)+5));for(let C=P;C<=E;C++)for(let D=z;D<=U;D++){const B=D-a,y=C-f,F=Math.max(0,Math.min(1,(B*m+y*_)/R)),k=B-F*m,b=y-F*_,g=C*r+D;s[g]=Math.min(s[g],k*k+b*b)}};for(let a=0;a<d-1;a++)for(let f=0;f<r-1;f++){const i=a*r+f,l=o[i],m=o[i+1],_=o[i+r],R=o[i+r+1];if(l===m&&l===_&&l===R)continue;const z=n(i),U=n(i+1),P=n(i+r+1),E=n(i+r),C=[];l!==m&&C.push([f+e(z,U),a]),m!==R&&C.push([f+1,a+e(U,P)]),_!==R&&C.push([f+e(E,P),a+1]),l!==_&&C.push([f,a+e(z,E)]),C.length===2?u(C[0],C[1]):z+U+P+E>=2==!!l?(u(C[0],C[1]),u(C[2],C[3])):(u(C[0],C[3]),u(C[1],C[2]))}for(let a=0;a<c.length;a++){if(s[a]>=25)continue;const f=Math.sqrt(s[a]),i=Math.min(1,(5-f)/2);c[a]+=((o[a]?-f:f)-c[a])*i}}function Yo(t,{width:o,height:c}){const r=new Float32Array(t.length),d=new Float32Array(t.length),h=new Float64Array(o);let s=t;for(const n of[2,2,1]){const e=2*n+1;for(let u=0;u<c;u++){const a=u*o;let f=0;for(let i=-n;i<=n;i++)f+=s[a+Math.min(o-1,Math.max(0,i))];for(let i=0;i<o;i++)r[a+i]=f/e,f+=s[a+Math.min(o-1,i+n+1)]-s[a+Math.max(0,i-n)]}h.fill(0);for(let u=-n;u<=n;u++){const a=Math.min(c-1,Math.max(0,u))*o;for(let f=0;f<o;f++)h[f]+=r[a+f]}for(let u=0;u<c;u++){const a=u*o,f=Math.max(0,u-n)*o,i=Math.min(c-1,u+n+1)*o;for(let l=0;l<o;l++)d[a+l]=h[l]/e,h[l]+=r[i+l]-r[f+l]}s=d}for(let n=0;n<t.length;n++){const e=5-Math.abs(t[n]);if(e<=0)continue;const u=Math.min(.65,Math.max(-.65,d[n]-t[n]));t[n]+=u*Math.min(1,e/2)}}function Vo(t,{width:o,height:c}){const r=new Float32Array(t.length),d=new Float32Array(t.length);for(let h=0;h<c;h++){const s=h*o;for(let n=0;n<o;n++){const e=s+n;r[e]=(t[s+Math.max(0,n-1)]+2*t[e]+t[s+Math.min(o-1,n+1)])/4}}for(let h=0;h<c;h++){const s=h*o,n=Math.max(0,h-1)*o,e=Math.min(c-1,h+1)*o;for(let u=0;u<o;u++)d[s+u]=(r[n+u]+2*r[s+u]+r[e+u])/4}return d}function jo(t,o,c){let r=t.bodies.get(o);r===void 0&&t.bodies.set(o,r=t.bodies.size);const d=`${r}:${c?1:0}`;let h=t.glass.get(d);if(!h){const{data:s,width:n,height:e,white:u}=t.coverage,a=e/ko,f=b=>1.2**Math.round(Math.log(Math.max(1,b))/Math.log(1.2)),i=f(Math.min(1.8,.04*a)),l=f(a),m=new Float32Array(s.length);for(let b=0;b<m.length;b++)m[b]=c&&o[b]<.5?1:u?Math.min(s[b],1-u[b]/255):s[b];const _=m.slice();if(i>=1.5){const b=Math.ceil(n/2),g=Math.ceil(e/2),I=new Float32Array(b*g);for(let v=0;v<e;v+=2)for(let M=0;M<n;M+=2){let w=0;for(let q=0;q<2;q++)for(let O=0;O<2;O++)w+=m[Math.min(e-1,v+q)*n+Math.min(n-1,M+O)];I[(v>>1)*b+(M>>1)]=w/4}const x=(v,M)=>{const w=Math.ceil(3*M),q=new Float32Array(2*w+1);let O=0;for(let H=-w;H<=w;H++)O+=q[H+w]=Math.exp(-(H*H)/(2*M*M));for(let H=0;H<q.length;H++)q[H]/=O;const Q=(H,ee)=>{const be=new Float32Array(H.length);for(let ce=0;ce<g;ce++)for(let fe=0;fe<b;fe++){let Me=0;for(let he=-w;he<=w;he++){const Ce=ee?Math.min(b-1,Math.max(0,fe+he)):fe,Ie=ee?ce:Math.min(g-1,Math.max(0,ce+he));Me+=H[Ie*b+Ce]*q[he+w]}be[ce*b+fe]=Me}return be};return Q(Q(v,!0),!1)},A=x(I,i/2);if(c){const v=new Uint8Array(b*g);for(let O=0;O<e;O+=2)for(let Q=0;Q<n;Q+=2)o[O*n+Q]<.5&&(v[(O>>1)*b+(Q>>1)]=1);const M=He(v,b,g),w=x(I,1.45*i/2),q=1.5*l/2;for(let O=0;O<A.length;O++){const Q=Math.sqrt(M[O]),H=Math.min(1,Math.max(0,(q-Q)/(.4*q)));A[O]+=(w[O]-A[O])*H}}for(let v=0;v<e;v++){const M=Math.min(g-1,Math.max(0,(v+.5)/2-.5)),w=Math.floor(M),q=Math.min(g-1,w+1),O=M-w;for(let Q=0;Q<n;Q++){const H=Math.min(b-1,Math.max(0,(Q+.5)/2-.5)),ee=Math.floor(H),be=Math.min(b-1,ee+1),ce=H-ee,fe=A[w*b+ee]*(1-ce)+A[w*b+be]*ce,Me=A[q*b+ee]*(1-ce)+A[q*b+be]*ce;_[v*n+Q]=fe*(1-O)+Me*O}}}const R=Uint8Array.from(_,b=>b>=.5?1:0);eo(R,n,e,1,Pt),eo(R,n,e,0,Pt);const z=R.map(b=>1-b),U=He(R,n,e),P=He(z,n,e),E=new Float32Array(s.length);for(let b=0;b<E.length;b++)E[b]=R[b]?.5-Math.sqrt(P[b]):Math.sqrt(U[b])-.5,m[b]=R[b];Wo(_,R,E,t.coverage),Yo(E,t.coverage);const C=Vo(E,t.coverage),D=Math.ceil(n/2),B=Math.ceil(e/2),y=new Uint8Array(D*B);for(let b=0;b<e;b+=2)for(let g=0;g<n;g+=2){let I=0;for(let x=0;x<2;x++)for(let A=0;A<2;A++)I+=R[Math.min(e-1,b+x)*n+Math.min(n-1,g+A)];y[(b>>1)*D+(g>>1)]=I>=2?1:0}const F=new Float32Array(D*B),k=He(y.map(b=>1-b),D,B);for(const b of[.08,.14,.2,.28]){const g=(b*l/2)**2,I=Uint8Array.from(k,A=>A>g?1:0),x=He(I,D,B);for(let A=0;A<y.length;A++)y[A]&&x[A]<=g&&(F[A]=b*l)}t.glass.set(d,h={value:m,distance:E,normalDistance:C,thickness:F})}return h}function $o(t,o){let c=t.pieces.get(o);return c||t.pieces.set(o,c=uo(o,t.coverage)),c}function Ko(t,o,c){const r=[];for(let a=0;a<c;a++)o[a]>t[a]&&r.push([t[a],a+.5],[o[a],a+.5]);r.sort((a,f)=>a[0]-f[0]||a[1]-f[1]);const d=(a,f,i)=>(f[0]-a[0])*(i[1]-a[1])-(f[1]-a[1])*(i[0]-a[0]),h=[],s=[];for(const a of r){for(;h.length>=2&&d(h[h.length-2],h[h.length-1],a)<=0;)h.pop();h.push(a)}for(let a=r.length-1;a>=0;a--){const f=r[a];for(;s.length>=2&&d(s[s.length-2],s[s.length-1],f)<=0;)s.pop();s.push(f)}const n=h.slice(0,-1).concat(s.slice(0,-1)),e=new Float64Array(c).fill(1/0),u=new Float64Array(c).fill(-1/0);for(let a=0;a<n.length;a++){const[f,i]=n[a],[l,m]=n[(a+1)%n.length],_=Math.ceil(Math.min(i,m)-.5),R=Math.floor(Math.max(i,m)-.5);for(let z=Math.max(0,_);z<=Math.min(c-1,R);z++){const U=i===m?0:(z+.5-i)/(m-i),P=f+(l-f)*U;P<e[z]&&(e[z]=P),P>u[z]&&(u[z]=P)}}return{from:e,to:u}}function Jo(t,o){const c=Math.round(Math.log(Math.max(2,o))/Math.log(1.2)),r=Math.min(Zt,Math.round(1.2**c));let d=t.outlines.get(r);if(d)return d;const{data:h,width:s,height:n}=t.coverage;if(!t.toInk){const g=Zt/2+2,I=Math.ceil(s/2)+2*g,x=Math.ceil(n/2)+2*g,A=new Uint8Array(I*x);for(let v=0;v<n;v++)for(let M=0;M<s;M++)h[v*s+M]>=.5&&(A[((v>>1)+g)*I+(M>>1)+g]=1);t.toInk={field:He(A,I,x),ink:A,width:I,height:x,pad:g}}const{field:e,ink:u,width:a,height:f,pad:i}=t.toInk,l=r/2*(r/2),m=new Uint8Array(a*f);for(let g=0;g<m.length;g++)m[g]=e[g]>l?1:0;const _=He(m,a,f),R=(g,I)=>((I>>1)+i)*a+(g>>1)+i,z=g=>{if(h[g]>=.5)return!0;const I=g%s,x=R(I,(g-I)/s);return!u[x]&&_[x]>l},U=Bo(g=>!z(g),s,n),P=h.slice();for(let g=0;g<P.length;g++)U[g]||(P[g]=1);const E=Math.ceil(s/2),C=Math.ceil(n/2),D=new Float32Array(E*C);for(let g=0;g<n;g++)for(let I=0;I<s;I++)P[g*s+I]>=.5&&(D[(g>>1)*E+(I>>1)]=1);const{labels:B,boxes:y}=uo(D,{width:E,height:C});let F=!1,k=1;for(let g=2;g<y.length;g++)y[g].area>y[k].area&&(k=g);if(y.length>1){const g=new Float64Array(n).fill(1/0),I=new Float64Array(n).fill(-1/0);for(let M=0;M<C;M++)for(let w=0;w<E;w++)if(!(B[M*E+w]!==k||!D[M*E+w]))for(let q=2*M;q<Math.min(n,2*M+2);q++)2*w<g[q]&&(g[q]=2*w),2*w+2>I[q]&&(I[q]=Math.min(s,2*w+2));const{from:x,to:A}=Ko(g,I,n);let v=0;for(let M=0;M<n;M++)A[M]>x[M]&&(v+=A[M]-x[M]);if(F=4*y[k].area>=.9*v,F)for(let M=0;M<n;M++)for(let w=Math.max(0,Math.floor(x[M]));w<Math.min(s,Math.ceil(A[M]));w++){const q=M*s+w,O=Math.min(w+1,A[M])-Math.max(w,x[M]);O>P[q]&&(P[q]=O)}}const b=new Uint8Array(s*n);for(let g=0;g<b.length;g++)P[g]>=.5&&h[g]<.5&&(b[g]=1);return d={data:P,near:No(b,t.coverage,2),silhouette:F},t.outlines.set(r,d),d}const po=t=>Math.max(1,Math.min(ho,Math.round(t)));function Zo(t){return[po(t.slabs),t.renderMode??"auto",t.phase,t.band,t.minPieceSlabs,t.minSpan,t.bridge].join()}function Qo(t,o){const{width:c,height:r,tone:d}=t,{renderMode:h="auto"}=o,s=po(o.slabs),n=Xo(t),e=Zo(o),u=n.layouts.get(e);if(u)return n.layouts.delete(e),n.layouts.set(e,u),u;const a=r/s,f=d?v=>d[v]/lt:()=>1;let i=t.data,l=!0;const m={runs:0,thin:0};if(h==="auto"&&xt(t,v=>t.data[v],0,r,Rt,o,m),h==="detailed"||m.runs&&m.thin>=.15*m.runs){const v=Jo(n,r/Rt),M={runs:0,thin:0};h==="auto"&&xt(t,w=>v.data[w],0,r,Rt,o,M),(h==="detailed"||m.runs>=1.5*M.runs)&&(i=v.data,l=v.silhouette)}const{labels:_,boxes:R}=$o(n,i);let z=0;for(const v of R)z+=v.area;const U=new Uint8Array(R.length),P=[];R.forEach((v,M)=>{M&&(v.area<Pt?U[M]=3:v.bottom-v.top+1<o.minPieceSlabs*a&&P.push(M))}),P.sort((v,M)=>R[M].area-R[v].area),P.forEach((v,M)=>{const w=R[v],q=w.bottom-w.top+1;M<4&&w.area>=z*.01&&w.area/q>=a?U[v]=1:q<1.5*a&&(U[v]=2)});const E=P.filter(v=>U[v]===1||U[v]===2);for(const v of E.splice(s-1))U[v]=0;R.some((v,M)=>M>0&&U[M]===0)||(U.fill(0),E.length=0);let C=Math.max(0,Math.floor(s/2)-E.length);const D=E.map(v=>{const M=R[v],w=M.bottom-M.top+1,q=U[v]===1?Math.max(Math.round(w/a),Math.min(o.minPieceSlabs,Math.floor(w/3)),1):1,O=Math.min(q,1+C);return C-=O-1,O}),B=s-D.reduce((v,M)=>v+M,0),y=Qt(t,v=>U[_[v]]===0?i[v]:0,0,r,B,o);E.forEach((v,M)=>{const w=R[v],q=O=>_[O]===v?i[O]:0;y.push(...Qt(t,q,w.top,w.bottom+1,D[M],U[v]===2?{...o,phase:.5,band:1,minSpan:0}:o))}),y.sort((v,M)=>v.y-M.y);const F=c/r;let k,b=0,g=0,I=0;const{white:x}=t;if(h!=="ellipses")for(let v=0;v<i.length;v++){if(i[v]<.5)continue;b++,(x?Math.min(t.data[v],1-x[v]/255):t.data[v])<.5?g++:d&&Math.abs(d[v]-lt)>lt/4&&I++}if(y.length&&h!=="ellipses"&&(h==="detailed"||g>=.01*b||I>=.01*b)){const v=Math.max(8,Math.min(Ro,Math.floor(_o/y.length))),M=xe*v*4,w=new Float32Array(y.length*M),q=new Float32Array(y.length*xe*v),O=jo(n,i,l),Q=Go(t,O.distance,O.normalDistance),H=Fo*a;y.forEach((ee,be)=>Ho(t,ee,O,Q,I?f:null,H,v,w,be*M,q,be*xe*v)),k={data:w,widths:q,size:xe,depth:v,span:H/r}}const A={rows:y.map(({y:v,pitch:M,spans:w})=>({y:v,pitch:M,spans:w})),pitch:a/r,width:F,inlay:k};if(n.layouts.set(e,A),n.layouts.size>So){const v=n.layouts.keys().next();v.done||n.layouts.delete(v.value)}return A}const ea=16,mo=3e3,go=[768,48];function ta(t){const o=(c,r,d)=>{const h=(t-c)*(t<c?r:d);return Math.exp(-.5*h*h)};return[.362*o(442,.0624,.0374)+1.056*o(599.8,.0264,.0323)-.065*o(501.1,.049,.0382),.821*o(568.8,.0213,.0247)+.286*o(530.9,.0613,.0322),1.217*o(437,.0845,.0278)+.681*o(459,.0385,.0725)]}function oa(){const t=ea,o=385,r=(715-o)/t,d=new Float32Array(t),h=new Float32Array(t),s=new Float32Array(t*3),n=[0,0,0];for(let e=0;e<t;e++){const u=o+(e+.5)*r,[a,f,i]=ta(u),l=[3.2406*a-1.5372*f-.4986*i,-.9689*a+1.8758*f+.0415*i,.0557*a-.204*f+1.057*i];d[e]=u,h[e]=r/u;for(let m=0;m<3;m++)s[e*3+m]=l[m],n[m]+=l[m]}for(let e=0;e<t;e++)for(let u=0;u<3;u++)s[e*3+u]/=n[u];return{lambda:d,bandwidth:h,weights:s}}const Ge=1.333,to=(t,o)=>2*t*(1-o)/(1+t*t-2*t*o);function aa(){const{lambda:t,bandwidth:o,weights:c}=oa(),[r,d]=go,h=t.length,s=new Float32Array(r*d*4),n=new Float64Array(h),e=new Float64Array(h),u=new Float64Array(h),a=new Float64Array(h),f=new Float64Array(h),i=new Float64Array(h),l=new Float64Array(h),m=new Float64Array(h),_=new Float64Array(h);for(let R=0;R<d;R++){const z=Math.max(1e-4,R/(d-1)),U=1-z*z,P=Math.sqrt(Math.max(0,1-U/(Ge*Ge))),E=(z-Ge*P)/(z+Ge*P),C=(Ge*z-P)/(Ge*z+P),D=E*E,B=C*C,y=4*Math.PI*Ge*mo*P/(r-1);for(let k=0;k<h;k++){const b=y/t[k],g=.5*b*o[k];n[k]=1,e[k]=0,u[k]=Math.cos(b),a[k]=Math.sin(b),f[k]=1,i[k]=0,l[k]=Math.cos(g),m[k]=Math.sin(g),_[k]=g}let F=R*r*4;for(let k=0;k<r;k++){let b=0,g=0,I=0;for(let x=0;x<h;x++){const A=k*_[x],v=A<.001?1:i[x]/A,M=n[x]*v,w=.5*(to(D,M)+to(B,M));b+=w*c[x*3],g+=w*c[x*3+1],I+=w*c[x*3+2];const q=n[x];n[x]=q*u[x]-e[x]*a[x],e[x]=e[x]*u[x]+q*a[x];const O=f[x];f[x]=O*l[x]-i[x]*m[x],i[x]=i[x]*l[x]+O*m[x]}s[F++]=Math.max(0,b),s[F++]=Math.max(0,g),s[F++]=Math.max(0,I),s[F++]=1}}return s}const st=256,Ut=5,Dt=Ut+1,ra=`#version 300 es
const vec2 corners[3] = vec2[3](vec2(-1., -1.), vec2(3., -1.), vec2(-1., 3.));
void main() { gl_Position = vec4(corners[gl_VertexID], 0., 1.); }`,na=t=>[t.hasMedia,t.oilMode,t.clearGlass,t.calibratedApple,t.transparent,t.reflective,t.lens,t.encode,t.inlay].map(Number).join(""),sa=t=>`#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

#define uHasMedia ${t.hasMedia}
${t.oilMode===0?"#define uOilMode 0":"uniform int uOilMode;"}
#define uClearGlass ${t.clearGlass}
#define uCalibratedApple ${t.calibratedApple}
#define uTransparent ${t.transparent}
#define uEncode ${t.encode}
#define HAS_REFLECTIVITY ${t.reflective}
#define HAS_LENS ${t.lens}
#define HAS_INLAY ${t.inlay?1:0}

uniform sampler2D uSlabs;
uniform sampler2D uRowLookup;
#if HAS_INLAY
// The logo cut out of each disc: per slab row, lines from its front edge to
// its back edge across the logo width, holding the glass density (1 the main
// color), the signed distance to the glass's edge in logo heights and the
// direction away from the glass.
uniform sampler2D uInlay;
// Half the local thickness of the glass (logo heights), on the same grid.
uniform sampler2D uPlateWidth;
// Lines per row, logo width, unused, and the logo heights each row's lines
// span around the row's cut.
uniform vec4 uPlate;
#endif
uniform sampler2D uMedia;
uniform vec4 uMediaRect;
uniform vec4 uMediaTint;
uniform vec3 uMediaGround;
uniform float uColorOpacity;
uniform sampler2D uOilTable;
uniform float uOilTintAlpha;
uniform vec2 uRowRange;
uniform int uRows;
uniform float uSlack;
uniform float uRadiusMax;
uniform float uDepthMax;
uniform vec3 uCamera;
uniform vec3 uForward;
uniform vec3 uRight;
uniform vec3 uUp;
uniform vec2 uCanvas;
uniform vec3 uView;
uniform float uIor;
uniform float uReflectivity;
uniform vec3 uBackground;
uniform vec3 uLight;
uniform vec3 uAmbient;
uniform mat3 uPicture;
uniform vec3 uBackdrop;
uniform float uFloorY;
uniform int uSamples;
uniform int uSampleOffset;
uniform bool uMotionSampling;
uniform float uAperture;
uniform vec2 uFocus;
out vec4 fragColor;

const int MAX_SPANS = ${Ot};
const int MAX_ROWS_PER_RAY = 24;
const int MAX_EVENTS = 4;
// Glass surfaces followed along the mirror image of the first surface. The
// tinted opaque looks only show the first one: a second changes no pixel by
// more than one level, while reflective, clear and transparent looks need it.
const int MIRROR_EVENTS = ${t.reflective||t.clearGlass||t.transparent?2:1};
// Cut-out plates stop after two bounces inside an edge: light trapped
// longer changes no pixel by more than three levels.
const int MAX_INTERNAL = ${t.inlay?2:8};

float gEllipse(vec2 p, vec2 ab) { vec2 q = p / ab; return dot(q, q) - 1.; }

// The intersection searches only need the sign of the rounded slab's
// distance. Compare squared lengths and multiply by the squared gradient
// to avoid taking a square root or dividing on each bisection step.
float slabField(vec3 p, vec2 ab, float r) {
  float g = gEllipse(p.xz, ab);
  float height = p.y * p.y - r * r;
  if (g <= 0.) return height;
  vec2 grad = 2. * p.xz / (ab * ab);
  return g * g + height * max(dot(grad, grad), 1e-18);
}

vec3 nSlab(vec3 p, vec2 ab, float r) {
  float g = gEllipse(p.xz, ab);
  if (g <= 0.) return vec3(0., p.y >= 0. ? 1. : -1., 0.);
  vec2 grad = 2. * p.xz / (ab * ab);
  float l = length(grad);
  vec2 n = l > 1e-9 ? grad / l : vec2(0., 1.);
  float e = g / max(l, 1e-9);
  return normalize(vec3(e * n.x, p.y, e * n.y));
}

// Ray against an infinite elliptic cylinder around y: entry and exit distances.
vec2 hitEllipse(vec3 o, vec3 d, vec2 ab) {
  vec2 oq = o.xz / ab, dq = d.xz / ab;
  float A = dot(dq, dq), B = dot(oq, dq), C = dot(oq, oq) - 1.;
  if (A < 1e-14) return C <= 0. ? vec2(-1e9, 1e9) : vec2(1e9, -1e9);
  float h = B * B - A * C;
  if (h < 0.) return vec2(1e9, -1e9);
  h = sqrt(h);
  return vec2((-B - h) / A, (-B + h) / A);
}

float fresnel(float cosi, float eta) {
  cosi = clamp(cosi, 0., 1.);
  float sint2 = eta * eta * (1. - cosi * cosi);
  if (sint2 >= 1.) return 1.;
  float cost = sqrt(1. - sint2);
  float rs = (eta * cosi - cost) / (eta * cosi + cost);
  float rp = (cosi - eta * cost) / (cosi + eta * cost);
  return .5 * (rs * rs + rp * rp);
}

// Distance to where a ray from outside enters the slab, or -1.
float slabEnter(vec3 o, vec3 d, vec2 ab, float r) {
  float s0, s1;
  if (abs(d.y) < 1e-8) {
    if (abs(o.y) >= r) return -1.;
    s0 = 0.; s1 = 1e9;
  } else {
    float sa = (-r - o.y) / d.y, sb = (r - o.y) / d.y;
    s0 = min(sa, sb); s1 = max(sa, sb);
  }
  if (s1 <= 1e-6) return -1.;
  if (s0 > 1e-6 && gEllipse((o + d * s0).xz, ab) <= 0.) return s0;
  vec2 outer = hitEllipse(o, d, ab + r);
  float lo = max(max(s0, outer.x), 1e-6), hi = min(s1, outer.y);
  if (hi <= lo) return -1.;
  vec2 inner = hitEllipse(o, d, ab);
  if (inner.x > lo && inner.x < hi) hi = inner.x;
  else {
    // The ray can graze the rounded edge without reaching the flat part.
    float found = -1.;
    for (int i = 1; i <= 4; i++) {
      float s = mix(lo, hi, float(i) / 4.);
      if (slabField(o + d * s, ab, r) <= 0.) { found = s; break; }
    }
    if (found < 0.) return -1.;
    hi = found;
  }
  if (slabField(o + d * lo, ab, r) <= 0.) return lo;
  for (int i = 0; i < 8; i++) {
    float m = .5 * (lo + hi);
    if (slabField(o + d * m, ab, r) > 0.) lo = m; else hi = m;
  }
  return hi;
}

// Moves q (inside the slab) to the surface where the ray next meets air.
// Reflections between the two flat faces are folded analytically.
float slabExit(inout vec3 q, inout vec3 di, vec2 ab, float r, float cosCrit, out vec3 n) {
  float travelled = 0.;
  for (int pass = 0; pass < 4; pass++) {
    float sFace = abs(di.y) > 1e-8 ? ((di.y > 0. ? r : -r) - q.y) / di.y : 1e9;
    bool inside = gEllipse(q.xz, ab) <= 0.;
    // The ellipse is convex. A ray with both endpoints inside it can reach
    // the opposite face without intersecting the rounded rim.
    if (inside && abs(di.y) >= cosCrit && gEllipse((q + di * sFace).xz, ab) < -1e-5) {
      q += di * sFace;
      n = vec3(0., di.y > 0. ? 1. : -1., 0.);
      return travelled + sFace;
    }
    vec2 inner = hitEllipse(q, di, ab);
    if (inside) {
      float sOut = max(inner.y, 0.);
      if (sFace <= sOut) {
        if (abs(di.y) >= cosCrit) {
          q += di * sFace;
          travelled += sFace;
          n = vec3(0., di.y > 0. ? 1. : -1., 0.);
          return travelled;
        }
        float u = (q.y + r) + sOut * di.y;
        float m = mod(u, 4. * r);
        q = vec3(q.x + di.x * sOut, (m <= 2. * r ? m : 4. * r - m) - r, q.z + di.z * sOut);
        if (m > 2. * r) di.y = -di.y;
      } else {
        q += di * sOut;
      }
      travelled += sOut;
      q.xz += di.xz * 1e-6;
      travelled += 1e-6;
      continue;
    }
    vec2 outer = hitEllipse(q, di, ab + r);
    float hiT = max(min(sFace, outer.y), 1e-6);
    float sIn = inner.x > 1e-7 ? inner.x : 1e9;
    float lim = min(sIn, hiT);
    float lo = 0., hi = -1.;
    for (int i = 1; i <= 4; i++) {
      float s = lim * float(i) / 4.;
      if (slabField(q + di * s, ab, r) >= 0.) { hi = s; break; }
      lo = s;
    }
    if (hi > 0.) {
      for (int i = 0; i < 8; i++) {
        float m = .5 * (lo + hi);
        if (slabField(q + di * m, ab, r) >= 0.) hi = m; else lo = m;
      }
      q += di * hi;
      n = nSlab(q, ab, r);
      return travelled + hi;
    }
    if (sIn < hiT) {
      q += di * (sIn + 1e-6);
      travelled += sIn + 1e-6;
      continue;
    }
    q += di * hiT;
    n = nSlab(q, ab, r);
    return travelled + hiT;
  }
  n = nSlab(q, ab, r);
  return travelled;
}

#if HAS_INLAY
// A disc with the logo cut out of it: the points within half its thickness
// of the flat region where both its ellipse and the logo's glass are.
// perUnit, kY and kX project a point of the plate to the logo as the resting
// camera sees it, so the glass is cut exactly where the logo is from there.
struct Plate { int row; float centerX; float stretch; float perUnit; float kY; float kX; };

// Glass density, signed distance (logo heights) and the direction away from
// the glass at a point of the plate, in coordinates relative to its center
// (x across, y front to back).
vec2 plateUV(Plate p, vec2 q) {
  float x = p.centerX + q.x * p.stretch;
  float z = q.y * p.stretch;
  float u = x * p.perUnit * (1. - z * p.kX) + .5;
  float line = clamp((z * p.kY / uPlate.w + .5) * uPlate.x, .5, uPlate.x - .5);
  return vec2(u, (float(p.row) * uPlate.x + line) / (float(uRows) * uPlate.x));
}

vec4 plateSample(Plate p, vec2 q) {
  // An explicit level: implicit derivatives in these divergent loops would
  // keep helper lanes tracing.
  return textureLod(uInlay, plateUV(p, q), 0.);
}

// World units per logo height, the shorter of the two directions, so a
// distance in the logo never overstates the distance on the plate.
float plateUnit(Plate p) {
  return min(1. / (p.perUnit * uPlate.y), 1. / p.kY) / p.stretch;
}

// The outward direction of the glass's edge in world space.
vec2 plateOutward(Plate p, vec4 sample_) {
  vec2 n = vec2(sample_.z * p.perUnit * uPlate.y, sample_.w * p.kY);
  return dot(n, n) > 1e-12 ? normalize(n) : vec2(0., -1.);
}

// Distance to the edge of the logo's glass in world units, never more than
// the true distance, so it can be marched.
float plateEdge(Plate p, vec2 q) {
  return plateSample(p, q).y * plateUnit(p);
}

// Where a cut meets a disc's front or back edge the two edges blend (smooth
// maximum), so the glass ends in rounded corners instead of slivers and
// points, as a cutter would leave it. The corner radius follows the piece's
// own thickness: broad pieces round generously, thin lines stay intact.
float plateMeet(float ellipse, float cut, float r, Plate p, vec2 q, out float cutWeight) {
  float kMax = 12. * r;
  float apart = abs(ellipse - cut);
  cutWeight = cut > ellipse ? 1. : 0.;
  if (apart >= kMax) return max(ellipse, cut);
  float halfWidth = textureLod(uPlateWidth, plateUV(p, q), 0.).r / (p.perUnit * uPlate.y * p.stretch);
  float k = clamp(1.4 * halfWidth, 4. * r, kMax);
  float h = max(k - apart, 0.) / k;
  cutWeight = mix(.5 * h, 1. - .5 * h, cutWeight);
  return max(ellipse, cut) + .25 * k * h * h;
}

float plateMeet(float ellipse, float cut, float r, Plate p, vec2 q) {
  float cutWeight;
  return plateMeet(ellipse, cut, r, p, q, cutWeight);
}

// Distance from the edge of the flat region: the ellipse, and the glass
// shrunk by the rounding radius.
// Cut edges are polished like the discs' own rims: a full round, half the
// glass thickness wide (the profile width in half-thicknesses). Wider
// roll-offs were tried; they blur thin lines and show the plates behind.
const float PLATE_BEVEL = 1.;
float plateCut(float edge, float r) {
  return (edge + PLATE_BEVEL * r) / PLATE_BEVEL;
}

float flatEdge(vec2 q, vec2 ab, float r, Plate p) {
  vec2 grad = 2. * q / (ab * ab);
  float ellipse = gEllipse(q, ab) / max(length(grad), 1e-9);
  return plateMeet(ellipse, plateCut(plateEdge(p, q), r), r, p, q);
}

float plateField(vec3 p, vec2 ab, float r, Plate pl) {
  float height = p.y * p.y - r * r;
  vec2 grad = 2. * p.xz / (ab * ab);
  float ellipse = gEllipse(p.xz, ab) / max(length(grad), 1e-9);
  // Clear of the ellipse's rounded rim: no need to read the logo.
  if (ellipse > 0. && ellipse * ellipse + height > 0.) return 1.;
  float d = plateMeet(ellipse, plateCut(plateEdge(pl, p.xz), r), r, pl, p.xz);
  return d <= 0. ? height : d * d + height;
}

vec3 plateNormal(vec3 p, vec2 ab, float r, Plate pl, bool roundedJoin) {
  vec2 grad = 2. * p.xz / (ab * ab);
  float ellipse = gEllipse(p.xz, ab) / max(length(grad), 1e-9);
  vec4 sample_ = plateSample(pl, p.xz);
  float cut = plateCut(sample_.y * plateUnit(pl), r);
  float cutWeight;
  float d = plateMeet(ellipse, cut, r, pl, p.xz, cutWeight);
  if (d <= 0.) return vec3(0., p.y >= 0. ? 1. : -1., 0.);
  // Across a polished cut the surface turns over the profile's width.
  vec2 n;
  if (roundedJoin && cutWeight > 0. && cutWeight < 1.) {
    n = mix(normalize(grad), plateOutward(pl, sample_) / PLATE_BEVEL, cutWeight);
  } else {
    n = cut > ellipse ? plateOutward(pl, sample_) / PLATE_BEVEL : normalize(grad);
  }
  return normalize(vec3(d * n.x, p.y, d * n.y));
}

// Distance to where a ray from outside enters the plate, or -1, and the
// logo's sample there. The plate is thin, so a few samples across its
// thickness find the first glass.
float plateEnter(vec3 o, vec3 d, vec2 ab, float r, Plate pl, out vec4 at) {
  float s0, s1;
  if (abs(d.y) < 1e-8) {
    if (abs(o.y) >= r) return -1.;
    s0 = 0.; s1 = 1e9;
  } else {
    float sa = (-r - o.y) / d.y, sb = (r - o.y) / d.y;
    s0 = min(sa, sb); s1 = max(sa, sb);
  }
  if (s1 <= 1e-6) return -1.;
  vec2 outer = hitEllipse(o, d, ab + r);
  float lo = max(max(s0, outer.x), 1e-6), hi = min(s1, outer.y);
  if (hi <= lo) return -1.;
  float scale = plateUnit(pl);
  // Skip the gaps: the distance field is a lower bound, so the ray can move
  // that far across them without meeting glass.
  float speed = max(length(d.xz), 1e-9);
  for (int i = 0; i < 6; i++) {
    at = plateSample(pl, (o + d * lo).xz);
    float gap = at.y * scale;
    if (gap <= .05 * r) break;
    float next = lo + gap / speed;
    if (next >= hi) return -1.;
    // The rounded-face test below needs the sample at lo, even when the
    // march uses all of its steps.
    if (i == 5) break;
    lo = next;
  }
  // Deep in the glass where the ray meets the face: that is the hit.
  vec3 p = o + d * lo;
  vec2 grad = 2. * p.xz / (ab * ab);
  float ellipse = gEllipse(p.xz, ab) / max(length(grad), 1e-9);
  float flat_ = plateMeet(ellipse, plateCut(at.y * scale, r), r, pl, p.xz);
  if ((flat_ <= 0. ? p.y * p.y - r * r : flat_ * flat_ + p.y * p.y - r * r) <= 0.) return lo;
  float found = -1.;
  float start = lo;
  for (int i = 1; i <= 6; i++) {
    float s = mix(start, hi, float(i) / 6.);
    if (plateField(o + d * s, ab, r, pl) <= 0.) { found = s; break; }
    lo = s;
  }
  if (found < 0.) return -1.;
  float hiS = found;
  for (int i = 0; i < 7; i++) {
    float m = .5 * (lo + hiS);
    if (plateField(o + d * m, ab, r, pl) > 0.) lo = m; else hiS = m;
  }
  at = plateSample(pl, (o + d * hiS).xz);
  return hiS;
}

// How far a ray inside the flat region travels before it leaves it at a cut
// edge (the ellipse is the limit). Newton steps toward the edge along its
// direction, then a secant step across it; a ray moving along an edge falls
// back to steps no longer than the distance to it.
float plateLeave(vec3 q, vec3 di, Plate pl, float r, float limit, vec4 first) {
  float speed = max(length(di.xz), 1e-6);
  float scale = plateUnit(pl);
  float s = 0., previousS = 0., previousD = 0.;
  for (int i = 0; i < 6; i++) {
    vec4 here = i == 0 ? first : plateSample(pl, (q + di * s).xz);
    float d = here.y * scale + PLATE_BEVEL * r;
    if (d >= 0.) {
      if (i == 0) return 0.;
      return min(previousS + (s - previousS) * -previousD / max(d - previousD, 1e-12), limit);
    }
    float k = dot(plateOutward(pl, here), di.xz);
    previousS = s;
    previousD = d;
    s += k > .3 * speed ? 1.05 * -d / k : max(-d, .2 * r) / speed;
    if (s >= limit) return limit;
  }
  return min(s, limit);
}

// slabExit for a plate: the same folding between the faces, ending at the
// ellipse or at the first cut edge.
// first is the logo's sample at q when the caller has it (its y > 1e8 when
// not).
float plateExit(inout vec3 q, inout vec3 di, vec2 ab, float r, float cosCrit, Plate pl, vec4 first, out vec3 n) {
  float travelled = 0.;
  float scale = plateUnit(pl);
  for (int pass = 0; pass < 4; pass++) {
    float sFace = abs(di.y) > 1e-8 ? ((di.y > 0. ? r : -r) - q.y) / di.y : 1e9;
    // One sample of the logo here serves the inside test, the search for
    // the next cut edge and the rim.
    vec4 here = pass == 0 && first.y < 1e8 ? first : plateSample(pl, q.xz);
    float edge = here.y * scale;
    float cut = plateCut(edge, r);
    vec2 grad = 2. * q.xz / (ab * ab);
    float ellipse = gEllipse(q.xz, ab) / max(length(grad), 1e-9);
    bool inside = plateMeet(ellipse, cut, r, pl, q.xz) <= 0.;
    vec3 face = q + di * sFace;
    // The glass reaches farther from here than the ray travels to the face:
    // only the ellipse can stop it.
    bool clear = -(edge + PLATE_BEVEL * r) > length(face.xz - q.xz);
    if (inside && abs(di.y) >= cosCrit &&
        (clear ? gEllipse(face.xz, ab) < -1e-5 : flatEdge(face.xz, ab, r, pl) < -1e-5)) {
      q += di * sFace;
      n = vec3(0., di.y > 0. ? 1. : -1., 0.);
      return travelled + sFace;
    }
    vec2 inner = hitEllipse(q, di, ab);
    if (inside) {
      float sOut = plateLeave(q, di, pl, r, max(inner.y, 0.), here);
      if (sFace <= sOut) {
        if (abs(di.y) >= cosCrit) {
          q += di * sFace;
          travelled += sFace;
          n = vec3(0., di.y > 0. ? 1. : -1., 0.);
          return travelled;
        }
        float u = (q.y + r) + sOut * di.y;
        float m = mod(u, 4. * r);
        q = vec3(q.x + di.x * sOut, (m <= 2. * r ? m : 4. * r - m) - r, q.z + di.z * sOut);
        if (m > 2. * r) di.y = -di.y;
      } else {
        q += di * sOut;
      }
      travelled += sOut;
      q.xz += di.xz * 1e-6;
      travelled += 1e-6;
      continue;
    }
    // On the rounded rim. Where a cut edge bounds the glass, the edge is
    // straight within the rounding width, so the polished rim is an
    // elliptic cylinder around it and the exit is a quadratic (in the
    // profile's scale, where it is round).
    if (cut > ellipse) {
      vec2 out2 = plateOutward(pl, here);
      float k = dot(out2, di.xz) / PLATE_BEVEL;
      float A = k * k + di.y * di.y;
      float B = 2. * (cut * k + q.y * di.y);
      float C = cut * cut + q.y * q.y - r * r;
      float sRim = (-B + sqrt(max(B * B - 4. * A * C, 0.))) / (2. * max(A, 1e-12));
      if (k < 0. && -cut / k < sRim) {
        // Back over the flat region before reaching the rim.
        float sBack = -cut / k + 1e-6;
        q += di * sBack;
        travelled += sBack;
        continue;
      }
      sRim = max(sRim, 0.);
      q += di * sRim;
      float f = max(cut + k * sRim, 0.) / PLATE_BEVEL;
      n = normalize(vec3(f * out2.x, q.y, f * out2.y));
      return travelled + sRim;
    }
    vec2 outer = hitEllipse(q, di, ab + r);
    float hiT = max(min(sFace, outer.y), 1e-6);
    float sIn = inner.x > 1e-7 ? inner.x : 1e9;
    float lim = min(sIn, hiT);
    float lo = 0., hi = -1.;
    for (int i = 1; i <= 4; i++) {
      float s = lim * float(i) / 4.;
      if (slabField(q + di * s, ab, r) >= 0.) { hi = s; break; }
      lo = s;
    }
    if (hi > 0.) {
      for (int i = 0; i < 8; i++) {
        float m = .5 * (lo + hi);
        if (slabField(q + di * m, ab, r) >= 0.) hi = m; else lo = m;
      }
      q += di * hi;
      n = nSlab(q, ab, r);
      return travelled + hi;
    }
    if (sIn < hiT) {
      q += di * (sIn + 1e-6);
      travelled += sIn + 1e-6;
      continue;
    }
    q += di * hiT;
    n = nSlab(q, ab, r);
    return travelled + hiT;
  }
  // A grazing ray can finish the exit search where the cut and ellipse
  // overlap. Follow the rounded surface here so the next reflected rim
  // stays connected across the tip.
  n = plateNormal(q, ab, r, pl, uClearGlass);
  return travelled;
}
#endif

// A lit card fills the view behind the sculpture and a dark studio floor
// lies below it; everything else is the surrounding studio. Light reaches the
// camera from whichever of the two a ray meets first. Light refracted far off
// axis (through the edges) misses the card and carries the surroundings.
vec3 environment(vec3 o, vec3 d) {
  if (d.z <= 1e-4) return uAmbient;
  float toCard = (uBackdrop.x - o.z) / d.z;
  if (d.y < 0. && (uFloorY - o.y) / d.y < toCard) return uAmbient;
  vec3 p = o + d * toCard;
  vec3 q = uPicture * (p - uCamera);
  if (q.x <= 1e-6) return uAmbient;
  vec2 at = abs(q.yz / q.x) / uBackdrop.yz;
  return mix(uAmbient, uLight, 1. - smoothstep(.85, 1., max(at.x, at.y)));
}

vec3 mediaSrgbAt(vec2 screen) {
  vec2 uv = (clamp(screen, 0., 1.) - uMediaRect.xy) / uMediaRect.zw;
  vec4 media = textureLod(uMedia, uv, 0.);
  if (any(lessThan(uv, vec2(0.))) || any(greaterThan(uv, vec2(1.)))) media.a = 0.;
  return mix(mix(uMediaGround, media.rgb, media.a), uMediaTint.rgb, uMediaTint.a);
}

vec3 decodeSrgb(vec3 c) {
  return mix(c / 12.92, pow((c + .055) / 1.055, vec3(2.4)), step(.04045, c));
}

vec3 encodeSrgb(vec3 c) {
  c = clamp(c, 0., 1.);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1. / 2.4)) - .055, step(.0031308, c));
}

vec3 mediaAt(vec2 screen) {
  if (uOilMode == 0) return decodeSrgb(mediaSrgbAt(screen));
  // The dock blurs the page under its film by two CSS pixels.
  vec2 stepUv = vec2(2.) / uCanvas;
  vec3 blurred = mediaSrgbAt(screen + stepUv) + mediaSrgbAt(screen - stepUv)
    + mediaSrgbAt(screen + vec2(stepUv.x, -stepUv.y))
    + mediaSrgbAt(screen + vec2(-stepUv.x, stepUv.y));
  return decodeSrgb(blurred * .25);
}

vec3 oilRim(vec2 face, float depth, float cosI) {
  float inset = 1. - length(face);
  float rim = 1. - smoothstep(.01, .15, inset);
  float reflection = (uReflectivity / 1.3) * rim;
  float grazing = pow(1. - cosI, 2.);
  float edgeLight = .55 + .45 * smoothstep(-.6, .65, -.45 * face.x - .85 * depth);
  vec3 light = vec3(.9, .95, 1.) * (.08 + .20 * grazing) * edgeLight;
  if (uOilMode == 2) {
    // Bubble Liquid uses 480 nm, drainage .35 and an .83 oil opacity. Map
    // the film to each disc and sample the same spectral reflectance table.
    float below = clamp(.5 + .5 * depth, 0., 1.);
    float drainage = mix(1., .18 + 1.9 * pow(below, 1.6), .35);
    float wave = .17 * sin(3.1 * face.x + 1.7 * depth) + .07 * sin(5. * face.x - 4. * depth);
    float thickness = 480. * drainage * (1. + wave);
    vec2 cells = vec2(textureSize(uOilTable, 0));
    vec2 uv = (vec2(thickness / ${mo.toFixed(1)}, cosI) * (cells - 1.) + .5) / cells;
    vec3 film = textureLod(uOilTable, uv, 0.).rgb;
    float grey = dot(film, vec3(.2126, .7152, .0722));
    light += (film - grey) * (2. * .83) * (.65 + grazing);
  }
  return max(vec3(0.), light * reflection);
}

vec4 oilGlass(vec3 behind, vec3 rim, vec3 tint) {
  // The dock's CSS tint composites above brightness(.84), saturation(1.48)
  // and blur(2px). Its light theme uses white and brightness(1.08).
  bool dark = uOilMode == 2;
  float tintAlpha = uHasMedia ? mix(uOilTintAlpha, 1., uColorOpacity) : uOilTintAlpha;
  float reflected = max(rim.r, max(rim.g, rim.b));
  float loss = clamp(reflected * (dark ? .55 : 1.9), 0., 1.);
  vec3 highlight = rim * (dark ? 1. : .65);
  if (uTransparent && !uHasMedia) {
    float alpha = tintAlpha + (1. - tintAlpha) * loss;
    return vec4((tint * tintAlpha * (1. - loss) + highlight) / max(alpha, 1e-6), alpha);
  }
  vec3 srgb = encodeSrgb(behind);
  float grey = dot(srgb, vec3(.213, .715, .072));
  srgb = clamp((grey + (srgb - grey) * 1.48) * (dark ? .84 : 1.08), 0., 1.);
  return vec4(decodeSrgb(mix(srgb, encodeSrgb(tint), tintAlpha)) * (1. - loss) + highlight, 1.);
}

// Project the ray leaving the stack onto the background plane. The same
// projection puts an unrefracted ray back at its original screen position.
bool backdropUv(vec3 o, vec3 d, out vec2 uv) {
  if (d.z <= 1e-4) return false;
  float distance = max(0., (.25 * uBackdrop.x - o.z) / d.z);
  vec3 q = uPicture * (o + distance * d - uCamera);
  if (q.x <= 1e-6) return false;
  uv = .5 + q.yz / (q.x * uCanvas * uView.x);
  return true;
}

vec3 transmittedMedia(vec3 o, vec3 d) {
  vec2 uv;
  return backdropUv(o, d, uv) ? mediaAt(uv) : uAmbient;
}

// A rectangular studio light projected onto the rounded glass by its
// reflected direction. The falloff softens the diffuser's edges.
float studioPanel(vec3 d, vec3 axis, vec3 right, vec2 size) {
  float facing = dot(d, axis);
  if (facing <= .05) return 0.;
  vec3 up = cross(axis, right);
  vec2 uv = abs(vec2(dot(d, right), dot(d, up))) / (facing * size);
  return 1. - smoothstep(.68, 1., max(uv.x, uv.y));
}

float studioGlint(vec3 d) {
  vec3 key = normalize(vec3(-.13, .23, -.97));
  vec3 strip = normalize(vec3(.63, -.54, -.56));
  vec3 fill = normalize(vec3(-.24, -.80, .55));
  return 16. * studioPanel(d, key, normalize(cross(vec3(0., 1., 0.), key)), vec2(.78, .43))
    + 6. * studioPanel(d, strip, normalize(cross(vec3(0., 1., 0.), strip)), vec2(.18, .52))
    + .30 * studioPanel(d, fill, normalize(cross(vec3(0., 1., 0.), fill)), vec2(.62, .26));
}

vec3 clearReflection(vec3 o, vec3 d) {
  if (uHasMedia && o.z < .25 * uBackdrop.x) {
    vec2 uv;
    if (backdropUv(o, d, uv) && all(greaterThanEqual(uv, vec2(0.))) && all(lessThanEqual(uv, vec2(1.))))
      return mediaAt(uv);
  }
  return uAmbient;
}

struct Hit {
  float s; vec3 center; vec2 ab; float r; int row;
#if HAS_INLAY
  // The logo's slice is cut into the glass: it grows with the disc in the
  // intro (stretch), and perUnit maps world x across the logo.
  float stretch; float perUnit; float kY; float kX;
  // The logo's sample where the ray enters: density, edge distance, edge
  // direction. It decides most exits and the tint without another read.
  vec4 entry;
#endif
};


// Row heights are bucketed: entry b is the first row at or above the start of
// bucket b, so one fetch brackets the rows a ray can reach (rows are sorted
// bottom to top). The bracket may hold a row or two extra; they are skipped.
int rowBucket(float y) {
  float b = clamp(floor((y - uRowRange.x) * uRowRange.y), 0., ${st-1}.);
  return int(b);
}

bool nearestSlab(vec3 o, vec3 d, out Hit h) {
  float s0 = 0., s1 = 1e3;
  if (abs(d.z) > 1e-7) {
    float sa = (-uDepthMax - o.z) / d.z, sb = (uDepthMax - o.z) / d.z;
    s0 = max(min(sa, sb), 0.);
    s1 = min(max(sa, sb), 1e3);
  } else if (abs(o.z) > uDepthMax) return false;
  if (s1 <= s0) return false;
  float ya = o.y + d.y * s0, yb = o.y + d.y * s1;
  // A row can only meet the ray within one slab radius of this interval.
  // Keep the wider bracket for stacks where the traversal limit can apply.
  float slack = uRows <= MAX_ROWS_PER_RAY ? uRadiusMax + 1e-5 : uSlack;
  int k0 = int(texelFetch(uRowLookup, ivec2(rowBucket(min(ya, yb) - slack), 0), 0).r + .5);
  int k1 = int(texelFetch(uRowLookup, ivec2(rowBucket(max(ya, yb) + slack) + 1, 0), 0).r + .5) - 1;
  if (k1 < k0) return false;
  bool up = d.y >= 0.;
  float best = 1e9;
  for (int i = 0; i < MAX_ROWS_PER_RAY; i++) {
    if (i > k1 - k0) break;
    int k = up ? k0 + i : k1 - i;
    vec4 head = texelFetch(uSlabs, ivec2(0, k), 0);
    int count = int(head.y + .5);
    if (count == 0) continue;
    float y = head.x, r = head.z, ta, tb;
    if (abs(d.y) < 1e-8) {
      if (abs(o.y - y) > r) continue;
      ta = s0; tb = s1;
    } else {
      ta = (y - r - o.y) / d.y;
      tb = (y + r - o.y) / d.y;
      if (ta > tb) { float t = ta; ta = tb; tb = t; }
    }
    if (ta > best) break;
    if (tb < 1e-6) continue;
    ta = max(ta, 0.);
    // Skip rows whose discs the ray passes in front of or behind.
    float za = o.z + d.z * ta, zb = o.z + d.z * tb;
    if (min(za, zb) > head.w || max(za, zb) < -head.w) continue;
    float xa = o.x + d.x * ta, xb = o.x + d.x * tb;
    float xl = min(xa, xb), xr = max(xa, xb);
#if HAS_INLAY
    vec4 mapping = vec4(-1.);
#endif
    for (int j = 0; j < MAX_SPANS; j++) {
      if (j >= count) break;
      vec4 span = texelFetch(uSlabs, ivec2(${Dt} + j, k), 0);
      if (span.x - span.y > xr) break;
      if (span.x + span.y < xl) continue;
      if (min(za, zb) > span.z + r || max(za, zb) < -span.z - r) continue;
      vec3 c = vec3(span.x, y, 0.);
      vec2 ab = max(span.yz - r, vec2(1e-4));
#if HAS_INLAY
      if (mapping.x < 0.) mapping = texelFetch(uSlabs, ivec2(4, k), 0);
      vec4 at;
      float s = plateEnter(o - c, d, ab, r, Plate(k, span.x, span.w, mapping.x, mapping.y, mapping.z), at);
#else
      float s = slabEnter(o - c, d, ab, r);
#endif
      if (s > 0. && s < best) {
        best = s;
        h.center = c;
        h.ab = ab;
        h.r = r;
        h.row = k;
#if HAS_INLAY
        h.stretch = span.w;
        h.perUnit = mapping.x;
        h.kY = mapping.y;
        h.kX = mapping.z;
        h.entry = at;
#endif
      }
    }
  }
  h.s = best;
  return best < 1e8;
}

// Follows the light that reaches the camera along d. The first glass surface
// splits it: the transmitted part continues through the stack, and its mirror
// image is traced too, so the underside of each disc reflects the disc below
// it (color) or, past that disc, the studio (a pale haze toward the far edge).
vec4 trace(vec3 o, vec3 d, vec3 flatBackdrop) {
  vec3 radiance = vec3(0.);
  vec3 transmitted = vec3(0.);
  vec3 transmittance = vec3(0.);
  float cosCrit = sqrt(max(0., 1. - 1. / (uIor * uIor)));
  vec3 mirrorOrigin = vec3(0.), mirrorDir = vec3(0.), mirrorWeight = vec3(0.);
  bool mirrored = false;
  float rearHaze = 0.;
  vec3 softLight = vec3(0.);
  float softLightWeight = 0.;
  float glint = 0.;
  float opacity = 1.;
  vec3 filmRim = vec3(0.);
  vec3 filmTint = vec3(0.);
  vec3 oilBehind = flatBackdrop;
  float colorOpacity = uHasMedia ? uColorOpacity : 0.;
  vec3 solidTint = vec3(0.);
  for (int pass = 0; pass < 2; pass++) {
    vec3 throughput = vec3(1.);
    if (pass == 1) {
      if (!mirrored || uOilMode != 0 || (uClearGlass && uReflectivity <= 0.)) break;
      o = mirrorOrigin;
      d = mirrorDir;
      throughput = mirrorWeight;
    }
    bool open = true;
    for (int event = 0; event < MAX_EVENTS; event++) {
      if (pass == 1 && event == MIRROR_EVENTS) break;
      Hit h;
      if (!nearestSlab(o, d, h)) {
        if (pass == 0 && event == 0) return vec4(uBackground, uTransparent ? 0. : 1.);
        break;
      }
      vec3 hitPoint = o + d * h.s;
      vec3 q = hitPoint - h.center;
#if HAS_INLAY
      Plate plate = Plate(h.row, h.center.x, h.stretch, h.perUnit, h.kY, h.kX);
      vec3 n = plateNormal(q, h.ab, h.r, plate, false);
#else
      vec3 n = nSlab(q, h.ab, h.r);
#endif
      float F = fresnel(-dot(d, n), 1. / uIor);
      vec3 bounce = reflect(d, n);
      if (pass == 0 && event == 0) {
        if (uOilMode == 0 && colorOpacity > 0.)
          solidTint = texelFetch(uSlabs, ivec2(${Ut}, h.row), 0).rgb;
        mirrored = true;
        mirrorOrigin = hitPoint + n * 1e-5;
        mirrorDir = bounce;
        mirrorWeight = throughput * F;
        vec2 face = q.xz / (h.ab + h.r);
        float across = abs(face.x);
        float chord = sqrt(max(.025, 1. - across * across));
        float depth = face.y / chord;
        if (uOilMode != 0) {
          filmRim = oilRim(face, depth, clamp(-dot(d, n), 1e-4, 1.));
          filmTint = texelFetch(uSlabs, ivec2(2, h.row), 0).rgb;
#if HAS_INLAY
          filmTint = pow(filmTint, vec3(h.entry.x));
#endif
          if (!uHasMedia) return oilGlass(flatBackdrop, filmRim, filmTint);
        } else if (uClearGlass && !uHasMedia) {
          // Neutral reflection across the glass, strongest where the
          // curved edge meets the view at grazing angles.
          float bevel = smoothstep(.82, 1., length(face));
          float front = 1. - smoothstep(-1., -.40, depth);
          glint = F * (.44 + .24 * front + .15 * bevel) * uReflectivity;
        } else if (!uClearGlass) {
          // A broad fill through the face and a deeper tint through the
          // polished front rim. The ray-traced light still carries the
          // reflections of adjacent discs and the shape of the light card.
          float side = smoothstep(.24, .85, across);
          float rimWidth = clamp(.004 / (h.ab.y + h.r), .12, .36) * mix(1., .58, side);
          float rim = 1. - smoothstep(-1., -1. + rimWidth, depth);
          vec4 faceLight = texelFetch(uSlabs, ivec2(2, h.row), 0);
          vec4 rimLight = texelFetch(uSlabs, ivec2(3, h.row), 0);
#if HAS_INLAY
          {
            // A cut edge facing the camera is a polished front rim too: the
            // light crosses the glass along it and takes the deeper tint.
            vec4 here = h.entry;
            float cut = here.y * plateUnit(plate);
            float front = smoothstep(.15, .75, -plateOutward(plate, here).y);
            rim = max(rim, front * smoothstep(-1.15 * PLATE_BEVEL * h.r, -.2 * PLATE_BEVEL * h.r, cut));
          }
          {
            // The face and rim tints are the card's light through the glass:
            // scale their absorption with the design's density.
            float density = h.entry.x;
            float bottom = 1. - smoothstep(-.49, -.34, h.center.y);
            vec3 clearFace = max(min(uLight, vec3(1.)), vec3(1e-5));
            vec3 clearRim = max(uLight * (.29 + .47 * bottom), vec3(1e-5));
            faceLight.rgb = clearFace * pow(clamp(faceLight.rgb / clearFace, 1e-4, 1.), vec3(density));
            rimLight.rgb = clearRim * pow(clamp(rimLight.rgb / clearRim, 1e-4, 1.), vec3(density));
          }
#endif
          vec3 edge = mix(rimLight.rgb, faceLight.rgb, side * .21);
          softLight = mix(faceLight.rgb, edge, rim);
          softLightWeight = mix(mix(.75, .53, rimLight.a), .94, rim);
          if (HAS_REFLECTIVITY) {
            float clear = clamp(uReflectivity, 0., 1.);
            softLightWeight *= mix(1., .08, clear);
            // A broad reflected strip remains visible along the front bevel
            // on a dark set, even outside the main softbox's narrower image.
            float backdrop = dot(uBackground, vec3(.2126, .7152, .0722));
            float darkSet = 1. - smoothstep(.03, .55, backdrop);
            float strip = rim * (.12 + .24 * smoothstep(-.1, .95, -bounce.z)) * darkSet;
            glint = (F * studioGlint(bounce) + strip) * uReflectivity;
            opacity = mix(1., clamp(.13 + .44 * rim + F + glint, 0., 1.), clear);
          }
          // The far face catches diffuse light from the backdrop as it turns
          // away from the viewer. The polished front edge stays sharp.
          rearHaze = smoothstep(mix(.46, .56, faceLight.a), 1.05, depth) * mix(.91, .84, faceLight.a);
          // The narrower chord at either tip catches more diffuse light.
          rearHaze = max(rearHaze, smoothstep(.72, 1., across) * (1. - rim) * .34);
        }
      } else {
        vec3 reflectedScene = uClearGlass ? clearReflection(hitPoint, bounce) * uReflectivity : environment(hitPoint, bounce);
        radiance += throughput * F * reflectedScene;
        if (pass == 0 && HAS_REFLECTIVITY && uOilMode == 0 && (!uClearGlass || !uHasMedia)) {
          // Wide discs spread the image of the next rim over a longer arc.
          // Redirect more light at that bevel to keep its contour legible.
          float widthWeight = smoothstep(.035, .20, h.ab.x);
          float bevel = smoothstep(.84, .985, length(q.xz / (h.ab + h.r)));
          float edgeReflection = .32 * widthWeight * bevel * min(1., uReflectivity);
          if (uClearGlass) radiance += throughput * edgeReflection * uLight * .26;
          throughput *= 1. - edgeReflection;
        }
      }
      throughput *= 1. - F;
      vec3 di = refract(d, n, 1. / uIor);
      if (dot(di, di) < 1e-6) { open = false; break; }
      q -= n * 1e-6;
      float path = 0.;
#if HAS_INLAY
      if (pass == 1 && (!uClearGlass || !uHasMedia || abs(n.y) > .999)) {
        // The mirror image only needs the color of the plate it meets: light
        // crosses a thin flat plate and leaves parallel to where it entered.
        path = 2. * h.r / max(abs(di.y), .2);
        throughput *= 1. - fresnel(abs(di.y), uIor);
        o = hitPoint + d * (path * 1.0001);
      } else
#endif
      for (int bounceIndex = 0; bounceIndex <= MAX_INTERNAL; bounceIndex++) {
        vec3 exitNormal;
#if HAS_INLAY
        path += plateExit(q, di, h.ab, h.r, cosCrit, plate, bounceIndex == 0 ? h.entry : vec4(1e9), exitNormal);
#else
        path += slabExit(q, di, h.ab, h.r, cosCrit, exitNormal);
#endif
        vec3 out_ = refract(di, -exitNormal, uIor);
        if (dot(out_, out_) < 1e-6 && bounceIndex < MAX_INTERNAL) {
          di = reflect(di, exitNormal);
          q -= exitNormal * 1e-6;
          continue;
        }
        // Light still trapped after the last bounce leaves along the edge it reached.
        if (dot(out_, out_) < 1e-6) out_ = normalize(di + exitNormal);
        else throughput *= 1. - fresnel(dot(di, exitNormal), uIor);
        d = out_;
        o = q + h.center + d * 1e-5;
        break;
      }
#if HAS_INLAY
      // The glass's density where the light entered (the plate is thin).
      vec3 sigma = texelFetch(uSlabs, ivec2(1, h.row), 0).rgb * h.entry.x;
#else
      vec3 sigma = texelFetch(uSlabs, ivec2(1, h.row), 0).rgb;
#endif
      throughput *= exp(-sigma * path);
      // Light this dim cannot change the pixel any more.
      if (max(throughput.r, max(throughput.g, throughput.b)) < .004) { open = false; break; }
    }
    if (open && uClearGlass) {
      if (pass == 0) {
        transmittance = throughput;
        transmitted = throughput * (uHasMedia ? transmittedMedia(o, d) : uBackground);
      } else {
        radiance += throughput * clearReflection(o, d) * uReflectivity;
      }
    } else if (open) {
      bool refractsMedia = uHasMedia && (HAS_REFLECTIVITY || uOilMode != 0);
      vec3 scene = refractsMedia && pass == 0 ? transmittedMedia(o, d) : environment(o, d);
      if (uOilMode != 0 && uHasMedia && pass == 0)
        oilBehind = mix(flatBackdrop, scene, clamp(throughput.r * 1.2, 0., 1.));
      radiance += throughput * scene;
    }
  }
  if (uOilMode != 0) return oilGlass(oilBehind, filmRim, filmTint);
  if (uClearGlass) {
    vec3 reflected = radiance + uLight * glint;
    if (uHasMedia || !uTransparent) return vec4(mix(transmitted, solidTint, colorOpacity) + reflected, 1.);
    // A transparent export carries the reflected light and transmission loss.
    // Background displacement is baked only when the source image is present.
    float loss = 1. - dot(transmittance, vec3(.2126, .7152, .0722));
    float alpha = max(loss, max(reflected.r, max(reflected.g, reflected.b)));
    return vec4(reflected / max(alpha, 1e-6), alpha);
  }
  vec3 glass = mix(radiance, softLight, softLightWeight) + glint;
  if (uHasMedia) {
    vec3 composite = HAS_REFLECTIVITY
      ? mix(glass, flatBackdrop, rearHaze)
      : flatBackdrop * mix(clamp(glass, 0., 1.), vec3(1.), rearHaze);
    return vec4(mix(composite, solidTint + glint, colorOpacity), 1.);
  }
  if (uTransparent) return vec4(glass, mirrored ? (1. - rearHaze) * opacity : 0.);
  return vec4(mix(glass, uBackground, rearHaze), 1.);
}

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * .1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

// Opposite pairs cover equal-area lens rings and cancel the subpixel offset.
// Sharing the pattern across pixels keeps a short batch free of pixel noise.
vec4 motionSample(int i) {
  int pairs = uSamples / 2;
  if (i == pairs * 2) return vec4(.5, .5, 0., 0.);
  float ring = float(i / 2) + .5;
  float opposite = float(i % 2);
  vec2 pixel = fract(ring * vec2(.75487767, .56984029)) - .5;
  float angle = fract(ring * .61803399 + .5 * opposite);
  return vec4(.5 + pixel * (1. - 2. * opposite), ring / float(pairs), angle);
}

// Every four rays cover all four quadrants. The same prefix is used while
// moving and at rest, so a thin reflection cannot lose a strip of samples
// when the preview switches between the two.
vec2 clearGlassJitter(int index) {
  vec2 quadrant = vec2(float(index % 2), float((index / 2) % 2));
  vec2 offset = fract(vec2(.75, .25) + .5 * quadrant.yx
    + float(index / 4) * vec2(.61803399, .41421356));
  return .5 * (quadrant + offset) - .5;
}

void main() {
  vec4 sum = vec4(0.);
  vec3 flatBackdrop = uHasMedia ? mediaAt(gl_FragCoord.xy / uCanvas) : uBackground;
  // Per-pixel Cranley-Patterson rotation of a 4D low-discrepancy (R4) sequence:
  // two dimensions place the sample in the pixel, two place it on the lens.
  vec4 shift = vec4(0.);
  // A shared sequence keeps the film and sharp backgrounds from turning into grain.
  if (!uMotionSampling && !uHasMedia && !uClearGlass && uOilMode == 0) {
    shift = vec4(hash12(gl_FragCoord.xy), hash12(gl_FragCoord.xy + 17.), hash12(gl_FragCoord.xy + 41.), hash12(gl_FragCoord.xy + 73.));
  }
  const vec4 R4 = vec4(.8566748838545029, .7338918566271260, .6287067210378086, .5385972572236101);
  for (int i = 0; i < 64; i++) {
    if (i >= uSamples) break;
    vec4 u = uMotionSampling ? motionSample(i) : fract(float(i + uSampleOffset) * R4 + shift);
    vec2 jitter = uClearGlass ? clearGlassJitter(i + uSampleOffset) : u.xy - .5;
    vec2 p = (gl_FragCoord.xy + jitter - .5 * uCanvas) * uView.x + uView.yz;
    vec3 dir = normalize(uForward + uRight * p.x + uUp * p.y);
    vec3 origin = uCamera;
    if (HAS_LENS) {
      // Tilt-shift thin lens: rays through the aperture meet again on the
      // plane z = uFocus.x + uFocus.y * y, through the near edges of the discs.
      vec3 axis = normalize(uForward);
      float focus = uFocus.x;
      if (uCalibratedApple) {
        // The smaller leaf discs sit closer to the midplane of the stack.
        focus *= mix(1., .3, smoothstep(.225, .27, p.y));
      }
      vec3 focal = uCamera + dir * ((focus + uFocus.y * uCamera.y - uCamera.z) / (dir.z - uFocus.y * dir.y));
      float radius = sqrt(u.z) * uAperture;
      float angle = u.w * 6.2831853;
      origin = uCamera + (uRight * cos(angle) + normalize(cross(axis, uRight)) * sin(angle)) * radius;
      dir = normalize(focal - origin);
    }
    vec4 ray = clamp(trace(origin, dir, flatBackdrop), 0., 1.);
    sum += vec4(ray.rgb * ray.a, ray.a);
  }
  vec4 color = sum / float(uSamples);
  if (uEncode && color.a > 0.) color.rgb = encodeSrgb(color.rgb / color.a) * color.a;
  fragColor = color;
}`,ia=`#version 300 es
precision highp float;
uniform sampler2D uAccumulation;
uniform bool uEncode;
out vec4 fragColor;
vec3 encodeSrgb(vec3 c) {
  c = clamp(c, 0., 1.);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1. / 2.4)) - .055, step(.0031308, c));
}
void main() {
  vec4 c = texelFetch(uAccumulation, ivec2(gl_FragCoord.xy), 0);
  vec3 rgb = c.a > 0. ? c.rgb / c.a : vec3(0.);
  fragColor = vec4(uEncode ? encodeSrgb(rgb) : rgb, c.a);
}`,xo={apple:`data:image/svg+xml;utf8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="#000"><path d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701"/></svg>')}`},la=["#f3ef3e","#f1e409","#c3d006","#a1d512","#48cf17","#67ece0"],oo={colors:["#fff27b","#fce854","#d4e13b","#a5e13e","#58d849","#69f3df"],backgroundColor:"#000000",lightColor:"#fffdf1",ambient:.18,exposure:1.16,reflectivity:0},ao={lightColor:"#ffffff",ambient:.05,exposure:1,reflectivity:1.3},ro={ior:1.1,reflectivity:1.6},bo={citrus:{colors:la,backgroundColor:"#ffffff",lightColor:"#ffffff",ambient:.05,exposure:1.18,reflectivity:0},ocean:{colors:["#a8ecff","#62c6ff","#3f8cff","#5a5cff","#9a6bff"],backgroundColor:"#ffffff",lightColor:"#ffffff",ambient:.05,exposure:1.18,reflectivity:0},sunset:{colors:["#ffe45c","#ffc23c","#ff8a3d","#ff5a5a","#ff4fa3"],backgroundColor:"#ffffff",lightColor:"#ffffff",ambient:.05,exposure:1.18,reflectivity:0},citrusDark:oo,oceanDark:{colors:["#abedff","#6acfff","#659bff","#8285ff","#bd97ff"],backgroundColor:"#000000",lightColor:"#edf4ff",ambient:.22,exposure:1.24,reflectivity:0},sunsetDark:{colors:["#ffe894","#ffcb71","#ff9b68","#ff7586","#ff84c5"],backgroundColor:"#000000",lightColor:"#fff2ed",ambient:.18,exposure:1.16,reflectivity:0},clear:{...ro,colors:["#ffffff","#f1f3f5"],backgroundColor:"#ffffff",lightColor:"#ffffff",ambient:.27,exposure:.89},clearDark:{...ro,clearGlass:!0,colors:["#ffffff","#f7f9fb"],backgroundColor:"#000000",lightColor:"#f1f5f9",ambient:.045,exposure:1},oil:{...ao,colors:["#ffffff","#ffffff"],backgroundColor:"#ffffff",oilFinish:"light"},oilDark:{...ao,colors:["#141414","#141414"],backgroundColor:"#000000",oilFinish:"dark"},night:oo},yo=[[319,347,63.9,68.6,.02],[284.3,347,71.7,83.9,.065],[263.8,342.5,90.1,104.3,.12],[247.5,333.6,111.1,126.6,.16],[237.4,318.2,134.9,149.6,.2],[232.8,294,158.2,168.7,.21],[232.7,262.8,177.6,181.6,.16],[86.1,228,199.2,219.6,0],[255.2,412,197,220.8,0],[55.8,439.8,216.9,245.4,.045],[35.4,405.3,248.2,275.1,.18],[26.4,389.5,280.2,304.6,.27],[23.1,381.7,311.9,333.3,.4],[21.7,384.5,343.2,362.6,.52],[25,394.8,374.6,392.5,.64],[31.2,414.2,405.7,422.3,.76],[41,453.2,436.6,452.2,.79],[55.2,442.3,470.8,482.6,.807],[69.7,425.7,504.8,512.7,.902],[91.1,406,538.3,543.2,.949],[119.6,218.6,571.8,573.7,1],[279.2,378.2,571.7,573.8,1]],Xe={logo:xo.apple,slabs:yo.length,renderMode:"auto",phase:.75,band:0,minPieceSlabs:7,thickness:.008,depth:.5,elevation:47,distance:.6,keystone:0,ior:1.42,density:1,clearGlass:!1,oilFinish:"none",...bo.citrus,backdropSize:1.3,backdropDistance:4,aperture:0,focus:-1,logoScale:.73,tilt:3,intro:!0,introDuration:1.6,delay:0,speed:1,samples:48,maxDpr:null},K=(t,o,c,r)=>typeof t=="number"&&Number.isFinite(t)?Math.min(r,Math.max(c,t)):o,ct=(t,o)=>typeof t=="string"&&/^#[0-9a-f]{6}$/i.test(t)?t:o;function ca(t){const o=Xe;return{logo:typeof t.logo=="string"&&t.logo?t.logo:o.logo,slabs:Math.round(K(t.slabs,o.slabs,3,ho)),renderMode:t.renderMode==="detailed"||t.renderMode==="ellipses"?t.renderMode:o.renderMode,phase:K(t.phase,o.phase,0,1),band:K(t.band,o.band,0,1),minPieceSlabs:Math.round(K(t.minPieceSlabs,o.minPieceSlabs,1,24)),thickness:K(t.thickness,o.thickness,.001,.05),depth:K(t.depth,o.depth,.05,6),elevation:K(t.elevation,o.elevation,0,60),distance:K(t.distance,o.distance,.5,20),keystone:K(t.keystone,o.keystone,0,1),ior:K(t.ior,o.ior,1.05,2.4),reflectivity:K(t.reflectivity,o.reflectivity,0,2),clearGlass:t.clearGlass===!0,oilFinish:t.oilFinish==="light"||t.oilFinish==="dark"?t.oilFinish:"none",density:K(t.density,o.density,0,8),colors:Array.isArray(t.colors)&&t.colors.length>=2?t.colors.slice(0,6).map((c,r)=>ct(c,o.colors[r]??o.colors[0])):o.colors,backgroundColor:t.backgroundColor==="transparent"?"transparent":ct(t.backgroundColor,o.backgroundColor),lightColor:ct(t.lightColor,o.lightColor),exposure:K(t.exposure,o.exposure,.1,6),ambient:K(t.ambient,o.ambient,0,3),backdropSize:K(t.backdropSize,o.backdropSize,1,10),backdropDistance:K(t.backdropDistance,o.backdropDistance,.05,40),aperture:K(t.aperture,o.aperture,0,.5),focus:K(t.focus,o.focus,-3,3),logoScale:K(t.logoScale,o.logoScale,.1,1),tilt:K(t.tilt,o.tilt,0,20),intro:typeof t.intro=="boolean"?t.intro:o.intro,introDuration:K(t.introDuration,o.introDuration,.1,10),delay:K(t.delay,o.delay,0,30),speed:K(t.speed,o.speed,.1,4),samples:Math.round(K(t.samples,o.samples,1,256)),maxDpr:typeof t.maxDpr=="number"&&Number.isFinite(t.maxDpr)?Math.min(4,Math.max(.5,t.maxDpr)):o.maxDpr}}const Lt=t=>t<=.0031308?t*12.92:1.055*Math.min(1,t)**(1/2.4)-.055,$e=t=>{const o=parseInt(t.slice(1),16);return[o>>16&255,o>>8&255,o&255].map(c=>{const r=c/255;return r<=.04045?r/12.92:((r+.055)/1.055)**2.4})};function gt(t,o,c){const r=Math.min(1,Math.max(0,(c-t)/(o-t)));return r*r*(3-2*r)}function fa(t,o){const c=Math.min(1,Math.max(0,t))*(o.length-1),r=Math.min(o.length-2,Math.floor(c)),d=c-r,h=d*d*(3-2*d);return o[r].map((s,n)=>s+(o[r+1][n]-s)*h)}const ha=t=>{const o=Math.min(1,Math.max(0,t));return 1-(1-o)**4*(1-4.3*o)};function qt(t,o,c){const[r,d,h]=t,[s,n,e]=o,[u,a,f]=c,l=1/(r*(n*f-e*a)-s*(d*f-h*a)+u*(d*e-h*n)||1e-9),m=[(n*f-e*a)*l,(u*e-s*f)*l,(s*a-u*n)*l],_=[(a*h-d*f)*l,(r*f-u*h)*l,(u*d-r*a)*l],R=[(d*e-n*h)*l,(s*h-r*e)*l,(r*n-s*d)*l];return new Float32Array([m[0],_[0],R[0],m[1],_[1],R[1],m[2],_[2],R[2]])}function Ct(t,o){const c=qt(t.forward,t.right,t.up),r=o.map((n,e)=>n-t.position[e]),d=c[0]*r[0]+c[3]*r[1]+c[6]*r[2],h=c[1]*r[0]+c[4]*r[1]+c[7]*r[2],s=c[2]*r[0]+c[5]*r[1]+c[8]*r[2];return[h/d,s/d]}function it(t,o=0,c=0){const r=t.distance,d=Math.max(0,Math.min(1.3,t.elevation*Math.PI/180+c)),h=[r*Math.sin(o),-r*Math.tan(d),-r*Math.cos(o)],s=h.map(_=>-_),n=Math.hypot(...s),e=s.map(_=>_/n),u=Math.hypot(e[2],e[0]),a=[e[2]/u,0,-e[0]/u],f=[e[1]*a[2]-e[2]*a[1],e[2]*a[0]-e[0]*a[2],e[0]*a[1]-e[1]*a[0]],i=t.keystone,l=[f[0]*i,f[1]*i+(1-i),f[2]*i],m=Math.hypot(l[0],l[1],l[2]);return{position:h,forward:s,right:a,up:l.map(_=>_/m)}}function It(t,o){const[,c,r]=t.forward,[,d,h]=t.up,s=Math.max(r+o*h,r*.05);return{y:r*(c+o*d)/s-c,scale:r/s,stretch:r*(d*r-c*h)/(s*s)}}function ua(t){const[,o,c]=it(Xe).forward,r=518,d=1/17,h=yo.map(([l,m,_,R,z])=>{const U=(319-_+1)/r,P=(319-R)/r,E=((l+m)/2-240)/r,C=(m-l)/2/r,D=(U-P)/(o+U),B=1-D**2;return{y:P-(o+P)*D**2,pitch:d,tint:z,spans:[{x:E*B,a:Math.sqrt(B*(C**2-(E*D)**2)),halfDepth:D*c}]}}),s=(l,m)=>{if(l.length===m)return l;const _=Math.min(1,l.length/m);return Array.from({length:m},(R,z)=>{const U=m===1?(l.length-1)/2:z/(m-1)*(l.length-1),P=Math.min(Math.floor(U),l.length-2),E=l[P],C=l[P+1],D=(B,y)=>B+(y-B)*(U-P);return{y:D(E.y,C.y),pitch:d,tint:D(E.tint,C.tint),spans:[{x:D(E.spans[0].x,C.spans[0].x),a:D(E.spans[0].a,C.spans[0].a),halfDepth:_*D(E.spans[0].halfDepth,C.spans[0].halfDepth)}]}})},n=(l,m)=>{if(m===2)return l;if(m===0)return[];const[_,R]=l;return[{y:(_.y+R.y)/2,pitch:d,tint:(_.tint+R.tint)/2,spans:[..._.spans,...R.spans]}]},e=t>=14?2:t>=5?1:0,u=t>=16?2:t>=7?1:0,a=t-e-u,f=Math.round(7*a/18),i=[...s(h.slice(0,7),f),...n(h.slice(7,9),e),...s(h.slice(9,-2),a-f),...n(h.slice(-2),u)];return i.sort((l,m)=>l.y-m.y),{rows:i,pitch:d,width:(453.2-21.7)/r}}function zt(t,o){if(!t)return o;if(!o)return t;const c=Math.min(t.x,o.x),r=Math.min(t.y,o.y);return{x:c,y:r,w:Math.max(t.x+t.w,o.x+o.w)-c,h:Math.max(t.y+t.h,o.y+o.h)-r}}const da=2,pa=4,ma=.25,no=12,ga=36e5,so=[1.6,18],io=[1.25,14];let lo;function xa(t,o,{onReady:c,onLogoReady:r,onFallback:d,paused:h=!1,exportSize:s}={}){const n=t.ownerDocument.defaultView??window,e=t.getContext("webgl2",{alpha:!0,antialias:!1,depth:!1,stencil:!1,premultipliedAlpha:!1,preserveDrawingBuffer:!0,powerPreference:"high-performance"});if(!e)return d?.(),null;const u=(p,S)=>{const L=e.createShader(p);if(e.shaderSource(L,S),e.compileShader(L),!e.getShaderParameter(L,e.COMPILE_STATUS))throw new Error(e.getShaderInfoLog(L)??"Shader compile failed");return L},a=p=>{const S=e.createProgram();if(e.attachShader(S,u(e.VERTEX_SHADER,ra)),e.attachShader(S,u(e.FRAGMENT_SHADER,p)),e.linkProgram(S),!e.getProgramParameter(S,e.LINK_STATUS))throw new Error(e.getProgramInfoLog(S)??"Program link failed");return S},f=!!e.getExtension("EXT_color_buffer_float"),i=new Map,l=p=>{const S=na(p);let L=i.get(S);return L||i.set(S,L=a(sa(p))),L},m=p=>p.logo===xo.apple&&p.renderMode!=="detailed"&&p.phase===Xe.phase&&p.band===Xe.band&&p.minPieceSlabs===Xe.minPieceSlabs,_=(p,S,L,G=!1)=>({hasMedia:L,oilMode:p.oilFinish==="dark"?2:p.oilFinish==="light"?1:0,clearGlass:p.clearGlass&&p.oilFinish==="none",calibratedApple:S,transparent:p.backgroundColor==="transparent",reflective:p.reflectivity>0,lens:p.aperture>0,encode:!f,inlay:G});let R,z;try{z=a(ia),R=l(_(o,m(o),!1))}catch(p){return console.error(p),d?.(),null}const U=new Map,P=(p,S)=>{let L=U.get(p);return L||U.set(p,L=new Map),L.has(S)||L.set(S,e.getUniformLocation(p,S)),L.get(S)},E=p=>P(R,p),C=e.createVertexArray(),D=(p=e.NEAREST)=>{const S=e.createTexture();return e.bindTexture(e.TEXTURE_2D,S),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_MIN_FILTER,p),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_MAG_FILTER,p),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_WRAP_S,e.CLAMP_TO_EDGE),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_WRAP_T,e.CLAMP_TO_EDGE),S},B=D(),y=D(),F=new Float32Array(st+1);let k=[0,1];const b=D(),g=D();e.texParameteri(e.TEXTURE_2D,e.TEXTURE_MIN_FILTER,e.LINEAR),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_MAG_FILTER,e.LINEAR),e.texImage2D(e.TEXTURE_2D,0,e.RGBA8,1,1,0,e.RGBA,e.UNSIGNED_BYTE,null);const I=D();e.texParameteri(e.TEXTURE_2D,e.TEXTURE_MIN_FILTER,e.LINEAR),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_MAG_FILTER,e.LINEAR),e.texImage2D(e.TEXTURE_2D,0,e.RGBA8,1,1,0,e.RGBA,e.UNSIGNED_BYTE,null);let x=!1;const A=new Map,v=()=>{for(const p of A.values())e.deleteTexture(p.design),e.deleteTexture(p.width);A.clear()},M=e.createFramebuffer();let w=null,q="",O="",Q=-1,H=0,ee=0,be=1,ce=1,fe=!1,Me=!1,he=!1,Ce=null;const Ie=e.getParameter(e.MAX_TEXTURE_SIZE),N=Dt+Ot;let T=o,we=null,X=null,Fe=!1,_e="",ue="",Re="",W=new Float32Array(0),Ke=-1,Ae={depth:0,pitch:0,radius:0},oe={x0:0,x1:0,y0:0,y1:0,z:0},Je=!1,Ze=!1,bt=!0,We=0,de=0,pe=0,Qe=null,Ne=null,yt,ke=0,ze=!0;const qe=n.matchMedia("(prefers-reduced-motion: reduce)");let Ye=h||qe.matches||!T.intro?1/0:0,Ve=!h&&!qe.matches,Oe=null,ft=-1,vt=0,Mt=!1,ht=!1,Be=1,ut=1,dt=0,pt=1e3;const se={x:0,y:0,tx:0,ty:0},Et=p=>T.intro?Math.min(1,Math.max(0,(p-T.delay)*T.speed/T.introDuration)):1,et=()=>({...T,distance:T.distance*Math.max(1,X?.width??1)}),Bt=()=>{if(we?.logo!==ue)return;const p=[ue,T.slabs,T.renderMode,T.phase,T.band,T.minPieceSlabs].join();p!==_e&&(_e=p,Fe=m({...T,logo:ue}),X=Fe?ua(T.slabs):Qo(we.mask,Uo({slabs:T.slabs,renderMode:T.renderMode,phase:T.phase,band:T.band,minPieceSlabs:T.minPieceSlabs})),W=new Float32Array(X.rows.length*N*4),ze=!0)},vo=()=>{const p=X?.inlay;if(!p)return;const S=A.get(p);if(S){A.delete(p),A.set(p,S);return}if(A.size===2)for(const[ae,te]of A){e.deleteTexture(te.design),e.deleteTexture(te.width),A.delete(ae);break}const{size:L,depth:G,data:$}=p,Y=$.length/(L*4),le=D(e.LINEAR);e.texImage2D(e.TEXTURE_2D,0,e.RGBA16F,L,Y,0,e.RGBA,e.FLOAT,$);const me=D(e.LINEAR);e.texImage2D(e.TEXTURE_2D,0,e.R16F,L,Y,0,e.RED,e.FLOAT,p.widths),A.set(p,{design:le,width:me})},Nt=p=>{if(!X)return;const S=T.thickness/2,L=X.rows,G=ze?T.colors.map($e):null,$=ze?$e(T.lightColor).map(te=>te*T.exposure):null,Y=L[0]?.y??0,le=Math.max((L[L.length-1]?.y??0)-Y,1e-6),me=it(et());Ae={depth:0,pitch:0,radius:0},oe={x0:1/0,x1:-1/0,y0:1/0,y1:-1/0,z:0};let ae=-1/0;if(L.forEach((te,Se)=>{const j=It(me,te.y);te.pitch*j.stretch;const V=Se*N*4,ie=(te.y-Y)/le*.55,ye=Math.min(1,Math.max(0,(p-ie)/.45)),Ue=ha(ye),ve=S*j.scale;if(W[V]=j.y,W[V+1]=Ue>.02?te.spans.length:0,W[V+2]=ve,W[V+3]=ve,W[V+7]=1/(j.scale*X.width),X.inlay){const re=Ct(me,[1,j.y,-.001]),ge=Ct(me,[1,j.y,0]),Te=Ct(me,[1,j.y,.001]);W[V+16]=ge[0]/X.width,W[V+17]=Math.max((re[1]-Te[1])/(2*.001),1e-4),W[V+18]=(re[0]-Te[0])/(2*.001)/ge[0]}if(G&&$){const Ee=fa(te.tint??.5-te.y,G),re=W[V],ge=gt(.22,.27,re),Te=1-gt(-.49,-.34,re),je=ge*(1-gt(.28,.46,re));W[V+11]=ge,W[V+15]=gt(.08,.15,re)*(1-ge);for(let ne=0;ne<3;ne++){if(W[V+4*Ut+ne]=Ee[ne],T.oilFinish!=="none"){W[V+4+ne]=0,W[V+8+ne]=Ee[ne];continue}W[V+4+ne]=-Math.log(Math.max(Ee[ne],1e-4))/(2*ve)*T.density;const J=W[V+4+ne]*(2*W[V+2])*(1+.27*je);W[V+8+ne]=Math.min(1,$[ne]*Math.exp(-J));const Pe=$[ne]*Math.exp(-J*(2-.8*Te));W[V+12+ne]=Pe*(.29+.47*Te)}}te.spans.forEach((Ee,re)=>{const ge=V+(Dt+re)*4,Te=Math.max(Ee.a*j.scale,ve*1.05),je=Ee.halfDepth===void 0?T.depth*te.pitch:Ee.halfDepth*(T.depth/Xe.depth),ne=Math.max(Math.min(Te,je*j.scale),ve*1.05),J=Math.max(Te*Ue,ve*1.05),Pe=Math.max(ne*Ue,ve*1.05);W[ge]=Ee.x*j.scale,W[ge+1]=J,W[ge+2]=Pe,W[ge+3]=Te/J,W[V+3]=Math.max(W[V+3],Pe+ve),Ae.depth=Math.max(Ae.depth,Pe,ne*1.08),oe.x0=Math.min(oe.x0,Ee.x*j.scale-Te*1.08),oe.x1=Math.max(oe.x1,Ee.x*j.scale+Te*1.08)}),Ae.radius=Math.max(Ae.radius,ve),oe.y0=Math.min(oe.y0,j.y-ve),oe.y1=Math.max(oe.y1,j.y+ve),ae>-1/0&&(Ae.pitch=Math.max(Ae.pitch,j.y-ae)),ae=j.y}),oe.z=Ae.depth+Ae.radius,ze&&vo(),ze){const te=(W[0]??0)-1e-4,Se=(W[(L.length-1)*N*4]??0)+1e-4,j=st/Math.max(Se-te,1e-6);k=[te,j];for(let V=0,ie=0;V<=st;V++){const ye=te+V/j;for(;ie<L.length&&W[ie*N*4]<ye;)ie++;F[V]=ie}e.bindTexture(e.TEXTURE_2D,y),e.texImage2D(e.TEXTURE_2D,0,e.R32F,st+1,1,0,e.RED,e.FLOAT,F)}e.bindTexture(e.TEXTURE_2D,B),L.length===Ke?e.texSubImage2D(e.TEXTURE_2D,0,0,0,N,L.length,e.RGBA,e.FLOAT,W):(e.texImage2D(e.TEXTURE_2D,0,e.RGBA32F,N,L.length,0,e.RGBA,e.FLOAT,W),Ke=L.length),ft=p,ze=!1},mt=new Map,Gt=(p,S)=>{const L=[de,pe,p,T.aperture,et().distance,T.elevation,T.keystone,oe.x0,oe.x1,oe.y0,oe.y1,oe.z,...S.flat()].join();let G=mt.get(L);return G||(mt.size>64&&mt.clear(),mt.set(L,G=Eo(p,S))),G},Mo=p=>{const S=[];for(const L of[-1,0,1])for(const G of[-1,0,1])S.push([L*p,G*p*.6]);return S},Eo=(p,S)=>{let L=1/0,G=-1/0,$=1/0,Y=-1/0;for(const[j,V]of S){const ie=it(et(),j,V),ye=qt(ie.forward,ie.right,ie.up);for(const Ue of[oe.x0,oe.x1])for(const ve of[oe.y0,oe.y1])for(const Ee of[-oe.z,oe.z]){const re=[Ue-ie.position[0],ve-ie.position[1],Ee-ie.position[2]],ge=ye[0]*re[0]+ye[3]*re[1]+ye[6]*re[2],Te=ye[1]*re[0]+ye[4]*re[1]+ye[7]*re[2],je=ye[2]*re[0]+ye[5]*re[1]+ye[8]*re[2];if(ge<=1e-6)return{x:0,y:0,w:de,h:pe};const ne=Te/ge/p+de/2,J=je/ge/p+pe/2;L=Math.min(L,ne),G=Math.max(G,ne),$=Math.min($,J),Y=Math.max(Y,J)}}const le=4+T.aperture/p*.15,me=Math.max(0,Math.floor(L-le)),ae=Math.max(0,Math.floor($-le)),te=Math.min(de,Math.ceil(G+le)),Se=Math.min(pe,Math.ceil(Y+le));return{x:me,y:ae,w:Math.max(0,te-me),h:Math.max(0,Se-ae)}},Tt=({blend:p,samples:S,sampleOffset:L,motionSampling:G=!1,clear:$=!1})=>{if(!X)return 0;const le=1/(Math.min(de/Math.max(X.width,.001),pe)*T.logoScale),me=qe.matches?0:T.tilt*Math.PI/180,ae=it(et(),se.x*me,-se.y*me*.6),te=T.backgroundColor==="transparent",Se=te?[0,0,0]:$e(T.backgroundColor);if(e.activeTexture(e.TEXTURE3),e.bindTexture(e.TEXTURE_2D,I),T.oilFinish==="dark"&&!x&&(lo??=aa(),e.texImage2D(e.TEXTURE_2D,0,e.RGBA16F,...go,0,e.RGBA,e.FLOAT,lo),x=!0),e.activeTexture(e.TEXTURE2),e.bindTexture(e.TEXTURE_2D,g),w&&Me){const{source:J}=w;e.pixelStorei(e.UNPACK_FLIP_Y_WEBGL,!0);try{be===H&&ce===ee?e.texSubImage2D(e.TEXTURE_2D,0,0,0,e.RGBA,e.UNSIGNED_BYTE,J):(e.texImage2D(e.TEXTURE_2D,0,e.RGBA8,e.RGBA,e.UNSIGNED_BYTE,J),be=H,ce=ee),he=!0}catch{Ce={element:J,url:J.currentSrc},he=!1}finally{e.pixelStorei(e.UNPACK_FLIP_Y_WEBGL,!1),Me=!1}}const j=X.inlay,V=_(T,Fe,!!(w&&he),!!j);if(R=l(V),e.bindFramebuffer(e.FRAMEBUFFER,M),e.viewport(0,0,de,pe),$){const J=f?Se:Se.map(Lt);e.clearColor(J[0],J[1],J[2],te?0:1),e.clear(e.COLOR_BUFFER_BIT),Ne=yt===T.backgroundColor?zt(Ne,Qe):{x:0,y:0,w:de,h:pe},yt=T.backgroundColor,Qe=null}const ie=Gt(le,[[se.x*me,-se.y*me*.6]]);let ye=S;if(G){const J=Gt(le,Mo(me)),Pe=Math.max(1,J.w*J.h),at=Math.max(4,2*Math.floor(ga/(2*Pe))),At=Be>=1?at:Math.max(1,Math.round(at*Be));ye=Math.min(S,At)}if(e.enable(e.SCISSOR_TEST),e.scissor(ie.x,ie.y,ie.w,ie.h),e.useProgram(R),e.bindVertexArray(C),e.uniform1i(E("uMedia"),2),e.uniform1i(E("uOilTable"),3),e.uniform1f(E("uOilTintAlpha"),Math.min(1,.38*.8*T.density)),w&&he){const J=Math.max(de/H,pe/ee)*K(w.backgroundScale,1,1,3),Pe=J*H/de,at=J*ee/pe,At=w.source instanceof HTMLImageElement?K(w.colorOpacity,0,0,1):0;e.uniform1f(E("uColorOpacity"),At),e.uniform4f(E("uMediaRect"),(1-Pe)/2+K(w.backgroundX,0,-100,100)/100,(1-at)/2-K(w.backgroundY,0,-100,100)/100,Pe,at);const kt=$e(ct(w.backgroundTint,"#000000")).map(Lt),St=$e(ct(w.backgroundColor,"#000000")).map(Lt);e.uniform4f(E("uMediaTint"),kt[0],kt[1],kt[2],K(w.backgroundTintOpacity,0,0,1)),e.uniform3f(E("uMediaGround"),St[0],St[1],St[2])}if(j){const J=A.get(j);e.activeTexture(e.TEXTURE4),e.bindTexture(e.TEXTURE_2D,J.design),e.uniform1i(E("uInlay"),4),e.activeTexture(e.TEXTURE5),e.bindTexture(e.TEXTURE_2D,J.width),e.uniform1i(E("uPlateWidth"),5),e.uniform4f(E("uPlate"),j.depth,X.width,2*T.depth,j.span)}e.activeTexture(e.TEXTURE1),e.bindTexture(e.TEXTURE_2D,y),e.uniform1i(E("uRowLookup"),1),e.uniform2f(E("uRowRange"),k[0],k[1]),e.activeTexture(e.TEXTURE0),e.bindTexture(e.TEXTURE_2D,B),e.uniform1i(E("uSlabs"),0),e.uniform1i(E("uRows"),X.rows.length),e.uniform1f(E("uSlack"),Ae.radius+Math.max(Ae.pitch,X.pitch)*.5),e.uniform1f(E("uRadiusMax"),Ae.radius),e.uniform1f(E("uDepthMax"),Ae.depth+Ae.radius),e.uniform3f(E("uCamera"),...ae.position),e.uniform3f(E("uForward"),...ae.forward),e.uniform3f(E("uRight"),...ae.right),e.uniform3f(E("uUp"),...ae.up),e.uniform2f(E("uCanvas"),de,pe),e.uniform3f(E("uView"),le,0,0),e.uniform1f(E("uIor"),T.ior),e.uniform1f(E("uReflectivity"),T.reflectivity),e.uniform3f(E("uBackground"),Se[0],Se[1],Se[2]);const Ue=$e(T.lightColor).map(J=>J*T.exposure);e.uniform3f(E("uLight"),Ue[0],Ue[1],Ue[2]);const ve=T.ambient*T.exposure;e.uniform3f(E("uAmbient"),ve,ve,ve),e.uniformMatrix3fv(E("uPicture"),!1,qt(ae.forward,ae.right,ae.up)),e.uniform1f(E("uFloorY"),oe.y0-.5*(oe.y1-oe.y0)),e.uniform3f(E("uBackdrop"),T.backdropDistance,de/2*le*T.backdropSize,pe/2*le*T.backdropSize),e.uniform1i(E("uOilMode"),T.oilFinish==="dark"?2:T.oilFinish==="light"?1:0),e.uniform1i(E("uSamples"),ye),e.uniform1i(E("uSampleOffset"),L),e.uniform1i(E("uMotionSampling"),G?1:0),e.uniform1f(E("uAperture"),T.aperture);const Ee=it(et()),re=It(Ee,-.5),ge=It(Ee,.5),Te=T.focus*T.depth*X.pitch*re.scale,ne=(T.focus*T.depth*X.pitch*ge.scale-Te)/Math.max(ge.y-re.y,.001);return e.uniform2f(E("uFocus"),Te-ne*re.y,ne),p<1&&(e.enable(e.BLEND),e.blendColor(0,0,0,p),e.blendFunc(e.CONSTANT_ALPHA,e.ONE_MINUS_CONSTANT_ALPHA)),ie.w>0&&ie.h>0&&(e.drawArrays(e.TRIANGLES,0,3),Qe=zt(Qe,ie),Ne=zt(Ne,ie)),e.disable(e.BLEND),e.disable(e.SCISSOR_TEST),e.bindFramebuffer(e.FRAMEBUFFER,null),ye},wt=()=>{const p=Ne;p&&(e.bindFramebuffer(e.FRAMEBUFFER,null),e.viewport(0,0,de,pe),e.enable(e.SCISSOR_TEST),e.scissor(p.x,p.y,p.w,p.h),e.useProgram(z),e.activeTexture(e.TEXTURE0),e.bindTexture(e.TEXTURE_2D,b),e.uniform1i(P(z,"uAccumulation"),0),e.uniform1i(P(z,"uEncode"),f?1:0),e.drawArrays(e.TRIANGLES,0,3),e.disable(e.SCISSOR_TEST),Ne=null)},To=()=>Tt({blend:1,samples:Math.min(no,T.samples),sampleOffset:0,motionSampling:!0,clear:!0}),wo=()=>{se.x+=(se.tx-se.x)*.12,se.y+=(se.ty-se.y)*.12;const p=X?Math.min(de/Math.max(X.width,.001),pe)*T.logoScale:0,S=T.tilt*Math.PI/180*p,G=Math.max(Math.abs(se.tx-se.x),Math.abs(se.ty-se.y))*S>ma;return G||(se.x=se.tx,se.y=se.ty),G},Ht=p=>{if(We=0,Je||!bt||!X||!de||!pe)return;if(dt){const Y=p-dt;pt=Math.min(pt*1.01,Math.max(Y,4)),Y>Math.max(so[0]*pt,so[1])?(ut=Math.max(.2,Be*.92),Be=Math.max(.2,Be*.8)):Y<Math.max(io[0]*pt,io[1])&&(ut=Math.min(1,ut*1.001),Be=Math.min(ut,Be*1.08))}dt=0;const S=Ve&&!qe.matches&&Et(Ye)<1;S&&Oe!==null&&(Ye+=Math.max(0,p-Oe)/1e3),Oe=S?p:null;const L=Et(Ye),G=wo(),$=S&&L>0&&L<1;if((ze||L!==ft)&&Nt(L),G||$||fe&&(Me||ke===0))ke=To(),Mt=!0,wt();else if(Mt&&(ke=0,ht=!0),Mt=!1,ke<T.samples){const Y=Math.min(no,T.samples),le=Math.max(1,Math.round((ke<Y?pa:da)*Be)),me=ke<Y?Y:T.samples,ae=Math.min(le,me-ke);Tt({blend:ae/(ke+ae),samples:ae,sampleOffset:ke,clear:ke===0}),ke+=ae,ke>=Y&&(ht=!1),ht||wt()}Ze||(Ze=!0,c?.()),we?.logo===ue&&Re!==ue&&(Re=ue,r?.(Re)),(G||S||!fe&&ke<T.samples)&&(We=n.requestAnimationFrame(Ht),dt=p)},Le=(p=!0)=>{p&&(ke=0,ht=!1),!s&&!We&&!Je&&(We=n.requestAnimationFrame(Ht))},Xt=()=>{if(T.logo===ue)return;ue=T.logo;const p=ue;Oo(p).then(S=>{if(!(Je||p!==ue)){if(!S){d?.();return}v(),we={logo:p,mask:S},_e="",Bt(),s&&!Ze&&(Ze=!0,c?.()),Le()}})},tt=()=>{const p=n.getComputedStyle(t),S=Number.parseFloat(p.width)||t.clientWidth,L=Number.parseFloat(p.height)||t.clientHeight,G=n.devicePixelRatio||1,$=Math.min(G,T.maxDpr??G),Y=s?.width??Math.max(1,Math.round(S*$)),le=s?.height??Math.max(1,Math.round(L*$));Y===de&&le===pe||(de=t.width=Y,pe=t.height=le,Qe=Ne=null,yt=void 0,e.bindTexture(e.TEXTURE_2D,b),f?e.texImage2D(e.TEXTURE_2D,0,e.RGBA16F,de,pe,0,e.RGBA,e.HALF_FLOAT,null):e.texImage2D(e.TEXTURE_2D,0,e.RGBA8,de,pe,0,e.RGBA,e.UNSIGNED_BYTE,null),e.bindFramebuffer(e.FRAMEBUFFER,M),e.framebufferTexture2D(e.FRAMEBUFFER,e.COLOR_ATTACHMENT0,e.TEXTURE_2D,b,0),e.bindFramebuffer(e.FRAMEBUFFER,null),Le())},Wt=s?null:new n.ResizeObserver(tt);Wt?.observe(t),s||n.addEventListener("resize",tt);const Yt=s?null:new n.IntersectionObserver(([p])=>{bt=p?.isIntersecting??!0,Oe=null,bt&&Le(!1)});Yt?.observe(t);const ot=t.parentElement??t,Vt=p=>{if(!T.tilt||qe.matches)return;const S=ot.getBoundingClientRect();se.tx=Math.max(-1,Math.min(1,(p.clientX-S.left)/S.width*2-1)),se.ty=Math.max(-1,Math.min(1,(p.clientY-S.top)/S.height*2-1)),Le(!1)},jt=()=>{se.tx=0,se.ty=0,Le(!1)};ot.addEventListener("pointermove",Vt),ot.addEventListener("pointerleave",jt);const $t=p=>{p.preventDefault(),d?.()};t.addEventListener("webglcontextlost",$t);const Kt=()=>{qe.matches&&Ve&&(Ye=1/0),Oe=null,Le()};return qe.addEventListener?.("change",Kt),tt(),Xt(),{update(p){T=p,ze=!0,Xt(),Bt(),tt(),Le()},setBackdrop(p){const S=p?.source,L=S instanceof HTMLVideoElement,G=S?.currentSrc??"",$=L?S.videoWidth:S?.naturalWidth??0,Y=L?S.videoHeight:S?.naturalHeight??0;if(!((L?S.readyState>=2:S?.complete)&&$>0&&Y>0&&$<=Ie&&Y<=Ie&&!(Ce?.element===S&&Ce?.url===G))||!p||!S){if(!w)return;w=null,q="",fe=Me=he=!1}else{const ae=L&&!S.paused&&!s,te=L?S.currentTime:-1,Se=JSON.stringify([p.backgroundColor,p.backgroundX,p.backgroundY,p.backgroundScale,p.backgroundTint,p.backgroundTintOpacity,p.colorOpacity]),j=S!==w?.source||G!==O||te!==Q||$!==H||Y!==ee;if(!j&&Se===q&&ae===fe)return;Me||=j,w=p,q=Se,O=G,Q=te,H=$,ee=Y,fe=ae}vt=0,Le()},replay(){Ye=qe.matches?1/0:0,Ve=!0,Oe=null,Le()},seek(p){Ye=Math.max(0,p),Ve=!1,Oe=null,Le()},pause(){Ve=!1,Oe=null,Le()},play(){Ve=!0,Oe=null,Le(!1)},renderFrame(p,S){if(!Ze||!X||Je||e.isContextLost())throw new Error("The logo renderer is unavailable.");const L=Et(p),G=Math.min(256,Math.max(1,Math.round(S)));if(!(s&&!ze&&L===ft&&vt===G)){(ze||L!==ft)&&Nt(L);for(let $=0;$<G;){const Y=Math.min(16,G-$);Tt({blend:Y/($+Y),samples:Y,sampleOffset:$,clear:$===0}),$+=Y}wt(),vt=G}},dispose(){Je=!0,We&&n.cancelAnimationFrame(We),Wt?.disconnect(),n.removeEventListener("resize",tt),Yt?.disconnect(),ot.removeEventListener("pointermove",Vt),ot.removeEventListener("pointerleave",jt),t.removeEventListener("webglcontextlost",$t),qe.removeEventListener?.("change",Kt);for(const p of i.values())e.deleteProgram(p);e.deleteProgram(z),e.deleteTexture(B),e.deleteTexture(y),e.deleteTexture(b),e.deleteTexture(g),e.deleteTexture(I),v(),e.deleteFramebuffer(M),e.deleteVertexArray(C);try{const p=e.getExtension("WEBGL_lose_context");p&&p.loseContext()}catch{}}}}const ba=Z.forwardRef(function({colorPreset:o="citrus",paused:c=!1,backgroundImage:r,backgroundVideo:d,backgroundVideoStart:h=0,backgroundVideoEnd:s,backgroundX:n=0,backgroundY:e=0,backgroundScale:u=1,backgroundTint:a="#000000",backgroundTintOpacity:f=0,colorOpacity:i=0,onReady:l,onLogoReady:m,height:_,className:R="",style:z,"aria-label":U="Logo",...P},E){const C=Z.useRef(null),D=Z.useRef(null),B=Z.useRef(null),y=Z.useRef(0),F=Z.useRef(!c),k=Z.useRef({start:h,end:s});k.current={start:h,end:s};const b=Z.useRef(null),[g,I]=Z.useState(!1),x=Z.useRef(l);x.current=l;const A=Z.useRef(m);A.current=m;const[v,M]=Z.useState(!1),w=ca({...Xe,...bo[o],...Object.fromEntries(Object.entries(P).filter(([,N])=>N!==void 0))}),q=!!(r||d),O=q?{...w,backgroundColor:"transparent"}:w,Q=JSON.stringify(O),H=Z.useRef(O);H.current=O;const ee=N=>{y.current=Math.max(0,N);const T=B.current;if(!T||T.readyState<1)return;const{start:we,end:X}=k.current,Fe=Ao(y.current,T.duration,we,X);Math.abs(T.currentTime-Fe)>.001&&(T.currentTime=Fe)},be=()=>{window.matchMedia("(prefers-reduced-motion: reduce)").matches||B.current?.play().catch(()=>{})},ce=()=>{F.current=!0,b.current?.play(),be()},fe=()=>{F.current=!1,b.current?.pause(),B.current?.pause()};Z.useImperativeHandle(E,()=>({replay(){b.current?.replay(),ee(0),ce()},seek(N){fe(),b.current?.seek(N),ee(N)},pause:fe,play:ce}),[]),Z.useEffect(()=>{if(!C.current)return;const N=xa(C.current,H.current,{paused:c,onReady:()=>{I(!0),M(!1),x.current?.()},onLogoReady:T=>A.current?.(T),onFallback:()=>M(!0)});return b.current=N,()=>{N?.dispose(),b.current=null}},[]),Z.useEffect(()=>b.current?.update(H.current),[Q]),Z.useEffect(()=>{c?fe():ce()},[c]),Z.useEffect(()=>{const N=B.current;if(!N)return;const T=window.matchMedia("(prefers-reduced-motion: reduce)");let we=0;const X=()=>{T.matches?N.pause():F.current&&be()},Fe=()=>{const{start:W,end:Ke}=k.current;Ke!==void 0&&(N.currentTime>=Ke||N.currentTime<W-.01)&&ee(0),we=requestAnimationFrame(Fe)},_e=()=>{ee(y.current),X()},ue=()=>cancelAnimationFrame(we),Re=()=>{ue(),we=requestAnimationFrame(Fe)};return N.addEventListener("loadedmetadata",_e),N.addEventListener("play",Re),N.addEventListener("pause",ue),T.addEventListener("change",X),N.readyState>=1&&_e(),()=>{ue(),N.removeEventListener("loadedmetadata",_e),N.removeEventListener("play",Re),N.removeEventListener("pause",ue),T.removeEventListener("change",X)}},[d]),Z.useEffect(()=>{B.current?.paused&&ee(y.current)},[h,s]);const Me=r&&!d&&Number.isFinite(i)?Math.max(0,Math.min(1,i)):0,he=q&&(Me>0||w.clearGlass||w.reflectivity>0||w.oilFinish!=="none");Z.useEffect(()=>{const N=B.current,T=N??D.current,we=b.current;if(!he||!T||!we){we?.setBackdrop(null);return}const X=()=>we.setBackdrop({source:T,backgroundColor:w.backgroundColor,backgroundX:n,backgroundY:e,backgroundScale:u,backgroundTint:a,backgroundTintOpacity:f,colorOpacity:Me}),Fe=N?["loadeddata","seeked","play","pause","ended","emptied","error"]:["load","error"];for(const Re of Fe)T.addEventListener(Re,X);let _e,ue=!0;if(N?.requestVideoFrameCallback){const Re=()=>{ue&&(X(),_e=N.requestVideoFrameCallback(Re))};_e=N.requestVideoFrameCallback(Re)}else N&&N.addEventListener("timeupdate",X);return X(),()=>{ue=!1,_e!==void 0&&N?.cancelVideoFrameCallback(_e),N?.removeEventListener("timeupdate",X);for(const Re of Fe)T.removeEventListener(Re,X)}},[he,r,d,w.backgroundColor,n,e,u,a,f,Me]);const Ce=w.backgroundColor==="transparent",Ie=`translate(${Math.max(-100,Math.min(100,n))}%, ${Math.max(-100,Math.min(100,e))}%) scale(${Math.max(1,Math.min(3,u))})`;return De.jsxs("div",{className:`glass-slab-logo ${R}`.trim(),role:"img","aria-label":U,"data-glass-slab-ready":g||void 0,"data-glass-slab-media":q||void 0,"data-glass-slab-reflective":he||void 0,style:{height:_,"--glass-slab-background":Ce?"transparent":w.backgroundColor,"--glass-slab-scale":w.logoScale,...z},children:[d?De.jsx("video",{ref:B,className:"glass-slab-logo-media",src:d,poster:r,"aria-hidden":"true",tabIndex:-1,muted:!0,playsInline:!0,loop:!0,preload:"auto",style:{transform:Ie}}):r&&De.jsx("img",{ref:D,className:"glass-slab-logo-media",src:r,alt:"",style:{transform:Ie}}),q&&De.jsx("div",{className:"glass-slab-logo-media","aria-hidden":"true",style:{backgroundColor:a,opacity:Math.max(0,Math.min(1,f))}}),De.jsx("canvas",{ref:C,"aria-hidden":"true"}),v&&De.jsx("img",{className:"glass-slab-logo-fallback",src:w.logo,alt:""})]})}),co="'DingTalk JinBuTi', 'PingFang SC', 'Hiragino Sans GB', -apple-system, sans-serif",fo=new Map;let rt=null;function ya(){if(rt!==null)return rt;if(typeof document>"u")return!1;try{const o=document.createElement("canvas").getContext("webgl2");rt=!!o,o&&o.getExtension("WEBGL_lose_context")?.loseContext()}catch{rt=!1}return rt}function va(t){const o=fo.get(t);if(o)return o;if(typeof document>"u")return"";const c=document.createElement("canvas"),r=c.getContext("2d");if(!r)return"";const d=184,h=11;r.font=`400 ${d}px ${co}`;const s=Array.from(t);let n=0;for(let l=0;l<s.length;l++)n+=r.measureText(s[l]).width,l<s.length-1&&(n+=h);const e=Math.round(d*.26),u=Math.round(d*.22);c.width=Math.min(2400,Math.ceil(n+e*2)),c.height=Math.ceil(d*1.12+u*2),r.clearRect(0,0,c.width,c.height),r.font=`400 ${d}px ${co}`,r.fillStyle="#0b0b0d",r.textBaseline="middle",r.textAlign="left";let a=(c.width-n)/2;const f=c.height/2;for(let l=0;l<s.length;l++){const m=s[l];r.fillText(m,a,f),a+=r.measureText(m).width+h}const i=c.toDataURL("image/png");return fo.set(t,i),i}const Ma={colorPreset:"clear",slabs:22,renderMode:"detailed",band:0,thickness:.011,depth:.95,elevation:54,distance:.52,keystone:.42,ior:1.91,reflectivity:1.5,clearGlass:!1,density:1.25,colors:["#e2e5ea","#cdd2da"],backgroundColor:"transparent",lightColor:"#ffffff",exposure:.92,ambient:.03,backdropSize:1.15,backdropDistance:4,aperture:0,focus:-1,logoScale:.88,tilt:0,intro:!0,introDuration:.92,delay:0,speed:1.15,samples:28,maxDpr:1.5};function wa({text:t,className:o="",onReady:c}){const r=Z.useRef(null),[d,h]=Z.useState(!1),[s,n]=Z.useState(!0),[e]=Z.useState(()=>ya());Z.useEffect(()=>{const f=r.current;if(!f||typeof IntersectionObserver>"u")return;const i=new IntersectionObserver(l=>{const m=l.some(_=>_.isIntersecting);n(m)},{rootMargin:"80px 0px 80px 0px",threshold:0});return i.observe(f),()=>i.disconnect()},[]),Z.useEffect(()=>{let f=!0;if(typeof document>"u"||!("fonts"in document)){h(!0);return}return Promise.all([document.fonts.load('400 120px "DingTalk JinBuTi"').catch(()=>[]),document.fonts.ready.catch(()=>{})]).then(()=>{f&&h(!0)}),()=>{f=!1}},[]);const u=Z.useMemo(()=>!d||!e?"":va(t),[d,e,t]);if(!e)return De.jsx("span",{className:`hero-slab-static-fallback is-default ${o}`.trim(),"data-slab-fallback":"true",children:t});const a=Ma;return De.jsx("span",{ref:r,className:`hero-glass-slab-host is-default ${o}`.trim(),"data-slab-mode":"default","data-slabs":a.slabs,children:u?De.jsx(ba,{logo:u,colorPreset:a.colorPreset,slabs:a.slabs,renderMode:a.renderMode,band:a.band,thickness:a.thickness,depth:a.depth,elevation:a.elevation,distance:a.distance,keystone:a.keystone,ior:a.ior,reflectivity:a.reflectivity,clearGlass:a.clearGlass,density:a.density,colors:a.colors,backgroundColor:a.backgroundColor,lightColor:a.lightColor,exposure:a.exposure,ambient:a.ambient,backdropSize:a.backdropSize,backdropDistance:a.backdropDistance,aperture:a.aperture,focus:a.focus,logoScale:a.logoScale,tilt:a.tilt,intro:a.intro,introDuration:a.introDuration,delay:a.delay,speed:a.speed,samples:a.samples,maxDpr:a.maxDpr,paused:!s,"aria-label":t,onReady:c,className:"hero-glass-slab-canvas"}):De.jsx("span",{className:"hero-slab-preload-text","aria-hidden":"true",children:t})})}export{Ma as HERO_GLASS_SLAB_DEFAULT_CONFIG,wa as HeroGlassSlabTitle};
