// Corte de um trecho em todas as pistas, com o espaço fechado. Usado por Q e W (app.ts) e pela conexão com o Claude (mcp.ts).
import { Clip, isA, Key, Project, rate, uid } from '../engine/model';

const E = 1e-4, r6 = (v: number) => +v.toFixed(6), clone = <T,>(o: T): T => JSON.parse(JSON.stringify(o));
/** texto ou imagem de capa: até 0,2 s, no primeiro instante do vídeo */
export const isCover = (c: Clip) => !c.up && c.start < 1e-6 && c.dur <= .2 + 1e-6 && !isA(c) && c.type !== 'video';
/** de onde vem o conteúdo: o arquivo ou o aninhado */
export const source = (c: Clip) => c.media || c.nest || '';
export const hasSource = (c: Clip) => c.type === 'video' || c.type === 'audio' || c.type === 'nest';
/** tempo que já está num quadro inteiro: arredonda para baixo, para o fim de um clipe e o começo do seguinte darem o mesmo número e nenhum quadro ficar vazio */
export const onFrame = (v: number, fps: number) => { const k = Math.round(v * fps) / fps; return Math.abs(v - k) < 1e-3 ? Math.floor(k * 1e6 + 1e-3) / 1e6 : r6(v) };

interface Opts {
  /** o clipe que manda no corte: nunca conta como capa */ main?: Clip | null;
  /** perde o mesmo trecho do arquivo, como a fala. Os outros só encurtam e seguem contínuos */ synced(c: Clip): boolean;
  locked(c: Clip): boolean; reparent(c: Clip, pid: string | null): void;
}
/** o que aconteceu com os clipes que estavam dentro do trecho, por id */
export interface CutReport { gone: Clip[]; split: string[]; short: string[] }
/** tira [a, b] da timeline aberta e puxa tudo o que vem depois. Pistas travadas não mudam */
export function cutRange(P: Project, a: number, b: number, o: Opts): CutReport {
  a = onFrame(a, P.fps); b = onFrame(b, P.fps);
  const d = b - a, at = (v: number) => onFrame(v, P.fps), map = (v: number) => v <= a ? v : v < b ? a : v - d;
  const gone = new Set<string>(), add: Clip[] = [], split: string[] = [], short: string[] = [], covers = P.clips.filter(c => c !== o.main && isCover(c));
  const cutIn = (c: Clip, n: number) => { c.start = r6(c.start + n); c.dur = r6(c.dur - n); c.srcIn = r6((c.srcIn || 0) + n * rate(c)); for (const K of Object.values(c.kf)) for (const q of K) q.t = r6(q.t - n) };
  for (const c of P.clips) {
    const s = c.start, e = s + c.dur; if (o.locked(c) || e <= a + E || (covers.includes(c) && a < E)) continue;
    if (s >= b - E) { c.start = at(s - d); c.dur = r6(at(e - d) - c.start); continue }
    if (o.synced(c)) {
      const L = a - s > E, R = e - b > E; if (!L && !R) { gone.add(c.id); continue }
      const r = R ? (L ? clone(c) : c) : null;
      if (r) { cutIn(r, b - s); r.start = a; r.dur = r6(at(e - d) - a); if (L) { r.id = uid(); r.inA = { k: 'none', d: r.inA.d }; r.p.fi = 0; add.push(r); split.push(c.id, r.id) } else short.push(c.id) }
      if (L) { c.dur = r6(a - s); if (R) { c.outA = { k: 'none', d: c.outA.d }; c.p.fo = 0 } else short.push(c.id) } continue;
    }
    const ns = map(s), ne = map(e); if (ne - ns < E) { gone.add(c.id); continue }
    if (s < a - E) for (const k in c.kf) { const K = new Map<number, Key>(); for (const q of c.kf[k]) { const v = r6(map(s + q.t) - s); K.set(v, { ...q, t: v }) } c.kf[k] = [...K.values()] }
    c.start = at(ns); c.dur = r6(at(ne) - c.start); short.push(c.id);
  }
  const out = P.clips.filter(c => gone.has(c.id));
  for (const ch of P.clips.filter(c => c.parent && gone.has(c.parent) && !gone.has(c.id))) o.reparent(ch, null);
  P.clips = P.clips.filter(c => !gone.has(c.id)).concat(add);
  for (const v of covers) for (const c of P.clips) if (c !== v && !isA(c) && c.track === v.track && c.start < v.dur - E) { c.dur = r6(c.start + c.dur - v.dur); c.start = v.dur } // a capa continua no primeiro quadro
  out.push(...P.clips.filter(c => c.dur <= E)); P.clips = P.clips.filter(c => c.dur > E);
  return { gone: out, split, short };
}
