// Aninhados: junta clipes numa timeline própria, abre essa timeline no editor e desfaz.
// O editor trabalha sempre num Project comum (`P`). Com um aninhado aberto, P é uma vista dele: os clipes e as pistas são os do
// aninhado, e mídias, fontes, cores e quadros por segundo são os do projeto. whole() junta tudo de volta para salvar e desfazer.
import { clockOn } from '../engine/clock';
import { expand } from '../engine/split';
import { Clip, f3, fillTracks, fixedTrack, hasRamp, isA, Key, levels, mk, NEST_MAX, Project, Seq, sliceRamp, srcAt, topOf, TrackMeta, uid, unsolo, used, XF } from '../engine/model';

import { coverClip, COVER_ID, refitCover } from '../engine/cover';
const SEQ = ['W', 'H', 'tracks', 'atracks', 'vt', 'at', 'clips', 'marks', 'io'] as const, ALL = ['fps', 'bg', 'media', 'fonts', 'css', 'data', 'luts', 'nests', 'bins', 'brand', 'cams', 'master'] as const;
const pick = (P: any): Seq => Object.fromEntries(SEQ.map(k => [k, P[k]])) as any, clone = <T,>(o: T): T => JSON.parse(JSON.stringify(o));
const E = 1e-4, r6 = (v: number) => +v.toFixed(6);

interface Ctx { P(): Project; set(P: Project): void; insertTrack(at: number, au?: boolean): void; cutTrack(i: number, au: boolean): void; overlap(tr: number, s: number, d: number, ex: string, au?: boolean): boolean; freeTrack(s: number, d: number, ex: string, au?: boolean): number; topTrack(c: Clip): number; locked(c: Clip): boolean }
/** o retrato sem a marca do que está aberto: entrar num aninhado não é uma mudança no projeto */
export const bare = (s: string) => s.replace(/,"open":\[[^\]]*\]\}$/, '}');
export function makeNests(X: Ctx) {
  let top: Project | null = null, path: { c: string; n: string }[] = [];
  const P = () => X.P(), view = (R: Project, id: string): Project => ({ ...R, marks: undefined, io: undefined, cover: undefined, ...R.nests[id] }); // os marcadores e a capa de fora não valem dentro
  /** o projeto inteiro, com o que mudou no aninhado aberto */
  function whole(): Project {
    if (!top) return P(); const p = P() as any, R = { ...top } as any; for (const k of ALL) R[k] = p[k];
    R.nests = { ...p.nests, [path[path.length - 1].n]: pick(p) }; return R;
  }
  /** todas as timelines do projeto, para procurar ou trocar clipes nelas */
  const seqs = (): { clips: Clip[] }[] => { const L: any[] = [P()], id = path[path.length - 1]?.n; if (top) L.push(top); for (const k in P().nests) if (k !== id) L.push(P().nests[k]); return L };
  /** põe um projeto inteiro no editor, reabrindo o aninhado marcado nele, se ainda existir */
  function load(R: Project) {
    path = []; let L = R.clips; for (const o of R.open || []) { if (!R.nests[o.n] || !(o.n === COVER_ID && !path.length ? R.cover : L.some(c => c.id === o.c && c.nest === o.n))) break; path.push(o); L = R.nests[o.n].clips }
    delete R.open; top = path.length ? R : null; X.set(top ? view(R, path[path.length - 1].n) : R);
  }
  /** retrato para o histórico e a sessão: leva também o que está aberto */
  const snap = () => JSON.stringify(path.length ? { ...whole(), open: path } : whole());
  /** tira do projeto os aninhados que não aparecem mais em lugar nenhum */
  function prune() { const N = P().nests, W = whole(), live = used(W.nests, [...W.clips, ...(W.cover && W.nests[COVER_ID]?.clips || [])]); if (W.cover) live.add(COVER_ID); for (const o of path) live.add(o.n); for (const id in N) if (!live.has(id)) delete N[id] }
  function open(c: Clip) { const R = whole(); if (!c.nest || !R.nests[c.nest] || R.nests[c.nest].split || path.length >= NEST_MAX) return false; /* um Split view se edita na prévia */ top = R; path = [...path, { c: c.id, n: c.nest }]; X.set(view(R, c.nest)); return true }
  /** volta n níveis. Devolve os clipes que estavam abertos, do mais interno para o de fora */
  function close(n = 1): string[] { const out: string[] = []; while (n-- > 0 && path.length) { const R = whole(); out.push(path.pop()!.c); top = path.length ? R : null; X.set(top ? view(R, path[path.length - 1].n) : R) } return out }
  /** onde cada nível aberto está na timeline de fora, do mais externo para o mais interno */
  const trail = () => { const R = whole(); let L = R.clips; return path.map(o => { const c = o.n === COVER_ID ? coverClip(R) || mk('nest', { name: 'Cover', dur: 1 / R.fps }, R.W, R.H) : L.find(c => c.id === o.c)!; L = R.nests[o.n].clips; return c }) };
  /** em que nível está a timeline aberta (0 = projeto). Um aninhado repetido conta pelo lugar mais fundo */
  function level() { const id = path[path.length - 1]?.n, R = whole(); let m = 0; const go = (L: Clip[], d: number) => { if (d < NEST_MAX) for (const c of L) if (c.nest && R.nests[c.nest]) { if (c.nest === id) m = Math.max(m, d + 1); go(R.nests[c.nest].clips, d + 1) } }; if (id) go(R.clips, 0); return m }
  const count = (id: string) => seqs().reduce((n, q) => n + q.clips.filter(c => c.nest === id).length, 0);

  /** famílias inteiras: quem tem vínculo vai junto com o pai e os irmãos, senão sairia do lugar */
  const family = (L: Clip[]) => { const T = new Set(L.map(c => topOf(P(), c).id)); return P().clips.filter(c => T.has(topOf(P(), c).id)) };
  /** junta os clipes num aninhado. Devolve o clipe novo, ou o motivo de não dar */
  function nest(sel: Clip[], name = ''): Clip | string {
    const p = P(), L = family(sel); if (!L.length) return 'Select the clips to nest';
    if (L.some(X.locked)) return 'One of these clips, or a clip linked to them, is on a locked track';
    if (level() + 1 + levels(p.nests, L) > NEST_MAX) return `Nests can go ${NEST_MAX} levels deep at most, to keep playback and export light`;
    const a = Math.min(...L.map(c => c.start)), b = Math.max(...L.map(c => c.start + c.dur)), vis = L.filter(c => !isA(c)), id = uid(), roots = vis.filter(c => topOf(p, c) === c);
    // um filho é desenhado na altura do pai: a altura do aninhado é a do pai que estiver mais na frente
    const at = roots.length ? Math.max(...roots.map(c => c.track)) : -1, Q: Seq = { W: p.W, H: p.H, tracks: 1, atracks: 1, vt: [], at: [], clips: [] };
    for (const au of [false, true]) {
      const S = L.filter(c => isA(c) === au), T = [...new Set(S.map(c => c.track))].sort((x, y) => x - y), M = au ? p.at : p.vt, N = T.map((k): TrackMeta => ({ ...M[k] }));
      for (const c of S) c.track = T.indexOf(c.track); if (au) { Q.at = N; Q.atracks = Math.max(1, T.length) } else { Q.vt = N; Q.tracks = Math.max(1, T.length) }
      (S as any).was = T; if (au) (L as any).wa = T; else (L as any).wv = T;
    }
    for (const c of L) c.start = r6(c.start - a); Q.clips = L; p.clips = p.clips.filter(c => !L.includes(c)); p.nests[id] = Q; fillTracks(Q);
    const n = mk('nest', { name: name || `Nest ${Object.keys(p.nests).length}`, start: r6(a), dur: r6(b - a), w: p.W, h: p.H }, p.W, p.H); n.nest = id;
    if (at < 0) n.track = X.topTrack(n); else { n.track = at; if (X.overlap(at, n.start, n.dur, n.id) || p.vt[at]?.off || p.vt[at]?.mute) { // numa pista escondida ou muda, o aninhado inteiro sumiria
      X.insertTrack(at + 1); n.track = at + 1 } }
    p.clips.push(n); tidy((L as any).wv.map((k: number) => at >= 0 && n.track > at && k > at ? k + 1 : k), false); tidy((L as any).wa, true); return n;
  }
  /** tira as pistas que ficaram vazias e não têm nome */
  function tidy(T: number[], au: boolean) { for (const k of [...T].sort((x, y) => y - x)) { const p = P(), M = au ? p.at : p.vt; if (!fixedTrack(p, au, k) && !M[k]?.name && !p.clips.some(c => isA(c) === au && c.track === k)) X.cutTrack(k, au) } }

  /** o conteúdo de um aninhado para soltar na timeline. O de um Split view vira clipes comuns, já no lugar de cada célula */
  function plain(S: Seq, c: Clip): Seq { if (!S.split) return clone(S); const L = clone(expand(P(), S, c)); for (const k of L) delete k.cell; return { W: S.W, H: S.H, tracks: Math.max(1, ...L.map(k => k.track + 1)), atracks: 1, vt: [], at: [], clips: L } }
  /** devolve os clipes do aninhado à timeline. `lost`: o que pode ter mudado, por não caber nos clipes soltos */
  function unnest(c: Clip): { ids: string[]; lost: string } {
    const p = P(), S = p.nests[c.nest!], Q = plain(S, c), a = c.start, b = c.start + c.dur, off = c.start - (c.srcIn || 0), ids: Record<string, string> = {}, gone = new Set<string>(); for (const k of Q.clips) ids[k.id] = uid();
    const moved = [...XF].some(k => c.kf[k]?.length) || Math.abs(c.p.x - p.W / 2) > E || Math.abs(c.p.y - p.H / 2) > E || c.p.rot || c.p.scale !== 1 || c.p.rx || c.p.ry || c.p.z || c.parent || Q.W !== p.W || Q.H !== p.H;
    const D = mk('nest').p, lost = ['op', 'blur', 'bright', 'contrast', 'sat', 'hue', 'gray', 'blend', 'mask', 'shA', 'mb', 'css', 'fi', 'fo'].some(k => c.p[k] !== D[k] || !!c.kf[k]?.length) || !!c.kf.vol?.length || c.inA.k !== 'none' || c.outA.k !== 'none' 
    const is3 = Q.clips.some(k => ['rx', 'ry', 'z'].some(q => k.p[q] || k.kf[q]?.length));
    // parado e em 2D, o lugar do aninhado entra direto em cada clipe. Com animação, 3D ou filhos, um nulo faz o papel dele
    const bake = !p.clips.some(o => o.parent === c.id) && ![...XF].some(k => c.kf[k]?.length) && !c.p.rx && !c.p.ry && !c.p.z && (!c.p.rot || (!is3 && !Q.clips.some(k => !k.parent && (k.kf.x?.length || k.kf.y?.length))));
    const kids = new Set(Q.clips.map(k => k.parent).filter(Boolean));
    for (const k of Q.clips) { // só o trecho que o aninhado mostrava
      const s = off + k.start, e = s + k.dur, l = Math.max(s, a), r = Math.min(e, b);
      if (r - l < E) { if (!kids.has(k.id)) { gone.add(k.id); continue } Object.assign(k, { type: 'null', media: null, nest: undefined, start: r6(a), dur: r6(c.dur) }); shift(k, a - s); continue } // um pai fora do trecho continua movendo os filhos, sem aparecer
      if (l - s > E || e - r > E) {
        const d0 = k.dur;
        if (l - s > E) { k.srcIn = r6(srcAt(k, l - s)); shift(k, l - s); clockOn(k, l - s); if (k.inA.d <= l - s) k.inA = { k: 'none', d: k.inA.d }; k.p.fi = Math.max(0, k.p.fi - (l - s)) }
        if (e - r > E) { if (k.outA.d <= e - r) k.outA = { k: 'none', d: k.outA.d }; k.p.fo = Math.max(0, k.p.fo - (e - r)) }
        if (hasRamp(k)) k.ramp = sliceRamp(k.ramp!, Math.max(0, l - s), Math.min(d0, r - s));
      }
      k.start = r6(l); k.dur = r6(r - l);
    }
    for (const k of Q.clips) if ((isA(k) || k.type === 'video' || k.type === 'nest') && unsolo(Q, k)) k.p.mute = true;
    const L = Q.clips.filter(k => !gone.has(k.id)), T = [...new Set(L.filter(k => !isA(k)).map(k => k.track))].sort((x, y) => x - y), at = c.track; p.clips = p.clips.filter(o => o !== c);
    let rig: Clip | null = null; if (moved && !bake && L.some(k => !isA(k) && k.type !== 'fx' && !k.parent)) { rig = mk('null', { name: c.name, start: c.start, dur: c.dur }, p.W, p.H); for (const k of [...XF, 'persp', 'pvo']) { rig.p[k] = c.p[k]; if (c.kf[k]?.length) rig.kf[k] = clone(c.kf[k]) } rig.parent = c.parent || null }
    for (const o of p.clips) if (o.parent === c.id) o.parent = rig?.id || null;
    T.forEach((_, i) => X.insertTrack(at + 1 + i));
    for (const [i, k] of T.entries()) if (Q.vt[k] && Object.keys(Q.vt[k]).length) { while (p.vt.length <= at + 1 + i) p.vt.push({}); p.vt[at + 1 + i] = { ...Q.vt[k] }; delete p.vt[at + 1 + i].solo } // o solo de dentro não cala as pistas de fora
    for (const k of L) {
      k.id = ids[k.id]; k.parent = k.parent ? ids[k.parent] : null;
      if (isA(k)) { if (Q.at[k.track]?.mute) k.p.mute = true; k.track = X.freeTrack(k.start, k.dur, k.id, true) } else k.track = at + 1 + T.indexOf(k.track);
      if (isA(k) || k.type === 'video' || k.type === 'nest') { if (c.p.mute) k.p.mute = true; k.p.vol = r6(k.p.vol * c.p.vol); for (const q of k.kf.vol || []) q.v = r6(q.v * c.p.vol) }
      if (rig && !k.parent && !isA(k) && k.type !== 'fx') { k.parent = rig.id; k.p.x = r6(k.p.x - Q.W / 2); k.p.y = r6(k.p.y - Q.H / 2); for (const q of k.kf.x || []) q.v = r6(q.v - Q.W / 2); for (const q of k.kf.y || []) q.v = r6(q.v - Q.H / 2) }
      if (moved && bake && !k.parent && !isA(k)) {
        const s = c.p.scale, a = c.p.rot * Math.PI / 180, C = Math.cos(a), S = Math.sin(a), each = (q: string, f: (v: number) => number) => { if (typeof k.p[q] === 'number') k.p[q] = r6(f(k.p[q])); for (const z of k.kf[q] || []) z.v = r6(f(z.v)) };
        if (c.p.rot) { const x = (k.p.x - Q.W / 2) * s, y = (k.p.y - Q.H / 2) * s; k.p.x = r6(c.p.x + x * C - y * S); k.p.y = r6(c.p.y + x * S + y * C); each('rot', v => v + c.p.rot) } else { each('x', v => c.p.x + (v - Q.W / 2) * s); each('y', v => c.p.y + (v - Q.H / 2) * s) }
        each('scale', v => v * s); each('z', v => v * s); each('persp', v => v * s); if (c.parent) k.parent = c.parent;
      }
      p.clips.push(k);
    }
    if (rig) { rig.track = at; p.clips.push(rig) } else tidy([at], false);
    return { ids: [...L.map(k => k.id), ...(rig ? [rig.id] : [])], lost: [lost && 'Effects, mask, fades or animations of the nest itself were left out', rig && is3 && '3D clips may look different, because they now share one perspective', rig && Q.clips.some(k => k.type === 'fx') && 'Effect layers did not follow the nest position'].filter(Boolean).join('. ') };
  }
  /** passa a ter conteúdo próprio: mudar este não muda mais os outros */
  function detach(c: Clip) { const id = uid(); P().nests[id] = clone(P().nests[c.nest!]); c.nest = id }
  /** cada Split view tem o conteúdo só dele: um pedaço cortado, duplicado ou colado ganha uma cópia */
  function apart() { const had = new Set<string>(); for (const q of seqs()) for (const c of q.clips) { if (!c.nest || !P().nests[c.nest]?.split) continue; if (had.has(c.nest)) detach(c); had.add(c.nest) } }
  const shift = (c: Clip, d: number) => { for (const a of Object.values(c.kf)) for (const q of a as Key[]) q.t = r6(q.t - d) };
  /** duração do conteúdo: até onde dá para esticar o clipe */
  const length = (c: Clip) => { const q = c.nest && P().nests[c.nest]; return q && !q.split ? Math.max(f3(1 / P().fps), ...q.clips.map(k => k.start + k.dur)) : 1e9 };
  /** o projeto de fora, onde mora `cover` */
  const root = () => top || P(), inCover = () => path[0]?.n === COVER_ID;
  /** abre a composição da capa, a partir da timeline principal */
  function openCover() { const R = whole(); if (path.length || !R.cover || !R.nests[COVER_ID]) return false; refitCover(R.nests[COVER_ID], R); top = R; path = [{ c: COVER_ID, n: COVER_ID }]; X.set(view(R, COVER_ID)); return true }
  return { whole, root, inCover, openCover, seqs, load, snap, prune, open, close, trail, count, nest, unnest, detach, apart, length, room: () => level() + 1 <= NEST_MAX, depth: () => path.length, /** qual aninhado está aberto */ openId: () => path[path.length - 1]?.n };
}
