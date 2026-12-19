// Modelo de dados do projeto: clipes, keyframes, presets e a matemática de tempo.
// Tudo aqui é puro (sem DOM) para rodar no editor e no renderizador.

import { Sub, pathD, parsePath, mapPath, normPath, roundRect } from './path';

/** alças de uma Bézier cúbica, no estilo CSS: x entre 0 e 1, y pode passar de 0 e 1 */
export type Bez = [number, number, number, number];
export type Key = { t: number; v: any; e?: string; /** só quando e é bezier */ bz?: Bez };
export type Anim = { k: string; d: number };
export interface Clip {
  id: string; type: string; name: string; track: number; start: number; dur: number;
  p: Record<string, any>; kf: Record<string, Key[]>; inA: Anim; outA: Anim;
  srcIn: number; media: string | null; parent?: string | null;
  /** velocidade de vídeo e áudio (1 = normal; ausente é 1): segundos de mídia por segundo de timeline */ speed?: number;
  /** transição com o clipe anterior da mesma pista, centrada no corte. O som não cruza */ trans?: { k: string; d: number } | null;
  /** aninhado: qual sequência de P.nests ele mostra */ nest?: string;
  /** legenda do Whisper: cada palavra e quando ela é dita, em segundos desde o início do clipe. Só serve para dividir a legenda na palavra certa */ words?: [string, number, number][];
  /** só em flat(), nunca no projeto salvo: o aninhado que contém o clipe, o quadro e a pista dele */ up?: Clip; fr?: [number, number]; tm?: TrackMeta;
}
/** conteúdo de um aninhado: uma timeline própria. Pode aparecer em mais de um clipe */
export interface Seq { W: number; H: number; tracks: number; atracks: number; vt: TrackMeta[]; at: TrackMeta[]; clips: Clip[] }
export interface Media {
  kind: 'image' | 'video' | 'audio'; name: string; path?: string | null; url?: string | null; dur?: number; w?: number; h?: number;
  /** pasta da janela de mídias deste projeto */ bin?: string;
  /** quando entrou no projeto, em ms. Ausente nos projetos antigos: a ordem da lista vale */
  added?: number;
}
/** pasta da janela de mídias. parent nulo é a raiz */
export interface Bin { id: string; name: string; parent: string | null }
export interface FontRef { family: string; path?: string; url?: string }
export interface DataSet { cols: string[]; rows: string[][]; row: number; name?: string }
/** estado de uma pista: nome, visuais ocultos, som mudo, travada, e como a pista de vídeo aparece na timeline */
export interface TrackMeta { name?: string; off?: boolean; mute?: boolean; lock?: boolean; view?: 'film' | 'wave'; /** pista de legenda: fica sempre acima das outras pistas de imagem (capsUp) */ cap?: boolean }
export interface Project {
  /** tracks/vt: pistas de vídeo (a de índice maior fica na frente). atracks/at: pistas de áudio, com numeração própria. */
  atracks: number; vt: TrackMeta[]; at: TrackMeta[];
  W: number; H: number; fps: number; bg: string; tracks: number; clips: Clip[];
  media: Record<string, Media>; fonts: FontRef[]; css: string; data: DataSet | null;
  /** arquivos .cube usados no projeto */ luts: Record<string, { name: string; path: string }>;
  nests: Record<string, Seq>;
  /** caminho do aninhado aberto no editor (clipe e sequência). Vai no histórico e na sessão, não no arquivo */ open?: { c: string; n: string }[];
  /** pastas da janela de mídias. Ausente enquanto não houver nenhuma, para o JSON antigo não mudar */
  bins?: Bin[];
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
  'fTemp', 'rgb', 'glow', 'vig', 'grain', 'mX', 'mY', 'mW', 'mH', 'mRot', 'mRad', 'mFe', 'skI', 'skS', 'skX', 'skY', 'skR'];
/** máscara: posição e tamanho em % do clipe, cantos e borda suave em pixels */
export const MASKK = ['mX', 'mY', 'mW', 'mH', 'mRot', 'mRad', 'mFe'];
export const MASKS: Record<string, string> = { '': 'None', rect: 'Rectangle', ellipse: 'Circle', path: 'Custom' };
export const MASK_DEF = { mask: '', mX: 0, mY: 0, mW: 80, mH: 80, mRot: 0, mRad: 0, mFe: 0, mInv: false, mPath: null };
export const COLOR = new Set(['fill', 'fill2', 'fill3']);
export const XF = new Set(['x', 'y', 'rot', 'scale', 'rx', 'ry', 'z']);
export const FILTERS = ['blur', 'bright', 'contrast', 'sat', 'hue', 'gray'];
export const FILTER_DEF: Record<string, number> = { blur: 0, bright: 1, contrast: 1, sat: 1, hue: 0, gray: 0 };

export const EASES: Record<string, string> = { linear: 'Linear', smooth: 'Smooth', in: 'Ease in', out: 'Ease out', bezier: 'Bézier', back: 'Back', bounce: 'Bounce', elastic: 'Elastic', hold: 'Hold' };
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
/** alças só para desenhar linear, smooth, in e out. Não entram no projeto até a pessoa editar */
export const BEZ_PRESET: Record<string, Bez> = {
  linear: [1 / 3, 1 / 3, 2 / 3, 2 / 3], smooth: [.42, 0, .58, 1], in: [.55, 0, 1, 1], out: [0, 0, .45, 1],
};
/** quatro números finitos, com x em 0–1 e y em −1,5–2,5. Fora disso, não é uma curva */
export function normBez(b: any): Bez | null {
  if (!Array.isArray(b) || b.length !== 4 || b.some((n: any) => typeof n !== 'number' || !isFinite(n))) return null;
  return [clamp(b[0], 0, 1), clamp(b[1], -1.5, 2.5), clamp(b[2], 0, 1), clamp(b[3], -1.5, 2.5)];
}
const bezMemo = new Map<string, (x: number) => number>();
/** resolve y para um x de 0 a 1. Newton e, se a derivada some, bisseção */
export function bezEase(bz: Bez): (x: number) => number {
  const key = bz.join(','); const hit = bezMemo.get(key); if (hit) return hit;
  const [x1, y1, x2, y2] = bz;
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const sampleX = (t: number) => ((ax * t + bx) * t + cx) * t, sampleY = (t: number) => ((ay * t + by) * t + cy) * t;
  const slopeX = (t: number) => (3 * ax * t + 2 * bx) * t + cx;
  const solve = (x: number) => {
    if (x <= 0) return 0; if (x >= 1) return 1; let t = x;
    for (let i = 0; i < 8; i++) { const s = slopeX(t); if (Math.abs(s) < 1e-6) break; const dx = sampleX(t) - x; if (Math.abs(dx) < 1e-7) return t; t = clamp(t - dx / s, 0, 1) }
    let lo = 0, hi = 1; t = x;
    for (let i = 0; i < 22; i++) { t = (lo + hi) / 2; const dx = sampleX(t) - x; if (Math.abs(dx) < 1e-7) break; if (dx > 0) hi = t; else lo = t }
    return t;
  };
  const fn = (x: number) => { const u = x <= 0 ? 0 : x >= 1 ? 1 : sampleY(solve(x)); return u };
  bezMemo.set(key, fn); if (bezMemo.size > 500) { const k = bezMemo.keys().next().value; if (k) bezMemo.delete(k) } return fn;
}
/** a curva de um keyframe: Bézier guardada, ou uma das prontas. A mesma função na prévia, no som e na exportação */
export function easeFn(k: Key): (x: number) => number {
  if (k.e === 'bezier' && k.bz) return bezEase(k.bz);
  return EF[k.e || 'smooth'] || EF.smooth;
}
/** troca a interpolação e tira as alças quando deixa de ser Bézier */
export function setEase(k: Key, name: string) {
  if (name === 'bezier') { k.e = 'bezier'; k.bz = normBez(k.bz) || [0.42, 0, 0.58, 1]; return }
  if (name && EF[name]) k.e = name; else delete k.e; delete k.bz;
}

export const PRESETS: Record<string, string> = {
  none: 'None', fade: 'Fade', pop: 'Pop', zoom: 'Zoom', blurIn: 'Blur', slideL: 'Slide from left',
  slideR: 'Slide from right', slideU: 'Slide up', slideD: 'Slide down', bounce: 'Drop and bounce', spin: 'Spin',
  flipY: '3D flip (side)', flipX: '3D flip (top)', depth: 'Come from the back (3D)',
  wipe: 'Wipe', type: 'Typewriter',
};

export const FONTS_GOOGLE = ['Inter', 'Anton', 'Poppins', 'Playfair Display', 'Bebas Neue', 'Space Grotesk', 'Montserrat', 'Oswald', 'Roboto', 'DM Serif Display', 'Archivo Black', 'Caveat'];
export const FONTQ: Record<string, string> = { Inter: '400;600;700;800', Anton: '400', Poppins: '400;600;700;800', 'Playfair Display': '400;600;800', 'Bebas Neue': '400', 'Space Grotesk': '400;500;700', Montserrat: '400;600;800', Oswald: '400;600;700', Roboto: '400;700;900', 'DM Serif Display': '400', 'Archivo Black': '400', Caveat: '400;700' };

/** equalizador, compressor, reverberação e distorção (audio.ts). Os números não são keyframe: só o liga/desliga entra no projeto, como o compressor. */
export const EQ_DEF = { hpF: 0, loF: 120, loG: 0, m1F: 400, m1G: 0, m1Q: 1, m2F: 3000, m2G: 0, m2Q: 1, hiF: 9000, hiG: 0, lpF: 0 };
export const COMP_DEF = { cT: -20, cR: 3, cA: 10, cL: 150, cK: 6, cM: 0 };
export const REV_DEF = { rvMix: .25, rvRoom: .5, rvDecay: 1.6, rvDamp: .4 };
export const DIST_DEF = { dsDrive: .35, dsTone: .7, dsMix: .5 };
export const FX_DEF = { eqOn: false, ...EQ_DEF, cOn: false, ...COMP_DEF, rvOn: false, ...REV_DEF, dsOn: false, ...DIST_DEF };
/** cor (grade.ts): exposição em pontos, o resto de -1 a 1 */
export const GRADE_DEF = { gExp: 0, gCon: 0, gHi: 0, gSh: 0, gTemp: 0, gTint: 0, gSat: 0, lut: '', lutMix: 1 };
/** camada de efeitos: age sobre tudo o que está nas pistas de baixo, dentro da área dela */
export const LAYER_DEF = { fTemp: 0, rgb: 0, glow: 0, vig: 0, grain: 0, area: 'rect' };
export const BASE: Record<string, any> = {
  x: 960, y: 540, w: 400, h: 400, rot: 0, scale: 1, op: 1,
  ftype: 'solid', fill: '#ff4d2e', fill2: '#ffd23f', fill3: '#ff7ab8', use3: false, ang: 90, stroke: '#ffffff', sw: 0, rad: 0,
  text: 'Your text', font: 'Inter', size: 96, weight: 800, ls: 0, lh: 1.2, align: 'center',
  /** contador opcional: enquanto num está ligado, o número substitui o texto. nBz só existe com easing bezier */
  num: false, n0: 0, n1: 100, nAt: 0, nDur: 2, nWay: 'up', nDec: 0, nDot: '.', nThou: '', nPre: '', nSuf: '', nPad: 0, nEase: 'smooth',
  blur: 0, bright: 1, contrast: 1, sat: 1, hue: 0, gray: 0, blend: 'normal',
  shX: 0, shY: 12, shB: 30, shC: '#000000', shA: 0, shN: 1, css: '', fit: 'cover',
  /** recorte da mídia: fração cortada de cada lado (0 a 0,9). Não é keyframe */ crL: 0, crT: 0, crR: 0, crB: 0,
  /** recorte de pessoa, em vídeo ou foto: ligado, e a qualidade da máscara já gerada. Não é keyframe */ cut: false, cutQ: '',
  vol: 1, fi: 0, fo: 0, mute: false, /** o tom muda junto com a velocidade */ vari: false,
  /** voz separada pelo Mac: '' deixa o som como está, 'isolate' fica só a voz, 'remove' tira a voz. Não é keyframe */ voice: '', ...FX_DEF, ...GRADE_DEF, ...LAYER_DEF, ital: false, /** texto em maiúsculas só na tela: o texto guardado não muda */ upper: false, ...MASK_DEF,
  /** motion blur: ligado, e o obturador (1 = 180°) */ mb: false, mbA: 1,
  /** tremor: no clipe, soma na posição e na rotação; na camada de efeito, vai para os elementos das pistas de baixo. skI, skS, skX, skY e skR aceitam keyframe */
  skOn: false, skI: 0, skS: 8, skX: 1, skY: 1, skR: 0, skSeed: 1, skSm: 0,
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

/** nome de arquivo de projeto: sem o que o sistema recusa, sem .json no fim, até 120 letras. Vazio se não sobrou nada */
export const cleanName = (s: string) => String(s || '').replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, ' ').trim().replace(/(\.anim)?\.json$/i, '').trim().slice(0, 120);
/** limites da velocidade. Fora deles o navegador não garante o som da prévia */
export const SPEED = [.25, 4] as const;
/** qualidades da máscara de pessoa. Cada uma tem o seu arquivo */ export const CUT_Q = ['fast', 'balanced', 'accurate'] as const;
export type CutQ = typeof CUT_Q[number];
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

const normTrans = (t: any): Clip['trans'] => {
  if (!t || typeof t.k !== 'string' || !TRANS[t.k]) return null;
  const d = +t.d; return { k: t.k, d: isFinite(d) ? clamp(d, .05, 5) : .45 };
};
/** curva desconhecida vira smooth; Bézier sem quatro alças válidas também */
const normKf = (kf: any): Record<string, Key[]> => {
  const o: Record<string, Key[]> = {}; if (!kf || typeof kf !== 'object') return o;
  for (const p of Object.keys(kf)) {
    if (!Array.isArray(kf[p])) continue; const keys: Key[] = [];
    for (const k of kf[p]) {
      if (!k || typeof k.t !== 'number' || !isFinite(k.t)) continue;
      const q: Key = { t: k.t, v: k.v }, e = typeof k.e === 'string' ? k.e : '';
      if (e === 'bezier') { const bz = normBez(k.bz); if (bz) { q.e = 'bezier'; q.bz = bz } else q.e = 'smooth' }
      else if (e && EF[e]) q.e = e;
      keys.push(q);
    }
    if (keys.length) o[p] = keys;
  }
  return o;
};
const numOr = (v: any, d: number) => { const n = +v; return isFinite(n) ? n : d };
/** completa e limita o contador e o tremor. Projetos antigos ganham os padrões e continuam iguais na tela. */
function normLook(p: any) {
  p.num = !!p.num;
  p.n0 = clamp(numOr(p.n0, 0), -1e12, 1e12); p.n1 = clamp(numOr(p.n1, 100), -1e12, 1e12);
  p.nAt = clamp(Math.max(0, numOr(p.nAt, 0)), 0, 36000); p.nDur = clamp(Math.max(0, numOr(p.nDur, 2)), 0, 36000);
  p.nDec = clamp(Math.round(numOr(p.nDec, 0)), 0, 6); p.nPad = clamp(Math.round(numOr(p.nPad, 0)), 0, 8);
  p.nDot = p.nDot === ',' ? ',' : '.';
  const thou = p.nThou === ',' || p.nThou === '.' || p.nThou === ' ' ? p.nThou : '';
  p.nThou = thou === p.nDot ? '' : thou;
  p.nWay = p.n1 < p.n0 ? 'down' : p.n1 > p.n0 ? 'up' : p.nWay === 'down' ? 'down' : 'up';
  p.nPre = String(p.nPre ?? '').slice(0, 32); p.nSuf = String(p.nSuf ?? '').slice(0, 32);
  const ease = typeof p.nEase === 'string' ? p.nEase : 'smooth';
  if (ease === 'bezier') { p.nEase = 'bezier'; p.nBz = normBez(p.nBz) || [0.42, 0, 0.58, 1] }
  else { p.nEase = ease && EF[ease] ? ease : 'smooth'; delete p.nBz }
  p.skOn = !!p.skOn;
  p.skI = clamp(Math.max(0, numOr(p.skI, 0)), 0, 4000); p.skS = clamp(Math.max(0, numOr(p.skS, 8)), 0, 80);
  p.skX = clamp(numOr(p.skX, 1), 0, 2); p.skY = clamp(numOr(p.skY, 1), 0, 2); p.skR = clamp(Math.max(0, numOr(p.skR, 0)), 0, 180);
  const seed = Math.round(numOr(p.skSeed, 1)); p.skSeed = seed >= 1 && seed <= 1e9 ? seed : 1;
  p.skSm = clamp(numOr(p.skSm, 0), 0, 1);
}
const normClips = (L: any[]): Clip[] => (L || []).map((c: any) => {
  const tr = normTrans(c.trans), o: Clip = {
    ...c, p: { ...BASE, ...c.p }, kf: normKf(c.kf), inA: c.inA || { k: 'none', d: .5 }, outA: c.outA || { k: 'none', d: .4 },
    srcIn: c.srcIn || 0, media: c.media ?? null, parent: c.parent ?? null, ...(c.speed !== undefined ? { speed: c.speed > 0 ? Math.max(SPEED[0], Math.min(SPEED[1], +c.speed)) : 1 } : {}),
  };
  o.p.cut = !!o.p.cut; if (!(CUT_Q as readonly string[]).includes(o.p.cutQ)) o.p.cutQ = '';
  normLook(o.p);
  if (tr) o.trans = tr; else delete o.trans; return o;
});
/** completa campos que projetos antigos não têm */
/** leva as pistas de legenda para cima de todas as outras pistas de imagem, sem mudar a ordem entre elas. true se mudou algo.
 *  Assim prévia e exportação, que desenham pela ordem das pistas, põem a legenda na frente sem caminho próprio */
export function capsUp(S: { tracks: number; vt: TrackMeta[]; clips: Clip[] }): boolean {
  const n = S.tracks, M = S.vt, cap = (i: number) => !!M[i]?.cap; let bad = false, seen = false;
  for (let i = 0; i < n; i++) { if (cap(i)) seen = true; else if (seen) { bad = true; break } }
  if (!bad) return false;
  const order = [...Array(n).keys()].filter(i => !cap(i)).concat([...Array(n).keys()].filter(cap)), to = new Map(order.map((from, i) => [from, i]));
  const old = M.slice(); for (let i = 0; i < n; i++) M[i] = old[order[i]] || {}; M.length = Math.min(M.length, n);
  for (const c of S.clips) if (!isA(c)) c.track = to.get(c.track) ?? c.track;
  return true;
}
/** pastas válidas, sem ciclo. Tira bin e added que não prestam. Vazio fica de fora do projeto. */
function normBins(raw: any, media: Record<string, Media>): Bin[] | undefined {
  const bins: Bin[] = []; const ids = new Set<string>();
  if (Array.isArray(raw)) for (const b of raw) {
    const id = typeof b?.id === 'string' ? b.id.trim() : '';
    if (!id || id.length > 40 || ids.has(id)) continue;
    ids.add(id);
    const name = String(b.name || 'Folder').trim().slice(0, 80) || 'Folder';
    bins.push({ id, name, parent: typeof b.parent === 'string' && b.parent !== id ? b.parent : null });
  }
  const by = new Map(bins.map(b => [b.id, b]));
  for (const b of bins) {
    if (b.parent && !by.has(b.parent)) b.parent = null;
    const seen = new Set<string>([b.id]); let p = b.parent;
    while (p) { if (seen.has(p)) { b.parent = null; break } seen.add(p); p = by.get(p)?.parent ?? null }
  }
  for (const m of Object.values(media)) {
    if (!m || typeof m !== 'object') continue;
    if (m.bin && !ids.has(m.bin)) delete m.bin;
    if (m.added != null && !(typeof m.added === 'number' && isFinite(m.added))) delete m.added;
  }
  return bins.length ? bins : undefined;
}
export function normProject(raw: any): Project {
  const pr = raw.proj ? raw.proj : raw;
  const media = { ...(raw.media || {}), ...(pr.media || {}) };
  const bins = normBins(pr.bins, media);
  const P: Project = {
    W: pr.W || 1920, H: pr.H || 1080, fps: pr.fps || 30, bg: pr.bg || '#101014', tracks: pr.tracks || 3,
    clips: normClips(pr.clips),
    atracks: pr.atracks || 1, vt: pr.vt || [], at: pr.at || [],
    media, fonts: pr.fonts || [], css: pr.css || '', data: pr.data || null, luts: pr.luts || {}, nests: {},
    ...(bins ? { bins } : {}),
  };
  for (const [id, q] of Object.entries<any>(pr.nests || {})) P.nests[id] = { W: q.W || P.W, H: q.H || P.H, tracks: q.tracks || 1, atracks: q.atracks || 1, vt: q.vt || [], at: q.at || [], clips: normClips(q.clips) };
  if (pr.open?.length) P.open = pr.open;
  for (const S of [P, ...Object.values(P.nests)]) capsUp(S);
  for (const m of Object.values(P.media)) { delete (m as any).img; delete (m as any).play }
  const metas = [...P.vt, ...P.at, ...Object.values(P.nests).flatMap(q => [...q.vt, ...q.at])];
  for (const m of metas) if (m && m.view && m.view !== 'film' && m.view !== 'wave') delete m.view;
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
  const k0 = a[i], k1 = a[i + 1], span = k1.t - k0.t, u = span > 0 ? easeFn(k0)((lt - k0.t) / span) : 1;
  return COLOR.has(p) ? mixC(k0.v, k1.v, u) : k0.v + (k1.v - k0.v) * u;
}
export function raw(c: Clip, lt: number) { const o: any = { ...c.p }; for (const p of ANIM) o[p] = kv(c, p, lt); return o }
/** duração do projeto. Com os aninhados abertos (`flat`), o que passa do fim do aninhado não conta: não aparece nem toca */
export const total = (P: Project) => Math.max(1, ...P.clips.map(c => span(c)[1]));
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

/** transições de corte. O movimento é do clipe que entra, com o anterior na mesma pista */
export const TRANS: Record<string, string> = { left: 'Left', right: 'Right', up: 'Up', down: 'Down', zin: 'Zoom in', zout: 'Zoom out' };
const halfFrame = (P: Project) => .5 / (P.fps || 30);
const nestOf = (c: Clip) => c.up?.id || '';
/** clipe anterior ou seguinte, encostado no corte, na mesma pista e no mesmo aninhado */
function beside(P: Project, c: Clip, next: boolean): Clip | undefined {
  if (isA(c)) return; const eps = halfFrame(P), edge = next ? c.start + c.dur : c.start; let best: Clip | undefined;
  for (const o of P.clips) {
    if (o === c || isA(o) || o.track !== c.track || nestOf(o) !== nestOf(c)) continue;
    const at = next ? o.start : o.start + o.dur; if (Math.abs(at - edge) > eps) continue;
    if (!best || (next ? o.start < best.start : o.start > best.start)) best = o;
  }
  return best;
}
/** quanto a imagem se estende antes e depois do clipe, e qual transição vale de cada lado. O som continua no corte */
export function transHold(P: Project, c: Clip): { pre: number; post: number; inK: string; outK: string } {
  let pre = 0, post = 0, inK = '', outK = '';
  if (!isA(c) && c.trans && TRANS[c.trans.k]) {
    const prev = beside(P, c, false); if (prev) { pre = Math.min(+c.trans.d || 0, c.dur, prev.dur) / 2; inK = c.trans.k }
  }
  const nxt = !isA(c) ? beside(P, c, true) : undefined;
  if (nxt?.trans && TRANS[nxt.trans.k]) { post = Math.min(+nxt.trans.d || 0, c.dur, nxt.dur) / 2; outK = nxt.trans.k }
  return { pre, post, inK, outK };
}
/**
 * Trecho em que a imagem do clipe é desenhada. A timeline não muda: a transição só segura o quadro nas bordas.
 * Um clipe encostado na borda do aninhado acompanha a transição do aninhado, e não passa da janela dele.
 */
export function liveSpan(P: Project, c: Clip): [number, number] {
  const h = transHold(P, c); let a = c.start - h.pre, b = c.start + c.dur + h.post;
  for (let u = c.up; u; u = u.up) {
    const [ua, ub] = liveSpan(P, u), onIn = c.start <= u.start + 1e-4 && c.start + c.dur > u.start + 1e-4, onOut = c.start < u.start + u.dur - 1e-4 && c.start + c.dur >= u.start + u.dur - 1e-4;
    if (onIn) a = Math.min(a, ua); if (onOut) b = Math.max(b, ub); a = Math.max(a, ua); b = Math.min(b, ub);
  }
  return [a, b];
}
/** tempo local seguro para mostrar: antes do trecho real segura o primeiro quadro, depois segura o último */
export function holdLt(c: Clip, t: number) {
  const [a, b] = span(c), lo = Math.max(0, a - c.start), hi = Math.max(lo, Math.min(c.dur, b - c.start) - 1e-4);
  return clamp(t - c.start, lo, hi);
}
const smooth = (p: number) => { const x = clamp(p, 0, 1); return x * x * (3 - 2 * x) };
/**
 * Deslocamento da transição. p vai de 0 a 1, linear: a curva fica aqui. Entrando, 0 é fora e 1 é o lugar.
 * Saindo, 0 é o lugar e 1 é fora. A escala gira em volta do centro do clipe, não da origem da composição.
 */
export function transOff(k: string, p: number, incoming: boolean, W: number, H: number) {
  const u = smooth(p), q = incoming ? 1 - u : u; let dx = 0, dy = 0, s = 1, op = 1;
  if (k === 'left') dx = (incoming ? W : -W) * q;
  else if (k === 'right') dx = (incoming ? -W : W) * q;
  else if (k === 'up') dy = (incoming ? H : -H) * q;
  else if (k === 'down') dy = (incoming ? -H : H) * q;
  else if (k === 'zin') { if (incoming) { s = .12 + .88 * u; op = Math.min(1, u * 1.4) } else op = 1 - u }
  else if (k === 'zout') { if (incoming) { s = 1.75 - .75 * u; op = Math.min(1, u * 1.4) } else op = 1 - u }
  return { dx, dy, s, op };
}

/** janela da fonte que sobra depois do recorte: u0, v0, u1, v1. O que resta tem pelo menos 5% */
export function cropRect(p: Record<string, any>): [number, number, number, number] {
  let L = clamp(+p.crL || 0, 0, .9), T = clamp(+p.crT || 0, 0, .9), R = clamp(+p.crR || 0, 0, .9), B = clamp(+p.crB || 0, 0, .9);
  if (L + R > .95) { const s = .95 / (L + R); L *= s; R *= s } if (T + B > .95) { const s = .95 / (T + B); T *= s; B *= s }
  return [L, T, 1 - R, 1 - B];
}
/**
 * Onde o elemento da mídia inteira fica dentro da caixa do clipe, em pixels. Sem recorte, cover, contain e fill
 * batem com object-fit. A caixa esconde o que passa da borda.
 */
export function cropPlace(fit: string, boxW: number, boxH: number, srcW: number, srcH: number, crop: [number, number, number, number]) {
  const [u0, v0, u1, v1] = crop, cw = Math.max(1e-4, u1 - u0), ch = Math.max(1e-4, v1 - v0);
  const bw = Math.max(1, boxW), bh = Math.max(1, boxH), sw = Math.max(1, srcW), sh = Math.max(1, srcH);
  let fw: number, fh: number;
  if (fit === 'fill') { fw = bw / cw; fh = bh / ch }
  else { const sx = bw / (sw * cw), sy = bh / (sh * ch), s = fit === 'contain' ? Math.min(sx, sy) : Math.max(sx, sy); fw = sw * s; fh = sh * s }
  const winW = fw * cw, winH = fh * ch;
  return { w: fw, h: fh, x: (bw - winW) / 2 - u0 * fw, y: (bh - winH) / 2 - v0 * fh };
}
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
