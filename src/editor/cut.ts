// Corte de um trecho em todas as pistas, com o espaço fechado. Usado pela conexão com o Claude (mcp.ts) e pelo painel Transcript. Q e W só aparam (trimTo, em app.ts).
import { Clip, hasRamp, isA, Key, onFrame, Project, sliceRamp, srcAt, uid } from '../engine/model';
import { cutMarks } from '../engine/marks';
import { captionClipName } from '../engine/textanim';

const E = 1e-4, r6 = (v: number) => +v.toFixed(6), clone = <T,>(o: T): T => JSON.parse(JSON.stringify(o));
/** texto ou imagem de capa: até 0,2 s, no primeiro instante do vídeo */
export const isCover = (c: Clip) => !c.up && c.start < 1e-6 && c.dur <= .2 + 1e-6 && !isA(c) && c.type !== 'video';
/** de onde vem o conteúdo: o arquivo ou o aninhado */
export const source = (c: Clip) => c.media || c.nest || '';
export const hasSource = (c: Clip) => c.type === 'video' || c.type === 'audio' || c.type === 'nest';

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
  const cutIn = (c: Clip, n: number) => { const d0 = c.dur; c.srcIn = r6(srcAt(c, n)); if (hasRamp(c)) c.ramp = sliceRamp(c.ramp!, n, d0); c.start = r6(c.start + n); c.dur = r6(c.dur - n); for (const K of Object.values(c.kf)) for (const q of K) q.t = r6(q.t - n) };
  for (const c of P.clips) {
    const s = c.start, e = s + c.dur; if (o.locked(c) || e <= a + E || (covers.includes(c) && a < E)) continue;
    if (s >= b - E) { c.start = at(s - d); c.dur = r6(at(e - d) - c.start); continue }
    if (o.synced(c)) {
      const L = a - s > E, R = e - b > E; if (!L && !R) { gone.add(c.id); continue }
      const r = R ? (L ? clone(c) : c) : null;
      if (r) { cutIn(r, b - s); r.start = a; r.dur = r6(at(e - d) - a); if (L) { r.id = uid(); r.inA = { k: 'none', d: r.inA.d }; r.p.fi = 0; delete r.trans; add.push(r); split.push(c.id, r.id) } else short.push(c.id) }
      if (L) { const d0 = c.dur; c.dur = r6(a - s); if (hasRamp(c)) c.ramp = sliceRamp(c.ramp!, 0, c.dur); void d0; if (R) { c.outA = { k: 'none', d: c.outA.d }; c.p.fo = 0 } else short.push(c.id) } continue;
    }
    const ns = map(s), ne = map(e); if (ne - ns < E) { gone.add(c.id); continue }
    if (s < a - E) for (const k in c.kf) { const K = new Map<number, Key>(); for (const q of c.kf[k]) { const v = r6(map(s + q.t) - s); K.set(v, { ...q, t: v }) } c.kf[k] = [...K.values()] }
    c.start = at(ns); c.dur = r6(at(ne) - c.start); short.push(c.id);
  }
  cutMarks(P, a, b); const out = P.clips.filter(c => gone.has(c.id));
  for (const ch of P.clips.filter(c => c.parent && gone.has(c.parent) && !gone.has(c.id))) o.reparent(ch, null);
  P.clips = P.clips.filter(c => !gone.has(c.id)).concat(add);
  for (const v of covers) for (const c of P.clips) if (c !== v && !isA(c) && c.track === v.track && c.start < v.dur - E) { c.dur = r6(c.start + c.dur - v.dur); c.start = v.dur } // a capa continua no primeiro quadro
  out.push(...P.clips.filter(c => c.dur <= E)); P.clips = P.clips.filter(c => c.dur > E);
  return { gone: out, split, short };
}

/** a legenda perde as palavras ditas dentro do corte, e as que ficam mudam de tempo junto com ela. Sem os tempos do Whisper, ou com o texto mudado à mão, fica como está.
 *  false: não sobrou palavra. Chamar antes de cutRange, que mexe no começo e na duração */
function capCut(c: Clip, a: number, b: number): boolean {
  const W = c.words, text = String(c.p.text ?? ''), tok = [...text.matchAll(/\S+/g)]; if (!W?.length || W.length !== tok.length || !W.every((w, i) => w[0] === tok[i][0])) return true;
  const d = b - a, map = (v: number) => v <= a ? v : v < b ? a : v - d, s0 = map(c.start), out = W.map(w => { const m = c.start + (w[1] + w[2]) / 2; return m >= a && m < b });
  if (out.every(Boolean)) return false;
  if (out.some(Boolean)) { // cada palavra sai com o espaço antes dela; uma quebra de linha que sobra no começo ou no fim também
    let s = '', at = 0; tok.forEach((m, i) => { const end = m.index! + m[0].length; if (!out[i]) s += text.slice(at, end); else if (/\n/.test(text.slice(at, m.index!)) && s) s += '\n'; at = end });
    c.p.text = s.replace(/[ \t]*\n\s*/g, '\n').trim(); c.name = captionClipName(c.p.text);
  }
  c.words = W.filter((_w, i) => !out[i]).map(w => [w[0], r6(Math.max(0, map(c.start + w[1]) - s0)), r6(Math.max(0, map(c.start + w[2]) - s0))]); return true;
}
/** corta vários trechos (em ordem, sem sobreposição) de todas as pistas. Em cada um, mandam a pista de vídeo mais baixa que tem mídia ali e `lead` (a fala, que pode estar num áudio gravado à parte); os clipes dos mesmos arquivos cortam junto */
export function cutPieces(P: Project, R: [number, number][], o: { also?: string[]; lead?(c: Clip): boolean; reparent: Opts['reparent']; seen?(L: Clip[], x: number, y: number): void }): CutReport & { cut: number } {
  const gone: Clip[] = [], split = new Set<string>(), short = new Set<string>(); let cut = 0;
  for (const [x, y] of [...R].reverse()) { // do fim para o começo: um corte não muda o tempo dos que faltam
    const L = P.clips.filter(c => c.start < y - E && c.start + c.dur > x + E), F = o.lead ? L.filter(o.lead) : [], V = L.filter(c => c.type === 'video'), N = V.length ? V : L.filter(c => c.type === 'nest'), low = Math.min(...N.map(c => c.track)), base = [...new Set([...F, ...N.filter(c => c.track === low)])];
    const src = new Set<string>([...(o.also || []), ...base.map(source)]); o.seen?.(L, x, y);
    const mute = new Set(P.clips.filter(c => c.type === 'text' && c.start < y - E && c.start + c.dur > x + E && !capCut(c, x, y)).map(c => c.id)); // legenda que ficou sem palavra
    if (mute.size) { gone.push(...P.clips.filter(c => mute.has(c.id))); for (const ch of P.clips.filter(c => c.parent && mute.has(c.parent))) o.reparent(ch, null); P.clips = P.clips.filter(c => !mute.has(c.id)) }
    const r = cutRange(P, x, y, { main: base[0], locked: () => false, reparent: o.reparent, synced: c => hasSource(c) && src.has(source(c)) });
    gone.push(...r.gone); r.split.forEach(id => split.add(id)); r.short.forEach(id => short.add(id)); cut += y - x;
  }
  return { gone, split: [...split], short: [...short], cut };
}
