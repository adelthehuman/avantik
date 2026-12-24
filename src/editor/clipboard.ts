// Copiar, recortar e colar clipes, e a aparência deles. O conteúdo fica na memória do app; na área de transferência do Mac vai só
// uma marca, para que copiar outra coisa em outro programa faça a colagem antiga deixar de valer.
import { ANIM, Clip, isA, kv, levels, NEST_MAX, Project, uid, used } from '../engine/model';
import { rulesFor } from '../mcp/spec';

const TYPE = 'application/x-avantik', clone = <T,>(o: T): T => JSON.parse(JSON.stringify(o)), r6 = (v: number) => +v.toFixed(6);
/** o que é de cada clipe, e não aparência: lugar, tamanho e conteúdo */
const OWN = new Set(['x', 'y', 'w', 'h', 'text', 'mute', 'flipX', 'flipY']);

interface Ctx {
  P(): Project; t(): number; picks(): Clip[]; /** o principal da seleção */ cur(): Clip | null; locked(c: Clip): boolean; lockedTrack(i: number, au: boolean): boolean; nTracks(au: boolean): number; del(): void;
  overlap(tr: number, s: number, d: number, ex: string, au?: boolean): boolean; freeTrack(s: number, d: number, ex: string, au?: boolean, from?: number): number;
  /** encaixa um clipe na V1 (empurra ou emenda). false: a V1 não aceita, e a colagem segue o caminho antigo */
  fitV1(c: Clip): boolean;
  /** aninhados abertos, do de fora para o de dentro */ open(): string[]; loadMedia(id: string): void; toast(s: string): void; done(ids: string[]): void;
  /** ninguém está digitando, com texto selecionado ou com uma janela aberta */ idle(): boolean;
}
export function makeClipboard(X: Ctx) {
  let held: { mark: string; clips: Clip[]; from: Pick<Project, 'media' | 'luts' | 'nests'> } | null = null, look: { type: string; p: Record<string, any>; inA: Clip['inA']; outA: Clip['outA'] } | null = null;
  const many = (n: number) => `${n} clip${n === 1 ? '' : 's'}`;

  function copy(e: ClipboardEvent, cut: boolean) {
    const L = X.picks().filter(c => !cut || !X.locked(c)); if (!X.idle() || !e.clipboardData || !X.picks().length) return; e.preventDefault();
    if (!L.length) { X.toast('That track is locked'); return }
    const P = X.P(), N = used(P.nests, L), all = [...L, ...[...N].flatMap(id => P.nests[id].clips)], part = (o: Record<string, any>, ids: (string | null | undefined)[]) => Object.fromEntries(ids.filter(id => id && o[id]).map(id => [id, o[id!]]));
    held = clone({ mark: uid() + uid(), clips: L, from: { media: part(P.media, all.map(c => c.media)), luts: part(P.luts, all.map(c => c.p.lut)), nests: part(P.nests, [...N]) } });
    e.clipboardData.setData(TYPE, held.mark); if (cut) X.del(); X.toast(`${many(L.length)} ${cut ? 'cut' : 'copied'}`);
  }
  function paste(e: ClipboardEvent) {
    if (!X.idle() || !held || e.clipboardData?.getData(TYPE) !== held.mark) return; e.preventDefault();
    const P = X.P(), { clips, from } = clone(held), open = X.open(), nests = { ...from.nests, ...P.nests }, inside = used(nests, clips);
    if (open.some(id => inside.has(id))) { X.toast('A nest cannot go inside itself'); return }
    if (open.length + levels(nests, clips) > NEST_MAX) { X.toast(`Nests can go ${NEST_MAX} levels deep at most`); return }
    for (const id in from.media) if (!P.media[id]) { P.media[id] = from.media[id]; X.loadMedia(id) }
    for (const id in from.luts) P.luts[id] ??= from.luts[id]; for (const id of inside) P.nests[id] ??= from.nests[id];
    const t0 = Math.min(...clips.map(c => c.start)), at = Math.round(X.t() * P.fps) / P.fps, ids: Record<string, string> = {}; for (const c of clips) ids[c.id] = uid();
    for (const c of clips.sort((x, y) => x.track - y.track)) { // na mesma pista, se houver lugar; senão, na primeira livre acima dela
      const au = isA(c); c.id = ids[c.id]; c.start = r6(at + c.start - t0); c.parent = c.parent ? ids[c.parent] || (P.clips.some(o => o.id === c.parent) ? c.parent : null) : null;
      if (!au && c.track === 0 && !X.lockedTrack(0, false) && X.fitV1(c)) { P.clips.push(c); continue }
      if (c.track >= X.nTracks(au) || X.lockedTrack(c.track, au) || X.overlap(c.track, c.start, c.dur, c.id, au)) c.track = X.freeTrack(c.start, c.dur, c.id, au, au ? 0 : Math.min(c.track, X.nTracks(au)));
      P.clips.push(c);
    }
    X.done(clips.map(c => c.id));
  }
  // sem seleção de texto o navegador desliga Copiar, Recortar e Colar do menu, a menos que alguém responda a estes avisos
  for (const k of ['beforecopy', 'beforecut', 'beforepaste']) document.addEventListener(k, e => { if (X.idle()) e.preventDefault() });
  document.addEventListener('copy', e => copy(e, false)); document.addEventListener('cut', e => copy(e, true)); document.addEventListener('paste', paste);

  /** guarda a aparência do clipe principal, como está na playhead */
  function copyAttrs() {
    const c = X.cur(); if (!c) { X.toast('Select a clip to copy its look'); return } const lt = X.t() - c.start, p: Record<string, any> = {};
    for (const k in rulesFor(c.type)) if (!OWN.has(k)) p[k] = ANIM.includes(k) ? kv(c, k, lt) : c.p[k]; if (p.mask === 'path') p.mPath = c.p.mPath; if (c.p.chk) p.chk = c.p.chk; look = clone({ type: c.type, p, inA: c.inA, outA: c.outA }); X.toast('Look copied: effects, colors, sound and animations');
  }
  function pasteAttrs() {
    const L = X.picks().filter(c => !X.locked(c)), from = look; if (!from) { X.toast('Copy the look of a clip first (⇧⌘C)'); return } if (!L.length) { X.toast(X.picks().length ? 'That track is locked' : 'Select the clips that get the look'); return }
    for (const c of L) {
      for (const k in rulesFor(c.type)) if (k in from.p && from.p[k] !== undefined && !c.kf[k]?.length && !(k === 'lut' && from.p[k] && !X.P().luts[from.p[k]])) c.p[k] = from.p[k];
      if (c.p.mask === 'path' && from.p.mPath && 'mask' in rulesFor(c.type)) c.p.mPath = clone(from.p.mPath); // o desenho vai junto com o tipo
      if (from.p.chk && 'chkMix' in rulesFor(c.type)) c.p.chk = clone(from.p.chk); // a mesma luz, a mesma correção
      if (!isA(c) && from.type !== 'audio') for (const k of ['inA', 'outA'] as const) if (from[k].k !== 'type' || c.type === 'text') c[k] = { ...from[k] };
    }
    X.done(L.map(c => c.id)); X.toast(`Look applied to ${many(L.length)}`);
  }
  /** o menu usa o mesmo caminho do ⌘C, ⌘X e ⌘V: o evento da área de transferência faz o trabalho uma vez só */
  function command(kind: 'copy' | 'cut' | 'paste') {
    if (kind === 'paste' && !held) { X.toast('Nothing to paste'); return }
    if (kind !== 'paste' && !X.picks().length) { X.toast('Select a clip first'); return }
    const ae = document.activeElement as HTMLElement | null;
    if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.tagName === 'SELECT')) ae.blur();
    if (!document.execCommand(kind)) X.toast(kind === 'paste' ? 'Nothing to paste' : 'Could not copy');
  }
  return { copyAttrs, pasteAttrs, command, canPaste: () => !!held, canLook: () => !!look };
}
