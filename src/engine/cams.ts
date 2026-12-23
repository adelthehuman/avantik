// Multicâmera: cada pedaço do programa é um clipe de vídeo comum que sabe de que câmera veio. Trocar de câmera troca a mídia
// e mantém o instante gravado, então prévia, exportação, cortes e velocidade não precisam saber que isto existe. Só contas.
import { Clip, hasRamp, isA, ltAtSrc, onFrame, Project, rate, srcAt, srcSpan, uid } from './model';
import type { Cam } from './model';

export const CAMS_MAX = 9;
const clone = <T,>(o: T): T => JSON.parse(JSON.stringify(o)), E = 1e-4, r6 = (v: number) => +v.toFixed(6);
/** o que é do som e da montagem, não da imagem da câmera: fica no pedaço quando a câmera muda */
const OWN = ['mute', 'vol', 'fi', 'fo', 'voice', 'chMode', 'vari'];
export function normCams(raw: any): Record<string, Cam> | undefined {
  if (!raw || typeof raw !== 'object') return undefined; const out: Record<string, Cam> = {};
  for (const [id, q] of Object.entries<any>(raw)) { const A = Array.isArray(q?.angles) ? q.angles.filter((a: any) => a && typeof a.media === 'string' && isFinite(a.off) && a.p && typeof a.p === 'object') : []; if (A.length && A.length === q.angles.length) out[id] = { name: String(q.name || 'Multicam').slice(0, 120), angles: A.slice(0, CAMS_MAX).map((a: any) => ({ media: a.media, name: String(a.name || '').slice(0, 200), off: +a.off, p: a.p })) } }
  return Object.keys(out).length ? out : undefined;
}
/** a câmera deste pedaço. null: não é multicâmera, ou a mídia dele foi trocada depois */
export function camOf(P: Project, c: Clip | null | undefined): { cam: Cam; k: number } | null { const q = c?.cam, cam = q && P.cams?.[q.id]; return cam && c!.type === 'video' && cam.angles[q!.k]?.media === c!.media ? { cam, k: q!.k } : null }
/** mídias das câmeras em uso, mesmo as que não aparecem agora: sem elas não dá para trocar de câmera */
export function camMedia(P: Project, L: Clip[]): Set<string> { const out = new Set<string>(); for (const id of new Set(L.map(c => c.cam?.id))) for (const a of (id && P.cams?.[id]?.angles) || []) out.add(a.media); return out }
/** instante da mídia de outra câmera, no mesmo momento gravado */
export const camSrc = (cam: Cam, from: number, to: number, src: number) => src - cam.angles[from].off + cam.angles[to].off;
/** trecho do pedaço, em segundos desde o começo dele, que a câmera k gravou. null: nada */
export function camSpan(P: Project, c: Clip, k: number): [number, number] | null {
  const q = camOf(P, c), a = q?.cam.angles[k], end = a && P.media[a.media]?.dur; if (!q || !end) return null; const s = camSrc(q.cam, q.k, k, c.srcIn || 0), n = srcSpan(c);
  const lo = s < -E ? ltAtSrc(c, -s) : 0, hi = s + n > end + E ? ltAtSrc(c, end - s) : c.dur; return s > end - E || s + n < E || hi - lo < E ? null : [lo, hi];
}
/** troca a câmera do pedaço inteiro. A aparência vem do pedaço mais próximo dessa câmera, ou de como ela era ao montar */
export function setCam(P: Project, c: Clip, k: number) {
  const q = camOf(P, c); if (!q || q.k === k) return; const a = q.cam.angles[k];
  const near = P.clips.filter(o => o !== c && o.cam?.id === c.cam!.id && camOf(P, o)?.k === k).sort((x, y) => Math.abs(x.start - c.start) - Math.abs(y.start - c.start))[0], p = clone(near ? near.p : a.p);
  for (const o of OWN) if (o in c.p) p[o] = c.p[o]; else delete p[o]; if (c.name === q.cam.angles[q.k].name) c.name = a.name;
  c.srcIn = Math.max(0, r6(camSrc(q.cam, q.k, k, c.srcIn || 0))); c.media = a.media; c.p = p; c.kf = {}; c.cam = { id: c.cam!.id, k };
}
const plain = (c: Clip) => !hasRamp(c) && !c.proc?.length && !c.expr && !Object.values(c.kf).some(K => K?.length) && !c.fbBg && !c.fbFg;
/** junta dois pedaços seguidos da mesma câmera que são continuação um do outro. Devolve se juntou */
export function joinCams(P: Project, a: Clip | undefined, b: Clip | undefined): boolean {
  if (!a || !b || a === b || a.track !== b.track || a.cam?.id !== b.cam?.id || !camOf(P, a) || camOf(P, a)!.k !== camOf(P, b)?.k || Math.abs(a.start + a.dur - b.start) > E || rate(a) !== rate(b) || Math.abs(srcAt(a, a.dur) - (b.srcIn || 0)) > .6 / P.fps * rate(a)) return false;
  const face = (c: Clip) => { const { fi, fo, ...p } = c.p; return JSON.stringify(Object.entries(p).sort(([x], [y]) => x < y ? -1 : 1)) };
  if (!plain(a) || !plain(b) || b.trans || a.outA.k !== 'none' || b.inA.k !== 'none' || a.p.fo || b.p.fi || a.parent !== b.parent || face(a) !== face(b) || P.clips.some(o => o.parent === b.id)) return false;
  a.dur = r6(b.start + b.dur - a.start); if (!b.cam!.f) delete a.cam!.f; a.outA = b.outA; a.p.fo = b.p.fo; P.clips = P.clips.filter(o => o !== b); return true;
}
/**
 * Muda a câmera no pedaço `c`: de T em diante, com um corte ali, ou no pedaço inteiro (T nulo). `cut` divide um clipe e devolve a segunda metade.
 * Onde a câmera não gravou, fica a que estava. Devolve o pedaço mudado, ou o motivo
 */
export function switchCam(P: Project, c: Clip, k: number, T: number | null, cut: (c: Clip, at: number) => Clip): Clip | string {
  const q = camOf(P, c); if (!q) return 'This clip is not part of a multicam'; if (!q.cam.angles[k]) return `This multicam has ${q.cam.angles.length} cameras`; if (q.k === k) return c;
  const h = .5 / P.fps, end = c.start + c.dur, at = T === null || T < c.start + h ? c.start : onFrame(T, P.fps), S = camSpan(P, c, k); if (at > end - h) return 'Put the playhead inside a multicam clip';
  const a = S && Math.max(at, onFrame(Math.ceil((c.start + S[0]) * P.fps - .01) / P.fps, P.fps)), b = S && Math.min(end, onFrame(Math.floor((c.start + S[1]) * P.fps + .01) / P.fps, P.fps));
  if (a === null || b === null || (T !== null && a > at + h) || b - a < h) return `Camera ${k + 1} was not recording at this moment`;
  let live = c; if (a > c.start + h) live = cut(c, a); if (b < end - h) cut(live, b).cam!.f = true; setCam(P, live, k);
  const row = () => P.clips.filter(o => !isA(o) && o.track === live.track).sort((x, y) => x.start - y.start);
  for (let e = live.start + live.dur; ;) { // os pedaços que só tapavam buraco seguem a escolha, até onde ela gravou
    const n = row().find(o => Math.abs(o.start - e) < h), W = n?.cam?.f && n.cam.id === live.cam!.id && camOf(P, n) && n.cam.k !== k ? camSpan(P, n, k) : null; if (!n || !W || W[0] > h) break;
    const z = onFrame(Math.floor((n.start + W[1]) * P.fps + .01) / P.fps, P.fps), part = z < n.start + n.dur - h; if (z - n.start < h) break; if (part) cut(n, z); setCam(P, n, k); e = n.start + n.dur; if (part) break;
  }
  let L = row(), i = L.indexOf(live); if (joinCams(P, L[i - 1], live)) live = L[i - 1]; for (;;) { L = row(); i = L.indexOf(live); if (!joinCams(P, live, L[i + 1])) return live }
}

/** pedaços iniciais do programa e as câmeras, a partir de clipes já sincronizados. Não mexe no projeto. Texto: o motivo de não dar */
export function planCams(P: Project, V: Clip[]): { cam: Cam; parts: { k: number; start: number; dur: number; srcIn: number; f?: boolean }[]; from: Clip[] } | string {
  const L = V.filter(c => c.type === 'video').sort((a, b) => a.track - b.track || a.start - b.start), from: Clip[] = [], A: Cam['angles'] = [], span: [number, number][] = [];
  for (const c of L) {
    const m = c.media ? P.media[c.media] : null; if (!m?.dur || c.p.freeze) return 'Frozen frames and clips without a file cannot be a camera'; if (hasRamp(c) || rate(c) !== 1) return 'Set the clips back to normal speed first';
    const off = (c.srcIn || 0) - c.start; if (A.some(a => a.media === c.media && Math.abs(a.off - off) < 1 / P.fps)) continue; // outro pedaço da mesma câmera
    const p = clone(c.p); delete p.mute; A.push({ media: c.media!, name: c.name, off: r6(off), p }); from.push(c); span.push([-off, m.dur - off]);
  }
  if (A.length < 2) return 'Select the clips of at least two cameras'; if (A.length > CAMS_MAX) return `A multicam has ${CAMS_MAX} cameras at most`;
  const f = (v: number) => onFrame(Math.round(v * P.fps) / P.fps, P.fps), h = .5 / P.fps, end = f(Math.max(...L.map(c => c.start + c.dur))), parts: { k: number; start: number; dur: number; srcIn: number; f?: boolean }[] = [];
  if (!L.some((c, i) => L.some((o, j) => j > i && o.media !== c.media && o.start < c.start + c.dur - h && o.start + o.dur > c.start + h))) return 'The cameras do not overlap in time. Line them up first';
  for (let t = f(Math.min(...L.map(c => c.start))); t < end - h;) {
    const k = span.findIndex(([a, b]) => a <= t + 1e-3 && b >= t + 1 / P.fps - 1e-3); // a primeira que estava gravando
    if (k < 0) { const n = Math.min(...span.map(q => q[0]).filter(a => a > t)); if (!(n < end)) break; t = onFrame(Math.ceil(n * P.fps - .01) / P.fps, P.fps); continue }
    const e = Math.max(t + 1 / P.fps, Math.min(end, onFrame(Math.floor(span[k][1] * P.fps + .01) / P.fps, P.fps), ...span.slice(0, k).map(q => q[0]).filter(a => a > t + h).map(a => onFrame(Math.ceil(a * P.fps - .01) / P.fps, P.fps))));
    parts.push({ k, start: t, dur: r6(e - t), srcIn: Math.max(0, r6(t + A[k].off)), ...(k ? { f: true } : {}) }); t = onFrame(e, P.fps);
  }
  return { cam: { name: 'Multicam', angles: A }, parts, from };
}
/** o clipe de um pedaço: cópia do clipe da câmera, já sem animação, no trecho pedido */
export function camClip(from: Clip, id: string, q: { k: number; start: number; dur: number; srcIn: number; f?: boolean }, track: number): Clip {
  const c = clone(from); c.id = uid(); c.start = q.start; c.dur = q.dur; c.srcIn = q.srcIn; c.track = track; c.kf = {}; c.inA = { k: 'none', d: c.inA.d }; c.outA = { k: 'none', d: c.outA.d }; c.p.fi = 0; c.p.fo = 0; c.parent = null; c.cam = { id, k: q.k, ...(q.f ? { f: true } : {}) }; delete c.trans; delete c.fbBg; delete c.fbFg; delete c.proc; delete c.expr; return c;
}
