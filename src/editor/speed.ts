// Velocidade de um clipe de vídeo ou áudio. Ele encurta ou estica; se for a base da timeline, o resto acompanha, para legendas e artes
// continuarem em cima da mesma fala. Usado pelo painel (app.ts) e pela conexão com o Claude (mcp.ts).
import { Clip, isA, Key, onFrame, Project, rate, SPEED } from '../engine/model';
import { hasSource, isCover, source } from './cut';

const E = 1e-4, r6 = (v: number) => +v.toFixed(6);
export const canSpeed = (c: Clip) => c.type === 'video' || c.type === 'audio';
const over = (a: Clip, b: Clip) => a.start < b.start + b.dur - E && a.start + a.dur > b.start + E;
/** o vídeo de baixo em toda a duração dele; sem vídeo nenhum ali, o áudio de baixo */
const isBase = (P: Project, c: Clip) => {
  const L = P.clips.filter(o => o !== c && over(o, c)); if (c.type === 'video') return !L.some(o => o.type === 'video' && o.track < c.track);
  return !L.some(o => o.type === 'video' || o.type === 'nest' || (o.type === 'audio' && o.track < c.track));
};
interface Opts {
  locked(c: Clip): boolean; /** cabe no arquivo: duração máxima do conteúdo, em segundos da mídia */ length(c: Clip): number;
  overlap(track: number, s: number, d: number, ex: string, au: boolean): boolean; freeTrack(s: number, d: number, ex: string, au: boolean): number; reparent(c: Clip, pid: string | null): void;
}
/** com quem o clipe muda junto: o som separado dele, ou a voz de outro arquivo cortada igual */
const partners = (P: Project, c: Clip, o: Opts) => P.clips.filter(q => q !== c && canSpeed(q) && !o.locked(q) && Math.abs(q.start - c.start) < .5 / P.fps && Math.abs(q.start + q.dur - c.start - c.dur) < .5 / P.fps && (source(q) === source(c) || q.type === 'audio' || c.type === 'audio'));
/** `moved`: o resto da timeline acompanhou. `loose`: trechos do mesmo arquivo, por cima, que ficaram na velocidade antiga */
export interface SpeedReport { done: Clip[]; moved: boolean; loose: Clip[]; gone: Clip[] }
/** quem muda junto, e se o resto da timeline acompanha */
export function speedPlan(P: Project, c: Clip, o: Opts) { const G = [c, ...partners(P, c, o)]; return { G, base: G.find(q => isBase(P, q)) || null } }

export function setSpeed(P: Project, ids: string[], v: number, o: Opts): SpeedReport {
  const R: SpeedReport = { done: [], moved: false, loose: [], gone: [] }, want = r6(Math.max(SPEED[0], Math.min(SPEED[1], v))), seen = new Set<string>();
  // do fim para o começo: um clipe não muda o tempo dos que faltam
  for (const c of ids.map(id => P.clips.find(c => c.id === id)!).filter(c => c && canSpeed(c)).sort((x, y) => y.start - x.start)) {
    if (seen.has(c.id) || !P.clips.includes(c)) continue; const { G, base } = speedPlan(P, c, o), a = c.start, b = r6(a + c.dur), r = rate(c) / want; G.forEach(q => seen.add(q.id));
    let n = Math.max(onFrame(a + 1 / P.fps, P.fps), onFrame(Math.round((a + (b - a) * r) * P.fps) / P.fps, P.fps));
    // arredondar para cima não pode pedir mais do que o arquivo tem
    if (G.some(q => (q.srcIn || 0) + q.dur * rate(q) <= o.length(q) + E && (q.srcIn || 0) + (n - a) * rate(q) / r > o.length(q) + E)) n = Math.max(onFrame(a + 1 / P.fps, P.fps), onFrame(n - 1 / P.fps, P.fps));
    const k = (n - a) / (b - a), map = (t: number) => t <= a ? t : t < b ? a + (t - a) * k : t - b + n, at = (t: number) => onFrame(t, P.fps);
    const warp = (q: Clip, s: number) => { for (const p in q.kf) { const K = new Map<number, Key>(); for (const z of q.kf[p]) { const t = r6(map(s + z.t) - map(s)); K.set(t, { ...z, t }) } q.kf[p] = [...K.values()] } };
    for (const q of G) { const s = q.start, e = s + q.dur, sp = r6(rate(q) / r); warp(q, s); q.start = s; q.dur = r6((Math.abs(e - b) < E ? n : map(e)) - s); if (Math.abs(sp - 1) < 1e-6) delete q.speed; else q.speed = sp; R.done.push(q) }
    if (!base) { for (const q of G) if (o.overlap(q.track, q.start, q.dur, q.id, isA(q))) q.track = o.freeTrack(q.start, q.dur, q.id, isA(q)); continue }
    R.moved = true; const whole: Clip[] = [];
    for (const q of P.clips) {
      const s = q.start, e = r6(s + q.dur); if (G.includes(q) || o.locked(q) || e <= a + E || (isCover(q) && a < E)) continue;
      if (s >= b - E) { q.start = at(map(s)); q.dur = r6(at(map(e)) - q.start); continue }
      if (hasSource(q) && source(q) === source(c)) R.loose.push(q); warp(q, s); q.start = at(map(s));
      if (q.type === 'audio' && s > a - E) { whole.push(q); continue } // efeito sonoro: muda de lugar, não de tamanho
      q.dur = r6(at(map(e)) - q.start);
      if (hasSource(q) && q.dur > e - s) q.dur = Math.max(r6(e - s), Math.min(q.dur, r6(Math.floor((o.length(q) - (q.srcIn || 0)) / rate(q) * P.fps + E) / P.fps))); // não há mais conteúdo para esticar
    }
    for (const q of whole) { const nx = Math.min(...P.clips.filter(x => x !== q && isA(x) && x.track === q.track && x.start >= q.start - E && !(whole.includes(x) && P.clips.indexOf(x) < P.clips.indexOf(q) && x.start <= q.start + E)).map(x => x.start)); q.dur = Math.min(q.dur, r6(nx - q.start)) }
    const gone = P.clips.filter(q => q.dur <= E); for (const ch of P.clips) if (ch.parent && gone.some(g => g.id === ch.parent) && !gone.includes(ch)) o.reparent(ch, null);
    R.gone.push(...gone); P.clips = P.clips.filter(q => !gone.includes(q));
  }
  return R;
}
