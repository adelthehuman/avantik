// Marcadores e trecho marcado (in e out) de uma timeline, e as batidas da música vistas na timeline. Só contas, sem tela.
import { Clip, clamp, ltAtSrc, marked, onFrame, Project, srcAt, srcSpan, uid } from './model';
import type { Beats, Marker } from './model';

export const MARK_COLORS: Record<string, string> = { yellow: '#ffd23f', red: '#ff5d6c', green: '#5fd38d', blue: '#5aa9ff', purple: '#a98bff', white: '#ffffff' };
const E = 1e-4;
/** o que veio do arquivo: sem tempo válido, sai; em ordem, sem dois no mesmo instante */
export function normMarks(raw: any): Marker[] | undefined {
  if (!Array.isArray(raw)) return undefined; const ids = new Set<string>(), out: Marker[] = [];
  for (const m of raw.slice(0, 5000)) {
    if (!m || typeof m.t !== 'number' || !isFinite(m.t) || m.t < 0) continue;
    let id = typeof m.id === 'string' && m.id.length <= 40 ? m.id : ''; if (!id || ids.has(id)) id = uid(); ids.add(id);
    out.push({ id, t: m.t, name: String(m.name ?? '').slice(0, 200), color: m.color in MARK_COLORS ? m.color : 'yellow' });
  }
  out.sort((a, b) => a.t - b.t); return out.length ? out : undefined;
}
export function normIo(raw: any): Project['io'] {
  if (!raw || typeof raw !== 'object') return undefined; const n = (v: any) => typeof v === 'number' && isFinite(v) && v >= 0 ? v : undefined;
  const a = n(raw.a), b = n(raw.b), o: { a?: number; b?: number } = {}; if (a !== undefined) o.a = a; if (b !== undefined && b > (a ?? 0)) o.b = b;
  return o.a === undefined && o.b === undefined ? undefined : o;
}
export function normBeats(raw: any): Beats | undefined {
  if (!raw || !Array.isArray(raw.t)) return undefined; const t = raw.t.filter((v: any) => typeof v === 'number' && isFinite(v) && v >= 0).slice(0, 20000).sort((a: number, b: number) => a - b);
  return t.length ? { bpm: +raw.bpm > 0 ? +raw.bpm : 0, t } : undefined;
}
type Timeline = Pick<Project, 'marks' | 'io'>;
/** põe um marcador; no mesmo quadro de outro, devolve o que já estava lá */
export function addMark(P: Timeline & { fps: number }, t: number, o: { name?: string; color?: string } = {}): { mark: Marker; fresh: boolean } {
  const at = onFrame(Math.max(0, Math.round(t * P.fps) / P.fps), P.fps), hit = P.marks?.find(m => Math.abs(m.t - at) < .5 / P.fps); if (hit) return { mark: hit, fresh: false };
  const mark: Marker = { id: uid(), t: at, name: (o.name || '').slice(0, 200), color: o.color && o.color in MARK_COLORS ? o.color : 'yellow' };
  P.marks = [...(P.marks || []), mark].sort((a, b) => a.t - b.t); return { mark, fresh: true };
}
export function dropMarks(P: Timeline, ids: Iterable<string>) { const S = new Set(ids); P.marks = P.marks?.filter(m => !S.has(m.id)); if (!P.marks?.length) delete P.marks }
/** o trecho [a, b) saiu da timeline inteira: quem estava dentro some, quem estava depois recua */
export function cutMarks(P: Timeline, a: number, b: number) {
  const d = b - a, map = (v: number) => v <= a + E ? v : v < b ? a : +(v - d).toFixed(6);
  if (P.marks) { P.marks = P.marks.filter(m => m.t < a - E || m.t >= b - E).map(m => ({ ...m, t: map(m.t) })); if (!P.marks.length) delete P.marks }
  if (P.io) { const io = normIo({ a: P.io.a === undefined ? undefined : map(P.io.a), b: P.io.b === undefined ? undefined : map(P.io.b) }); if (io && !(P.io.b !== undefined && io.b === undefined)) P.io = io; else delete P.io }
}
/** marca o começo ou o fim do trecho. O outro lado sai se ficar do lado errado */
export function setIo(P: Timeline, side: 'a' | 'b', t: number) {
  const o = { ...P.io }; o[side] = t; if (o.a !== undefined && o.b !== undefined && o.b <= o.a + E) delete o[side === 'a' ? 'b' : 'a'];
  if (o.a === undefined && !(o.b! > E)) { delete P.io; return } P.io = o;
}
/** o trecho a exportar, dentro da duração. null: não há trecho, ou ele é o vídeo inteiro */
export function ioRange(P: Timeline, total: number): [number, number] | null {
  if (!P.io) return null; const a = clamp(P.io.a ?? 0, 0, total), b = clamp(P.io.b ?? total, 0, total); return b - a > E && (a > E || b < total - E) ? [a, b] : null;
}

/** batidas do arquivo deste clipe que caem no trecho usado, em segundos desde o começo do clipe */
export function clipBeats(c: Clip, B: Beats | undefined): number[] {
  if (!B || c.p.freeze) return []; const s0 = c.srcIn || 0, s1 = srcAt(c, c.dur), out: number[] = [];
  for (const s of B.t) if (s >= s0 - E && s <= s1 + E) out.push(clamp(ltAtSrc(c, s - s0), 0, c.dur)); return out;
}
/** batidas na timeline, no quadro mais próximo e sem repetição. Clipe e pista mudos não contam */
export function beatTimes(P: Project, skip?: Set<string>): number[] {
  const S = new Set<number>(); for (const c of P.clips) {
    const B = c.media ? P.media[c.media]?.beats : undefined; if (!B || skip?.has(c.id) || c.p.mute || marked(P, c, 'mute')) continue;
    for (const l of clipBeats(c, B)) S.add(Math.round((c.start + l) * P.fps));
  }
  return [...S].sort((a, b) => a - b).map(f => onFrame(f / P.fps, P.fps));
}
/**
 * Novos começo e duração para clipes em sequência, com cada corte numa batida. `every`: de quantas em quantas batidas.
 * `reach(c)`: até quanto o clipe pode durar. Quem não alcança a batida certa para na última que alcança; sem nenhuma, fica com a duração que tinha
 */
export function beatPlan(L: Clip[], beats: number[], every: number, fps: number, reach: (c: Clip) => number): { id: string; start: number; dur: number; on: boolean }[] {
  const C = [...L].sort((a, b) => a.start - b.start), out: { id: string; start: number; dur: number; on: boolean }[] = [], half = .5 / fps; let at = C[0]?.start ?? 0;
  for (const c of C) {
    const next = beats.filter(b => b > at + half * 3), max = at + reach(c) + half, ok = next.slice(0, Math.max(1, every)).filter(b => b <= max), hit = ok[ok.length - 1], full = next.length >= every || !!hit;
    const end = hit !== undefined && full ? hit : onFrame(at + c.dur, fps); out.push({ id: c.id, start: at, dur: +(end - at).toFixed(6), on: hit !== undefined }); at = end;
  }
  return out;
}
/** quanto o clipe pode durar daqui em diante, na velocidade dele */
export function reachOf(c: Clip, mediaDur: number | undefined): number {
  if (c.type !== 'video' || c.p.freeze || !mediaDur) return c.type === 'video' && !c.p.freeze ? c.dur : 1e9;
  const left = mediaDur - (c.srcIn || 0); return c.ramp ? c.dur : Math.max(c.dur, left / (srcSpan(c) / c.dur));
}
