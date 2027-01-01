// Modelo de dados do projeto: clipes, keyframes, presets e a matemática de tempo.
// Tudo aqui é puro (sem DOM) para rodar no editor e no renderizador.

import { normCheck } from './checker';
import { Sub, pathD, parsePath, mapPath, normPath, roundRect } from './path';
import { normExpr, normProc, type ProcItem } from './proc';
import { normBeats, normIo, normMarks } from './marks';
import { normCams } from './cams';
import { Master, normMaster } from './master';
import { expand, normCell, normSplit, type Cell, type Split } from './split';
import { Cover, coverClip, COVER_ID, normCover, oldCover } from './cover';
import { EDGES, TONES } from './tones';
import { Lock, LOCK_DEF, normLock, normStab, STAB_DEF, type Stab } from './stab';

/** alças de uma Bézier cúbica, no estilo CSS: x entre 0 e 1, y pode passar de 0 e 1 */
export type Bez = [number, number, number, number];
export type Key = { t: number; v: any; e?: string; /** só quando e é bezier */ bz?: Bez };
export type Anim = { k: string; d: number };
export interface Clip {
  id: string; type: string; name: string; track: number; start: number; dur: number;
  p: Record<string, any>; kf: Record<string, Key[]>; inA: Anim; outA: Anim;
  srcIn: number; media: string | null; parent?: string | null;
  /** velocidade de vídeo e áudio (1 = normal; ausente é 1): segundos de mídia por segundo de timeline */ speed?: number;
  /** rampa de velocidade (curva de multiplicadores ao longo do clipe). Quando presente (>= 2 pontos), substitui `speed` */ ramp?: Key[];
  /** transição com o clipe anterior da mesma pista, centrada no corte. O som não cruza */ trans?: { k: string; d: number } | null;
  /** aninhado: qual sequência de P.nests ele mostra */ nest?: string;
  /** legenda do Whisper: cada palavra e quando ela é dita, em segundos desde o início do clipe. Só serve para dividir a legenda na palavra certa */ words?: [string, number, number][];
  /** animação procedural empilhável (proc.ts) */ proc?: ProcItem[];
  /** expressões matemáticas por propriedade (proc.ts) */ expr?: Record<string, string>;
  /** assunto preso no lugar da tela, o Lock on (stab.ts) */ lockOn?: Lock;
  /** par Fit & blur: fbBg aponta para o fundo desfocado; fbFg aponta para a imagem principal */ fbBg?: string; fbFg?: string;
  /** pedaço de uma multicâmera: qual (P.cams) e a câmera que aparece (cams.ts) */ cam?: { id: string; k: number; /** entrou sozinho, porque a câmera escolhida não gravou aqui: segue a próxima escolha */ f?: boolean };
  /** dentro de um Split view: a célula em que ele aparece (split.ts). Os keyframes contam do começo do Split view, e `start` é o atraso */ cell?: Cell;
  /** só em flat(), nunca no projeto salvo: o aninhado que contém o clipe, o quadro e a pista dele */ up?: Clip; fr?: [number, number]; tm?: TrackMeta;
}
/** conteúdo de um aninhado: uma timeline própria. Pode aparecer em mais de um clipe */
export interface Seq { /** é um Split view: como o quadro é dividido (split.ts) */ split?: Split; W: number; H: number; tracks: number; atracks: number; vt: TrackMeta[]; at: TrackMeta[]; clips: Clip[]; marks?: Marker[]; io?: { a?: number; b?: number } }
/** multicâmera: `off` é o instante da mídia de cada câmera no tempo zero do grupo, e `p` a aparência dela ao montar (cams.ts) */
export interface Cam { name: string; angles: { media: string; name: string; off: number; p: Record<string, any> }[] }
/** marcador da timeline (marks.ts). A cor é uma chave de MARK_COLORS */
export interface Marker { id: string; t: number; name: string; color: string }
/** batidas de um arquivo de som (beats.ts), em segundos do arquivo: cortar, mover ou mudar a velocidade do clipe não as tira do lugar */
export interface Beats { bpm: number; t: number[] }
export interface Media {
  kind: 'image' | 'video' | 'audio'; name: string; path?: string | null; url?: string | null; dur?: number; w?: number; h?: number;
  /** pasta da janela de mídias deste projeto */ bin?: string;
  /** quando entrou no projeto, em ms. Ausente nos projetos antigos: a ordem da lista vale */
  added?: number;
  beats?: Beats;
  /** movimento da câmera quadro a quadro, para estabilizar (stab.ts) */ stab?: Stab;
  /** veio junto de um preset: o projeto usa, mas a janela de mídias não mostra. Importar o mesmo arquivo tira a marca */ lib?: boolean;
}
/** pasta da janela de mídias. parent nulo é a raiz */
export interface Bin { id: string; name: string; parent: string | null }
export interface FontRef { family: string; path?: string; url?: string }
export interface DataSet { cols: string[]; rows: string[][]; row: number; name?: string }
/** estado de uma pista: nome, visuais ocultos, som mudo, travada, e como a pista de vídeo aparece na timeline */
export interface TrackMeta { name?: string; off?: boolean; mute?: boolean; /** solo: só se ouvem as pistas desta timeline com solo. A imagem não muda */ solo?: boolean; lock?: boolean; view?: 'film' | 'wave'; /** pista de legenda: fica sempre acima das outras pistas de imagem (capsUp) */ cap?: boolean; /** pista vazia criada de propósito: não some até receber o primeiro clipe */ keep?: boolean }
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
  /** marcadores e trecho marcado (in e out, em segundos) desta timeline. Ausentes enquanto não houver nenhum */ marks?: Marker[]; io?: { a?: number; b?: number };
  /** limitador e volume da mixagem inteira (master.ts) */ master?: Master;
  /** multicâmeras, comuns a todas as timelines do projeto */ cams?: Record<string, Cam>;
  /** kit de marca aplicado: as legendas novas nascem no estilo dele */ brand?: string;
  /** capa do vídeo (cover.ts), só na raiz do projeto. O conteúdo fica em nests.cover */ cover?: Cover;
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
  'blur', 'bright', 'contrast', 'sat', 'hue', 'gray', 'sepia', 'invert', 'vol', 'rx', 'ry', 'z', 'persp', 'gExp', 'gCon', 'gHi', 'gSh', 'gTemp', 'gTint', 'gSat', 'lutMix', 'chkMix', 'ckSim', 'ckSm', 'ckSp',
  'wLr', 'wLg', 'wLb', 'wLy', 'wMr', 'wMg', 'wMb', 'wMy', 'wHr', 'wHg', 'wHb', 'wHy',
  'cpTLx', 'cpTLy', 'cpTRx', 'cpTRy', 'cpBLx', 'cpBLy', 'cpBRx', 'cpBRy',
  'fTemp', 'rgb', 'glow', 'vig', 'grain', 'sharp', 'post', 'scan', 'scanS', 'bars', 'ht', 'htS', 'htCol', 'flk', 'flkS', 'hal', 'halS', 'halT', 'halH', 'fg', 'fgS', 'fgC', 'fgW',
  'disp', 'dispS', 'dispSp', 'rip', 'ripS', 'ripSp', 'bulge', 'swirl', 'gDisp', 'gDispS', 'mos', 'blX', 'blY', 'gm', 'edge', 'leak', 'leakS',
  'tPathOff', 'tPathBend', 'repX', 'repY', 'repRot', 'repSc', 'repOp',
  'mX', 'mY', 'mW', 'mH', 'mRot', 'mRad', 'mFe', 'pnX', 'pnY', 'pnZ', 'skI', 'skS', 'skX', 'skY', 'skR'];
/** máscara: posição e tamanho em % do clipe, cantos e borda suave em pixels */
export const MASKK = ['mX', 'mY', 'mW', 'mH', 'mRot', 'mRad', 'mFe'];
export const MASKS: Record<string, string> = { '': 'None', rect: 'Rectangle', ellipse: 'Circle', path: 'Custom' };
export const MASK_DEF = { mask: '', mX: 0, mY: 0, mW: 80, mH: 80, mRot: 0, mRad: 0, mFe: 0, mInv: false, mPath: null };
export const COLOR = new Set(['fill', 'fill2', 'fill3']);
export const XF = new Set(['x', 'y', 'rot', 'scale', 'rx', 'ry', 'z']);
export const FILTERS = ['blur', 'bright', 'contrast', 'sat', 'hue', 'gray', 'sepia', 'invert'];
export const FILTER_DEF: Record<string, number> = { blur: 0, bright: 1, contrast: 1, sat: 1, hue: 0, gray: 0, sepia: 0, invert: 0 };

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
  none: 'None', fade: 'Fade', pop: 'Pop', quickPop: 'Quick pop', zoom: 'Zoom', blurIn: 'Blur', slideL: 'Slide from left',
  slideR: 'Slide from right', slideU: 'Slide up', slideD: 'Slide down', bounce: 'Drop and bounce', spin: 'Spin',
  flipY: '3D flip (side)', flipX: '3D flip (top)', depth: 'Come from the back (3D)',
  wipe: 'Wipe', type: 'Typewriter',
  charPop: 'Pop letters', charRise: 'Rise letters', charDrop: 'Drop letters', charBlur: 'Blur letters', charWave: 'Wave letters', charSwing: 'Swing letters',
  wordPop: 'Pop words', wordRise: 'Rise words', wordBlur: 'Blur words',
  tracking: 'Expand tracking', glitchTxt: 'Glitch text',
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
/** rodas de cor Lift / Gamma / Gain (sombras, meios-tons, realces): RGB zero-soma e luminância, -1 a 1 */
export const WHEELS_DEF = { wLr: 0, wLg: 0, wLb: 0, wLy: 0, wMr: 0, wMg: 0, wMb: 0, wMy: 0, wHr: 0, wHg: 0, wHb: 0, wHy: 0 };
export const WHEEL_KEYS = Object.keys(WHEELS_DEF) as (keyof typeof WHEELS_DEF)[];
/** cartela de cor (checker.ts): a correção achada, ou null, e quanto dela vale. Vem antes da cor criativa */
export const CHECK_DEF = { chk: null, chkMix: 1 };
/** chroma key (grade.ts): fundo verde/azul/qualquer cor, na placa de vídeo */
export const CHROMA_DEF = { ckOn: false, ckCol: '#00b140', ckSim: .35, ckSm: .15, ckSp: .5 };
/** animação de texto: loop contínuo e ritmo por palavra (textanim.ts) */
export const TEXT_ANIM_DEF = { txLoop: '', txLoopS: 1, txLoopA: 1, wdAnim: '', wdCol: '#ffd23f', wdBg: '#875bff', wdS: 1 };
/** fundo do texto (textbg.ts): '' nenhum, 'line' uma caixa por linha, 'box' uma no parágrafo. Cantos de 0 a 1 (1 = pílula); espaços em em. Não é keyframe */
export const TBG_DEF = { tbg: '', tbgC: '#000000', tbgA: 1, tbgR: .3, tbgX: .35, tbgY: .1 };
/** texto em caminho: arco, círculo, onda ou curva personalizada */
export const TPATH_MODES: Record<string, string> = { '': 'None', arc: 'Arc', circle: 'Circle', wave: 'Wave', custom: 'Custom path' };
export const TPATH_DEF = { tPath: '', tPathOff: 0, tPathBend: 50, tPathFlip: false, tPathData: null as Sub[] | null, tPathW: 720, tPathH: 320 };
/** repetidor de formas: gera cópias com transformações cumulativas (atrás ou na frente da forma original) */
export const REP_DEF = { repN: 1, repX: 0, repY: 0, repRot: 0, repSc: 1, repOp: 1, repOrder: 'behind' };
/** corner pin: deslocamento dos 4 cantos em % da largura/altura do clipe (pin.ts) */
export const PIN_DEF = { cpTLx: 0, cpTLy: 0, cpTRx: 0, cpTRy: 0, cpBLx: 0, cpBLy: 0, cpBRx: 0, cpBRy: 0 };
export const PIN_KEYS = Object.keys(PIN_DEF) as (keyof typeof PIN_DEF)[];
/** track matte: usa outra pista de vídeo como máscara de transparência (alpha ou luminância, normal ou invertida) */
export const TM_MODES: Record<string, string> = { '': 'None', alpha: 'Alpha matte', alphaInv: 'Alpha inverted', luma: 'Luma matte', lumaInv: 'Luma inverted' };
export const TM_DEF = { tmTrack: -1, tmMode: '' };
/** camada de efeitos: age sobre tudo o que está nas pistas de baixo, dentro da área dela */
export const LAYER_DEF = {
  fTemp: 0, rgb: 0, glow: 0, vig: 0, grain: 0, sharp: 0, post: 0, scan: 0, /** linhas do Scan: a distância entre elas, em pixels do projeto */ scanS: 5, bars: 0, ht: 0, htS: 12, htCol: 0, flk: 0, flkS: 12, /** halação: força, raio, a partir de que luz e cor */ hal: 0, halS: 24, halT: .7, halH: .35,
  /** grão de filme (film.ts): força, formato (35, 16 ou 8), tamanho, cor e balanço do quadro em pixels */ fg: 0, fgK: '35', fgS: 1, fgC: .3, fgW: 0,
  disp: 0, dispS: 96, dispSp: 1, rip: 0, ripS: 64, ripSp: 2, bulge: 0, swirl: 0, gDisp: 0, gDispS: 12, /** mosaico: lado de cada quadradinho, em pixels do projeto (0 = desligado) */ mos: 0,
  /** desfoque só na horizontal e só na vertical, em pixels; mapa de tons e a paleta (tones.ts); contornos; vazamento de luz e a velocidade dele */ blX: 0, blY: 0, gm: 0, gmK: 'sunset', edge: 0, edK: 'neon', leak: 0, leakS: 1, area: 'rect',
};
/** parâmetros derivados do halftone (retícula 45° cujo raio dos pontos acompanha a luminância) */
export function halftoneParams(ht: number, htS: number, htCol: number, u = 1) {
  // a conta é feita no tamanho de origem e ampliada: arredondar o ladrilho depois mudaria a grade de pontos
  const mix = clamp(+ht || 0, 0, 1), size = clamp((+htS || 12) / u, 4, 64), col = clamp(+htCol || 0, 0, 1);
  const tile = Math.max(4, Math.round(size * Math.SQRT2)) * u;
  const blur = +(size * .22 * u).toFixed(2);
  const slope = Math.min(48, Math.max(12, +(size * 1.8).toFixed(2)));
  const intercept = +(0.5 - 0.5 * slope).toFixed(3);
  return { mix, size: size * u, col, tile, blur, slope, intercept };
}
export const BASE: Record<string, any> = {
  x: 960, y: 540, w: 400, h: 400, rot: 0, scale: 1, op: 1, /** quanto o quadro cresceu desde que o clipe foi feito (resize.ts): multiplica os tamanhos fixos do código, como as linhas do Scan e o borrão das transições */ u: 1,
  ftype: 'solid', fill: '#ff4d2e', fill2: '#ffd23f', fill3: '#ff7ab8', use3: false, ang: 90, stroke: '#ffffff', sw: 0, rad: 0,
  text: 'Your text', font: 'Inter', size: 96, weight: 800, ls: 0, lh: 1.2, align: 'center',
  /** contador opcional: enquanto num está ligado, o número substitui o texto. nBz só existe com easing bezier */
  num: false, n0: 0, n1: 100, nAt: 0, nDur: 2, nWay: 'up', nDec: 0, nDot: '.', nThou: '', nPre: '', nSuf: '', nPad: 0, nEase: 'smooth',
  /** cronômetro (clock.ts), no lugar do número: de onde parte, em segundos, para trás, milésimos, formato e parar no zero */ nMode: 'number', nBase: 0, nBack: false, nMs: false, nFmt: 'auto', nStop: true,
  ...TEXT_ANIM_DEF, ...TBG_DEF, ...TPATH_DEF, ...REP_DEF,
  blur: 0, bright: 1, contrast: 1, sat: 1, hue: 0, gray: 0, sepia: 0, invert: 0, blend: 'normal',
  shX: 0, shY: 12, shB: 30, shC: '#000000', shA: 0, shN: 1, css: '', fit: 'cover',
  /** recorte da mídia: fração cortada de cada lado (0 a 0,9). Não é keyframe */ crL: 0, crT: 0, crR: 0, crB: 0, /** imagem espelhada na horizontal e na vertical, em foto e vídeo. Não é keyframe */ flipX: false, flipY: false,
  /** enquadramento dentro da caixa, usado nas células do Split view: o ponto da imagem que fica no centro (0 a 1) e o zoom */ pnX: .5, pnY: .5, pnZ: 1,
  /** recorte de pessoa, em vídeo ou foto: ligado, e a qualidade da máscara já gerada. Não é keyframe */ cut: false, cutQ: '', ...STAB_DEF, ...LOCK_DEF,
  vol: 1, fi: 0, fo: 0, mute: false, /** modo de canais: '' (estéreo), 'mono' (L+R), 'left' (E em mono), 'right' (D em mono) */ chMode: '', /** quadro congelado: segura o instante freezeT da mídia (sem som, duração livre) */ freeze: false, freezeT: 0, /** o tom muda junto com a velocidade */ vari: false, /** fluxo óptico (Apple Vision, 2× quadros) para câmera lenta fluida */ optFlow: false,
  /** voz separada pelo Mac: '' deixa o som como está, 'isolate' fica só a voz, 'remove' tira a voz. Não é keyframe */ voice: '', ...FX_DEF, ...GRADE_DEF, ...WHEELS_DEF, ...CHROMA_DEF, ...CHECK_DEF, ...LAYER_DEF, ...PIN_DEF, ...TM_DEF, ital: false, /** texto em maiúsculas só na tela: o texto guardado não muda */ upper: false, ...MASK_DEF,
  /** motion blur: ligado, e o obturador (1 = 180°) */ mb: false, mbA: 1,
  /** quadros por segundo da animação (0 = os do projeto). Num aninhado, vale para tudo o que se move dentro. Não é keyframe */ afps: 0,
  /** tremor: no clipe, soma na posição e na rotação; na camada de efeito, vai para os elementos das pistas de baixo. skI, skS, skX, skY e skR aceitam keyframe */
  skOn: false, skI: 0, skS: 8, skX: 1, skY: 1, skR: 0, skSeed: 1, skSm: 0, skMb: false, /** motion blur do tremor (1 = 180°; 2 liga o rastro de um quadro ao do outro) */ skMbA: 2,
  // 3D: inclinação, giro, profundidade, perspectiva, ponto de fuga (objeto ou tela), espessura e chanfro
  rx: 0, ry: 0, z: 0, persp: 1400, pvo: 'self', th: 0, thBev: 0, thC: '#7a2413',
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

/** nome de arquivo de projeto: sem o que o sistema recusa, sem .json/.avntk no fim, até 120 letras. Vazio se não sobrou nada */
export const cleanName = (s: string) => String(s || '').replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, ' ').trim().replace(/((\.anim)?\.json|\.avntk)$/i, '').trim().slice(0, 120);
/** limites da velocidade constante. Fora deles o navegador não garante o som da prévia */
export const SPEED = [.25, 4] as const;
/** limites da rampa de velocidade (lento extremo até aceleração forte) */
export const RAMP_SPEED = [.1, 10] as const;
/** presets de rampa de velocidade: [rótulo, pontos [tempo normalizado 0–1, velocidade, curva?]] */
export const RAMP_PRESETS: Record<string, [string, [number, number, string?][]]> = {
  montage: ['Montage', [[0, 3, 'smooth'], [.22, .4, 'smooth'], [.78, .4, 'smooth'], [1, 3]]],
  hero: ['Hero Time', [[0, 1, 'smooth'], [.2, 4, 'smooth'], [.42, .35, 'smooth'], [.72, .35, 'smooth'], [.88, 3.5, 'smooth'], [1, 1]]],
  bullet: ['Bullet', [[0, 3.5, 'out'], [.3, .3, 'smooth'], [.65, .3, 'in'], [1, 1]]],
  flashIn: ['Flash In', [[0, 5, 'out'], [.35, 1, 'linear'], [1, 1]]],
  flashOut: ['Flash Out', [[0, 1, 'linear'], [.65, 1, 'in'], [1, 5]]],
  speedUp: ['Speed Up', [[0, .5, 'smooth'], [1, 3]]],
  slowDown: ['Slow Down', [[0, 3, 'smooth'], [1, .5]]],
  pulse: ['Pulse', [[0, 1, 'smooth'], [.25, 3.5, 'smooth'], [.5, .45, 'smooth'], [.75, 3.5, 'smooth'], [1, 1]]],
};
/** qualidades da máscara de pessoa. Cada uma tem o seu arquivo */ export const CUT_Q = ['fast', 'balanced', 'accurate'] as const;
export type CutQ = typeof CUT_Q[number];
export const rate = (c: Clip) => c.speed || 1;
export const hasRamp = (c: Clip) => Array.isArray(c.ramp) && c.ramp.length >= 2;
const clampRampV = (v: number) => clamp(isFinite(v) ? v : 1, RAMP_SPEED[0], RAMP_SPEED[1]);
const GL8_X = [.019855071751231884, .10166676129318663, .2372337950418355, .4082826787521751, .5917173212478249, .7627662049581645, .8983332387068134, .9801449282487681];
const GL8_W = [.05061426814518813, .11119051722668723, .15685332293894364, .181341891689181, .181341891689181, .15685332293894364, .11119051722668723, .05061426814518813];
/** velocidade instantânea da rampa no tempo local lt */
export function rampSpeedAt(K: Key[], lt: number): number {
  if (!K.length) return 1;
  if (lt <= K[0].t) return clampRampV(+K[0].v);
  const L = K[K.length - 1]; if (lt >= L.t) return clampRampV(+L.v);
  let i = 0; while (i + 1 < K.length - 1 && K[i + 1].t < lt) i++;
  const a = K[i], b = K[i + 1], sp = b.t - a.t;
  if (sp <= 1e-9) return clampRampV(+b.v);
  const u = (lt - a.t) / sp;
  return clampRampV(+a.v + (+b.v - +a.v) * easeFn(a)(u));
}
/** integral exata da rampa de 0 até lt: quantos segundos de mídia original passam nesse trecho */
export function rampIntegral(K: Key[], lt: number): number {
  if (!K.length) return lt;
  const vFirst = clampRampV(+K[0].v);
  if (lt <= 0) return lt * vFirst;
  let acc = 0;
  if (K[0].t > 0) acc += Math.min(lt, K[0].t) * vFirst;
  if (lt <= K[0].t) return acc;
  for (let i = 0; i < K.length - 1; i++) {
    const a = K[i], b = K[i + 1];
    if (lt <= a.t) break;
    const x0 = Math.max(0, a.t), x1 = Math.min(lt, b.t), dx = x1 - x0;
    if (dx <= 0) continue;
    const sp = b.t - a.t, va = clampRampV(+a.v), vb = clampRampV(+b.v);
    if (sp <= 1e-9 || a.e === 'hold') { acc += va * dx; continue }
    if (a.e === 'linear') {
      const u0 = (x0 - a.t) / sp, u1 = (x1 - a.t) / sp;
      acc += (clampRampV(va + (vb - va) * u0) + clampRampV(va + (vb - va) * u1)) * .5 * dx;
      continue;
    }
    const ez = easeFn(a); let s = 0;
    for (let j = 0; j < 8; j++) s += GL8_W[j] * clampRampV(va + (vb - va) * ez((x0 + dx * GL8_X[j] - a.t) / sp));
    acc += s * dx;
  }
  const L = K[K.length - 1];
  if (lt > L.t) acc += (lt - Math.max(0, L.t)) * clampRampV(+L.v);
  return acc;
}
/** velocidade instantânea do clipe no tempo local lt */
export const speedAt = (c: Clip, lt: number) => hasRamp(c) ? rampSpeedAt(c.ramp!, lt) : rate(c);
/** instante da mídia que aparece lt segundos depois do começo do clipe */
export const srcAt = (c: Clip, lt: number) => c.p.freeze ? Math.max(0, +c.p.freezeT || 0) : (c.srcIn || 0) + (hasRamp(c) ? rampIntegral(c.ramp!, lt) : lt * rate(c));
/** quantos segundos da mídia original o clipe inteiro consome */
export const srcSpan = (c: Clip) => hasRamp(c) ? rampIntegral(c.ramp!, c.dur) : c.dur * rate(c);
/** velocidade média da rampa ao longo da duração dur */
export const rampAvg = (K: Key[], dur: number) => dur > 1e-6 ? rampIntegral(K, dur) / dur : clampRampV(+(K[0]?.v ?? 1));
/** menor e maior velocidade da rampa */
export function rampRange(K: Key[]): [number, number] {
  let lo = Infinity, hi = -Infinity;
  for (const k of K) { const v = clampRampV(+k.v); if (v < lo) lo = v; if (v > hi) hi = v }
  return isFinite(lo) ? [lo, hi] : [1, 1];
}
/** inverso de rampIntegral: dado o avanço em segundos da mídia original a partir de srcIn, devolve o tempo local lt no clipe */
export function ltAtSrc(c: Clip, srcDelta: number): number {
  if (!hasRamp(c)) return srcDelta / rate(c);
  const K = c.ramp!;
  if (srcDelta <= 0) return srcDelta / clampRampV(+K[0].v);
  let hi = Math.max(c.dur, srcDelta / RAMP_SPEED[0]);
  while (rampIntegral(K, hi) < srcDelta) hi *= 2;
  let lo = 0;
  for (let i = 0; i < 36; i++) { const m = (lo + hi) * .5; if (rampIntegral(K, m) < srcDelta) lo = m; else hi = m }
  return (lo + hi) * .5;
}
/** divide uma Bézier cúbica [x1,y1,x2,y2] na fração horizontal u ∈ (0,1) usando de Casteljau */
function splitBezAtX(bz: Bez, u: number): [Bez | null, Bez | null] {
  const [x1, y1, x2, y2] = bz;
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const sx = (t: number) => ((ax * t + bx) * t + cx) * t;
  let lo = 0, hi = 1;
  for (let i = 0; i < 28; i++) { const m = (lo + hi) * .5; if (sx(m) < u) lo = m; else hi = m }
  const s = (lo + hi) * .5, m = 1 - s;
  const q0x = s * x1, q0y = s * y1;
  const q1x = m * x1 + s * x2, q1y = m * y1 + s * y2;
  const q2x = m * x2 + s, q2y = m * y2 + s;
  const r0x = m * q0x + s * q1x, r0y = m * q0y + s * q1y;
  const r1x = m * q1x + s * q2x, r1y = m * q1y + s * q2y;
  const px = m * r0x + s * r1x, py = m * r0y + s * r1y;
  const L = px > 1e-4 && Math.abs(py) > 1e-4 ? normBez([q0x / px, q0y / py, r0x / px, r0y / py]) : null;
  const dx = 1 - px, dy = 1 - py;
  const R = dx > 1e-4 && Math.abs(dy) > 1e-4 ? normBez([(r1x - px) / dx, (r1y - py) / dy, (q2x - px) / dx, (q2y - py) / dy]) : null;
  return [L, R];
}
/** fatia a rampa ao intervalo [a, b], deslocando os tempos para começar em 0 e preservando a curva exata nos cortes */
export function sliceRamp(K: Key[], a: number, b: number): Key[] {
  const dur = Math.max(1e-4, b - a), r6 = (v: number) => +v.toFixed(6), r3 = (v: number) => +v.toFixed(3);
  const segAt = (t: number) => {
    for (let i = 0; i < K.length - 1; i++) if (t > K[i].t + 1e-6 && t < K[i + 1].t - 1e-6) return i;
    return -1;
  };
  const bezOf = (k: Key): Bez | null => k.e === 'bezier' && k.bz ? k.bz : k.e && BEZ_PRESET[k.e] ? BEZ_PRESET[k.e] : (!k.e ? BEZ_PRESET.smooth : null);
  const out: Key[] = [];
  const ia = segAt(a), ib = segAt(b);
  const va = r3(rampSpeedAt(K, a)), vb = r3(rampSpeedAt(K, b));
  if (ia >= 0 && ia === ib) {
    const k0 = K[ia], k1 = K[ia + 1], sp = k1.t - k0.t, bz = bezOf(k0);
    let e = k0.e || 'smooth', sub: Bez | null = null;
    if (bz && e !== 'linear' && e !== 'hold') {
      const [, right] = splitBezAtX(bz, (a - k0.t) / sp);
      if (right) { const [mid] = splitBezAtX(right, (b - a) / (k1.t - a)); sub = mid }
    }
    const startK: Key = sub ? { t: 0, v: va, e: 'bezier', bz: sub } : { t: 0, v: va, e: e === 'bezier' ? 'smooth' : e };
    return [startK, { t: r6(dur), v: vb, e: 'smooth' }];
  }
  // ponto inicial em t = 0
  if (ia >= 0) {
    const k0 = K[ia], k1 = K[ia + 1], sp = k1.t - k0.t, bz = bezOf(k0), e = k0.e || 'smooth';
    const sub = bz && e !== 'linear' && e !== 'hold' ? splitBezAtX(bz, (a - k0.t) / sp)[1] : null;
    out.push(sub ? { t: 0, v: va, e: 'bezier', bz: sub } : { t: 0, v: va, e: e === 'bezier' ? 'smooth' : e });
  } else {
    const exact = K.find(k => Math.abs(k.t - a) <= 1e-6);
    out.push(exact ? { ...exact, t: 0, v: r3(clampRampV(+exact.v)) } : { t: 0, v: va, e: 'linear' });
  }
  // pontos internos
  for (const k of K) if (k.t > a + 1e-6 && k.t < b - 1e-6) out.push({ ...k, t: r6(k.t - a), v: r3(clampRampV(+k.v)) });
  // ajusta a curva do último ponto antes de b quando b cai no meio de um segmento
  if (ib >= 0 && out.length) {
    const prev = out[out.length - 1], k0 = K[ib], k1 = K[ib + 1], sp = k1.t - k0.t, bz = bezOf(k0), e = k0.e || 'smooth';
    const sub = bz && e !== 'linear' && e !== 'hold' ? splitBezAtX(bz, (b - k0.t) / sp)[0] : null;
    if (sub) { prev.e = 'bezier'; prev.bz = sub } else if (prev.e === 'bezier') { prev.e = 'smooth'; delete prev.bz }
  }
  out.push({ t: r6(dur), v: vb, e: 'smooth' });
  return out;
}
/** estica ou encolhe proporcionalmente os tempos da rampa quando a duração muda */
export function scaleRamp(K: Key[], oldDur: number, newDur: number): Key[] {
  const s = oldDur > 1e-6 ? newDur / oldDur : 1;
  return K.map((k, i) => ({ ...k, t: i === 0 ? 0 : i === K.length - 1 ? +newDur.toFixed(6) : +(k.t * s).toFixed(6) }));
}
/** cria uma rampa a partir de um preset normalizado para a duração dur */
export function makeRampPreset(key: string, dur: number): Key[] {
  const p = RAMP_PRESETS[key]; if (!p) return [{ t: 0, v: 1, e: 'smooth' }, { t: +dur.toFixed(6), v: 1, e: 'smooth' }];
  return p[1].map(([u, v, e]) => ({ t: +(u * dur).toFixed(6), v, e: e || 'smooth' }));
}
/** normaliza a rampa ao carregar um projeto */
export function normRamp(raw: any): Key[] | undefined {
  if (!Array.isArray(raw) || raw.length < 2) return undefined;
  const out: Key[] = [];
  for (const k of raw) {
    if (!k || typeof k.t !== 'number' || !isFinite(k.t)) continue;
    const q: Key = { t: Math.max(0, +k.t.toFixed(6)), v: +clampRampV(+k.v).toFixed(3) };
    const e = typeof k.e === 'string' ? k.e : 'smooth';
    if (e === 'bezier') { const bz = normBez(k.bz); if (bz) { q.e = 'bezier'; q.bz = bz } else q.e = 'smooth' }
    else if (e && EF[e]) q.e = e; else q.e = 'smooth';
    out.push(q);
  }
  out.sort((a, b) => a.t - b.t);
  return out.length >= 2 ? out : undefined;
}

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
  p.u = clamp(numOr(p.u, 1), .002, 512); const U = Math.max(1, p.u), D = Math.min(1, p.u); // os limites em pixels acompanham o quadro
  p.num = !!p.num;
  p.n0 = clamp(numOr(p.n0, 0), -1e12, 1e12); p.n1 = clamp(numOr(p.n1, 100), -1e12, 1e12);
  p.nAt = clamp(Math.max(0, numOr(p.nAt, 0)), 0, 36000); p.nDur = clamp(Math.max(0, numOr(p.nDur, 2)), 0, 36000);
  p.nDec = clamp(Math.round(numOr(p.nDec, 0)), 0, 6); p.nPad = clamp(Math.round(numOr(p.nPad, 0)), 0, 8);
  p.nDot = p.nDot === ',' ? ',' : '.';
  const thou = p.nThou === ',' || p.nThou === '.' || p.nThou === ' ' ? p.nThou : '';
  p.nThou = thou === p.nDot ? '' : thou;
  p.nWay = p.n1 < p.n0 ? 'down' : p.n1 > p.n0 ? 'up' : p.nWay === 'down' ? 'down' : 'up';
  p.nPre = String(p.nPre ?? '').slice(0, 32); p.nSuf = String(p.nSuf ?? '').slice(0, 32);
  p.nMode = p.nMode === 'timer' ? 'timer' : 'number'; p.nBase = clamp(numOr(p.nBase, 0), -359999, 359999); p.nBack = !!p.nBack; p.nMs = !!p.nMs; p.nStop = p.nStop !== false; p.nFmt = ['ms', 'hms', 's'].includes(p.nFmt) ? p.nFmt : 'auto';
  const ease = typeof p.nEase === 'string' ? p.nEase : 'smooth';
  if (ease === 'bezier') { p.nEase = 'bezier'; p.nBz = normBez(p.nBz) || [0.42, 0, 0.58, 1] }
  else { p.nEase = ease && EF[ease] ? ease : 'smooth'; delete p.nBz }
  p.skOn = !!p.skOn;
  p.skI = clamp(Math.max(0, numOr(p.skI, 0)), 0, 4000 * U); p.skS = clamp(Math.max(0, numOr(p.skS, 8)), 0, 80);
  p.skX = clamp(numOr(p.skX, 1), 0, 2); p.skY = clamp(numOr(p.skY, 1), 0, 2); p.skR = clamp(Math.max(0, numOr(p.skR, 0)), 0, 180);
  const seed = Math.round(numOr(p.skSeed, 1)); p.skSeed = seed >= 1 && seed <= 1e9 ? seed : 1;
  p.skSm = clamp(numOr(p.skSm, 0), 0, 1); p.skMb = !!p.skMb; p.skMbA = clamp(numOr(p.skMbA, 2), 0, 4);
  p.afps = clamp(Math.round(numOr(p.afps, 0)), 0, 60);
  p.flk = clamp(numOr(p.flk, 0), 0, 1); p.flkS = clamp(Math.max(0, numOr(p.flkS, 12)), 0, 60);
  p.ckOn = !!p.ckOn;
  if (typeof p.ckCol !== 'string' || !/^#[0-9a-f]{6}$/i.test(p.ckCol)) p.ckCol = '#00b140';
  p.ckSim = clamp(numOr(p.ckSim, .35), 0, 1); p.ckSm = clamp(numOr(p.ckSm, .15), 0, 1); p.ckSp = clamp(numOr(p.ckSp, .5), 0, 1);
  p.chk = normCheck(p.chk); p.chkMix = clamp(numOr(p.chkMix, 1), 0, 1);
  p.optFlow = !!p.optFlow; p.flipX = !!p.flipX; p.flipY = !!p.flipY;
  p.freeze = !!p.freeze; p.freezeT = Math.max(0, numOr(p.freezeT, 0));
  p.chMode = p.chMode === 'mono' || p.chMode === 'left' || p.chMode === 'right' ? p.chMode : '';
  p.txLoop = typeof p.txLoop === 'string' ? p.txLoop : '';
  p.txLoopS = clamp(numOr(p.txLoopS, 1), .2, 5); p.txLoopA = clamp(numOr(p.txLoopA, 1), 0, 2);
  p.wdAnim = typeof p.wdAnim === 'string' ? p.wdAnim : '';
  if (typeof p.wdCol !== 'string' || !/^#[0-9a-f]{6}$/i.test(p.wdCol)) p.wdCol = '#ffd23f';
  if (typeof p.wdBg !== 'string' || !/^#[0-9a-f]{6}$/i.test(p.wdBg)) p.wdBg = '#875bff';
  p.wdS = clamp(numOr(p.wdS, 1), .2, 2);
  p.tbg = p.tbg === 'line' || p.tbg === 'box' ? p.tbg : ''; if (typeof p.tbgC !== 'string' || !/^#[0-9a-f]{6}$/i.test(p.tbgC)) p.tbgC = TBG_DEF.tbgC;
  p.tbgA = clamp(numOr(p.tbgA, TBG_DEF.tbgA), 0, 1); p.tbgR = clamp(numOr(p.tbgR, TBG_DEF.tbgR), 0, 1); p.tbgX = clamp(numOr(p.tbgX, TBG_DEF.tbgX), 0, 4); p.tbgY = clamp(numOr(p.tbgY, TBG_DEF.tbgY), -.5, 4);
  p.thBev = clamp(Math.max(0, numOr(p.thBev, 0)), 0, 30 * U);
  for (const k of WHEEL_KEYS) p[k] = clamp(numOr(p[k], 0), -1, 1);
  for (const k of PIN_KEYS) p[k] = clamp(numOr(p[k], 0), -200, 200);
  p.disp = clamp(numOr(p.disp, 0), 0, 200 * U); p.dispS = clamp(numOr(p.dispS, 96), 16 * D, 400 * U); p.dispSp = clamp(numOr(p.dispSp, 1), 0, 10);
  p.rip = clamp(numOr(p.rip, 0), 0, 120 * U); p.ripS = clamp(numOr(p.ripS, 64), 16 * D, 256 * U); p.ripSp = clamp(numOr(p.ripSp, 2), 0, 15);
  p.scanS = clamp(numOr(p.scanS, 5), 2 * D, 200 * U);
  p.bulge = clamp(numOr(p.bulge, 0), -1, 1); p.swirl = clamp(numOr(p.swirl, 0), -1, 1);
  p.gDisp = clamp(numOr(p.gDisp, 0), 0, 200 * U); p.gDispS = clamp(numOr(p.gDispS, 12), 1, 30); p.mos = clamp(numOr(p.mos, 0), 0, 400 * U);
  p.blX = clamp(numOr(p.blX, 0), 0, 400 * U); p.blY = clamp(numOr(p.blY, 0), 0, 400 * U); p.gm = clamp(numOr(p.gm, 0), 0, 1); if (!TONES[p.gmK]) p.gmK = 'sunset'; p.edge = clamp(numOr(p.edge, 0), 0, 1); if (!EDGES[p.edK]) p.edK = 'neon'; p.leak = clamp(numOr(p.leak, 0), 0, 1); p.leakS = clamp(numOr(p.leakS, 1), 0, 10);
  const tmTr = p.tmTrack !== undefined && p.tmTrack !== null && p.tmTrack !== '' ? Math.round(+p.tmTrack) : -1;
  p.tmTrack = Number.isInteger(tmTr) && tmTr >= 0 ? tmTr : -1;
  p.tmMode = p.tmMode in TM_MODES ? p.tmMode : '';
  p.tPath = p.tPath in TPATH_MODES ? p.tPath : '';
  p.tPathOff = clamp(numOr(p.tPathOff, 0), -200, 200);
  p.tPathBend = clamp(numOr(p.tPathBend, 50), -100, 100);
  p.tPathFlip = !!p.tPathFlip;
  p.tPathW = clamp(numOr(p.tPathW, 720), 40 * D, 8000 * U);
  p.tPathH = clamp(numOr(p.tPathH, 320), 40 * D, 8000 * U);
  if (!Array.isArray(p.tPathData)) p.tPathData = null;
  p.repN = clamp(Math.round(numOr(p.repN, 1)), 1, 40);
  p.repX = clamp(numOr(p.repX, 0), -4000 * U, 4000 * U);
  p.repY = clamp(numOr(p.repY, 0), -4000 * U, 4000 * U);
  p.repRot = clamp(numOr(p.repRot, 0), -360, 360);
  p.repSc = clamp(numOr(p.repSc, 1), 0.1, 3);
  p.repOp = clamp(numOr(p.repOp, 1), 0, 1);
  p.repOrder = p.repOrder === 'front' ? 'front' : 'behind';
}
const normClips = (L: any[]): Clip[] => (L || []).map((c: any) => {
  const tr = normTrans(c.trans), rm = normRamp(c.ramp), pr = normProc(c.proc), ex = normExpr(c.expr), o: Clip = {
    ...c, p: { ...BASE, ...c.p }, kf: normKf(c.kf), inA: c.inA || { k: 'none', d: .5 }, outA: c.outA || { k: 'none', d: .4 },
    srcIn: c.srcIn || 0, media: c.media ?? null, parent: c.parent ?? null, ...(c.speed !== undefined ? { speed: c.speed > 0 ? Math.max(SPEED[0], Math.min(SPEED[1], +c.speed)) : 1 } : {}), ...(rm ? { ramp: rm } : {}),
    ...(pr ? { proc: pr } : {}), ...(ex ? { expr: ex } : {}),
  };
  if (!rm) delete o.ramp;
  if (!pr) delete o.proc;
  if (!ex) delete o.expr;
  o.p.pnX = clamp(numOr(o.p.pnX, .5), 0, 1); o.p.pnY = clamp(numOr(o.p.pnY, .5), 0, 1); o.p.pnZ = clamp(numOr(o.p.pnZ, 1), 1, 8);
  if (o.cell) { const k = normCell(o.cell); if (k) o.cell = k; else delete o.cell }
  o.p.cut = !!o.p.cut; if (!(CUT_Q as readonly string[]).includes(o.p.cutQ)) o.p.cutQ = '';
  normLook(o.p);
  if (o.lockOn) { const k = normLock(o.lockOn); if (k) o.lockOn = k; else delete o.lockOn }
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
  moveMattes(S.clips, i => to.get(i) ?? -1); return true;
}
const CAP_BOX = ['rect', 'ellipse', 'image', 'video', 'text'];
/** faixa vertical que um clipe parado ocupa na tela. null: ele se mexe, gira ou é de um tipo que muda o que está embaixo */
function band(c: Clip): [number, number] | null {
  const p = c.p; if (!CAP_BOX.includes(c.type) || c.parent || c.proc || c.expr || p.rot || p.rx || p.ry || p.z || p.tmMode || ['x', 'y', 'w', 'h', 'scale', 'rot', 'rx', 'ry', 'z', 'size'].some(k => c.kf[k]?.length)) return null;
  const h = (c.type === 'text' ? p.size * ((p.lh || 1.2) * String(p.text).split('\n').length + .2) : p.h) * Math.abs(p.scale) / 2; return [p.y - h, p.y + h];
}
/**
 * Marca como pista de legenda as do Whisper (textos com o tempo das palavras) que ficaram sem a marca, por virem do MCP ou de versões
 * antigas. Pista só de textos, com qualquer nome, é pista de vídeo comum. Só quando ir para a frente não muda a imagem; nas outras, quem decide é a pessoa, no painel Captions.
 * `cap: false` é a escolha de deixar a pista comum
 */
export function findCaps(S: { tracks: number; vt: TrackMeta[]; clips: Clip[] }): boolean {
  let any = false; const V = S.clips.filter(c => !isA(c));
  for (let i = 0; i < S.tracks; i++) {
    const m = S.vt[i] || {}, L = V.filter(c => c.track === i); if (m.cap !== undefined || m.lock || !L.length || L.some(c => c.type !== 'text' || c.p.num)) continue;
    if (L.filter(c => c.words?.length).length * 2 <= L.length) continue;
    if (V.some(c => c.p.tmMode && c.p.tmTrack === i)) continue;
    const up = V.filter(c => c.track > i && !S.vt[c.track]?.cap);
    if (L.some(c => up.some(o => { if (o.start >= c.start + c.dur - 1e-6 || c.start >= o.start + o.dur - 1e-6) return false; const a = band(c), b = band(o); return !a || !b || (a[0] < b[1] && b[0] < a[1]) }))) continue;
    while (S.vt.length <= i) S.vt.push({}); S.vt[i].cap = true; any = true;
  }
  return any;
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
  const cams = normCams(pr.cams), master = normMaster(pr.master), extras = (q: any) => { const marks = normMarks(q.marks), io = normIo(q.io); return { ...(marks ? { marks } : {}), ...(io ? { io } : {}) } };
  const P: Project = {
    W: pr.W || 1920, H: pr.H || 1080, fps: pr.fps || 30, bg: pr.bg || '#101014', tracks: pr.tracks || 3,
    clips: normClips(pr.clips),
    atracks: pr.atracks || 1, vt: pr.vt || [], at: pr.at || [],
    media, fonts: pr.fonts || [], css: pr.css || '', data: pr.data || null, luts: pr.luts || {}, nests: {},
    ...extras(pr), ...(cams ? { cams } : {}), ...(master ? { master } : {}), ...(bins ? { bins } : {}), ...(typeof pr.brand === 'string' && pr.brand ? { brand: pr.brand } : {}),
  };
  for (const [id, q] of Object.entries<any>(pr.nests || {})) P.nests[id] = { W: q.W || P.W, H: q.H || P.H, tracks: q.tracks || 1, atracks: q.atracks || 1, vt: q.vt || [], at: q.at || [], clips: normClips(q.clips), ...extras(q), ...(normSplit(q.split) ? { split: normSplit(q.split)! } : {}) };
  if (pr.cover) { const old = P.nests[COVER_ID] ? null : oldCover(pr.cover, P); if (old) P.nests[COVER_ID] = old; if (P.nests[COVER_ID]) P.cover = normCover(pr.cover) }
  if (pr.open?.length) P.open = pr.open;
  for (const S of [P, ...Object.values(P.nests)]) {
    const idSet = new Set(S.clips.map(c => c.id));
    // retrocompatibilidade: migra tmSrc (id de clipe) para tmTrack (índice da pista de vídeo) e limpa links Fit & blur órfãos
    for (const c of S.clips) {
      if (c.p.tmTrack < 0 && typeof c.p.tmSrc === 'string' && c.p.tmSrc) {
        const src = S.clips.find(o => o.id === c.p.tmSrc && !isA(o));
        if (src) c.p.tmTrack = src.track;
        delete c.p.tmSrc;
      }
      if (c.fbBg && (!idSet.has(c.fbBg) || c.fbBg === c.id)) delete c.fbBg;
      if (c.fbFg && (!idSet.has(c.fbFg) || c.fbFg === c.id)) delete c.fbFg;
    }
    findCaps(S); capsUp(S);
  }
  for (const m of Object.values(P.media)) { delete (m as any).img; delete (m as any).play; if (m.beats) { const b = normBeats(m.beats); if (b) m.beats = b; else delete m.beats } if (m.stab) { const b = normStab(m.stab); if (b) m.stab = b; else delete m.stab } }
  const metas = [...P.vt, ...P.at, ...Object.values(P.nests).flatMap(q => [...q.vt, ...q.at])];
  for (const m of metas) if (m && m.view && m.view !== 'film' && m.view !== 'wave') delete m.view;
  // projetos antigos misturavam som e imagem nas mesmas pistas
  if (pr.atracks === undefined) {
    const old = [...new Set(P.clips.filter(isA).map(c => c.track))].sort((a, b) => a - b);
    for (const c of P.clips) if (isA(c)) c.track = old.indexOf(c.track);
  }
  P.tracks = Math.max(P.tracks, ...P.clips.filter(c => !isA(c)).map(c => c.track + 1), 1);
  P.atracks = Math.max(P.atracks, ...P.clips.filter(isA).map(c => c.track + 1), 1);
  for (const S of [P, ...Object.values(P.nests)]) { S.tracks = Math.max(S.tracks, ...S.clips.filter(c => !isA(c)).map(c => c.track + 1)); S.atracks = Math.max(S.atracks, ...S.clips.filter(isA).map(c => c.track + 1)); fillTracks(S) }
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
/** próximo (dir=1) ou anterior (dir=-1) evento da timeline (início/fim de clipes, ignorando pistas de legenda) */
export function nextTimelineEvent(P: Project, t: number, dir: -1 | 1): number {
  const end = total(P), fps = P.fps || 30, eps = 0.5 / fps;
  const pts = new Set<number>([0, end]);
  for (const c of P.clips) {
    if (!isA(c) && P.vt[c.track]?.cap) continue; // ignora pistas de legenda
    pts.add(clamp(c.start, 0, end));
    pts.add(clamp(c.start + c.dur, 0, end));
  }
  for (const m of P.marks || []) pts.add(clamp(m.t, 0, end));
  const sorted = [...pts].sort((a, b) => a - b);
  if (dir < 0) {
    for (let i = sorted.length - 1; i >= 0; i--) if (sorted[i] < t - eps) return sorted[i];
    return 0;
  }
  for (let i = 0; i < sorted.length; i++) if (sorted[i] > t + eps) return sorted[i];
  return end;
}
const r10 = (v: number) => Math.round(v * 1e10) / 1e10; // só tira o ruído da soma: arredondar mais atrasaria um quadro em tempos como 18,6666…
/**
 * O projeto com os aninhados abertos: cada clipe de dentro vira um clipe comum, no tempo da timeline de fora, com `up` apontando
 * para o aninhado que o contém. Motor, som e exportação só conhecem esta forma. Sem aninhados, devolve o próprio projeto.
 */
export function flat(P: Project): Project { const v = P.cover?.show && P.nests && coverClip(P); return flatNests(v ? { ...P, cover: undefined, clips: [...P.clips, v] } : P) }
function flatNests(P: Project): Project {
  if (!P.clips.some(c => c.type === 'nest')) return P; const out: Clip[] = [];
  const add = (L: Clip[], up: Clip | null, Q: Seq | null, seen: string[]) => {
    for (const c of L) {
      const f: Clip = up ? { ...c, id: up.id + '-' + c.id, start: r10(up.start - (up.srcIn || 0) + c.start), parent: c.parent ? up.id + '-' + c.parent : null, up, fr: [Q!.W, Q!.H], tm: { ...(isA(c) ? Q!.at : Q!.vt)[c.track], ...(unsolo(Q!, c) ? { mute: true } : {}) } } : c; out.push(f);
      const q = c.type === 'nest' && c.nest ? P.nests?.[c.nest] : null; if (!q) continue;
      c.p.w = q.W; c.p.h = q.H; if (seen.length < NEST_MAX && !seen.includes(c.nest!)) add(q.split ? expand(P, q, c) : q.clips, f, q, [...seen, c.nest!]); // um aninhado dentro de si mesmo não teria fim
    }
  };
  add(P.clips, null, null, []); return { ...P, clips: out };
}
/** quantos níveis de aninhados estes clipes têm por dentro (0 = nenhum) */
export function levels(N: Record<string, Seq>, L: Clip[], d = 0): number { return d > NEST_MAX + 1 ? d : Math.max(0, ...L.filter(c => c.nest && N[c.nest]).map(c => 1 + levels(N, N[c.nest!].clips, d + 1))) }
/** trecho em que o clipe aparece, na timeline de fora: o dele, limitado pelos aninhados em volta */
export function span(c: Clip): [number, number] { let a = c.start, b = c.start + c.dur; for (let u = c.up; u; u = u.up) { a = Math.max(a, u.start); b = Math.min(b, u.start + u.dur) } return [a, b] }

/** transições de corte. O movimento é do clipe que entra, com o anterior na mesma pista */
export const TRANS: Record<string, string> = {
  fade: 'Cross dissolve', left: 'Left', right: 'Right', up: 'Up', down: 'Down',
  whipL: 'Whip pan left', whipR: 'Whip pan right',
  zin: 'Zoom in', zout: 'Zoom out',
  spinL: 'Spin left', spinR: 'Spin right',
  blur: 'Blur dissolve', dipB: 'Dip to black', dipW: 'Flash white',
  wipeL: 'Wipe left', wipeR: 'Wipe right', iris: 'Circle reveal', glitch: 'Glitch',
};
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
/** quanto a imagem se estende antes e depois do clipe, o instante comum do corte e qual transição vale de cada lado. O som continua no corte */
export function transHold(P: Project, c: Clip): { pre: number; post: number; inK: string; outK: string; inAt: number; outAt: number } {
  let pre = 0, post = 0, inK = '', outK = '', inAt = c.start, outAt = c.start + c.dur;
  if (!isA(c) && c.trans && TRANS[c.trans.k]) {
    const prev = beside(P, c, false); if (prev) { pre = Math.min(+c.trans.d || 0, c.dur, prev.dur) / 2; inK = c.trans.k; inAt = c.start }
  }
  const nxt = !isA(c) ? beside(P, c, true) : undefined;
  if (nxt?.trans && TRANS[nxt.trans.k]) { post = Math.min(+nxt.trans.d || 0, c.dur, nxt.dur) / 2; outK = nxt.trans.k; outAt = nxt.start }
  return { pre, post, inK, outK, inAt, outAt };
}
/**
 * Trecho em que a imagem do clipe é desenhada. A timeline não muda: a transição só segura o quadro nas bordas.
 * Um clipe encostado na borda do aninhado acompanha a transição do aninhado, e não passa da janela dele.
 */
export function liveSpan(P: Project, c: Clip): [number, number] {
  const h = transHold(P, c); let a = h.pre > 0 ? Math.min(c.start, h.inAt - h.pre) : c.start, b = h.post > 0 ? Math.max(c.start + c.dur, h.outAt + h.post) : c.start + c.dur;
  for (let u = c.up; u; u = u.up) {
    const [ua, ub] = liveSpan(P, u), onIn = c.start <= u.start + 1e-4 && c.start + c.dur > u.start + 1e-4, onOut = c.start < u.start + u.dur - 1e-4 && c.start + c.dur >= u.start + u.dur - 1e-4;
    if (onIn) a = Math.min(a, ua); if (onOut) b = Math.max(b, ub); a = Math.max(a, ua); b = Math.min(b, ub);
  }
  return [a, b];
}
/** tempo local seguro para mostrar: antes do trecho real segura o primeiro quadro, depois segura o último quadro de dentro do clipe (sem invadir o quadro seguinte ao corte) */
export function holdLt(c: Clip, t: number, fps = 30) {
  const [a, b] = span(c), lo = Math.max(0, a - c.start), hi = Math.max(lo, Math.min(c.dur, b - c.start) - .5 / Math.max(1, fps));
  return clamp(t - c.start, lo, hi);
}
/** o clipe, ou um aninhado em volta dele, anima com menos quadros que o projeto */
export const stepped = (c: Clip) => { for (let u: Clip | undefined = c; u; u = u.up) if (u.p.afps > 0) return true; return false };
/**
 * Instante em que a animação do clipe é lida: t, ou o último passo antes dele quando o clipe ou um aninhado em volta anima
 * em menos quadros (15 num projeto de 30: em twos). O aninhado de fora trava primeiro. Os passos contam do zero da timeline,
 * então tudo muda junto. Só a animação passa por aqui: corte, som e quadro do vídeo seguem no tempo de verdade.
 */
export function heldT(c: Clip, t: number): number {
  if (!stepped(c)) return t; const f: number[] = []; for (let u: Clip | undefined = c; u; u = u.up) if (u.p.afps > 0) f.unshift(u.p.afps);
  let h = t; for (const q of f) h = Math.floor(h * q + .01) / q; // a folga cobre tempos de quadro arredondados para baixo
  return t >= c.start ? Math.max(h, c.start) : h; // um clipe que entra no meio de um passo começa na primeira pose
}
const smooth = (p: number) => { const x = clamp(p, 0, 1); return x * x * (3 - 2 * x) };
const whip = (p: number) => { const x = clamp(p, 0, 1); return x < .5 ? 8 * x ** 4 : 1 - 8 * (1 - x) ** 4 };
const bell = (p: number) => Math.sin(clamp(p, 0, 1) * Math.PI);
const ramp = (p: number, a: number, b: number) => smooth((clamp(p, a, b) - a) / Math.max(1e-6, b - a));
export interface TransPose { dx: number; dy: number; s: number; rot: number; op: number; blur: number; bright: number; sat: number; hue: number; clip: string; mb: boolean }
/**
 * Deslocamento e aparência da transição. p vai de 0 a 1, linear: a curva fica aqui. Entrando, 0 é fora e 1 é o lugar.
 * Saindo, 0 é o lugar e 1 é fora. A escala e a rotação giram em volta do centro do clipe.
 */
export function transOff(k: string, p: number, incoming: boolean, W: number, H: number): TransPose {
  const u = smooth(p), q = incoming ? 1 - u : u;
  let dx = 0, dy = 0, s = 1, rot = 0, op = 1, blur = 0, bright = 1, sat = 1, hue = 0, clip = '', mb = false;
  if (k === 'left') { dx = (incoming ? W : -W) * q; mb = true }
  else if (k === 'right') { dx = (incoming ? -W : W) * q; mb = true }
  else if (k === 'up') { dy = (incoming ? H : -H) * q; mb = true }
  else if (k === 'down') { dy = (incoming ? -H : H) * q; mb = true }
  else if (k === 'whipL') { const u2 = whip(p), q2 = incoming ? 1 - u2 : u2; dx = (incoming ? W : -W) * q2; mb = true }
  else if (k === 'whipR') { const u2 = whip(p), q2 = incoming ? 1 - u2 : u2; dx = (incoming ? -W : W) * q2; mb = true }
  else if (k === 'zin') { mb = true; if (incoming) { s = .35 + .65 * u; op = ramp(p, .15, .7) } else { s = 1 + 1.2 * u } }
  else if (k === 'zout') { mb = true; if (incoming) { s = 2.2 - 1.2 * u; op = ramp(p, .15, .65) } else { s = 1 - .12 * u } }
  else if (k === 'spinL') { mb = true; if (incoming) { rot = -55 * (1 - u); s = 1 + .55 * (1 - u); op = ramp(p, .2, .65) } else { rot = 55 * u; s = 1 + .55 * u } }
  else if (k === 'spinR') { mb = true; if (incoming) { rot = 55 * (1 - u); s = 1 + .55 * (1 - u); op = ramp(p, .2, .65) } else { rot = -55 * u; s = 1 + .55 * u } }
  else if (k === 'fade') { if (incoming) op = u }
  else if (k === 'blur') { blur = 34 * bell(p); if (incoming) op = u }
  else if (k === 'dipB') { op = incoming ? (p < .5 ? 0 : smooth((p - .5) * 2)) : (p < .5 ? 1 - smooth(p * 2) : 0) }
  else if (k === 'dipW') { const fl = bell(p); bright = 1 + 3.5 * fl * fl; op = incoming ? (p < .5 ? 0 : 1) : (p < .5 ? 1 : 0) }
  else if (k === 'wipeL') { if (incoming) clip = `inset(0 0 0 ${((1 - u) * 100).toFixed(3)}%)` }
  else if (k === 'wipeR') { if (incoming) clip = `inset(0 ${((1 - u) * 100).toFixed(3)}% 0 0)` }
  else if (k === 'iris') { if (incoming) clip = `circle(${(u * 100).toFixed(3)}% at 50% 50%)` }
  else if (k === 'glitch') {
    const fl = bell(p), step = Math.floor(clamp(p, 0, .9999) * 12), h1 = Math.sin(step * 127.1 + (incoming ? 31.7 : 11.3)) * 43758.5453, r = h1 - Math.floor(h1) - .5;
    dx = r * W * .14 * fl; hue = r * 140 * fl; sat = 1 + 1.2 * fl; op = incoming ? (p < .5 ? 0 : 1) : (p < .5 ? 1 : 0); mb = true;
  }
  return { dx, dy, s, rot, op, blur, bright, sat, hue, clip, mb };
}
/** efeito combinado da transição de entrada e saída do clipe no instante t (usado pelo motor e pelo motion blur) */
export function transAt(P: Project, c: Clip, t: number): TransPose & { on: boolean } {
  const h = transHold(P, c), [W, H] = c.fr || [P.W, P.H];
  let dx = 0, dy = 0, s = 1, rot = 0, op = 1, blur = 0, bright = 1, sat = 1, hue = 0, clip = '', mb = false, on = false;
  const eps = 1e-5;
  if (h.pre > 1e-4 && h.inK && t >= h.inAt - h.pre - eps && t < h.inAt + h.pre) {
    const o = transOff(h.inK, clamp((t - (h.inAt - h.pre)) / (2 * h.pre), 0, 1), true, W, H);
    dx += o.dx; dy += o.dy; s *= o.s; rot += o.rot; op *= o.op; blur += o.blur; bright *= o.bright; sat *= o.sat; hue += o.hue; if (o.clip) clip = o.clip; mb ||= o.mb; on = true;
  }
  if (h.post > 1e-4 && h.outK && t >= h.outAt - h.post - eps && t < h.outAt + h.post) {
    const o = transOff(h.outK, clamp((t - (h.outAt - h.post)) / (2 * h.post), 0, 1), false, W, H);
    dx += o.dx; dy += o.dy; s *= o.s; rot += o.rot; op *= o.op; blur += o.blur; bright *= o.bright; sat *= o.sat; hue += o.hue; if (o.clip) clip = o.clip; mb ||= o.mb; on = true;
  }
  return { dx, dy, s, rot, op, blur: blur * (c.p.u || 1), bright, sat, hue, clip, mb, on };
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
export function cropPlace(fit: string, boxW: number, boxH: number, srcW: number, srcH: number, crop: [number, number, number, number], look?: [number, number, number] | null) {
  const [u0, v0, u1, v1] = crop, cw = Math.max(1e-4, u1 - u0), ch = Math.max(1e-4, v1 - v0);
  const bw = Math.max(1, boxW), bh = Math.max(1, boxH), sw = Math.max(1, srcW), sh = Math.max(1, srcH);
  let fw: number, fh: number;
  if (fit === 'fill') { fw = bw / cw; fh = bh / ch }
  else { const sx = bw / (sw * cw), sy = bh / (sh * ch), s = fit === 'contain' ? Math.min(sx, sy) : Math.max(sx, sy); fw = sw * s; fh = sh * s }
  if (look) { // enquadramento: o ponto escolhido vai para o centro, até onde a imagem ainda cobre a caixa
    fw *= look[2]; fh *= look[2]; const put = (win: number, box: number, f: number) => win <= box ? (box - win) / 2 : clamp(box / 2 - f * win, box - win, 0);
    return { w: fw, h: fh, x: put(fw * cw, bw, look[0]) - u0 * fw, y: put(fh * ch, bh, look[1]) - v0 * fh };
  }
  const winW = fw * cw, winH = fh * ch;
  return { w: fw, h: fh, x: (bw - winW) / 2 - u0 * fw, y: (bh - winH) / 2 - v0 * fh };
}
/** enquadramento do clipe no instante lt: ponto no centro e zoom. null: o de sempre, no meio e sem zoom */
export function lookAt(c: Clip, lt: number): [number, number, number] | null {
  const v = (k: string, d: number) => { const n = +kv(c, k, lt); return isFinite(n) ? n : d }, x = v('pnX', .5), y = v('pnY', .5), z = Math.max(1, v('pnZ', 1)); return x === .5 && y === .5 && z === 1 ? null : [x, y, z];
}
/** espelha a imagem em volta do centro do lugar dela (cropPlace), como matriz a b c d e f. null: nada a espelhar. O recorte vale para os lados já vistos na tela */
export function flipAt(p: Record<string, any>, b: { x: number; y: number; w: number; h: number }): [number, number, number, number, number, number] | null {
  return p.flipX || p.flipY ? [p.flipX ? -1 : 1, 0, 0, p.flipY ? -1 : 1, p.flipX ? 2 * b.x + b.w : 0, p.flipY ? 2 * b.y + b.h : 0] : null;
}
/** vira o clipe de mídia: a imagem, e com ela o recorte e a máscara, que continuam sobre a mesma parte. Posição e giro do clipe não mudam */
export function flipClip(c: Clip, k: 'flipX' | 'flipY') {
  const p = c.p, x = k === 'flipX', [a, b] = x ? ['crL', 'crR'] : ['crT', 'crB']; p[k] = !p[k]; [p[a], p[b]] = [p[b], p[a]];
  if (!p.mask) return; for (const m of [x ? 'mX' : 'mY', 'mRot']) { p[m] = -p[m] || 0; for (const q of c.kf[m] || []) q.v = -q.v || 0 }
  if (p.mPath) p.mPath = mapPath(p.mPath, (u, v) => x ? [1 - u, v] : [u, 1 - v]);
}
/** há solo nesta timeline, e não é na pista deste clipe */
export const unsolo = (S: { vt: TrackMeta[]; at: TrackMeta[] }, c: Clip) => !(isA(c) ? S.at : S.vt)?.[c.track]?.solo && !!(S.vt?.some(m => m?.solo) || S.at?.some(m => m?.solo));
/** o clipe, ou um aninhado em volta dele, tem essa marca na pista? Pista calada pelo solo de outra conta como muda */
export const marked = (P: Project, c: Clip, k: 'off' | 'mute') => { for (let u: Clip | undefined = c; u; u = u.up) if (trackMeta(P, u)[k] || (k === 'mute' && !u.tm && unsolo(P, u))) return true; return false };
/** níveis de aninhados, um dentro do outro. Cada nível multiplica o que a prévia e a exportação desenham */
export const NEST_MAX = 3;
/** aninhados que ainda aparecem em algum lugar, a partir destes clipes */
export function used(N: Record<string, Seq>, L: Clip[], o = new Set<string>()) { for (const c of L) if (c.nest && N[c.nest] && !o.has(c.nest)) { o.add(c.nest); used(N, N[c.nest].clips, o) } return o }
export const byId = (P: Project, id: string | null | undefined) => id ? P.clips.find(c => c.id === id) : undefined;
export function isDesc(P: Project, x: Clip | undefined, c: Clip) { let p = x, d = 0; while (p && d++ < 64) { if (p.id === c.id) return true; p = byId(P, p.parent) } return false }
export const usesFilter = (c: Clip) => FILTERS.some(f => c.p[f] !== FILTER_DEF[f] || c.kf[f]?.length) || !!c.expr?.blur || c.p.flk > 0 || !!c.kf.flk?.length || c.p.shA > 0 || c.inA.k === 'blurIn' || c.outA.k === 'blurIn';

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
export const uses3D = (c: Clip) => c.type !== 'audio' && c.type !== 'fx' && (!!(c.p.rx || c.p.ry || c.p.z || c.p.th > 0) || ['rx', 'ry', 'z'].some(k => c.kf[k]?.length || c.expr?.[k]) || D3P.has(c.inA.k) || D3P.has(c.outA.k));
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

/** inverte a direção de um conjunto de subcaminhos (para texto no lado de dentro/fora da curva) */
function reverseSubs(subs: Sub[]): Sub[] {
  return subs.map(s => {
    const rev = [...s.p].reverse().map(n => [n[0], n[1], n[4], n[5], n[2], n[3]] as [number, number, number, number, number, number]);
    return { c: s.c, p: rev };
  });
}

/** gera o atributo SVG `d` do caminho seguido por um clipe de texto */
export function textPathD(mode: string, w: number, h: number, bend: number, flip: boolean, custom?: Sub[] | null): string {
  const W = Math.max(40, w), H = Math.max(40, h), b = clamp(bend, -100, 100) / 100;
  if (mode === 'custom' && custom?.length) {
    const subs = flip ? reverseSubs(custom) : custom;
    return pathD(mapPath(subs, (u, v) => [u * W, v * H]));
  }
  if (mode === 'circle') {
    const cx = W / 2, cy = H / 2, r = Math.max(20, Math.min(W, H) * 0.42);
    // começa embaixo para o centro (50%) ficar no topo do círculo
    return flip
      ? `M ${cx} ${cy + r} A ${r} ${r} 0 1 0 ${cx} ${cy - r} A ${r} ${r} 0 1 0 ${cx} ${cy + r}`
      : `M ${cx} ${cy + r} A ${r} ${r} 0 1 1 ${cx} ${cy - r} A ${r} ${r} 0 1 1 ${cx} ${cy + r}`;
  }
  if (mode === 'wave') {
    const y0 = H / 2, amp = H * 0.44 * b;
    const x0 = W * 0.04, x1 = W * 0.96, dx = (x1 - x0) / 2;
    return flip
      ? `M ${x1} ${y0} C ${x1 - dx * 0.35} ${y0 + amp} ${x1 - dx * 0.65} ${y0 + amp} ${x0 + dx} ${y0} C ${x0 + dx * 0.65} ${y0 - amp} ${x0 + dx * 0.35} ${y0 - amp} ${x0} ${y0}`
      : `M ${x0} ${y0} C ${x0 + dx * 0.35} ${y0 - amp} ${x0 + dx * 0.65} ${y0 - amp} ${x0 + dx} ${y0} C ${x0 + dx * 1.35} ${y0 + amp} ${x0 + dx * 1.65} ${y0 + amp} ${x1} ${y0}`;
  }
  // padrão: arco suave
  const y0 = H * 0.68, cy = y0 - H * 0.95 * b, x0 = W * 0.05, x1 = W * 0.95;
  return flip ? `M ${x1} ${y0} Q ${W / 2} ${cy} ${x0} ${y0}` : `M ${x0} ${y0} Q ${W / 2} ${cy} ${x1} ${y0}`;
}

/** calcula a matriz afim 2D [a,b,c,d,tx,ty] e a opacidade de cada cópia 1..n-1 do repetidor de formas */
export function repeaterSteps(n: number, rx: number, ry: number, rr: number, rs: number, ro: number): { m: [number, number, number, number, number, number]; op: number }[] {
  const count = clamp(Math.round(n), 1, 40);
  if (count <= 1) return [];
  const rad = rr * Math.PI / 180, cs = Math.cos(rad) * Math.max(0.01, rs), sn = Math.sin(rad) * Math.max(0.01, rs);
  // passo elementar: T(rx, ry) · R(rr) · S(rs)
  const out: { m: [number, number, number, number, number, number]; op: number }[] = [];
  let a = 1, b = 0, c = 0, d = 1, tx = 0, ty = 0;
  for (let i = 1; i < count; i++) {
    // M_i = M_{i-1} · M_step
    const na = a * cs + c * sn;
    const nb = b * cs + d * sn;
    const nc = -a * sn + c * cs;
    const nd = -b * sn + d * cs;
    const ntx = a * rx + c * ry + tx;
    const nty = b * rx + d * ry + ty;
    a = na; b = nb; c = nc; d = nd; tx = ntx; ty = nty;
    const op = clamp(1 + (ro - 1) * (i / (count - 1)), 0, 1);
    out.push({ m: [a, b, c, d, tx, ty], op });
  }
  return out;
}
/** leva o índice da pista de máscara (track matte) junto quando as pistas mudam de lugar. -1: a pista saiu */
export function moveMattes(L: Clip[], to: (i: number) => number) {
  for (const c of L) if (!isA(c) && c.p.tmTrack >= 0) { c.p.tmTrack = to(c.p.tmTrack); if (c.p.tmTrack < 0) c.p.tmMode = '' }
}
/** pistas fixas de cada tipo: toda timeline tem pelo menos três de vídeo, sem contar as de legenda, e três de áudio */
export const TRACKS_MIN = 3;
/** é uma das três fixas? Elas ficam mesmo vazias */
export const fixedTrack = (S: { vt: TrackMeta[] }, au: boolean, i: number) => au ? i < TRACKS_MIN : !S.vt[i]?.cap && [...Array(i).keys()].filter(k => !S.vt[k]?.cap).length < TRACKS_MIN;
/** cria as fixas que faltam. As de vídeo entram embaixo das de legenda. Devolve se algo mudou */
export function fillTracks(S: { tracks: number; atracks: number; vt: TrackMeta[]; clips: Clip[] }): boolean {
  const was = S.tracks + S.atracks, M = S.vt; S.atracks = Math.max(S.atracks || 0, TRACKS_MIN);
  const plain = () => [...Array(S.tracks).keys()].filter(i => !M[i]?.cap).length;
  while (plain() < TRACKS_MIN) {
    let at = 0; while (at < S.tracks && !M[at]?.cap) at++;
    if (at < M.length) M.splice(at, 0, {}); for (const c of S.clips) if (!isA(c) && c.track >= at) c.track++; moveMattes(S.clips, i => i >= at ? i + 1 : i); S.tracks++;
  }
  return S.tracks + S.atracks !== was;
}
/**
 * Tira as pistas vazias. Ficam as fixas, as travadas, as usadas como máscara por outro clipe e as que a pessoa
 * acabou de criar (`keep`), até receberem o primeiro clipe. Devolve se algo mudou
 */
export function dropEmptyTracks(S: { tracks: number; atracks: number; vt: TrackMeta[]; at: TrackMeta[]; clips: Clip[] }): boolean {
  let any = fillTracks(S);
  for (const au of [false, true]) {
    const M = au ? S.at : S.vt, n = au ? S.atracks : S.tracks, L = S.clips.filter(c => isA(c) === au), used = new Set(L.map(c => c.track));
    for (const i of used) if (M[i]?.keep) delete M[i].keep;
    if (!au) for (const c of L) if (c.p.tmTrack >= 0 && c.p.tmMode) used.add(c.p.tmTrack);
    const stay = [...Array(n).keys()].filter(i => fixedTrack(S, au, i) || used.has(i) || M[i]?.keep || M[i]?.lock);
    if (stay.length === n) continue;
    const to = new Map(stay.map((from, i) => [from, i])), N = stay.map(i => M[i] || {});
    for (const c of L) c.track = to.get(c.track) ?? c.track;
    if (!au) moveMattes(L, i => to.get(i) ?? -1);
    M.splice(0, M.length, ...N); if (au) S.atracks = stay.length; else S.tracks = stay.length; any = true;
  }
  return any;
}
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
