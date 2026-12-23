// Batidas da música: achar num arquivo de som e cortar os clipes selecionados em cima delas.
import { beatPlan, beatTimes, reachOf } from '../engine/marks';
import { BEAT_MAX, findBeats } from '../engine/beats';
import { Beats, Clip, isA, isMedia, onFrame, Project } from '../engine/model';
import { applyV1Moves, isV1, relieve, type Place } from './link';

interface Ctx {
  P(): Project; /** muda quando outro projeto abre */ epoch(): number; locked(c: Clip): boolean; toast(s: string): void; fail(e: unknown, about?: string): void; busy(): void;
  pcm(path: string, dur: number): Promise<Float32Array | null>; picks(): Clip[]; linkOn(): boolean; places(): Map<string, Place>; park(c: Clip): number;
  /** redesenha e guarda no histórico */ done(): void; dialog(title: string, body: (Node | string)[], btns: [string, () => void, boolean?][]): void; closeDlg(): void;
}
export function makeRhythm(X: Ctx) {
  const running = new Map<string, Promise<Beats | null>>();
  /** acha as batidas do arquivo, sem mexer no projeto. Um pedido repetido espera o mesmo trabalho */
  function hear(id: string): Promise<Beats | null> {
    const old = running.get(id); if (old) return old; const m = X.P().media[id], go = (async () => { const x = await X.pcm(m.path!, Math.min(m.dur || BEAT_MAX, BEAT_MAX)); return x?.length ? findBeats(x, () => new Promise(r => setTimeout(r))) : null })();
    running.set(id, go); X.busy(); return go.finally(() => { running.delete(id); X.busy() });
  }
  async function detect(c: Clip) {
    const id = c.media, m = id ? X.P().media[id] : null, ep = X.epoch(); if (!id || !m?.path) { X.toast('This clip has no audio file'); return } if (running.has(id)) return;
    try {
      const b = await hear(id), live = X.P().media[id]; if (ep !== X.epoch() || !live) return;
      if (!b) { X.toast('No steady beat was found in this sound'); X.busy(); return } live.beats = b; X.done(); X.toast(`${b.t.length} beats found, about ${Math.round(b.bpm)} BPM`);
    } catch (e) { if (ep === X.epoch()) X.fail(e, m.name) }
  }
  function forget(c: Clip) { const m = c.media ? X.P().media[c.media] : null; if (!m?.beats) return; delete m.beats; X.done() }
  /** o motivo de não dar para cortar estes clipes na batida, ou vazio */
  function why(L: Clip[]): string {
    if (L.length < 2) return 'Select two or more photos or videos on the same track'; if (L.some(c => c.track !== L[0].track)) return 'The selected clips must be on the same track'; if (L.some(X.locked)) return 'That track is locked';
    const skip = new Set(L.map(c => c.id)); return beatTimes(X.P(), skip).length ? '' : 'Detect the beats of a music clip first';
  }
  const usable = () => X.picks().filter(isMedia);
  /** emenda os clipes com cada corte numa batida. Quem vem depois na pista anda para a frente se faltar lugar. Devolve quantos caíram na batida, ou o motivo */
  function cut(L: Clip[], every: number): number | string {
    const P = X.P(), no = why(L); if (no) return no; const ids = new Set(L.map(c => c.id)), plan = beatPlan(L, beatTimes(P, ids), every, P.fps, c => reachOf(c, c.media ? P.media[c.media]?.dur : undefined)), on = plan.filter(q => q.on).length;
    if (!on) return 'The music has no beats under these clips'; const first = plan[0], last = plan[plan.length - 1], end = last.start + last.dur, was = Math.max(...L.map(c => c.start + c.dur)), same = (c: Clip) => !isA(c) && c.track === L[0].track && !ids.has(c.id);
    if (P.clips.some(c => same(c) && c.start < was - 1e-4 && c.start + c.dur > first.start + 1e-4)) return 'There is another clip between the selected ones. Select it too';
    const after = P.clips.filter(c => same(c) && c.start >= was - 1e-4), push = Math.max(0, end - Math.min(...after.map(c => c.start), Infinity)), to = new Map(plan.map(q => [q.id, q.start])); if (push > 1e-6) for (const c of after) to.set(c.id, onFrame(c.start + push, P.fps));
    if (isV1(L[0])) relieve(P, applyV1Moves(P, to, { link: X.linkOn(), locked: X.locked }, X.places()), X.park, X.locked); else for (const [id, s] of to) P.clips.find(c => c.id === id)!.start = s;
    for (const q of plan) P.clips.find(c => c.id === q.id)!.dur = q.dur; return on;
  }
  function ask() {
    const L = usable(), no = why(L); if (no) { X.toast(no); return } const box = document.createElement('div');
    box.innerHTML = `<div class="f w"><label for="bevery">Cut every</label><select id="bevery">${[[1, '1 beat'], [2, '2 beats'], [4, '4 beats'], [8, '8 beats']].map(([v, l]) => `<option value="${v}"${v === (+(localStorage.getItem('beatEvery') || 2)) ? ' selected' : ''}>${l}</option>`).join('')}</select></div><p class="hint">Puts the selected clips one after the other, with each cut on a beat. A video that is too short stops at the last beat it reaches.</p>`;
    X.dialog('Cut to the beat', [box], [['Cancel', X.closeDlg], ['Cut', () => {
      const n = +box.querySelector('select')!.value; localStorage.setItem('beatEvery', String(n)); X.closeDlg(); const live = usable(), r = cut(live, n); if (typeof r === 'string') { X.toast(r); return }
      X.done(); X.toast(r === live.length ? `${r} clips cut to the beat` : `${r} of ${live.length} clips cut to the beat`);
    }, true]]);
  }
  return { detect, forget, hear, ask, cut, busy: (id?: string | null) => id ? running.has(id) : running.size > 0, clear: () => running.clear() };
}
