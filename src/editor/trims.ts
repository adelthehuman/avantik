// Slip, slide e roll: mudam o conteúdo de um clipe ou um corte sem mexer no resto. Só contas: o editor e o MCP aplicam.
import { Clip, hasRamp, isA, onFrame, rampIntegral, rate, sliceRamp, srcSpan } from '../engine/model';

/** quadros por segundo e até onde vai a mídia do clipe (1e9: sem limite) */
export interface Reel { fps: number; len(c: Clip): number }
export type Trim = 'slip' | 'slide' | 'roll';
const r6 = (v: number) => +v.toFixed(6), timed = (c: Clip) => (c.type === 'video' || c.type === 'audio' || c.type === 'nest') && !c.p.freeze;
const headSpeed = (c: Clip) => hasRamp(c) ? Math.max(.01, +c.ramp![0].v) : rate(c), tailSpeed = (c: Clip) => hasRamp(c) ? Math.max(.01, +c.ramp![c.ramp!.length - 1].v) : rate(c);
/** quanto o começo pode recuar e quanto o fim pode avançar, pela mídia que sobra */
const before = (c: Clip) => timed(c) ? Math.max(0, (c.srcIn || 0) / headSpeed(c)) : 1e9;
const after = (c: Clip, R: Reel) => timed(c) ? Math.max(0, (R.len(c) - (c.srcIn || 0) - srcSpan(c)) / tailSpeed(c)) : 1e9;
/** o começo anda d segundos (para a frente encurta). O fim e o que aparece em cada instante ficam no lugar */
export function moveIn(c: Clip, d: number, fps: number) {
  const end = onFrame(c.start + c.dur, fps), s = onFrame(c.start + d, fps), k = s - c.start;
  if (timed(c)) { c.srcIn = Math.max(0, r6((c.srcIn || 0) + (hasRamp(c) ? rampIntegral(c.ramp!, k) : k * rate(c)))); if (hasRamp(c)) c.ramp = sliceRamp(c.ramp!, k, c.dur) }
  c.start = s; c.dur = r6(end - s); for (const K of Object.values(c.kf)) for (const q of K) q.t = r6(q.t - k);
}
/** o fim anda d segundos */
export function moveOut(c: Clip, d: number, fps: number) { c.dur = r6(onFrame(c.start + c.dur + d, fps) - c.start); if (hasRamp(c)) c.ramp = sliceRamp(c.ramp!, 0, c.dur) }

/** vizinhos na mesma pista. `cut`: encostam no clipe; senão, há um vão entre eles */
export function beside(L: Clip[], c: Clip, fps: number): { prev?: Clip; next?: Clip; cutA: boolean; cutB: boolean } {
  const h = .5 / fps, row = L.filter(o => o !== c && isA(o) === isA(c) && o.track === c.track), end = c.start + c.dur;
  const prev = row.filter(o => o.start < c.start).sort((a, b) => b.start + b.dur - a.start - a.dur)[0], next = row.filter(o => o.start >= c.start && o.start + o.dur > end - h).sort((a, b) => a.start - b.start)[0];
  return { prev, next, cutA: !!prev && prev.start + prev.dur > c.start - h, cutB: !!next && next.start < end + h };
}
const whole = (lo: number, hi: number, fps: number): [number, number] => [Math.min(0, Math.ceil(lo * fps - 1e-3) / fps), Math.max(0, Math.floor(hi * fps + 1e-3) / fps)];

/** os limites de cada gesto, em segundos da timeline, ou o motivo de não dar */
export function slipRange(c: Clip, R: Reel): [number, number] | string {
  if (!timed(c)) return c.type === 'video' ? 'A frozen frame has no other content to show' : 'Only video, audio and nests have content to slip';
  const v = srcSpan(c) / c.dur, r = whole(-Math.max(0, R.len(c) - (c.srcIn || 0) - srcSpan(c)) / v, (c.srcIn || 0) / v, R.fps); return r[1] - r[0] < .5 / R.fps ? 'This clip already uses its whole file, so there is nothing to slip' : r;
}
export function slideRange(L: Clip[], c: Clip, R: Reel): [number, number] | string {
  const { prev, next, cutA, cutB } = beside(L, c, R.fps), F = 1 / R.fps; if (!cutA && !cutB) return 'Slide needs a clip touching this one on the same track';
  const lo = Math.min(cutA ? prev!.dur - F : c.start - (prev ? prev.start + prev.dur : 0), cutB ? before(next!) : 1e9), hi = Math.min(cutA ? after(prev!, R) : 1e9, cutB ? next!.dur - F : next ? next.start - c.start - c.dur : 1e9); return whole(-lo, hi, R.fps);
}
export const rollRange = (a: Clip, b: Clip, R: Reel): [number, number] => whole(-Math.min(a.dur - 1 / R.fps, before(b)), Math.min(after(a, R), b.dur - 1 / R.fps), R.fps);

/** o conteúdo anda d segundos para a frente dentro do clipe: arrastar para a direita mostra o que vinha antes */
export function slip(c: Clip, d: number) { c.srcIn = Math.max(0, r6((c.srcIn || 0) - d * srcSpan(c) / c.dur)) }
export function slide(L: Clip[], c: Clip, d: number, fps: number) { const { prev, next, cutA, cutB } = beside(L, c, fps); if (cutA) moveOut(prev!, d, fps); if (cutB) moveIn(next!, d, fps); c.start = onFrame(c.start + d, fps) }
export function roll(a: Clip, b: Clip, d: number, fps: number) { moveOut(a, d, fps); moveIn(b, d, fps) }
/** guarda estes clipes como estão, para refazer a conta do começo a cada movimento */
export function hold(L: Clip[]) {
  const S = L.map(c => ({ c, s: c.start, d: c.dur, i: c.srcIn, kf: JSON.stringify(c.kf), r: c.ramp ? JSON.stringify(c.ramp) : '' }));
  return () => { for (const q of S) { q.c.start = q.s; q.c.dur = q.d; q.c.srcIn = q.i; q.c.kf = JSON.parse(q.kf); if (q.r) q.c.ramp = JSON.parse(q.r) } };
}
