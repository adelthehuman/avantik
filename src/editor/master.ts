// Seção Master audio do painel do projeto: limitador e volume da mixagem inteira. As contas ficam em src/engine/master.ts.
import type { Project } from '../engine/model';
import { MASTER_DEF, MASTER_GAIN, MASTER_TARGETS, type Master } from '../engine/master';

interface Mix { gain: number; before: number | null; after: number | null; peak: number | null }
interface Ctx {
  P(): Project; /** projeto inteiro em JSON, como vai para a exportação */ json(): string; epoch(): number; commit(): void; show(): void; toast(s: string): void; fail(e: unknown): void; busy(): boolean; jobs(): void;
  /** mixa e mede, sem desenhar nada */ mix(json: string): Promise<{ ok: boolean; master?: Mix }>;
}
const lufs = (v: number) => v.toFixed(1).replace('-', '−');
export function makeMaster(X: Ctx) {
  let running = false, last: { sig: string; mix: Mix } | null = null;
  const get = (): Master => X.P().master || MASTER_DEF;
  /** o que muda o som medido: tudo no projeto, menos o próprio ganho */
  const sigOf = () => { const J = JSON.parse(X.json()); if (J.master) delete J.master.gain; return JSON.stringify(J) };
  function html() {
    const m = get(), opt = MASTER_TARGETS.map(([v, l]) => `<option value="${v}"${v === (m.target === null ? '' : String(m.target)) ? ' selected' : ''}>${l}</option>`).join(''), known = MASTER_TARGETS.some(([v]) => v === (m.target === null ? '' : String(m.target)));
    return `<label class="f w"><span>On</span><input type="checkbox" id="mson"${m.on ? ' checked' : ''}></label>`
      + (m.on ? `<div class="f w"><label for="mstar">Loudness</label><select id="mstar">${known ? '' : `<option value="${m.target}" selected>${lufs(m.target!)} LUFS</option>`}${opt}</select></div>
      <div class="f w"><label for="msceil">Peak ceiling (dB)</label><input id="msceil" type="number" min="-12" max="0" step="0.1" value="${m.ceil}"></div>
      ${m.target === null ? '' : `<div class="acts sm"><button type="button" id="msgo"${running ? ' disabled' : ''}>${running ? 'Measuring…' : 'Measure the mix'}</button></div>`}<p class="hint" id="msinfo">${info()}</p>` : '')
      + '<p class="hint">Works on the whole mix, after every clip and track. The limiter holds the peaks. The export measures the mix again, so the file always reaches the loudness you chose.</p>';
  }
  function info() {
    const m = get(); if (m.target === null) return ''; const g = `${m.gain > 0 ? '+' : ''}${lufs(m.gain)} dB`;
    if (!last || last.mix.gain !== m.gain) return m.gain ? `The preview plays the mix at ${g}.` : 'Measure the mix to hear this loudness in the preview.';
    if (last.sig !== sigOf()) return `The project changed after the last measure. The preview plays the mix at ${g}.`;
    if (last.mix.before === null) return 'The mix is silent, or too short to measure.';
    const off = last.mix.after === null ? 0 : m.target - last.mix.after;
    return `The mix had ${lufs(last.mix.before)} LUFS. With ${g} it has ${lufs(last.mix.after ?? m.target)} LUFS and peaks at ${lufs(last.mix.peak ?? m.ceil)} dB.` + (off > .5 ? Math.abs(m.gain) >= MASTER_GAIN ? ' That is the most the volume can change.' : ' The peak ceiling does not let it get louder.' : '');
  }
  /** o ganho que saiu de uma medida ou de uma exportação do projeto inteiro */
  function took(mix: Mix, sig: string) { const m = X.P().master; if (!m?.on || m.target === null) return; last = { sig, mix }; if (Math.abs(m.gain - mix.gain) > .005) { m.gain = mix.gain; X.commit() } }
  async function measure(): Promise<Mix | null> {
    if (running) return null; if (X.busy()) { X.toast('Wait for the export to end'); return null }
    const ep = X.epoch(), json = X.json(), sig = sigOf(); running = true; X.jobs(); X.show();
    try { const r = await X.mix(json); if (ep !== X.epoch() || !r.ok) return null; if (!r.master) { X.toast('This project has no sound to measure'); return null } took(r.master, sig); return r.master }
    catch (e) { if (ep === X.epoch()) X.fail(e); return null } finally { running = false; X.jobs(); X.show() }
  }
  function set(q: Partial<Master>) { const P = X.P(), m = P.master = { ...get(), ...q }; if (q.target !== undefined) m.gain = 0; X.commit(); X.show(); if (m.on && m.target !== null && (q.on || q.target !== undefined) && P.clips.length) void measure() }
  /** true: o campo era desta seção */
  function change(el: HTMLInputElement | HTMLSelectElement): boolean {
    if (el.id === 'mson') { set({ on: (el as HTMLInputElement).checked }); return true }
    if (el.id === 'mstar') { set({ target: el.value === '' ? null : +el.value }); return true }
    if (el.id === 'msceil') { const v = Math.min(0, Math.max(-12, +el.value)); set({ ceil: el.value && isFinite(v) ? v : -1 }); return true }
    return false;
  }
  return { html, change, measure, took, sigOf, running: () => running };
}
