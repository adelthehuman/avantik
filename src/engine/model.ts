// Modelo de dados do projeto: clipes, keyframes, presets e a matemática de tempo.
// Tudo aqui é puro (sem DOM) para rodar no editor e no renderizador.

import { Sub, pathD, parsePath, mapPath, normPath, roundRect } from './path';

export type Key = { t: number; v: any; e?: string };
export type Anim = { k: string; d: number };
export interface Clip {
  id: string; type: string; name: string; track: number; start: number; dur: number;
  p: Record<string, any>; kf: Record<string, Key[]>; inA: Anim; outA: Anim;
  srcIn: number; media: string | null; parent?: string | null;
  /** velocidade de vídeo e áudio (1 = normal; ausente é 1): segundos de mídia por segundo de timeline */ speed?: number;
  /** aninhado: qual sequência de P.nests ele mostra */ nest?: string;
  /** só em flat(), nunca no projeto salvo: o aninhado que contém o clipe, o quadro e a pista dele */ up?: Clip; fr?: [number, number]; tm?: TrackMeta;
}
/** conteúdo de um aninhado: uma timeline própria. Pode aparecer em mais de um clipe */
export interface Seq { W: number; H: number; tracks: number; atracks: number; vt: TrackMeta[]; at: TrackMeta[]; clips: Clip[] }
export interface Media { kind: 'image' | 'video' | 'audio'; name: string; path?: string | null; url?: string | null; dur?: number; w?: number; h?: number }
export interface FontRef { family: string; path?: string; url?: string }
export interface DataSet { cols: string[]; rows: string[][]; row: number; name?: string }
/** estado de uma pista: nome, visuais ocultos, som mudo, travada */
export interface TrackMeta { name?: string; off?: boolean; mute?: boolean; lock?: boolean }
export interface Project {
  /** tracks/vt: pistas de vídeo (a de índice maior fica na frente). atracks/at: pistas de áudio, com numeração própria. */
  atracks: number; vt: TrackMeta[]; at: TrackMeta[];
  W: number; H: number; fps: number; bg: string; tracks: number; clips: Clip[];
  media: Record<string, Media>; fonts: FontRef[]; css: string; data: DataSet | null;
  /** arquivos .cube usados no projeto */ luts: Record<string, { name: string; path: string }>;
  nests: Record<string, Seq>;
  /** caminho do aninhado aberto no editor (clipe e sequência). Vai no histórico e na sessão, não no arquivo */ open?: { c: string; n: string }[];
}

export const TYPES: Record<string, string> = {
  rect: 'Rectangle', ellipse: 'Circle', tri: 'Triangle', star: 'Star', line: 'Line', poly: 'Polygon', path: 'Shape',
  text: 'Text', image: 'Image', video: 'Video', audio: 'Audio', null: 'Null', fx: 'Effect layer', nest: 'Nest',
};
export const SHAPES = new Set(['rect', 'ellipse', 'tri', 'star', 'line', 'poly', 'path']);
export const isA = (c: Clip) => c.type === 'audio';
export const trackMeta = (P: Project, c: Clip): TrackMeta => c.tm || (isA(c) ? P.at : P.vt)[c.track] || {};
export const isMedia = (c: Clip) => c.type === 'image' || c.type === 'video';
export const isVisual = (c: Clip) => c.type !== 'audio' && c.type !== 'null';

// propriedades animáveis (keyframes)
export const ANIM = ['x', 'y', 'w', 'h', 'rot', 'scale', 'op', 'fill', 'fill2', 'fill3', 'ang', 'size', 'rad', 'ls',
  'blur', 'bright', 'contrast', 'sat', 'hue', 'gray', 'vol', 'rx', 'ry', 'z', 'persp', 'gExp', 'gCon', 'gHi', 'gSh', 'gTemp', 'gTint', 'gSat', 'lutMix',
  'fTemp', 'rgb', 'glow', 'vig', 'grain', 'mX', 'mY', 'mW', 'mH', 'mRot', 'mRad', 'mFe'];
/** máscara: posição e tamanho em % do clipe, cantos e borda suave em pixels */
export const MASKK = ['mX', 'mY', 'mW', 'mH', 'mRot', 'mRad', 'mFe'];
export const MASKS: Record<string, string> = { '': 'None', rect: 'Rectangle', ellipse: 'Circle', path: 'Custom' };
export const MASK_DEF = { mask: '', mX: 0, mY: 0, mW: 80, mH: 80, mRot: 0, mRad: 0, mFe: 0, mInv: false, mPath: null };
export const COLOR = new Set(['fill', 'fill2', 'fill3']);
export const XF = new Set(['x', 'y', 'rot', 'scale', 'rx', 'ry', 'z']);
export const FILTERS = ['blur', 'bright', 'contrast', 'sat', 'hue', 'gray'];
export const FILTER_DEF: Record<string, number> = { blur: 0, bright: 1, contrast: 1, sat: 1, hue: 0, gray: 0 };

export const EASES: Record<string, string> = { linear: 'Linear', smooth: 'Smooth', in: 'Ease in', out: 'Ease out', back: 'Back', bounce: 'Bounce', elastic: 'Elastic', hold: 'Hold' };
const bounceOut = (x: number) => {
  const n = 7.5625, d = 2.75;
  if (x < 1 / d) return n * x * x;
  if (x < 2 / d) { x -= 1.5 / d; return n * x * x + .75 }
  if (x < 2.5 / d) { x -= 2.25 / d; return n * x * x + .9375 }
  x -= 2.625 / d; return n * x * x + .984375;
};
/** as curvas, as mesmas para imagem, som e cor */
export const EF: Record<string, (x: number) => number> = {
  linear: x => x, smooth: x => x < .5 ? 4 * x ** 3 : 1 - ((2 - 2 * x) ** 3) / 2, in: x => x ** 3, out: x => 1 - (1 - x) ** 3,
  back: x => 1 + 2.7 * (x - 1) ** 3 + 1.7 * (x - 1) ** 2, bounce: bounceOut,
  elastic: x => x <= 0 ? 0 : x >= 1 ? 1 : 2 ** (-10 * x) * Math.sin((x - .1) * 2 * Math.PI / .4) + 1, hold: x => x < 1 ? 0 : 1,
};

export const PRESETS: Record<string, string> = {
  none: 'None', fade: 'Fade', pop: 'Pop', zoom: 'Zoom', blurIn: 'Blur', slideL: 'Slide from left',
  slideR: 'Slide from right', slideU: 'Slide up', slideD: 'Slide down', bounce: 'Drop and bounce', spin: 'Spin',
  flipY: '3D flip (side)', flipX: '3D flip (top)', depth: 'Come from the back (3D)',
  wipe: 'Wipe', type: 'Typewriter',
};

export const FONTS_GOOGLE = ['Inter', 'Anton', 'Poppins', 'Playfair Display', 'Bebas Neue', 'Space Grotesk', 'Montserrat', 'Oswald', 'Roboto', 'DM Serif Display', 'Archivo Black', 'Caveat'];
export const FONTQ: Record<string, string> = { Inter: '400;600;700;800', Anton: '400', Poppins: '400;600;700;800', 'Playfair Display': '400;600;800', 'Bebas Neue': '400', 'Space Grotesk': '400;500;700', Montserrat: '400;600;800', Oswald: '400;600;700', Roboto: '400;700;900', 'DM Serif Display': '400', 'Archivo Black': '400', Caveat: '400;700' };

/** equalizador e compressor (audio.ts) */
export const EQ_DEF = { hpF: 0, loF: 120, loG: 0, m1F: 400, m1G: 0, m1Q: 1, m2F: 3000, m2G: 0, m2Q: 1, hiF: 9000, hiG: 0, lpF: 0 };
export const COMP_DEF = { cT: -20, cR: 3, cA: 10, cL: 150, cK: 6, cM: 0 };
export const FX_DEF = { eqOn: false, ...EQ_DEF, cOn: false, ...COMP_DEF };
/** cor (grade.ts): exposição em pontos, o resto de -1 a 1 */
export const GRADE_DEF = { gExp: 0, gCon: 0, gHi: 0, gSh: 0, gTemp: 0, gTint: 0, gSat: 0, lut: '', lutMix: 1 };
/** camada de efeitos: age sobre tudo o que está nas pistas de baixo, dentro da área dela */
export const LAYER_DEF = { fTemp: 0, rgb: 0, glow: 0, vig: 0, grain: 0, area: 'rect' };
export const BASE: Record<string, any> = {
  x: 960, y: 540, w: 400, h: 400, rot: 0, scale: 1, op: 1,
  ftype: 'solid', fill: '#ff4d2e', fill2: '#ffd23f', fill3: '#ff7ab8', use3: false, ang: 90, stroke: '#ffffff', sw: 0, rad: 0,
  text: 'Your text', font: 'Inter', size: 96, weight: 800, ls: 0, lh: 1.2, align: 'center',
  blur: 0, bright: 1, contrast: 1, sat: 1, hue: 0, gray: 0, blend: 'normal',
  shX: 0, shY: 12, shB: 30, shC: '#000000', shA: 0, shN: 1, css: '', fit: 'cover',
  vol: 1, fi: 0, fo: 0, mute: false, /** o tom muda junto com a velocidade */ vari: false, ...FX_DEF, ...GRADE_DEF, ...LAYER_DEF, ital: false, ...MASK_DEF,
  /** motion blur: ligado, e o obturador (1 = 180°) */ mb: false, mbA: 1,
  // 3D: inclinação, giro, profundidade, perspectiva, ponto de fuga (objeto ou tela) e espessura
  rx: 0, ry: 0, z: 0, persp: 1400, pvo: 'self', th: 0, thC: '#7a2413',
};

export const uid = () => Math.random().toString(36).slice(2, 9);
export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const f3 = (v: number) => +(+v).toFixed(3);
export const r2 = (v: number) => Math.round(v * 100) / 100;

export function mk(type: string, o: any = {}, W = 1920, H = 1080): Clip {
  const d: Record<string, any> = ({
    rect: { w: 520, h: 300, rad: 24 }, ellipse: { w: 320, h: 320, fill: '#4a6cf7' }, tri: { w: 340, h: 300, fill: '#14b8a6' },
    star: { w: 340, h: 340, fill: '#ffd23f' }, line: { w: 700, h: 12, rad: 6, fill: '#ffffff' }, null: { w: 140, h: 140 },
    text: { fill: '#ffffff' }, audio: {}, fx: { w: W, h: H },
  } as any)[type] || {};
  const { start = 0, dur = 3, track = 0, name, kf = {}, inA, outA, media = null, parent = null, ...p } = o;
  return {
    id: uid(), type, name: name || TYPES[type], track, start, dur,
    p: { ...BASE, x: W / 2, y: H / 2, ...d, ...p }, kf, inA: inA || { k: 'none', d: .5 }, outA: outA || { k: 'none', d: .4 },
    srcIn: 0, media, parent,
  };
}

/** limites da velocidade. Fora deles o navegador não garante o som da prévia */
export const SPEED = [.25, 4] as const;
export const rate = (c: Clip) => c.speed || 1;
/** instante da mídia que aparece lt segundos depois do começo do clipe */
export const srcAt = (c: Clip, lt: number) => (c.srcIn || 0) + lt * rate(c);

/** tempo que já está num quadro inteiro: arredonda para baixo, para o fim de um clipe e o começo do seguinte darem o mesmo número e nenhum quadro ficar vazio */
export const onFrame = (v: number, fps: number) => { const k = Math.round(v * fps) / fps; return Math.abs(v - k) < 1e-3 ? Math.floor(k * 1e6 + 1e-3) / 1e6 : +v.toFixed(6) };
/**
 * Põe começo e fim de cada clipe no quadro, com o mesmo número dos dois lados de um corte. Um começo arredondado para cima cairia depois
 * do fim do clipe anterior, e aquele quadro sairia preto. O que está fora do quadro de propósito (som) não muda. Devolve se algo mudou
 */
export function align(L: Clip[], fps: number) {
  let n = false; for (const c of L) { const a = onFrame(c.start, fps), d = +(onFrame(c.start + c.dur, fps) - a).toFixed(6); if (d > 0 && (a !== c.start || d !== c.dur)) { c.start = a; c.dur = d; n = true } } return n;
}
/** o projeto inteiro, com os aninhados */
export const alignAll = (P: { fps: number; clips: Clip[]; nests?: Record<string, { clips: Clip[] }> }) => [P, ...Object.values(P.nests || {})].forEach(q => align(q.clips, P.fps || 30));

const normClips = (L: any[]): Clip[] => (L || []).map((c: any) => ({
  ...c, p: { ...BASE, ...c.p }, kf: c.kf || {}, inA: c.inA || { k: 'none', d: .5 }, outA: c.outA || { k: 'none', d: .4 },
  srcIn: c.srcIn || 0, media: c.media ?? null, parent: c.parent ?? null, ...(c.speed !== undefined ? { speed: c.speed > 0 ? Math.max(SPEED[0], Math.min(SPEED[1], +c.speed)) : 1 } : {}),
}));
/** completa campos que projetos antigos não têm */
export function normProject(raw: any): Project {
  const pr = raw.proj ? raw.proj : raw;
  const media = { ...(raw.media || {}), ...(pr.media || {}) };
  const P: Project = {
    W: pr.W || 1920, H: pr.H || 1080, fps: pr.fps || 30, bg: pr.bg || '#101014', tracks: pr.tracks || 3,
    clips: normClips(pr.clips),
    atracks: pr.atracks || 1, vt: pr.vt || [], at: pr.at || [],
    media, fonts: pr.fonts || [], css: pr.css || '', data: pr.data || null, luts: pr.luts || {}, nests: {},
  };
  for (const [id, q] of Object.entries<any>(pr.nests || {})) P.nests[id] = { W: q.W || P.W, H: q.H || P.H, tracks: q.tracks || 1, atracks: q.atracks || 1, vt: q.vt || [], at: q.at || [], clips: normClips(q.clips) };
  if (pr.open?.length) P.open = pr.open;
  for (const m of Object.values(P.media)) { delete (m as any).img; delete (m as any).play }
  // projetos antigos misturavam som e imagem nas mesmas pistas
  if (pr.atracks === undefined) {
    const old = [...new Set(P.clips.filter(isA).map(c => c.track))].sort((a, b) => a - b);
    for (const c of P.clips) if (isA(c)) c.track = old.indexOf(c.track);
  }
  P.tracks = Math.max(P.tracks, ...P.clips.filter(c => !isA(c)).map(c => c.track + 1), 1);
  P.atracks = Math.max(P.atracks, ...P.clips.filter(isA).map(c => c.track + 1), 1);
  alignAll(P); return P; // conserta projetos salvos com quadros vazios entre cortes
}

const hex = (c: string) => { const m = /^#?([0-9a-f]{6})$/i.exec(c || ''); const n = m ? parseInt(m[1], 16) : 0; return [n >> 16 & 255, n >> 8 & 255, n & 255] };
export const mixC = (a: string, b: string, u: number) => { const A = hex(a), B = hex(b); return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * u).toString(16).padStart(2, '0')).join('') };
export const rgba = (c: string, a: number) => { const [r, g, b] = hex(c); return `rgba(${r},${g},${b},${a})` };

/** valor de uma propriedade no tempo local lt (segundos desde o início do clipe) */
export function kv(c: Clip, p: string, lt: number): any {
  const a = c.kf[p]; if (!a || !a.length) return c.p[p];
  if (lt <= a[0].t) return a[0].v;
  const L = a[a.length - 1]; if (lt >= L.t) return L.v;
  let i = 0; while (a[i + 1].t < lt) i++;
  const k0 = a[i], k1 = a[i + 1], span = k1.t - k0.t, u = span > 0 ? EF[k0.e || 'smooth']((lt - k0.t) / span) : 1;
  return COLOR.has(p) ? mixC(k0.v, k1.v, u) : k0.v + (k1.v - k0.v) * u;
}
export function raw(c: Clip, lt: number) { const o: any = { ...c.p }; for (const p of ANIM) o[p] = kv(c, p, lt); return o }
export const total = (P: Project) => Math.max(1, ...P.clips.map(c => c.start + c.dur));
const r10 = (v: number) => Math.round(v * 1e10) / 1e10; // só tira o ruído da soma: arredondar mais atrasaria um quadro em tempos como 18,6666…
/**
 * O projeto com os aninhados abertos: cada clipe de dentro vira um clipe comum, no tempo da timeline de fora, com `up` apontando
 * para o aninhado que o contém. Motor, som e exportação só conhecem esta forma. Sem aninhados, devolve o próprio projeto.
 */
export function flat(P: Project): Project {
  if (!P.clips.some(c => c.type === 'nest')) return P; const out: Clip[] = [];
  const add = (L: Clip[], up: Clip | null, Q: Seq | null, seen: string[]) => {
    for (const c of L) {
      const f: Clip = up ? { ...c, id: up.id + '-' + c.id, start: r10(up.start - (up.srcIn || 0) + c.start), parent: c.parent ? up.id + '-' + c.parent : null, up, fr: [Q!.W, Q!.H], tm: (isA(c) ? Q!.at : Q!.vt)[c.track] || {} } : c; out.push(f);
      const q = c.type === 'nest' && c.nest ? P.nests?.[c.nest] : null; if (!q) continue;
      c.p.w = q.W; c.p.h = q.H; if (seen.length < NEST_MAX && !seen.includes(c.nest!)) add(q.clips, f, q, [...seen, c.nest!]); // um aninhado dentro de si mesmo não teria fim
    }
  };
  add(P.clips, null, null, []); return { ...P, clips: out };
}
/** quantos níveis de aninhados estes clipes têm por dentro (0 = nenhum) */
export function levels(N: Record<string, Seq>, L: Clip[], d = 0): number { return d > NEST_MAX + 1 ? d : Math.max(0, ...L.filter(c => c.nest && N[c.nest]).map(c => 1 + levels(N, N[c.nest!].clips, d + 1))) }
/** trecho em que o clipe aparece, na timeline de fora: o dele, limitado pelos aninhados em volta */
export function span(c: Clip): [number, number] { let a = c.start, b = c.start + c.dur; for (let u = c.up; u; u = u.up) { a = Math.max(a, u.start); b = Math.min(b, u.start + u.dur) } return [a, b] }
/** o clipe, ou um aninhado em volta dele, tem essa marca na pista? */
export const marked = (P: Project, c: Clip, k: 'off' | 'mute') => { for (let u: Clip | undefined = c; u; u = u.up) if (trackMeta(P, u)[k]) return true; return false };
/** níveis de aninhados, um dentro do outro. Cada nível multiplica o que a prévia e a exportação desenham */
export const NEST_MAX = 3;
/** aninhados que ainda aparecem em algum lugar, a partir destes clipes */
export function used(N: Record<string, Seq>, L: Clip[], o = new Set<string>()) { for (const c of L) if (c.nest && N[c.nest] && !o.has(c.nest)) { o.add(c.nest); used(N, N[c.nest].clips, o) } return o }
export const byId = (P: Project, id: string | null | undefined) => id ? P.clips.find(c => c.id === id) : undefined;
export function isDesc(P: Project, x: Clip | undefined, c: Clip) { let p = x, d = 0; while (p && d++ < 64) { if (p.id === c.id) return true; p = byId(P, p.parent) } return false }
export const usesFilter = (c: Clip) => FILTERS.some(f => c.p[f] !== FILTER_DEF[f] || c.kf[f]?.length) || c.p.shA > 0 || c.inA.k === 'blurIn' || c.outA.k === 'blurIn';

/** composição de transformações (filho no espaço do centro do pai) */
export type Xf = { x: number; y: number; rot: number; scale: number };
export function compose(P: Xf | null, o: Xf): Xf {
  if (!P) return o; const a = P.rot * Math.PI / 180, s = P.scale;
  return { ...o, x: P.x + s * (o.x * Math.cos(a) - o.y * Math.sin(a)), y: P.y + s * (o.x * Math.sin(a) + o.y * Math.cos(a)), rot: P.rot + o.rot, scale: s * o.scale };
}
export function inv(P: Xf | null, x: number, y: number): [number, number] {
  if (!P) return [x, y]; const a = -P.rot * Math.PI / 180, s = P.scale || 1e-3, dx = x - P.x, dy = y - P.y;
  return [(dx * Math.cos(a) - dy * Math.sin(a)) / s, (dx * Math.sin(a) + dy * Math.cos(a)) / s];
}

/** o clipe usa alguma coisa de 3D? */
const D3P = new Set(['flipX', 'flipY', 'depth']);
export const uses3D = (c: Clip) => c.type !== 'audio' && c.type !== 'fx' && (!!(c.p.rx || c.p.ry || c.p.z || c.p.th > 0) || ['rx', 'ry', 'z'].some(k => c.kf[k]?.length) || D3P.has(c.inA.k) || D3P.has(c.outA.k));
export function topOf(P: Project, c: Clip) { let p = c, d = 0; while (d++ < 64) { const n = byId(P, p.parent); if (!n) break; p = n } return p }
/** ids de todos os clipes em árvores de vínculo com 3D: pais e filhos dividem o mesmo espaço */
export function set3D(P: Project) { const tops = new Set(P.clips.filter(uses3D).map(c => topOf(P, c).id)); return new Set(P.clips.filter(c => c.type !== 'audio' && tops.has(topOf(P, c).id)).map(c => c.id)) }
/** homografia 3×3 (por linhas): plano do clipe -> tela */
export type Hom = number[];
export const homAp = (H: Hom, x: number, y: number): [number, number] => { let w = H[6] * x + H[7] * y + H[8]; if (w < 1e-3) w = 1e-3; return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w] };
export const homMul = (A: Hom, B: Hom): Hom => [0, 1, 2].flatMap(i => [0, 1, 2].map(j => A[i * 3] * B[j] + A[i * 3 + 1] * B[3 + j] + A[i * 3 + 2] * B[6 + j]));
/** volta da tela para o plano; null quando o plano está de perfil ou atrás da câmera */
export function homInv(H: Hom, x: number, y: number): [number, number] | null {
  const [a, b, c, d, e, f, g, h, i] = H, D = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g); if (Math.abs(D) < 1e-9) return null;
  const X = ((e * i - f * h) * x + (c * h - b * i) * y + (b * f - c * e)) / D, Y = ((f * g - d * i) * x + (a * i - c * g) * y + (c * d - a * f)) / D, W = ((d * h - e * g) * x + (b * g - a * h) * y + (a * e - b * d)) / D;
  if (Math.abs(W) < 1e-12) return null; const u = X / W, v = Y / W; return g * u + h * v + i > 0 ? [u, v] : null;
}

/** texto com {{coluna}} trocado pelos valores da linha atual do CSV */
export function fillText(P: Project, s: string, row?: number) {
  const D = P.data; if (!D || !s.includes('{{')) return s;
  const r = D.rows[row ?? D.row] || [];
  return s.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (m, k) => { const i = D.cols.indexOf(k); return i >= 0 ? (r[i] ?? '') : m });
}

export function starPts() { const s: string[] = []; for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, f = i % 2 ? .45 : 1; s.push(`${f3(50 + Math.cos(a) * 50 * f)}% ${f3(50 + Math.sin(a) * 50 * f)}%`) } return s.join(',') }
export function polyClip(c: Clip) {
  if (c.type === 'tri') return 'polygon(50% 0%,100% 100%,0% 100%)';
  if (c.type === 'star') return `polygon(${starPts()})`;
  if (c.type === 'poly') return `polygon(${(c.p.pts || []).map(([u, v]: number[]) => `${f3((u + .5) * 100)}% ${f3((v + .5) * 100)}%`).join(',')})`;
  return '';
}

/** qualquer forma como caminho 0..1 (contorno, edição de pontos) */
export function shapePath(c: Clip, w = c.p.w, h = c.p.h): Sub[] {
  if (c.type === 'path') return c.p.path || [];
  if (c.type === 'ellipse') return parsePath('M.5 0A.5 .5 0 0 1 1 .5A.5 .5 0 0 1 .5 1A.5 .5 0 0 1 0 .5A.5 .5 0 0 1 .5 0Z');
  if (c.type === 'rect' || c.type === 'line') return mapPath(parsePath(roundRect(w, h, c.p.rad || 0)), (x, y) => [x / w, y / h]);
  const pts = polyClip(c).slice(8, -1).split(',').map(q => q.trim().split(/\s+/).map(v => parseFloat(v) / 100));
  return [{ c: true, p: pts.map(([x, y]) => [x, y, x, y, x, y]) }];
}
export const pathStr = (subs: Sub[]) => pathD(subs);
/** clipe de forma a partir de um caminho em pixels da composição */
export function mkPath(subs: Sub[], o: any, W: number, H: number): Clip {
  const { path, box } = normPath(subs);
  return mk('path', { path, x: r2(box.x + box.w / 2), y: r2(box.y + box.h / 2), w: r2(Math.max(1, box.w)), h: r2(Math.max(1, box.h)), ...o }, W, H);
}

/** CSV simples com aspas */
export function parseCSV(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = [], cur = '', q = false;
  const sep = (text.split('\n')[0].match(/;/g) || []).length > (text.split('\n')[0].match(/,/g) || []).length ? ';' : ',';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++ } else q = false } else cur += ch }
    else if (ch === '"') q = true;
    else if (ch === sep) { row.push(cur); cur = '' }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cur); cur = ''; if (row.some(x => x !== '')) rows.push(row); row = [] }
    else cur += ch;
  }
  row.push(cur); if (row.some(x => x !== '')) rows.push(row);
  return rows;
}
