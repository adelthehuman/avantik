// Ligação com a primeira pista de vídeo e o encaixe sem buracos. Puro: o editor aplica, o teste confere.
import { Clip, isA, onFrame, Project } from '../engine/model';

export const EPS = 1e-4;
/** V1 é a pista de vídeo de índice 0, desenhada embaixo, com o rótulo V1 */
export const isV1 = (c: Clip) => !isA(c) && c.track === 0;
export const v1HasMedia = (clips: Clip[]) => clips.some(c => isV1(c) && !!c.media);

/** clipes de outras pistas cujo início cai em [start, end). O fim é exclusivo: quem começa no corte pertence ao trecho seguinte. */
export function followersIn(clips: Clip[], start: number, end: number, skip?: Set<string>): Clip[] {
  if (!(end > start + EPS)) return [];
  return clips.filter(o => {
    if (skip?.has(o.id) || isV1(o)) return false;
    return o.start >= start - EPS && o.start < end - EPS;
  });
}
/** o mesmo teste no trecho inteiro do clipe, sem contar o próprio clipe */
export function followersOf(clips: Clip[], c: { id: string; start: number; dur: number }, skip?: Set<string>): Clip[] {
  const s = skip ? new Set(skip) : new Set<string>();
  s.add(c.id);
  return followersIn(clips, c.start, c.start + c.dur, s);
}

export interface Place { start: number; dur: number; track: number }
const startOf = (c: Clip, base: Map<string, number>) => base.get(c.id) ?? c.start;

/**
 * Novos inícios da V1, já emendados a partir do zero. `moving` é um bloco contíguo, na ordem original.
 * `at` é o instante do soltar: entra antes do clipe cujo meio está à frente desse instante. `at < 0` só emenda a ordem atual.
 * Pista travada não anda; o cursor pula por cima dela.
 */
export function packedTargets(clips: Clip[], moving: string[], at: number, fps: number, base: Map<string, number>, locked: (c: Clip) => boolean): Map<string, number> {
  const v1 = clips.filter(isV1), move = new Set(moving);
  // aceita também clipes vindos de outra pista de vídeo sendo arrastados para o meio da V1
  const block = moving.map(id => clips.find(c => c.id === id && !isA(c))).filter((c): c is Clip => !!c);
  const others = v1.filter(c => !move.has(c.id)).sort((a, b) => startOf(a, base) - startOf(b, base) || a.id.localeCompare(b.id));
  let seq: Clip[];
  if (at < 0 || !block.length) seq = [...v1].sort((a, b) => startOf(a, base) - startOf(b, base) || a.id.localeCompare(b.id));
  else {
    const i = others.findIndex(c => at < startOf(c, base) + c.dur / 2);
    const idx = i < 0 ? others.length : i;
    seq = [...others.slice(0, idx), ...block, ...others.slice(idx)];
  }
  const out = new Map<string, number>();
  let t = 0;
  for (const c of seq) {
    const home = startOf(c, base);
    if (locked(c)) { t = Math.max(t, home + c.dur); continue }
    let s = t;
    for (const k of seq) {
      if (k === c || !locked(k)) continue;
      const ks = startOf(k, base);
      if (s < ks + k.dur - EPS && s + c.dur > ks + EPS) s = ks + k.dur;
    }
    s = onFrame(Math.max(0, s), fps);
    out.set(c.id, s);
    t = s + c.dur;
  }
  return out;
}

/**
 * Com a V1 sem o modo de emendar: quem cruza [at, at+dur) e tudo o que começa nesse primeiro clipe ou depois
 * anda para a frente o bastante para o clipe novo caber. `'fit'` cabe sem mover. `'blocked'` esbarra numa pista travada.
 */
export function rippleTargets(clips: Clip[], at: number, dur: number, ignore: Set<string>, locked: (c: Clip) => boolean, fps: number): Map<string, number> | 'fit' | 'blocked' {
  const v1 = clips.filter(c => isV1(c) && !ignore.has(c.id)).sort((a, b) => a.start - b.start || a.id.localeCompare(b.id));
  const end = at + dur;
  const blockers = v1.filter(c => c.start < end - EPS && c.start + c.dur > at + EPS);
  if (!blockers.length) return 'fit';
  const first = blockers[0], delta = end - first.start;
  if (delta <= EPS) return 'fit';
  const movers = v1.filter(c => c.start >= first.start - EPS);
  if (movers.some(locked)) return 'blocked';
  const out = new Map<string, number>();
  for (const c of movers) out.set(c.id, onFrame(c.start + delta, fps));
  return out;
}

export interface MoveOpts { link: boolean; locked(c: Clip): boolean }
/**
 * Leva os clipes da V1 para `targets`. Com a ligação ligada, quem começa no trecho original anda o mesmo tanto.
 * O trecho original vem de `base`, não do início já mudado. Devolve os seguidores que andaram.
 */
export function applyV1Moves(P: Project, targets: Map<string, number>, o: MoveOpts, base: Map<string, Place>): Set<string> {
  const moved = new Set<string>();
  if (o.link) for (const [id, to] of targets) {
    const b = base.get(id); if (!b || b.track !== 0) continue; // só clipes que já estavam na V1 levam seus seguidores
    const delta = to - b.start; if (Math.abs(delta) < EPS) continue;
    for (const f of followersIn(P.clips, b.start, b.start + b.dur, new Set([id]))) {
      if (o.locked(f) || moved.has(f.id) || targets.has(f.id)) continue;
      const fb = base.get(f.id);
      f.start = onFrame((fb?.start ?? f.start) + delta, P.fps);
      if (fb) f.track = fb.track;
      moved.add(f.id);
    }
  }
  for (const [id, to] of targets) {
    const c = P.clips.find(x => x.id === id); if (!c) continue;
    c.start = to;
    if (!isA(c)) c.track = 0;
  }
  return moved;
}

/** seguidor que ficou em cima de outro clipe da mesma pista vai para a pista que `park` escolher */
export function relieve(P: Project, ids: Set<string>, park: (c: Clip) => number, locked: (c: Clip) => boolean): void {
  for (const id of ids) {
    const c = P.clips.find(x => x.id === id); if (!c || locked(c)) continue;
    const hit = P.clips.some(o => o !== c && isA(o) === isA(c) && o.track === c.track && c.start < o.start + o.dur - EPS && c.start + c.dur > o.start + EPS);
    if (hit) c.track = park(c);
  }
}
