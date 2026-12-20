// Velocidade de um clipe de vídeo ou áudio (constante ou rampa com curva). Ele encurta ou estica; se for a base da timeline, o resto acompanha,
// para legendas e artes continuarem em cima da mesma fala. Usado pelo painel (app.ts) e pela conexão com o Claude (mcp.ts).
import { Clip, hasRamp, isA, Key, ltAtSrc, onFrame, Project, rampAvg, rate, SPEED, speedAt, srcAt, srcSpan } from '../engine/model';
import { hasSource, isCover, source } from './cut';

const E = 1e-4, r6 = (v: number) => +v.toFixed(6), clone = <T,>(o: T): T => JSON.parse(JSON.stringify(o));
export const canSpeed = (c: Clip) => c.type === 'video' || c.type === 'audio';
const over = (a: Clip, b: Clip) => a.start < b.start + b.dur - E && a.start + a.dur > b.start + E;
/** o vídeo de baixo em toda a duração dele; sem vídeo nenhum ali, o áudio de baixo */
const isBase = (P: Project, c: Clip) => {
  const L = P.clips.filter(o => o !== c && over(o, c)); if (c.type === 'video') return !L.some(o => o.type === 'video' && o.track < c.track);
  return !L.some(o => o.type === 'video' || o.type === 'nest' || (o.type === 'audio' && o.track < c.track));
};
export interface SpeedOpts {
  locked(c: Clip): boolean; /** cabe no arquivo: duração máxima do conteúdo, em segundos da mídia */ length(c: Clip): number;
  overlap(track: number, s: number, d: number, ex: string, au: boolean): boolean; freeTrack(s: number, d: number, ex: string, au: boolean): number; reparent(c: Clip, pid: string | null): void;
}
/** com quem o clipe muda junto: o som separado dele, ou a voz de outro arquivo cortada igual */
const partners = (P: Project, c: Clip, o: SpeedOpts) => P.clips.filter(q => q !== c && canSpeed(q) && !o.locked(q) && Math.abs(q.start - c.start) < .5 / P.fps && Math.abs(q.start + q.dur - c.start - c.dur) < .5 / P.fps && (source(q) === source(c) || q.type === 'audio' || c.type === 'audio'));
/** `moved`: o resto da timeline acompanhou. `loose`: trechos do mesmo arquivo, por cima, que ficaram na velocidade antiga */
export interface SpeedReport { done: Clip[]; moved: boolean; loose: Clip[]; gone: Clip[] }
/** quem muda junto, e se o resto da timeline acompanha */
export function speedPlan(P: Project, c: Clip, o: SpeedOpts) { const G = [c, ...partners(P, c, o)]; return { G, base: G.find(q => isBase(P, q)) || null } }

/** remapeia keyframes de `q` usando `map` (timeline → nova timeline) */
const warpClip = (q: Clip, s: number, map: (t: number) => number) => {
  for (const p in q.kf) {
    const K = new Map<number, Key>();
    for (const z of q.kf[p]) { const t = r6(map(s + z.t) - map(s)); K.set(t, { ...z, t }) }
    q.kf[p] = [...K.values()];
  }
};
/** aplica o deslocamento de uma mudança de tempo (constante ou rampa) ao resto da timeline quando `base` muda */
function rippleTimeline(P: Project, c: Clip, G: Clip[], a: number, b: number, map: (t: number) => number, o: SpeedOpts, R: SpeedReport) {
  const at = (t: number) => onFrame(t, P.fps), whole: Clip[] = [];
  R.moved = true;
  for (const q of P.clips) {
    const s = q.start, e = r6(s + q.dur); if (G.includes(q) || o.locked(q) || e <= a + E || (isCover(q) && a < E)) continue;
    if (s >= b - E) { q.start = at(map(s)); q.dur = r6(at(map(e)) - q.start); continue }
    if (hasSource(q) && source(q) === source(c)) R.loose.push(q);
    warpClip(q, s, map); q.start = at(map(s));
    if (q.type === 'audio' && s > a - E) { whole.push(q); continue } // efeito sonoro: muda de lugar, não de tamanho
    q.dur = r6(at(map(e)) - q.start);
    if (hasSource(q) && q.dur > e - s) {
      const rem = o.length(q) - (q.srcIn || 0);
      const maxD = hasRamp(q) ? ltAtSrc(q, rem) : rem / rate(q);
      q.dur = Math.max(r6(e - s), Math.min(q.dur, r6(Math.floor(maxD * P.fps + E) / P.fps))); // não há mais conteúdo para esticar
    }
  }
  for (const q of whole) { const nx = Math.min(...P.clips.filter(x => x !== q && isA(x) && x.track === q.track && x.start >= q.start - E && !(whole.includes(x) && P.clips.indexOf(x) < P.clips.indexOf(q) && x.start <= q.start + E)).map(x => x.start)); q.dur = Math.min(q.dur, r6(nx - q.start)) }
  const gone = P.clips.filter(q => q.dur <= E); for (const ch of P.clips) if (ch.parent && gone.some(g => g.id === ch.parent) && !gone.includes(ch)) o.reparent(ch, null);
  R.gone.push(...gone); P.clips = P.clips.filter(q => !gone.includes(q));
}

export function setSpeed(P: Project, ids: string[], v: number, o: SpeedOpts): SpeedReport {
  const R: SpeedReport = { done: [], moved: false, loose: [], gone: [] }, want = r6(Math.max(SPEED[0], Math.min(SPEED[1], v))), seen = new Set<string>();
  // do fim para o começo: um clipe não muda o tempo dos que faltam
  for (const c of ids.map(id => P.clips.find(c => c.id === id)!).filter(c => c && canSpeed(c)).sort((x, y) => y.start - x.start)) {
    if (seen.has(c.id) || !P.clips.includes(c)) continue; const { G, base } = speedPlan(P, c, o), a = c.start, b = r6(a + c.dur), oldSpan = srcSpan(c), oldAvg = oldSpan / Math.max(1e-6, c.dur), r = oldAvg / want; G.forEach(q => seen.add(q.id));
    let n = Math.max(onFrame(a + 1 / P.fps, P.fps), onFrame(Math.round((a + oldSpan / want) * P.fps) / P.fps, P.fps));
    // arredondar para cima não pode pedir mais do que o arquivo tem
    if (G.some(q => (q.srcIn || 0) + srcSpan(q) <= o.length(q) + E && (q.srcIn || 0) + (n - a) * (srcSpan(q) / Math.max(1e-6, q.dur)) / r > o.length(q) + E)) n = Math.max(onFrame(a + 1 / P.fps, P.fps), onFrame(n - 1 / P.fps, P.fps));
    const oldRef: Clip = { ...c, ramp: c.ramp ? clone(c.ramp) : undefined }, newDur = r6(n - a), newSpan = newDur * want;
    const map = (t: number) => {
      if (t <= a) return t;
      if (t >= b) return t - b + n;
      if (!hasRamp(oldRef)) return a + (t - a) * (newDur / Math.max(1e-6, b - a));
      const u = (srcAt(oldRef, t - a) - (oldRef.srcIn || 0)) / Math.max(1e-6, oldSpan);
      return a + u * newDur;
    };
    for (const q of G) {
      const s = q.start, e = s + q.dur, qAvg = srcSpan(q) / Math.max(1e-6, q.dur), sp = r6(qAvg / r);
      warpClip(q, s, map); q.start = s; q.dur = r6((Math.abs(e - b) < E ? n : map(e)) - s);
      delete q.ramp;
      if (Math.abs(sp - 1) < 1e-6) delete q.speed; else q.speed = sp;
      void newSpan;
      R.done.push(q);
    }
    if (!base) { for (const q of G) if (o.overlap(q.track, q.start, q.dur, q.id, isA(q))) q.track = o.freeTrack(q.start, q.dur, q.id, isA(q)); continue }
    rippleTimeline(P, c, G, a, b, map, o, R);
  }
  return R;
}

/** aplica uma rampa de velocidade (curva com tempos normalizados em [0, 1]) nos clipes e seus parceiros.
 *  Quando `keepDur` é falso (padrão), ajusta a duração do clipe para preservar exatamente o mesmo trecho da mídia original. */
export function setRamp(P: Project, ids: string[], normCurve: Key[] | null, o: SpeedOpts, keepDur = false): SpeedReport {
  if (!normCurve || normCurve.length < 2) return setSpeed(P, ids, 1, o);
  const R: SpeedReport = { done: [], moved: false, loose: [], gone: [] }, seen = new Set<string>();
  const avg = rampAvg(normCurve, 1);
  for (const c of ids.map(id => P.clips.find(c => c.id === id)!).filter(c => c && canSpeed(c)).sort((x, y) => y.start - x.start)) {
    if (seen.has(c.id) || !P.clips.includes(c)) continue;
    const { G, base } = speedPlan(P, c, o), a = c.start, b = r6(a + c.dur), oldSpan = srcSpan(c);
    G.forEach(q => seen.add(q.id));
    let n = keepDur ? b : Math.max(onFrame(a + 1 / P.fps, P.fps), onFrame(Math.round((a + oldSpan / avg) * P.fps) / P.fps, P.fps));
    // não deixa ultrapassar o fim da mídia original
    const mkFor = (dur: number): Key[] => normCurve.map((k, i) => ({ ...k, t: i === 0 ? 0 : i === normCurve.length - 1 ? r6(dur) : r6(k.t * dur) }));
    if (G.some(q => (q.srcIn || 0) + srcSpan(q) <= o.length(q) + E && (q.srcIn || 0) + (n - a) * avg > o.length(q) + E)) {
      const lim = Math.min(...G.map(q => Math.max(0, o.length(q) - (q.srcIn || 0)) / avg));
      n = Math.max(onFrame(a + 1 / P.fps, P.fps), onFrame(Math.min(n - 1 / P.fps, a + Math.floor(lim * P.fps) / P.fps), P.fps));
    }
    const newDur = r6(n - a), ramp = mkFor(newDur);
    const oldRef: Clip = { ...c, ramp: c.ramp ? clone(c.ramp) : undefined };
    const newRef: Clip = { ...c, dur: newDur, ramp };
    const newSpan = srcSpan(newRef), spanScale = newSpan / Math.max(1e-6, oldSpan);
    const map = (t: number) => {
      if (t <= a) return t;
      if (t >= b) return t - b + n;
      const d = (srcAt(oldRef, t - a) - (oldRef.srcIn || 0)) * spanScale;
      return a + ltAtSrc(newRef, d);
    };
    for (const q of G) {
      const s = q.start, e = s + q.dur;
      warpClip(q, s, map); q.start = s; q.dur = r6((Math.abs(e - b) < E ? n : map(e)) - s);
      delete q.speed; q.ramp = clone(mkFor(q.dur));
      R.done.push(q);
    }
    if (!base) { for (const q of G) if (o.overlap(q.track, q.start, q.dur, q.id, isA(q))) q.track = o.freeTrack(q.start, q.dur, q.id, isA(q)); continue }
    rippleTimeline(P, c, G, a, b, map, o, R);
  }
  return R;
}

/** duração estimada (em segundos) que um clipe terá com uma rampa normalizada [0, 1] preservando o trecho da mídia */
export function rampDurationFor(c: Clip, normCurve: Key[], fps: number): number {
  const avg = rampAvg(normCurve, 1);
  return Math.max(1 / fps, Math.round(srcSpan(c) / avg * fps) / fps);
}
export { speedAt };
