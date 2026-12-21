// Janela Generate: cronômetro, barras de cor com tom de 1 kHz e chuvisco de TV.
// O cronômetro é um texto comum; as barras e o chuvisco viram arquivos de mídia, feitos no processo principal.
import { BARS, BARS_MAX, BarsKind, STATIC_MAX, STATIC_MIN, TONE_MIN, TONES } from '../engine/bars';
import { CLOCK_FMT, clockText, parseClock } from '../engine/clock';
import { Clip, clamp, mk, onFrame, Project } from '../engine/model';

interface Ctx<At> {
  P(): Project; api: any; toast(s: string): void; fail(e: unknown): void; place(L: Clip[], to: At | null): void;
  /** põe o arquivo nas mídias do projeto e devolve o id. Vazio: o projeto mudou ou o arquivo não abriu */ register(f: { path: string; name: string; kind: string }): Promise<string | null>;
  drag(e: PointerEvent, label: string, dur: number, drop: (to: At | null) => void): void; button: HTMLElement; box: HTMLElement;
}
export interface TimerOpts { from: number; back: boolean; ms: boolean; fmt?: string }
/** um cronômetro novo. Para trás, dura um segundo a mais, para o zero aparecer */
export function timerClip(o: TimerOpts, W: number, H: number): Clip {
  return mk('text', { name: 'Timer', text: 'Timer', dur: o.back && o.from > 0 ? o.from + 1 : 10, size: 160, num: true, nMode: 'timer', nBase: o.from, nBack: o.back, nMs: o.ms, nFmt: o.fmt || 'auto' }, W, H);
}
export function barsClips(P: Project, img: string, snd: string | null, dur: number): Clip[] {
  const d = Math.max(1 / P.fps, onFrame(dur, P.fps)), L = [mk('image', { name: 'Color bars', media: img, dur: d, w: P.W, h: P.H }, P.W, P.H)];
  if (snd) L.push(mk('audio', { name: 'Tone 1 kHz', media: snd, dur: d }, P.W, P.H)); return L;
}
export const staticClip = (P: Project, id: string, dur: number, vol: number): Clip => mk('video', { name: 'TV static', media: id, dur: Math.max(1 / P.fps, onFrame(dur, P.fps)), w: P.W, h: P.H, vol }, P.W, P.H);

export function makeGenerate<At>(X: Ctx<At>) {
  const box = X.box, $ = <T extends HTMLElement = HTMLInputElement>(s: string) => box.querySelector(s) as T; let busy = false;
  const opts = (o: Record<string, string>, v: string) => Object.entries(o).map(([k, l]) => `<option value="${k}"${k === v ? ' selected' : ''}>${l}</option>`).join(''), row = (id: string, l: string, body: string) => `<div class="f w"><label for="${id}">${l}</label>${body}</div>`;
  const sel = (id: string, l: string, o: Record<string, string>, v: string) => row(id, l, `<select id="${id}">${opts(o, v)}</select>`), num = (id: string, l: string, v: number, max: number) => row(id, l, `<input id="${id}" type="number" min="1" max="${max}" step="1" value="${v}">`);
  box.innerHTML = `<section><h4>Timer</h4><p class="hint">Counts real seconds. Style it like any text.</p>${sel('gt_back', 'Direction', { up: 'Forwards', down: 'Backwards' }, 'up')}${row('gt_from', 'Start at', '<input id="gt_from" value="0:00" maxlength="14" spellcheck="false" autocomplete="off" title="Minutes and seconds, like 1:30. Hours work too: 1:00:00">')}${sel('gt_fmt', 'Format', CLOCK_FMT, 'auto')}<label class="f w"><span>Milliseconds</span><input id="gt_ms" type="checkbox"></label><button class="pri" data-gen="timer">Add timer</button></section>
<section><h4>Color bars and tone</h4>${sel('gb_kind', 'Pattern', Object.fromEntries(Object.entries(BARS).map(([k, v]) => [k, v[0]])), 'hd')}${sel('gb_tone', '1 kHz tone', { ...Object.fromEntries(TONES.map(v => [String(v), `${v} dBFS`])), none: 'No tone' }, '-20')}${num('gb_dur', 'Duration (s)', 10, BARS_MAX)}<button class="pri" data-gen="bars">Add color bars</button></section>
<section><h4>TV static</h4><p class="hint">Moving static with white noise.</p>${num('gs_dur', 'Duration (s)', 5, STATIC_MAX)}${row('gs_vol', 'Volume', '<input id="gs_vol" type="range" min="0" max="100" step="1" value="100">')}<button class="pri" data-gen="static">Add static</button></section>`;
  // a contagem para trás precisa de um tempo de partida
  $('#gt_back').onchange = () => { const f = $('#gt_from'); if ($('#gt_back').value === 'down' && !parseClock(f.value)) f.value = '0:10'; else if ($('#gt_back').value === 'up' && f.value === '0:10') f.value = '0:00' };
  $('#gt_from').onchange = () => { const v = parseClock($('#gt_from').value); if (v !== null) $('#gt_from').value = clockText(v * 1000, { ms: v % 1 > 0 }) };
  const sec = (id: string, max: number) => clamp(parseFloat($(id).value) || 5, 1, max);

  /** um arquivo já feito para este projeto, com os mesmos ajustes, serve de novo */
  async function had(key: string): Promise<string | null> {
    const M = X.P().media as Record<string, any>, id = Object.keys(M).find(k => M[k].gen === key && M[k].path); return id && !(await X.api.checkMissing([M[id].path])).length ? id : null;
  }
  async function own(f: { path: string; name: string; kind: string }, key: string) { const id = await X.register(f); if (id) (X.P().media[id] as any).gen = key; return id }
  async function bars(kind: BarsKind, db: number | null, dur: number, to: At | null) {
    const P = X.P(), len = Math.max(TONE_MIN, Math.ceil(dur)), kb = `bars|${kind}|${P.W}x${P.H}`, kt = `tone|${db}|${len}`; let b = await had(kb), t = db === null ? null : await had(kt);
    const F = !b || (db !== null && !t) ? await X.api.makeBars({ ...(b ? {} : { bars: { kind, w: P.W, h: P.H } }), ...(db !== null && !t ? { tone: { db, sec: len } } : {}) }) : {};
    if (X.P() !== P) return; if (F.bars) b = await own(F.bars, kb); if (F.tone) t = await own(F.tone, kt);
    if (X.P() !== P || !b || (db !== null && !t)) return; X.place(barsClips(P, b, t, dur), to);
  }
  async function noise(dur: number, vol: number, to: At | null) {
    const P = X.P(), len = Math.max(STATIC_MIN, Math.ceil(dur)), key = `static|${P.W}x${P.H}|${len}`; let id = await had(key);
    if (!id) { X.toast('Making the static…'); const f = await X.api.makeStatic({ w: P.W, h: P.H, sec: len }); if (X.P() !== P) return; id = await own(f, key) }
    if (X.P() === P && id) X.place([staticClip(P, id, dur, vol)], to);
  }
  function add(k: string, to: At | null = null) {
    if (k === 'timer') {
      const from = parseClock($('#gt_from').value); if (from === null) { X.toast('Type the start time as 1:30, 90 or 1:00:00'); return }
      const P = X.P(), c = timerClip({ from, back: $('#gt_back').value === 'down', ms: $('#gt_ms').checked, fmt: $('#gt_fmt').value }, P.W, P.H); box.hidden = true; X.place([c], to); return;
    }
    if (busy) return; busy = true; box.hidden = true; const db = $('#gb_tone').value;
    (k === 'bars' ? bars($('#gb_kind').value as BarsKind, db === 'none' ? null : +db, sec('#gb_dur', BARS_MAX), to) : noise(sec('#gs_dur', STATIC_MAX), +$('#gs_vol').value / 100, to)).catch(X.fail).finally(() => { busy = false });
  }
  X.button.onclick = () => { box.hidden = !box.hidden; if (!box.hidden) box.style.top = Math.max(12, Math.min(X.button.getBoundingClientRect().top, innerHeight - box.offsetHeight - 12)) + 'px' };
  const hit = (e: Event) => (e.target as HTMLElement).closest('[data-gen]') as HTMLElement | null;
  box.onclick = e => { const b = hit(e); if (b) add(b.dataset.gen!) };
  box.onpointerdown = e => { const b = hit(e); if (!b) return; const k = b.dataset.gen!, c = $('#gt_back').value === 'down' ? (parseClock($('#gt_from').value) || 0) + 1 : 10; X.drag(e, b.textContent!.replace(/^Add /, ''), k === 'timer' ? c : sec(k === 'bars' ? '#gb_dur' : '#gs_dur', k === 'bars' ? BARS_MAX : STATIC_MAX), to => add(k, to)) };
  addEventListener('pointerdown', e => { if (!box.hidden && !box.contains(e.target as Node) && !X.button.contains(e.target as Node)) box.hidden = true }, true);
  return { add };
}
