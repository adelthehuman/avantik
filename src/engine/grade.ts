// Cor: LUT de HDR, ajustes e LUT do usuário num único shader, o mesmo na prévia e na exportação.
import type { Clip } from './model';
import { clamp, kv, GRADE_DEF, WHEEL_KEYS } from './model';
import { Baked, bake } from './checker';
import { AvantikError } from '../errors';

export interface Cube { n: number; data: Float32Array; min: number[]; max: number[] }
export interface WheelLGG { lift: [number, number, number]; gamma: [number, number, number]; gain: [number, number, number]; active: boolean }
export interface Grade { exp: number; con: number; temp: number; tint: number; hi: number; sh: number; sat: number; mix: number; ckOn: number; ckR: number; ckG: number; ckB: number; ckSim: number; ckSm: number; ckSp: number; wOn: number; wLift: [number, number, number]; wGam: [number, number, number]; wGain: [number, number, number]; /** correção pela cartela de cor (checker.ts) e quanto dela vale */ chk: Baked | null; chkId: number; chkMix: number }
export const GKEYS = Object.keys(GRADE_DEF).filter(k => k !== 'lut' && k !== 'lutMix');
export const hasWheels = (c: Clip) => WHEEL_KEYS.some(k => Math.abs(+c.p[k] || 0) > 1e-4 || !!c.kf[k]?.length);
export const isGraded = (c: Clip) => (c.type === 'video' || c.type === 'image') && (!!c.p.lut || !!c.p.chk || !!c.p.ckOn || hasWheels(c) || GKEYS.some(k => c.p[k] || c.kf[k]?.length));

const SQRT3 = Math.sqrt(3), SQRT3_2 = SQRT3 * 0.5;
/** converte a posição (px, py) no disco unitário da roda (R=-120°, G=0°, B=+120°) em deslocamento RGB de soma zero */
export function wheelDiskToRgb(px: number, py: number): [number, number, number] {
  const r = Math.hypot(px, py);
  if (r > 1) { px /= r; py /= r }
  return [-0.5 * px - SQRT3_2 * py, px, -0.5 * px + SQRT3_2 * py];
}
/** inverso exato de wheelDiskToRgb: recupera a posição (px, py) do ponto na roda */
export function wheelRgbToDisk(r: number, g: number, b: number): [number, number] {
  let px = (2 / 3) * (g - 0.5 * r - 0.5 * b);
  let py = (b - r) / SQRT3;
  const len = Math.hypot(px, py);
  if (len > 1) { px /= len; py /= len }
  return [px, py];
}
/** converte os 12 valores das rodas (Lift/Gamma/Gain RGB + luminância) nos vetores usados pelo shader e pelo filtro SVG */
export function wheelsFrom(p: Record<string, any>): WheelLGG {
  const lr = +p.wLr || 0, lg = +p.wLg || 0, lb = +p.wLb || 0, ly = +p.wLy || 0;
  const mr = +p.wMr || 0, mg = +p.wMg || 0, mb = +p.wMb || 0, my = +p.wMy || 0;
  const hr = +p.wHr || 0, hg = +p.wHg || 0, hb = +p.wHb || 0, hy = +p.wHy || 0;
  const active = Math.abs(lr) > 1e-4 || Math.abs(lg) > 1e-4 || Math.abs(lb) > 1e-4 || Math.abs(ly) > 1e-4
    || Math.abs(mr) > 1e-4 || Math.abs(mg) > 1e-4 || Math.abs(mb) > 1e-4 || Math.abs(my) > 1e-4
    || Math.abs(hr) > 1e-4 || Math.abs(hg) > 1e-4 || Math.abs(hb) > 1e-4 || Math.abs(hy) > 1e-4;
  return {
    active,
    lift: [clamp((lr + ly) * .35, -.7, .7), clamp((lg + ly) * .35, -.7, .7), clamp((lb + ly) * .35, -.7, .7)],
    gamma: [2 ** -(mr * .65 + my * .75), 2 ** -(mg * .65 + my * .75), 2 ** -(mb * .65 + my * .75)],
    gain: [2 ** (hr * .65 + hy * .85), 2 ** (hg * .65 + hy * .85), 2 ** (hb * .65 + hy * .85)],
  };
}
/** curva Lift / Gamma / Gain por canal (idêntica no shader WebGL2 e no feComponentTransfer SVG) */
export function wheelEval(v: number, lift: number, gamma: number, gain: number): number {
  const v1 = clamp(v * gain + lift * (1 - v), 0, 1);
  return Math.pow(v1, gamma);
}
/** gera a tabela de 65 pontos para <feFuncR/G/B type="table"> da camada de ajuste */
export function wheelTable(lift: number, gamma: number, gain: number, steps = 65): string {
  const out = new Array<string>(steps);
  for (let i = 0; i < steps; i++) out[i] = wheelEval(i / (steps - 1), lift, gamma, gain).toFixed(4);
  return out.join(' ');
}
function hexRgb(s: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(s || ''), n = m ? parseInt(m[1], 16) : 0x00b140;
  return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
}
export const gradeAt = (c: Clip, lt: number): Grade => {
  const [ckR, ckG, ckB] = hexRgb(c.p.ckCol);
  const wp: Record<string, number> = {};
  for (const k of WHEEL_KEYS) wp[k] = +kv(c, k, lt) || 0;
  const wh = wheelsFrom(wp), chk = c.p.chk ? bake(c.p.chk) : null;
  return {
    exp: kv(c, 'gExp', lt), con: kv(c, 'gCon', lt), temp: kv(c, 'gTemp', lt), tint: kv(c, 'gTint', lt),
    hi: kv(c, 'gHi', lt), sh: kv(c, 'gSh', lt), sat: kv(c, 'gSat', lt), mix: kv(c, 'lutMix', lt),
    ckOn: c.p.ckOn ? 1 : 0, ckR, ckG, ckB, ckSim: clamp(+kv(c, 'ckSim', lt) || 0, 0, 1), ckSm: clamp(+kv(c, 'ckSm', lt) || 0, 0, 1), ckSp: clamp(+kv(c, 'ckSp', lt) || 0, 0, 1),
    wOn: wh.active ? 1 : 0, wLift: wh.lift, wGam: wh.gamma, wGain: wh.gain,
    chk, chkId: chk?.id || 0, chkMix: clamp(+kv(c, 'chkMix', lt), 0, 1),
  };
};
/** mesma conta YCbCr + supressão de vazamento do shader, para conferências fora da GPU */
export function chromaKeySample(rgb: [number, number, number], key: [number, number, number], sim: number, sm: number, sp: number): { r: number; g: number; b: number; a: number } {
  const cbcr = (c: [number, number, number]): [number, number] => [-0.168736 * c[0] - 0.331264 * c[1] + 0.5 * c[2], 0.5 * c[0] - 0.418688 * c[1] - 0.081312 * c[2]];
  const kcc = cbcr(key), pcc = cbcr(rgb), d = Math.hypot(pcc[0] - kcc[0], pcc[1] - kcc[1]);
  const t0 = sim * .55, t1 = t0 + Math.max(.001, sm * .35);
  const ss = (e0: number, e1: number, x: number) => { const u = clamp((x - e0) / (e1 - e0), 0, 1); return u * u * (3 - 2 * u) };
  const a = ss(t0, t1, d);
  let [r, g, b] = rgb;
  if (sp > 0 && Math.hypot(kcc[0], kcc[1]) > 1e-4) {
    const f = clamp((1 - ss(t0, t1 + .22 * sp, d)) * sp, 0, 1), l = .2126 * r + .7152 * g + .0722 * b;
    r += (l - r) * f; g += (l - g) * f; b += (l - b) * f;
  }
  return { r, g, b, a };
}

/** .cube de 1 ou 3 dimensões */
export function parseCube(text: string): Cube {
  let n = 0, n1 = 0; const min = [0, 0, 0], max = [1, 1, 1], v: number[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const l = raw.replace(/#.*/, '').trim(); if (!l) continue; const p = l.split(/\s+/);
    if (p[0] === 'LUT_3D_SIZE') n = +p[1]; else if (p[0] === 'LUT_1D_SIZE') n1 = +p[1];
    else if (p[0] === 'DOMAIN_MIN') p.slice(1, 4).forEach((x, i) => min[i] = +x); else if (p[0] === 'DOMAIN_MAX') p.slice(1, 4).forEach((x, i) => max[i] = +x);
    else if (p[0] === 'LUT_3D_INPUT_RANGE' || p[0] === 'LUT_1D_INPUT_RANGE') { min.fill(+p[1]); max.fill(+p[2]) }
    else if (/^[-+.\d]/.test(p[0]) && p.length >= 3) v.push(+p[0], +p[1], +p[2]);
  }
  if (v.some(x => !isFinite(x)) || max.some((x, i) => !(x > min[i]))) throw new AvantikError('IMP-001', 'invalid values');
  if (n1 && !n) { // curva por canal: vira um cubo
    if (v.length !== n1 * 3) throw new AvantikError('IMP-001', `1D, ${v.length / 3} of ${n1} rows`);
    n = 33; const o = new Float32Array(n ** 3 * 4), c = (x: number, k: number) => { const q = x * (n1 - 1), i = Math.min(n1 - 2, Math.floor(q)); return v[i * 3 + k] + (v[i * 3 + 3 + k] - v[i * 3 + k]) * (q - i) };
    for (let i = 0; i < n ** 3; i++) o.set([c(i % n / (n - 1), 0), c(Math.floor(i / n) % n / (n - 1), 1), c(Math.floor(i / n / n) / (n - 1), 2), 1], i * 4);
    return { n, data: o, min, max };
  }
  if (n < 2 || n > 129 || v.length !== n ** 3 * 3) throw new AvantikError('IMP-001', `size ${n}, ${v.length / 3} rows`);
  const data = new Float32Array(n ** 3 * 4); for (let i = 0; i < n ** 3; i++) { data[i * 4] = v[i * 3]; data[i * 4 + 1] = v[i * 3 + 1]; data[i * 4 + 2] = v[i * 3 + 2]; data[i * 4 + 3] = 1 }
  return { n, data, min, max };
}

const VS = `#version 300 es
in vec2 p;out vec2 u;void main(){u=vec2(p.x*.5+.5,.5-p.y*.5);gl_Position=vec4(p,0,1);}`;
/** raw: RGB de 16 bits por canal. yuv: os planos do decodificador (NV12 ou P010), convertidos aqui mesmo. */
const FS = (raw: boolean, yuv = false) => `#version 300 es
precision highp float;precision highp int;precision highp sampler3D;precision highp usampler2D;
in vec2 u;out vec4 o;uniform ${raw || yuv ? 'usampler2D' : 'sampler2D'} src;${yuv ? 'uniform usampler2D uvs;uniform vec4 ycc;uniform vec3 rng;vec2 C(ivec2 p,ivec2 m){return vec2(texelFetch(uvs,clamp(p,ivec2(0),m),0).rg);}' : ''}uniform sampler3D hl,ul,cl;uniform int rot,hdr,useU;uniform vec2 step_;uniform int taps;
uniform float hn,un,cn,cm,ex,con,hi,sh,sat,mx,ckSim,ckSm,ckSp;uniform int ckOn,wOn;uniform vec3 wb,umin,umax,ckCol,wLift,wGam,wGain;
#define TET(F) vec3 F(vec3 c){c=clamp(c,0.,1.)*(N-1.);vec3 b=min(floor(c),N-2.),f=c-b;ivec3 i=ivec3(b);vec3 a=T(0,0,0),h=T(1,1,1);\\
if(f.r>f.g){if(f.g>f.b)return (1.-f.r)*a+(f.r-f.g)*T(1,0,0)+(f.g-f.b)*T(1,1,0)+f.b*h;if(f.r>f.b)return (1.-f.r)*a+(f.r-f.b)*T(1,0,0)+(f.b-f.g)*T(1,0,1)+f.g*h;return (1.-f.b)*a+(f.b-f.r)*T(0,0,1)+(f.r-f.g)*T(1,0,1)+f.g*h;}\\
if(f.b>f.g)return (1.-f.b)*a+(f.b-f.g)*T(0,0,1)+(f.g-f.r)*T(0,1,1)+f.r*h;if(f.b>f.r)return (1.-f.g)*a+(f.g-f.b)*T(0,1,0)+(f.b-f.r)*T(0,1,1)+f.r*h;return (1.-f.g)*a+(f.g-f.r)*T(0,1,0)+(f.r-f.b)*T(1,1,0)+f.b*h;}
#define N hn
#define T(x,y,z) texelFetch(hl,i+ivec3(x,y,z),0).rgb
TET(hdrLut)
#undef N
#undef T
#define N un
#define T(x,y,z) texelFetch(ul,i+ivec3(x,y,z),0).rgb
TET(userLut)
#undef N
#undef T
#define N cn
#define T(x,y,z) texelFetch(cl,i+ivec3(x,y,z),0).rgb
TET(chart)
const vec3 LW=vec3(.2126,.7152,.0722);
vec2 cbcr(vec3 c){return vec2(-.168736*c.r-.331264*c.g+.5*c.b,.5*c.r-.418688*c.g-.081312*c.b);}
vec3 hlgIn(vec3 e){return mix((exp((e-.55991073)/.17883277)+.28466892)/12.,e*e/3.,lessThanEqual(e,vec3(.5)));}
vec3 hlgOut(vec3 l){return mix(.17883277*log(max(12.*l-.28466892,1e-6))+.55991073,sqrt(3.*l),lessThanEqual(l,vec3(1./12.)));}
vec3 pqIn(vec3 e){vec3 p=pow(e,vec3(1./78.84375));return pow(max(p-.8359375,0.)/(18.8515625-18.6875*p),vec3(1./.1593017578125));}
vec3 pqOut(vec3 l){vec3 p=pow(l,vec3(.1593017578125));return pow((.8359375+18.8515625*p)/(1.+18.6875*p),vec3(78.84375));}
vec3 gain(vec3 l,vec3 g){l*=g;float top=max(1.,max(g.r,max(g.g,g.b))),k=.8,um=(top-k)/(1.-k);vec3 q=max((l-k)/(1.-k),0.);return mix(k+(1.-k)*q*(1.+q/(um*um))/(1.+q),l,lessThanEqual(l,vec3(k)));}
void main(){
${yuv ? ` vec2 q=rot==1?vec2(u.y,1.-u.x):rot==2?1.-u:rot==3?vec2(1.-u.y,u.x):u;ivec2 s=textureSize(src,0),m=textureSize(uvs,0)-1,t=min(ivec2(q*vec2(s)),s-1);
 vec2 k=vec2(float(t.x)*.5,float(t.y)*.5-.25),b=floor(k),f=k-b;ivec2 i=ivec2(b); // croma alinhado à esquerda, como no H.264 e no HEVC
 vec2 uv=mix(mix(C(i,m),C(i+ivec2(1,0),m),f.x),mix(C(i+ivec2(0,1),m),C(i+1,m),f.x),f.y);
 float Y=(float(texelFetch(src,t,0).r)-rng.x)/rng.y;vec2 w=(uv-rng.z)*ycc.w;float kg=1.-ycc.x-ycc.y,R=Y+2.*(1.-ycc.x)*w.y,B=Y+2.*(1.-ycc.y)*w.x;vec4 c=vec4(R,(Y-ycc.x*R-ycc.y*B)/kg,B,1.);`
    : raw ? ` ivec2 s=textureSize(src,0);vec4 c=vec4(texelFetch(src,min(ivec2(u*vec2(s)),s-1),0))/65535.;`
    : ` vec2 q=rot==1?vec2(u.y,1.-u.x):rot==2?1.-u:rot==3?vec2(1.-u.y,u.x):u;vec4 c=vec4(0);float W=0.;
 for(int j=0;j<taps;j++)for(int i=0;i<taps;i++){vec4 v=texture(src,q+((vec2(i,j)+.5)/float(taps)-.5)*step_);c+=vec4(v.rgb*v.a,v.a);W+=1.;}c/=W;if(c.a>0.)c.rgb/=c.a;`}
 vec3 x=clamp(c.rgb,0.,1.);bool lin=ex!=0.||wb!=vec3(1.);vec3 g=wb*exp2(ex);
 if(hdr>0){if(lin)x=hdr==1?hlgOut(min(hlgIn(x)*g,1.)):pqOut(min(pqIn(x)*g,1.));x=hdrLut(x);if(cm>0.)x=mix(x,chart(x),cm);}
 else{if(cm>0.)x=mix(x,chart(x),cm);if(lin)x=pow(clamp(gain(pow(x,vec3(2.2)),g),0.,1.),vec3(1./2.2));}
 if(ckOn>0){vec2 kcc=cbcr(ckCol),pcc=cbcr(x);float d=distance(pcc,kcc),t0=ckSim*.55,t1=t0+max(.001,ckSm*.35);c.a*=smoothstep(t0,t1,d);if(ckSp>0.&&length(kcc)>1e-4){float sp=1.-smoothstep(t0,t1+.22*ckSp,d);x=mix(x,vec3(dot(x,LW)),clamp(sp*ckSp,0.,1.));}}
 if(con>0.)x=mix(x,x*x*(3.-2.*x),con);else if(con<0.)x=mix(x,.25+x*.5,-con);
 if(wOn>0)x=pow(clamp(x*wGain+wLift*(1.-x),0.,1.),wGam);
 if(sh!=0.||hi!=0.){float l=dot(x,LW),m=l+sh*.9*l*(1.-l)*(1.-l)+hi*.9*l*l*(1.-l);x*=l>1e-4?m/l:1.;}
 if(sat!=0.)x=mix(vec3(dot(x,LW)),x,1.+sat);
 x=clamp(x,0.,1.);if(useU>0)x=mix(x,userLut((x-umin)/(umax-umin)),mx);
 o=vec4(clamp(x,0.,1.)*c.a,c.a);}`;
const whiteBal = (g: Grade) => { const w = [2 ** (g.temp * .35), 2 ** (-g.tint * .25), 2 ** (-g.temp * .35)], n = .2126 * w[0] + .7152 * w[1] + .0722 * w[2]; return w.map(v => v / n) };

export type Source = VideoFrame | HTMLVideoElement | HTMLImageElement | { data: Uint16Array; w: number; h: number } | Planes;
/** quadro como sai do decodificador: Y em cima, UV intercalado embaixo */
export interface Planes { yuv: Uint8Array | Uint16Array; w: number; h: number; matrix: string; full: boolean }
const KRB: Record<string, [number, number]> = { bt709: [.2126, .0722], bt601: [.299, .114], bt2020: [.2627, .0593], smpte240m: [.212, .087] };
export interface PaintOpts { w: number; h: number; sw: number; sh: number; rot?: number; hdr?: '' | 'hlg' | 'pq'; hdrLut?: Cube | null; grade?: Grade | null; lut?: Cube | null; deep?: boolean }
/** um só contexto WebGL pinta todos os vídeos; cada clipe recebe o resultado pronto no próprio canvas */
export class Painter {
  private cv = new OffscreenCanvas(2, 2); private gl!: WebGL2RenderingContext; private pr: any[] = []; private tex!: WebGLTexture; private raw!: WebGLTexture; private uv!: WebGLTexture; private cubes = new Map<Cube, WebGLTexture>(); lost = false;
  constructor() { this.init(); this.cv.addEventListener('webglcontextlost', e => { e.preventDefault(); this.lost = true }); this.cv.addEventListener('webglcontextrestored', () => { this.cubes.clear(); this.init(); this.lost = false }) }
  private init() {
    const gl = this.gl = this.cv.getContext('webgl2', { antialias: false, alpha: true, premultipliedAlpha: true }) as WebGL2RenderingContext; if (!gl) throw new AvantikError('APP-005', 'no WebGL 2 context');
    const mk = (f: string) => { const P = gl.createProgram()!; for (const [t, s] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, f]] as const) { const h = gl.createShader(t)!; gl.shaderSource(h, s); gl.compileShader(h); if (!gl.getShaderParameter(h, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new AvantikError('APP-005', gl.getShaderInfoLog(h) || 'shader'); gl.attachShader(P, h) } gl.bindAttribLocation(P, 0, 'p'); gl.linkProgram(P); const L: any = {}; return { P, u: (n: string) => L[n] ??= gl.getUniformLocation(P, n) } };
    this.pr = [mk(FS(false)), mk(FS(true)), mk(FS(false, true))]; this.uv = this.mkTex(gl.TEXTURE_2D, gl.NEAREST);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    this.tex = this.mkTex(gl.TEXTURE_2D, gl.LINEAR); this.raw = this.mkTex(gl.TEXTURE_2D, gl.NEAREST);
    this.cube({ n: 2, data: new Float32Array(32), min: [0, 0, 0], max: [1, 1, 1] }, 1);
  }
  private mkTex(T: number, f: number) { const gl = this.gl, t = gl.createTexture()!; gl.activeTexture(gl.TEXTURE0); gl.bindTexture(T, t); for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(T, k, f); for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) if (k !== gl.TEXTURE_WRAP_R || T === gl.TEXTURE_3D) gl.texParameteri(T, k, gl.CLAMP_TO_EDGE); return t }
  private cube(c: Cube, unit: number) {
    const gl = this.gl; let t = this.cubes.get(c);
    if (!t) { if (this.cubes.size > 12) { const [k, v] = [...this.cubes][1]; gl.deleteTexture(v); this.cubes.delete(k) } t = this.mkTex(gl.TEXTURE_3D, gl.NEAREST); gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA32F, c.n, c.n, c.n, 0, gl.RGBA, gl.FLOAT, c.data); this.cubes.set(c, t) }
    gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_3D, t);
  }
  paint(src: Source, o: PaintOpts): ImageBitmap | null {
    const gl = this.gl; if (this.lost) return null;
    if (this.cv.width !== o.w || this.cv.height !== o.h) { this.cv.width = o.w; this.cv.height = o.h } gl.viewport(0, 0, o.w, o.h);
    const raw = 'data' in src, yuv = 'yuv' in src, { P, u } = this.pr[yuv ? 2 : raw ? 1 : 0], none = [...this.cubes.keys()][0], g = o.grade, hdr = o.hdr && o.hdrLut ? (o.hdr === 'hlg' ? 1 : 2) : 0;
    this.cube(hdr ? o.hdrLut! : none, 1); this.cube(o.lut || none, 2); this.cube(g?.chk?.cube || none, 4); gl.useProgram(P); gl.activeTexture(gl.TEXTURE0);
    if (yuv) {
      const { w, h, full } = src, d = src.yuv, deep = d instanceof Uint16Array, T = deep ? gl.UNSIGNED_SHORT : gl.UNSIGNED_BYTE, m = deep ? 256 : 1, [kr, kb] = KRB[src.matrix] || KRB.bt709; // P010: os 10 bits ficam no alto dos 16
      gl.bindTexture(gl.TEXTURE_2D, this.raw); gl.texImage2D(gl.TEXTURE_2D, 0, deep ? gl.R16UI : gl.R8UI, w, h, 0, gl.RED_INTEGER, T, d, 0);
      gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, this.uv); gl.texImage2D(gl.TEXTURE_2D, 0, deep ? gl.RG16UI : gl.RG8UI, (w + 1) >> 1, (h + 1) >> 1, 0, gl.RG_INTEGER, T, d, w * h); gl.activeTexture(gl.TEXTURE0);
      const top = deep ? 1023 * 64 : 255; gl.uniform1i(u('uvs'), 3); gl.uniform4f(u('ycc'), kr, kb, 0, 1 / (full ? top : 224 * m)); gl.uniform3f(u('rng'), full ? 0 : 16 * m, full ? top : 219 * m, 128 * m);
    } else if (raw) { gl.bindTexture(gl.TEXTURE_2D, this.raw); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16UI, src.w, src.h, 0, gl.RGBA_INTEGER, gl.UNSIGNED_SHORT, src.data) }
    else { gl.bindTexture(gl.TEXTURE_2D, this.tex); if (o.deep) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, src as any); else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, src as any) }
    const side = (o.rot || 0) % 2 === 1, rx = o.sw / (side ? o.h : o.w), ry = o.sh / (side ? o.w : o.h), r = Math.max(rx, ry); // sw/sh: tamanho no arquivo, antes de girar
    gl.uniform1i(u('src'), 0); gl.uniform1i(u('hl'), 1); gl.uniform1i(u('ul'), 2); gl.uniform1i(u('cl'), 4); gl.uniform1f(u('cn'), g?.chk?.cube.n || 2); gl.uniform1f(u('cm'), g?.chk ? g.chkMix : 0); gl.uniform1i(u('rot'), o.rot || 0); gl.uniform1i(u('hdr'), hdr); gl.uniform1i(u('useU'), o.lut ? 1 : 0);
    gl.uniform1i(u('taps'), r > 1.01 ? Math.min(4, Math.max(2, Math.ceil(r / 2))) : 1); gl.uniform2f(u('step_'), Math.max(1, rx) / o.sw, Math.max(1, ry) / o.sh);
    gl.uniform1f(u('hn'), hdr ? o.hdrLut!.n : 2); gl.uniform1f(u('un'), o.lut?.n || 2); gl.uniform3fv(u('umin'), o.lut?.min || [0, 0, 0]); gl.uniform3fv(u('umax'), o.lut?.max || [1, 1, 1]);
    gl.uniform1f(u('ex'), g?.exp || 0); gl.uniform1f(u('con'), g?.con || 0); gl.uniform1f(u('hi'), g?.hi || 0); gl.uniform1f(u('sh'), g?.sh || 0); gl.uniform1f(u('sat'), g?.sat || 0); gl.uniform1f(u('mx'), g ? g.mix : 1); gl.uniform3fv(u('wb'), g && (g.temp || g.tint) ? whiteBal(g) : [1, 1, 1]);
    gl.uniform1i(u('ckOn'), g?.ckOn || 0); gl.uniform3f(u('ckCol'), g?.ckR ?? 0, g?.ckG ?? .694, g?.ckB ?? .251); gl.uniform1f(u('ckSim'), g?.ckSim ?? .35); gl.uniform1f(u('ckSm'), g?.ckSm ?? .15); gl.uniform1f(u('ckSp'), g?.ckSp ?? .5);
    gl.uniform1i(u('wOn'), g?.wOn || 0); gl.uniform3fv(u('wLift'), g?.wLift || [0, 0, 0]); gl.uniform3fv(u('wGam'), g?.wGam || [1, 1, 1]); gl.uniform3fv(u('wGain'), g?.wGain || [1, 1, 1]);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); return this.cv.transferToImageBitmap();
  }
}
