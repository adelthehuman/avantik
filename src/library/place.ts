// Monta e desmonta um preset de aninhado. Sem arquivo: o editor e o MCP usam os dois.
import { Clip, isA, moveMattes, NEST_MAX, Project, Seq, levels, uid } from '../engine/model';

export { NEST_MAX };
const clone = <T,>(o: T): T => JSON.parse(JSON.stringify(o));
const dropRun = (c: any) => { delete c.up; delete c.fr; delete c.tm; return c };

export interface PresetMedia { kind: 'image' | 'video' | 'audio'; name: string; path: string; dur?: number; w?: number; h?: number }
export interface PresetDoc {
  id: string; name: string; description: string; category: string; at: number; thumb: string; root: string;
  clip: any; seq: Seq; nests: Record<string, Seq>;
  media: Record<string, PresetMedia>;
  fonts: { family: string; path?: string }[];
  luts: Record<string, { name: string; path: string }>;
}
/** o que o editor manda gravar: caminhos absolutos, que o processo principal troca por nomes relativos */
export interface PresetIn {
  name: string; description?: string; category?: string; thumb: string; root: string;
  clip: any; seq: any; nests: Record<string, any>;
  media: { id: string; kind: string; name: string; path: string; dur?: number; w?: number; h?: number }[];
  fonts: { family: string; path?: string }[];
  luts: { id: string; name: string; path: string }[];
}

/** desenho pequeno da disposição dos clipes. Imagem de verdade, quando há, a janela pede à parte */
export function thumbOf(seq: { W?: number; H?: number; clips?: any[] }): string {
  const W = seq.W || 1920, H = seq.H || 1080, vis = (seq.clips || []).filter(c => c.type !== 'audio').slice(0, 28);
  const body = vis.map(c => {
    const w = +c.p?.w || 200, h = +c.p?.h || 80, x = (+c.p?.x || W / 2) - w / 2, y = (+c.p?.y || H / 2) - h / 2;
    const fill = typeof c.p?.fill === 'string' && /^#[0-9a-f]{6}$/i.test(c.p.fill) ? c.p.fill : '#6a6a78';
    return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="8" fill="${fill}"/>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}"><rect width="100%" height="100%" fill="#1a1a20"/>${body}</svg>`;
}

/** pacote de um clipe aninhado da timeline aberta. String é o motivo de não gravar */
export function packNest(open: Project, whole: Project, clipId: string): PresetIn | string {
  const c = open.clips.find(x => x.id === clipId);
  if (!c || c.type !== 'nest' || !c.nest) return 'Choose a nest on the timeline.';
  const N = whole.nests || {}; if (!N[c.nest]) return 'This nest has no timeline.';
  const seq = clone(N[c.nest]); seq.clips = (seq.clips || []).map(dropRun);
  const clip = dropRun(clone(c));
  delete clip.id; delete clip.nest; delete clip.parent; delete clip.track; delete clip.start; delete clip.media;
  return gather(whole, N, c.nest, seq, clip, c.name || 'Nest');
}
/** clipes escolhidos na timeline, como um grupo que começa em 0 e na pista 0. Os pais de quem foi escolhido vêm junto. String é o motivo de não gravar */
export function packClips(open: Project, whole: Project, ids: string[], name: string): PresetIn | string {
  const S = new Set(ids); for (const id of S) { const p = open.clips.find(c => c.id === id)?.parent; if (p) S.add(p) } // um Set recebe itens novos enquanto é percorrido
  const L = clone(open.clips.filter(c => S.has(c.id))).map(dropRun) as Clip[]; if (!L.length) return 'Select clips on the timeline first.';
  const t0 = Math.min(...L.map(c => c.start)), order = (au: boolean) => [...new Set(L.filter(c => isA(c) === au).map(c => c.track))].sort((a, b) => a - b), V = order(false), A = order(true);
  moveMattes(L, i => V.indexOf(i)); for (const c of L) { c.track = (isA(c) ? A : V).indexOf(c.track); c.start = +(c.start - t0).toFixed(6) }
  const seq = { W: open.W, H: open.H, tracks: Math.max(1, V.length), atracks: Math.max(1, A.length), vt: [], at: [], clips: L } as Seq;
  return gather(whole, whole.nests || {}, uid(), seq, { name, dur: Math.max(...L.map(c => c.start + c.dur)), p: {}, kf: {} }, name, 1);
}
/** junta mídia, fontes, LUTs e aninhados que uma sequência usa */
function gather(whole: Project, N: Record<string, Seq>, root: string, seq: Seq, clip: any, name: string, deep = 2): PresetIn | string {
  const seen = new Set<string>();
  const walk = (L: Clip[], d: number): string | null => {
    for (const ch of L) {
      if (!ch.nest || seen.has(ch.nest)) continue; const q = N[ch.nest]; if (!q) return 'A nest inside this one is missing its timeline.';
      if (d > NEST_MAX) return `Nests can go ${NEST_MAX} levels deep at most.`; seen.add(ch.nest); const e = walk(q.clips || [], d + 1); if (e) return e;
    }
    return null;
  };
  const bad = walk(seq.clips, deep); if (bad) return bad; if (seen.has(root)) return 'A nest cannot go inside itself.';
  const mediaIds = new Set<string>(), fonts = new Set<string>(), luts = new Set<string>();
  for (const ch of [...seq.clips, ...[...seen].flatMap(id => N[id].clips)]) {
    if (ch.media) mediaIds.add(ch.media);
    if (typeof ch.p?.font === 'string' && ch.p.font) fonts.add(ch.p.font);
    if (typeof ch.p?.lut === 'string' && ch.p.lut) luts.add(ch.p.lut);
  }
  const media: PresetIn['media'] = [];
  for (const id of mediaIds) {
    const m = whole.media[id]; if (!m) return 'A clip uses media that is not in the project.';
    if (!m.path) return `"${m.name}" has no file on disk, so the preset cannot keep a copy.`;
    media.push({ id, kind: m.kind, name: m.name, path: m.path, dur: m.dur, w: m.w, h: m.h });
  }
  const fontIn: PresetIn['fonts'] = [];
  for (const family of fonts) { const f = whole.fonts.find(x => x.family === family); fontIn.push(f?.path ? { family, path: f.path } : { family }) }
  const lutIn: PresetIn['luts'] = [];
  for (const id of luts) { const l = whole.luts[id]; if (!l?.path) return 'A LUT used in this nest has no file.'; lutIn.push({ id, name: l.name, path: l.path }) }
  const nests: Record<string, any> = {};
  for (const id of seen) { const q = clone(N[id]); q.clips = (q.clips || []).map(dropRun); nests[id] = q }
  return { name, thumb: thumbOf(seq), root, clip, seq, nests, media, fonts: fontIn, luts: lutIn };
}

/** 1 + o que tem dentro. A timeline aberta soma a profundidade dela */
export function nestDepth(doc: { root: string; seq: Seq; nests: Record<string, Seq> }): number {
  const N = { ...doc.nests, [doc.root]: doc.seq };
  return 1 + levels(N, doc.seq?.clips || []);
}

/** cópia funcional dentro do projeto aberto. Não escolhe pista nem tempo: quem chama faz isso */
export function adoptPreset(P: Project, doc: PresetDoc): { clip: Clip; mediaIds: string[] } {
  const idOf = new Map<string, string>(), nestOf = new Map<string, string>(), mediaOf = new Map<string, string>(), lutOf = new Map<string, string>();
  const seqs: [string, Seq][] = [[doc.root, doc.seq], ...Object.entries(doc.nests || {})];
  for (const [id] of seqs) nestOf.set(id, uid());
  for (const [, q] of seqs) for (const c of q.clips || []) idOf.set(c.id, uid());
  const mediaIds: string[] = [];
  for (const [old, m] of Object.entries(doc.media || {})) {
    const hit = Object.keys(P.media).find(k => P.media[k].path && P.media[k].path === m.path);
    if (hit) { mediaOf.set(old, hit); continue }
    const id = uid(); P.media[id] = { kind: m.kind, name: m.name, path: m.path, ...(m.dur ? { dur: m.dur } : {}), ...(m.w ? { w: m.w, h: m.h } : {}), lib: true }; mediaOf.set(old, id); mediaIds.push(id);
  }
  for (const f of doc.fonts || []) if (f.path && !P.fonts.some(x => x.path === f.path)) P.fonts.push({ family: f.family, path: f.path });
  for (const [old, l] of Object.entries(doc.luts || {})) {
    const hit = Object.keys(P.luts).find(k => P.luts[k].path === l.path);
    const id = hit || uid(); if (!hit) P.luts[id] = { name: l.name, path: l.path }; lutOf.set(old, id);
  }
  const rewrite = (c: any): Clip => {
    const n = dropRun(clone(c)); n.id = idOf.get(c.id) || uid();
    n.parent = n.parent ? idOf.get(n.parent) || null : null;
    if (n.nest) n.nest = nestOf.get(n.nest) || n.nest;
    if (n.media) n.media = mediaOf.get(n.media) || n.media;
    if (n.p?.lut && lutOf.has(n.p.lut)) n.p.lut = lutOf.get(n.p.lut);
    return n;
  };
  const put = (id: string, q: Seq) => {
    const s = clone(q); s.clips = (q.clips || []).map(rewrite);
    P.nests[nestOf.get(id)!] = s;
  };
  for (const [id, q] of seqs) put(id, q);
  const src = doc.clip || {}, clip = dropRun(clone(src)) as Clip;
  clip.id = uid(); clip.type = 'nest'; clip.nest = nestOf.get(doc.root)!; clip.parent = null;
  clip.name = src.name || doc.name || 'Preset'; clip.track = 0; clip.start = 0;
  clip.dur = src.dur > 0 ? src.dur : 3; clip.srcIn = src.srcIn || 0; clip.media = null;
  clip.p = clip.p || {}; clip.kf = clip.kf || {};
  clip.inA = clip.inA || { k: 'none', d: .5 }; clip.outA = clip.outA || { k: 'none', d: .4 };
  const root = P.nests[clip.nest]; if (root) { clip.p.w = root.W; clip.p.h = root.H }
  return { clip, mediaIds };
}
/** o conteúdo de um grupo salvo com packClips, com ids e mídia deste projeto, ainda fora da timeline */
export function adoptClips(P: Project, doc: PresetDoc): { clips: Clip[]; seq: Seq; mediaIds: string[] } {
  const r = adoptPreset(P, doc), seq = P.nests[r.clip.nest!]; delete P.nests[r.clip.nest!]; return { clips: seq.clips, seq, mediaIds: r.mediaIds };
}
