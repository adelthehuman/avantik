// Split view: vários vídeos e fotos lado a lado num clipe só. É um aninhado (Seq) com `split`: a divisão do quadro fica aqui, e cada
// mídia é um clipe comum do aninhado com `cell`. flat() chama expand(), que põe cada um no lugar dele; motor, som e exportação não
// sabem que existe uma divisão. Só contas, sem DOM.
import { BASE, Bez, Clip, clamp, EF, easeFn, Key, Media, mk, normBez, onFrame, rate, Seq } from './model';

/** linha divisória: vertical ('x') ou horizontal ('y'), e onde ela nasce (0 a 1) */
export interface Div { ax: 'x' | 'y'; at: number }
/** lados de uma célula: esquerda, cima, direita, baixo. Índice da linha divisória, ou uma borda do quadro (A no começo, Z no fim) */
export type Sides = [number, number, number, number];
const A = -1, Z = -2;
export interface Layout { k: string; n: number; div: Div[]; cells: Sides[] }
/** posição de todas as linhas num instante. Mudam juntas: assim cada lado de cada célula anda exatamente com a linha dele */
export interface SplitKey { t: number; v: number[]; e?: string; bz?: Bez }
export interface Split {
  /** divisão (layoutOf) */ k: string; /** onde está cada linha, de 0 a 1 */ d: number[]; /** linhas animadas, em segundos do Split view */ kf?: SplitKey[];
  /** espaço entre as células e em volta delas, em pixels */ gap: number; pad: number; /** cor do espaço. Vazia: transparente */ bg: string; /** cantos de cada célula */ rad: number;
}
/** lugar de um clipe no Split view, e o que aparece antes de ele começar e depois que o vídeo acaba */
export interface Cell { i: number; pre: 'hold' | 'empty'; end: 'freeze' | 'loop' | 'empty' }
export const CELL_END = ['freeze', 'loop', 'empty'] as const, CELL_PRE = ['hold', 'empty'] as const;
export const CELL_MAX = 9;
/** menor célula: fração do quadro entre duas linhas */
export const CELL_MIN = .06;
/** até onde o zoom de uma célula vai */
export const ZOOM_MAX = 8;
/** repetições de um vídeo curto. Cada uma é um clipe a mais na prévia; depois delas, segura o último quadro */
export const LOOPS_MAX = 100;

const memo = new Map<string, Layout | null>();
/**
 * As divisões têm nome curto: c3 (3 colunas), r2 (2 linhas), g2x3 (2 linhas de 3, com as linhas inteiras), b2-3 (duas faixas, com 2 e 3
 * células), L4 (uma grande à esquerda e 3 empilhadas; também R, T e B). null: não existe
 */
export function layoutOf(k: string): Layout | null {
  let L = memo.get(k); if (L !== undefined) return L; memo.set(k, L = make(String(k))); return L;
}
function make(k: string): Layout | null {
  const div: Div[] = [], cells: Sides[] = []; let m: RegExpExecArray | null;
  /** n pedaços iguais numa direção: devolve as n+1 bordas */
  const cut = (ax: 'x' | 'y', n: number) => { const e = [A]; for (let i = 1; i < n; i++) { div.push({ ax, at: i / n }); e.push(div.length - 1) } e.push(Z); return e };
  if ((m = /^([cr])([1-5])$/.exec(k))) { const x = m[1] === 'c', e = cut(x ? 'x' : 'y', +m[2]); for (let i = 0; i + 1 < e.length; i++) cells.push(x ? [e[i], A, e[i + 1], Z] : [A, e[i], Z, e[i + 1]]) }
  else if ((m = /^g([2-4])x([2-4])$/.exec(k))) { const X = cut('x', +m[2]), Y = cut('y', +m[1]); for (let y = 0; y + 1 < Y.length; y++) for (let x = 0; x + 1 < X.length; x++) cells.push([X[x], Y[y], X[x + 1], Y[y + 1]]) }
  else if ((m = /^b([1-5])-([1-5])$/.exec(k))) { const Y = cut('y', 2); [+m[1], +m[2]].forEach((n, y) => { const X = cut('x', n); for (let x = 0; x < n; x++) cells.push([X[x], Y[y], X[x + 1], Y[y + 1]]) }) }
  else if ((m = /^([LRTB])([3-5])$/.exec(k))) {
    const side = m[1], x = side === 'L' || side === 'R', first = side === 'L' || side === 'T'; div.push({ ax: x ? 'x' : 'y', at: first ? .62 : .38 }); const e = cut(x ? 'y' : 'x', +m[2] - 1), a = first ? 0 : A, z = first ? Z : 0;
    cells.push(x ? first ? [A, A, 0, Z] : [0, A, Z, Z] : first ? [A, A, Z, 0] : [A, 0, Z, Z]); for (let i = 0; i + 1 < e.length; i++) cells.push(x ? [a, e[i], z, e[i + 1]] : [e[i], a, e[i + 1], z]);
  }
  return cells.length && cells.length <= CELL_MAX ? { k, n: cells.length, div, cells } : null;
}
/** divisões prontas para cada número de células, com a melhor primeiro. tall: quadro em pé */
export function layoutsFor(n: number, tall = false): string[] {
  const L: Record<number, string[]> = {
    2: ['c2', 'r2'], 3: ['c3', 'r3', 'L3', 'R3', 'T3', 'B3'], 4: ['g2x2', 'c4', 'r4', 'L4', 'R4', 'T4', 'B4'], 5: ['b2-3', 'b3-2', 'L5', 'R5', 'T5', 'B5', 'c5', 'r5'],
    6: ['g2x3', 'g3x2'], 7: ['b3-4', 'b4-3'], 8: ['g2x4', 'g4x2'], 9: ['g3x3'],
  }, first: Record<number, string> = { 2: 'r2', 3: 'r3', 6: 'g3x2', 8: 'g4x2' }, o = L[n] || []; return tall && first[n] ? [first[n], ...o.filter(k => k !== first[n])] : o;
}
export const LAYOUT_KEYS = [2, 3, 4, 5, 6, 7, 8, 9].flatMap(n => layoutsFor(n));
export const bestLayout = (n: number, W: number, H: number) => layoutsFor(clamp(n, 2, CELL_MAX), H > W)[0];
export const newSplit = (k: string): Split => ({ k, d: layoutOf(k)!.div.map(q => q.at), gap: 8, pad: 0, bg: '#000000', rad: 0 });
/** troca a divisão. As linhas voltam ao começo e a animação delas sai: as linhas de antes não existem mais */
export function setLayout(S: Split, k: string) { S.k = k; S.d = layoutOf(k)!.div.map(q => q.at); delete S.kf }

/** onde está cada linha no instante t do Split view */
export function dividersAt(S: Split, t: number): number[] {
  const K = S.kf; if (!K?.length) return S.d; if (t <= K[0].t) return K[0].v; const L = K[K.length - 1]; if (t >= L.t) return L.v;
  let i = 0; while (K[i + 1].t < t) i++; const a = K[i], b = K[i + 1], u = b.t > a.t ? easeFn(a as unknown as Key)((t - a.t) / (b.t - a.t)) : 1; return a.v.map((v, j) => v + (b.v[j] - v) * u);
}
const edge = (e: number, d: number[]) => e === A ? 0 : e === Z ? 1 : d[e];
/** até onde a linha i pode andar sem esmagar uma célula */
export function limits(L: Layout, d: number[], i: number): [number, number] {
  const x = L.div[i].ax === 'x', a = x ? 0 : 1, b = x ? 2 : 3; let lo = 0, hi = 1;
  for (const c of L.cells) { if (c[b] === i) lo = Math.max(lo, edge(c[a], d)); if (c[a] === i) hi = Math.min(hi, edge(c[b], d)) }
  return [lo + CELL_MIN, Math.max(lo + CELL_MIN, hi - CELL_MIN)];
}
/** começo e fim da linha i na outra direção, de 0 a 1 */
export function reach(L: Layout, d: number[], i: number): [number, number] {
  const x = L.div[i].ax === 'x', a = x ? 0 : 1, b = x ? 2 : 3, p = x ? 1 : 0, q = x ? 3 : 2; let lo = 1, hi = 0;
  for (const c of L.cells) if (c[a] === i || c[b] === i) { lo = Math.min(lo, edge(c[p], d)); hi = Math.max(hi, edge(c[q], d)) } return [lo, hi];
}
/** cruzamentos: pares de linhas, vertical e horizontal, que passam uma pela outra */
export function crossings(L: Layout, d: number[]): [number, number][] {
  const out: [number, number][] = [];
  L.div.forEach((p, i) => { if (p.ax === 'x') L.div.forEach((q, j) => { if (q.ax !== 'y') return; const a = reach(L, d, i), b = reach(L, d, j); if (d[j] >= a[0] - 1e-6 && d[j] <= a[1] + 1e-6 && d[i] >= b[0] - 1e-6 && d[i] <= b[1] + 1e-6) out.push([i, j]) }) }); return out;
}
/** move a linha i para v, na animação (keyframe no instante t) ou parada. Devolve onde ela ficou */
export function moveDivider(S: Split, t: number, i: number, v: number, fps: number): number {
  const L = layoutOf(S.k)!, d = [...dividersAt(S, t)], [lo, hi] = limits(L, d, i); d[i] = +clamp(v, lo, hi).toFixed(5);
  if (S.kf?.length) putKey(S, t, d, fps); else S.d = d; return d[i];
}
export const keyAt = (S: Split, t: number, fps: number) => S.kf?.findIndex(q => Math.abs(q.t - t) < .5 / fps) ?? -1;
export function putKey(S: Split, t: number, v: number[], fps: number) { const i = keyAt(S, t, fps); if (i >= 0) S.kf![i].v = [...v]; else { (S.kf ||= []).push({ t: +Math.max(0, t).toFixed(6), v: [...v], e: 'smooth' }); S.kf.sort((a, b) => a.t - b.t) } }
/** liga ou desliga o keyframe das linhas em t. Sem nenhum, elas ficam paradas onde estavam */
export function toggleKey(S: Split, t: number, fps: number) { const i = keyAt(S, t, fps); if (i < 0) { putKey(S, t, dividersAt(S, t), fps); return } const [k] = S.kf!.splice(i, 1); if (!S.kf!.length) { S.d = k.v; delete S.kf } }

/** célula i em pixels: centro e tamanho. Cada valor é uma conta linear das linhas, então os keyframes delas viram os do clipe sem mudar o movimento */
export function cellBox(S: Split, d: number[], i: number, W: number, H: number) {
  const c = layoutOf(S.k)!.cells[i], g = S.gap / 2, at = (e: number, size: number, end: boolean) => e === A ? S.pad : e === Z ? size - S.pad : d[e] * size + (end ? -g : g);
  const l = at(c[0], W, false), t = at(c[1], H, false), w = Math.max(1, at(c[2], W, true) - l), h = Math.max(1, at(c[3], H, true) - t); return { x: l + w / 2, y: t + h / 2, w, h };
}
/** célula debaixo de um ponto do quadro, ou -1. O espaço entre elas conta para a mais próxima */
export function cellAt(S: Split, d: number[], x: number, y: number, W: number, H: number): number {
  if (x < 0 || y < 0 || x > W || y > H) return -1; const n = layoutOf(S.k)!.n; let best = -1, far = Infinity;
  for (let i = 0; i < n; i++) { const b = cellBox(S, d, i, W, H), q = Math.max(0, Math.abs(x - b.x) - b.w / 2) + Math.max(0, Math.abs(y - b.y) - b.h / 2); if (q < far) { far = q; best = i } } return best;
}
/** quanto tempo o vídeo da célula dura a partir do começo escolhido, em quadros inteiros. Foto não acaba */
export function playable(c: Clip, m: Media | undefined, fps: number): number {
  return c.type === 'image' || !m?.dur ? Infinity : Math.max(1 / fps, Math.floor((m.dur - (c.srcIn || 0)) / rate(c) * fps + 1e-3) / fps);
}
export const cellClip = (Q: Seq, i: number) => Q.clips.find(c => c.cell?.i === i);
/** clipes guardados sem lugar na divisão de agora: voltam numa com mais células */
export const spare = (Q: Seq) => { const n = layoutOf(Q.split!.k)!.n; return Q.clips.filter(c => (c.cell?.i ?? 99) >= n) };
/** primeiras células vazias, até k delas */
export const freeCells = (Q: Seq): number[] => { const n = layoutOf(Q.split!.k)!.n; return [...Array(n).keys()].filter(i => !cellClip(Q, i)) };

/** tira da aparência de um clipe o que não faz sentido dentro de uma célula: lugar, animações e vínculos. Cor, voz e volume ficam */
export function toCell(c: Clip, i: number): Clip {
  const kf: Record<string, Key[]> = {}; for (const k of ['pnX', 'pnY', 'pnZ']) if (c.kf[k]) kf[k] = c.kf[k];
  const o: Clip = { ...c, p: { ...c.p }, kf, start: 0, track: 0, parent: null, inA: { k: 'none', d: .5 }, outA: { k: 'none', d: .4 }, cell: { i, pre: 'hold', end: 'freeze' } };
  for (const k of ['trans', 'ramp', 'proc', 'expr', 'cam', 'fbBg', 'fbFg'] as const) delete o[k];
  for (const k of ['rot', 'scale', 'op', 'rx', 'ry', 'z', 'th', 'sw', 'shA', 'mask', 'mPath', 'blend', 'fi', 'fo', 'mb', 'skOn', 'afps', 'tmTrack', 'tmMode', 'css', 'cpTLx', 'cpTLy', 'cpTRx', 'cpTRy', 'cpBLx', 'cpBLy', 'cpBRx', 'cpBRy']) o.p[k] = BASE[k];
  if (o.p.fit === 'fill') o.p.fit = 'cover'; return o;
}

const r6 = (v: number) => +v.toFixed(6);
/** o conteúdo de um Split view como clipes comuns, no tempo de dentro dele: o fundo, e cada célula no lugar, com espera, repetição e quadro parado */
export function expand(P: { fps: number; media: Record<string, Media> }, Q: Seq, up: Clip): Clip[] {
  const S = Q.split!, L = layoutOf(S.k); if (!L) return []; const { W, H } = Q, fps = P.fps || 30, a = up.srcIn || 0, b = a + up.dur, out: Clip[] = [];
  if (S.bg) out.push({ ...mk('rect', { name: 'Split view', start: a, dur: up.dur, w: W, h: H, rad: 0, fill: S.bg }, W, H), id: 'bg' });
  for (const c of Q.clips) {
    const cell = c.cell; if (!cell || cell.i >= L.n || (c.type !== 'video' && c.type !== 'image')) continue;
    const box = (d: number[]) => cellBox(S, d, cell.i, W, H), K = S.kf || [], geo: Record<string, Key[]> = {}, first = box(K.length ? K[0].v : S.d);
    if (K.length > 1) { const B = K.map(q => box(q.v)); for (const k of ['x', 'y', 'w', 'h'] as const) if (B.some(q => q[k] !== B[0][k])) geo[k] = K.map((q, i) => ({ t: q.t, v: B[i][k], ...(q.e ? { e: q.e } : {}), ...(q.bz ? { bz: q.bz } : {}) })) }
    const piece = (tag: string, s: number, e: number, hold: number | null) => {
      if (e <= a + 1e-6 || s >= b - 1e-6) return; const kf: Record<string, Key[]> = {}; for (const [k, L] of Object.entries({ ...c.kf, ...geo })) kf[k] = L.map(q => ({ ...q, t: r6(q.t - s) }));
      out.push({ ...c, id: c.id + tag, track: cell.i + 1, start: r6(s), dur: r6(Math.min(e, b) - s), kf, p: { ...c.p, ...first, rad: S.rad, ...(hold === null ? {} : { freeze: true, freezeT: hold }) } });
    };
    const at = onFrame(Math.max(0, c.start || 0), fps), src = c.srcIn || 0, len = playable(c, P.media?.[c.media || ''], fps), still = c.type === 'image' || !!c.p.freeze;
    if (still) { piece('', cell.pre === 'hold' ? Math.min(a, at) : at, b, null); continue }
    if (cell.pre === 'hold' && at > a) piece('-p', a, at, src);
    piece('', at, at + len, null); let e = at + len;
    if (cell.end === 'loop') for (let n = 1; e < b - 1e-6 && n <= LOOPS_MAX; n++, e = r6(e + len)) piece('-l' + n, e, e + len, null);
    if (cell.end !== 'empty') piece('-e', e, b, r6(src + (len - 1 / fps) * rate(c) + 1e-4));
  }
  return out;
}

const nOr = (v: any, d: number) => { const n = +v; return v !== null && v !== '' && isFinite(n) ? n : d };
/** confere o que veio do arquivo. null: não é um Split view */
export function normSplit(raw: any): Split | null {
  if (!raw || typeof raw !== 'object') return null; const L = layoutOf(raw.k); if (!L) return null;
  const good = (v: any) => Array.isArray(v) && v.length === L.div.length && v.every((q: any) => typeof q === 'number' && isFinite(q)), fix = (v: number[]) => { const d = v.map(q => clamp(q, CELL_MIN / 2, 1 - CELL_MIN / 2)); return L.div.every((_, i) => { const [lo, hi] = limits(L, d, i); return d[i] >= lo - CELL_MIN / 2 && d[i] <= hi + CELL_MIN / 2 }) ? d : L.div.map(q => q.at) };
  const S: Split = { k: L.k, d: good(raw.d) ? fix(raw.d) : L.div.map(q => q.at), gap: clamp(nOr(raw.gap, 8), 0, 400), pad: clamp(nOr(raw.pad, 0), 0, 400), bg: raw.bg === '' ? '' : /^#[0-9a-f]{6}$/i.test(raw.bg) ? raw.bg : '#000000', rad: clamp(nOr(raw.rad, 0), 0, 2000) };
  if (Array.isArray(raw.kf)) {
    const K: SplitKey[] = []; for (const q of raw.kf) { if (!q || typeof q.t !== 'number' || !isFinite(q.t) || !good(q.v)) continue; const bz = q.e === 'bezier' ? normBez(q.bz) : null; K.push({ t: Math.max(0, q.t), v: fix(q.v), e: bz ? 'bezier' : q.e !== 'bezier' && EF[q.e] ? q.e : 'smooth', ...(bz ? { bz } : {}) }) }
    K.sort((x, y) => x.t - y.t); if (K.length) S.kf = K;
  }
  return S;
}
export function normCell(raw: any): Cell | null {
  const i = raw && Number.isInteger(raw.i) ? raw.i : -1; return i < 0 || i >= CELL_MAX ? null : { i, pre: raw.pre === 'empty' ? 'empty' : 'hold', end: CELL_END.includes(raw.end) ? raw.end : 'freeze' };
}
