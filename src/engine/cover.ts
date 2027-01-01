// Capa do vídeo, só contas. O conteúdo é uma composição à parte, em P.nests.cover, feita com os clipes de sempre; P.cover guarda se ela
// aparece na timeline e de que instante saiu a foto. Com `show`, flat() põe a composição por cima de tudo no primeiro quadro: motor e
// exportação recebem um aninhado comum, e por isso o quadro 1 sai igual na prévia e no vídeo.
import { Clip, mk, Project, Seq } from './model';

export const COVER_ID = 'cover', COVER_BG = 'coverbg';
/** duração das camadas da capa. Só o instante zero aparece */ export const COVER_DUR = 4;
export interface Cover { /** aparece no quadro 1 */ show?: boolean; /** instante do vídeo de onde saiu o fundo */ at?: number }
export const normCover = (q: any): Cover => ({ ...(typeof q?.at === 'number' && q.at >= 0 ? { at: q.at } : {}), ...(q?.show ? { show: true } : {}) });
/** a foto do fundo, no tamanho que preenche o quadro sem distorcer */
export function coverBack(media: string, m: { w?: number; h?: number } | undefined, W: number, H: number, name = 'Background'): Clip {
  const nw = m?.w || W, nh = m?.h || H, s = Math.max(W / nw, H / nh), c = mk('image', { name, media, dur: COVER_DUR, w: Math.round(nw * s), h: Math.round(nh * s) }, W, H); c.id = COVER_BG; return c;
}
export const coverSeq = (W: number, H: number, clips: Clip[]): Seq => ({ W, H, tracks: Math.max(1, ...clips.map(c => c.track + 1)), atracks: 1, vt: [], at: [], clips });
/** o clipe que leva a capa ao quadro 1. Se o formato do projeto mudou depois, ela cobre o quadro */
export function coverClip(P: Project): Clip | null {
  const Q = P.nests[COVER_ID]; if (!Q?.clips.length) return null;
  const c = mk('nest', { name: 'Cover', dur: 1 / (P.fps || 30), track: Math.max(P.tracks, ...P.clips.map(c => c.track + 1)), w: Q.W, h: Q.H, scale: Math.max(P.W / Q.W, P.H / Q.H) }, P.W, P.H); c.id = COVER_ID; c.nest = COVER_ID; c.tm = {}; return c;
}
/** a capa da primeira forma do painel: uma imagem e um texto, guardados como números */
export function oldCover(q: any, P: Project): Seq | null {
  if (typeof q?.media !== 'string' || !P.media[q.media]) return null; const n = (v: any, d: number) => typeof v === 'number' && Number.isFinite(v) ? v : d, b = coverBack(q.media, P.media[q.media], P.W, P.H), z = n(q.z, 1), L = [b];
  b.p.x += n(q.x, 0) * (b.p.w * z - P.W) / 2; b.p.y += n(q.y, 0) * (b.p.h * z - P.H) / 2; b.p.scale = z;
  if (typeof q.text === 'string' && q.text.trim()) { const size = n(q.size, .11) * Math.min(P.W, P.H); L.push(mk('text', { text: q.text, font: q.font || 'Anton', size, fill: q.fill || '#ffffff', weight: 700, align: 'center', dur: COVER_DUR, track: 1, w: P.W * .9, x: n(q.tx, .5) * P.W, y: n(q.ty, .72) * P.H, shA: .6, shY: size * .04, shB: size * .25 }, P.W, P.H)) }
  return coverSeq(P.W, P.H, L);
}
/** a capa acompanha o formato do projeto: o que está nela anda junto, e o fundo volta a preencher */
export function refitCover(Q: Seq, P: Pick<Project, 'W' | 'H' | 'media'>) {
  if (Q.W === P.W && Q.H === P.H) return; const fx = P.W / Q.W, fy = P.H / Q.H, f = Math.min(fx, fy);
  for (const c of Q.clips) {
    if (c.id === COVER_BG && c.media) { const b = coverBack(c.media, P.media[c.media], P.W, P.H); Object.assign(c.p, { x: b.p.x, y: b.p.y, w: b.p.w, h: b.p.h, scale: 1 }); continue }
    if (c.parent) continue; c.p.x *= fx; c.p.y *= fy; if (c.type === 'fx') { c.p.w *= fx; c.p.h *= fy } else c.p.scale *= f;
  }
  Q.W = P.W; Q.H = P.H;
}
/** troca duas camadas de lugar: as pistas, com nome e estado, e quem as usa como molde */
export function swapLayers(Q: Pick<Seq, 'clips' | 'vt'>, a: number, b: number) {
  const to = (k: number) => k === a ? b : k === b ? a : k; while (Q.vt.length <= Math.max(a, b)) Q.vt.push({}); [Q.vt[a], Q.vt[b]] = [Q.vt[b], Q.vt[a]];
  for (const c of Q.clips) { if (c.type !== 'audio') c.track = to(c.track); if (c.p.tmTrack >= 0) c.p.tmTrack = to(c.p.tmTrack) }
}
