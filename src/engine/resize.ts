// Muda o tamanho do quadro sem mudar a imagem: na mesma proporção, tudo o que se mede em pixels cresce ou encolhe junto. Só contas.
import { Clip, Key, Project, Seq } from './model';

/** lugar do clipe: o que um aninhado ampliado por dentro também precisa mudar */
const PLACE = ['x', 'y', 'z', 'persp'];
/** o resto do que se mede em pixels. Propriedade nova em pixels entra aqui. `fgW` e `fgS` não: o filme já se mede pelo quadro (film.ts) */
const LOOK = ['w', 'h', 'th', 'thBev', 'size', 'ls', 'tPathW', 'tPathH', 'repX', 'repY', 'sw', 'rad', 'shX', 'shY', 'shB', 'blur', 'mRad', 'mFe',
  'rgb', 'halS', 'htS', 'disp', 'dispS', 'rip', 'ripS', 'gDisp', 'mos', 'scanS', 'blX', 'blY', 'skI'];
export const PX_PROPS = [...PLACE, ...LOOK];
const PX_EXPR = new Set(['x', 'y', 'z', 'blur']), PX_PROC = new Set(['float', 'orbit', 'bounce', 'wiggle', 'scroll']);
const r6 = (v: number) => +v.toFixed(6);

/** quanto os tamanhos mudam. Só cresce ou encolhe quando os dois lados (o maior e o menor) vão na mesma direção: trocar 16:9 por 9:16 ou cortar a altura não mexe em tamanho nenhum */
export function sizeFactor(W0: number, H0: number, W: number, H: number): number {
  const fx = W / W0, fy = H / H0; if (Math.abs(fx / fy - 1) < .005) return Math.max(fx, fy); // mesma proporção, a menos do arredondamento para lado par
  const L = Math.max(W, H) / Math.max(W0, H0), S = Math.min(W, H) / Math.min(W0, H0); return L > 1 && S > 1 ? Math.min(L, S) : L < 1 && S < 1 ? Math.max(L, S) : 1;
}
/** expressão equivalente num quadro k vezes maior: `val`, `w` e `h` voltam à medida de antes e, se o resultado é em pixels, ele cresce. Mudar outra vez só troca o número */
export function scaleExpr(src: string, k: number, px: boolean): string {
  const n = (v: number) => String(+v.toPrecision(8)), one = (v: number) => Math.abs(v - 1) < 1e-6; let s = src.trim(), m = 1;
  if (px) { const q = /^\((.*)\)\*(\d+(?:\.\d+)?)$/.exec(s); if (q) { let d = 0; if ([...q[1]].every(ch => (d += ch === '(' ? 1 : ch === ')' ? -1 : 0) >= 0) && !d) { s = q[1]; m = +q[2] } } m *= k }
  s = s.replace(/\((val|w|h)\/(\d+(?:\.\d+)?)\)|(?<![A-Za-z0-9_])(val|w|h)(?![A-Za-z0-9_(])/g, (all, a, d, b) => { if (!px && (a || b) === 'val') return all; const v = (d ? +d : 1) * k; return one(v) ? a || b : `(${a || b}/${n(v)})` });
  return px && !one(m) ? `(${s})*${n(m)}` : s;
}
const mul = (o: { p: Record<string, any>; kf?: Record<string, Key[]> }, K: string[], k: number) => {
  for (const q of K) { if (typeof o.p[q] === 'number') o.p[q] = r6(o.p[q] * k); for (const f of o.kf?.[q] || []) if (typeof f.v === 'number') f.v = r6(f.v * k) }
};
/** o que se move por conta própria (proc.ts e expressões) */
const moves = (c: Clip, k: number) => {
  for (const q of c.proc || []) if (PX_PROC.has(q.kind)) q.amp = r6(q.amp * k);
  for (const q in c.expr || {}) c.expr![q] = scaleExpr(c.expr![q], k, PX_EXPR.has(q));
};
const look = (c: Clip, k: number) => { mul(c, LOOK, k); c.p.u = r6((c.p.u || 1) * k) };
function grow(c: Clip, k: number) { mul(c, PLACE, k); look(c, k); moves(c, k) }
function growSeq(Q: Seq, k: number) { Q.W = Math.round(Q.W * k); Q.H = Math.round(Q.H * k); if (Q.split) for (const q of ['gap', 'pad', 'rad'] as const) Q.split[q] = r6(Q.split[q] * k); for (const c of Q.clips) grow(c, k) }

/**
 * Muda o quadro da timeline aberta. Na raiz, os aninhados mudam junto. Com um aninhado aberto (`outer`: os clipes das outras
 * timelines que o mostram vêm de `others`), só ele muda: os aninhados de dentro mudam pela escala, porque podem aparecer em outro lugar,
 * e quem o mostra compensa, para a imagem de fora continuar igual.
 */
export function resizeFrame(P: Project, W: number, H: number, outer?: { id: string; others: { clips: Clip[] }[] }): void {
  const fx = W / P.W, fy = H / P.H, k = sizeFactor(P.W, P.H, W, H), W0 = P.W, H0 = P.H, same = Math.abs(fx / fy - 1) < .005;
  const at = (c: Clip) => { for (const [q, f] of [['x', fx], ['y', fy], ...(c.type === 'fx' ? [['w', fx], ['h', fy]] : [])] as [string, number][]) mul(c, [q], f / k) }; // o que o quadro novo muda além do tamanho
  if (!outer && k !== 1) { for (const Q of Object.values(P.nests)) growSeq(Q, k); for (const q of Object.values(P.cams || {})) for (const a of q.angles) { mul(a, PX_PROPS, k); if (a.p.u || k !== 1) a.p.u = r6((a.p.u || 1) * k) } }
  const inNest = (c: Clip): boolean => { const u = P.clips.find(o => o.id === c.parent); return !!u && u !== c && (u.type === 'nest' || inNest(u)) };
  const free = outer && new Set(P.clips.filter(inNest).map(c => c.id));
  for (const c of P.clips) {
    if (outer && c.type === 'nest') { if (!free!.has(c.id)) { mul(c, PLACE, k); moves(c, k); mul(c, ['scale'], k) } }
    else if (!free?.has(c.id)) grow(c, k); // filho de um aninhado: a escala do pai já o leva
    if (!c.parent) at(c);
  }
  for (const c of P.clips) { // um Split view do tamanho do quadro acompanha o quadro
    const Q = c.nest ? P.nests[c.nest] : null, g = outer ? 1 : k; if (!Q) continue;
    if ((Q.split || same && !outer) && Math.abs(Q.W - W0 * g) < 1 && Math.abs(Q.H - H0 * g) < 1 && !(outer && k !== 1)) { Q.W = W; Q.H = H }
    c.p.w = Q.W; c.p.h = Q.H;
  }
  P.W = W; P.H = H; if (!outer || k === 1) return;
  for (const S of outer.others) for (const c of S.clips) {
    if (c.nest === outer.id) { mul(c, ['scale'], 1 / k); look(c, k); c.p.w = W; c.p.h = H }
    else { let u = c, n = 0; while (u.parent && n++ < 64) { const o = S.clips.find(q => q.id === u.parent); if (!o) break; if (o.nest === outer.id) { grow(c, k); break } u = o } }
  }
}
