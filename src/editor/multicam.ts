// Multicâmera: montar a partir de clipes sincronizados e a janela com todas as câmeras, para cortar por clique ou pelos números.
import { CAMS_MAX, camClip, camOf, camSpan, planCams, switchCam } from '../engine/cams';
import { clamp, Clip, isA, onFrame, Project, rate, srcAt, uid } from '../engine/model';

interface Ctx {
  P(): Project; t(): number; playing(): boolean; locked(c: Clip): boolean; cur(): Clip | null; picks(): Clip[]; esc(s: any): string; toast(s: string): void; ready(id: string): { url?: string; pic?: string };
  cut(c: Clip, at: number): Clip; detachSound(c: Clip): Clip; reparent(c: Clip, id: string | null): unknown; track(start: number, dur: number, from: number, skip: Set<string>): number; sync(): Promise<boolean>; canSync(c: Clip): boolean; packed(): boolean; closeGaps(): void; /** pista livre para um clipe de som que mudou de lugar */ seat(c: Clip): void;
  /** arquivos da janela de mídias separados por gravação, com o começo de cada um. null: não deu, e o aviso já apareceu */ takes(ids: string[]): Promise<{ cams: string[]; sound: string | null; at: Record<string, number> }[] | null>; clipOf(id: string): Promise<Clip>; epoch(): number;
  /** redesenha e guarda no histórico. `ids`: o que fica selecionado */ done(ids?: string[]): void; dialog(title: string, body: (Node | string)[], btns: [string, () => void, boolean?][]): void; closeDlg(): void;
}
export function makeMulticam(X: Ctx) {
  const box = document.querySelector<HTMLElement>('#cams')!, grid = box.querySelector<HTMLElement>('.camg')!, head = box.querySelector<HTMLElement>('header')!; let open = false, sig = '', rq = 0;
  /** monta: tira os clipes das câmeras, põe o programa no lugar e cuida do som. `sound`: id de um clipe, ou vazio para o som de cada câmera. Texto: o motivo */
  function build(V: Clip[], sound: string): Clip[] | string {
    const P = X.P(), vid = V.filter(c => c.type === 'video'), plan = planCams(P, vid); if (typeof plan === 'string') return plan; if (V.some(X.locked)) return 'That track is locked';
    const src = V.find(c => c.id === sound), id = uid(), gone = new Set(vid.map(c => c.id)), a = plan.parts[0].start, z = plan.parts[plan.parts.length - 1], len = z.start + z.dur - a, own = new Map(plan.from.map(c => [c.id, { mute: !!c.p.mute }]));
    if (src?.type === 'video') { // o som de uma câmera corre inteiro por baixo dos cortes
      const m = P.media[src.media!]!, off = (src.srcIn || 0) - src.start, b = X.detachSound(src), s = Math.max(a, -off), e = Math.min(a + len, m.dur! - off); b.p.mute = false; b.start = s; b.srcIn = +(s + off).toFixed(6); b.dur = +(Math.floor((e - s) * P.fps + .01) / P.fps).toFixed(6); X.seat(b);
    }
    if (src) for (const c of V) if (isA(c) && c !== src) c.p.mute = true;
    for (const c of P.clips) if (c.parent && gone.has(c.parent) && !gone.has(c.id)) X.reparent(c, null);
    const at = X.track(a, len, Math.min(...vid.map(c => c.track)), gone); (P.cams ||= {})[id] = plan.cam;
    const parts = plan.parts.map(q => { const c = camClip(plan.from[q.k], id, q, at); c.p.mute = src ? true : own.get(plan.from[q.k].id)!.mute; return c });
    P.clips = [...P.clips.filter(c => !gone.has(c.id)), ...parts];
    if (at === 0 && X.packed()) { // a V1 emenda: o som anda junto com o programa
      const w = parts[0].start, S = src ? P.clips.filter(c => isA(c) && (c === src || (src.type === 'video' && c.media === src.media && c.name === 'Audio from ' + src.name))) : [], was = S.map(c => c.start); X.closeGaps(); S.forEach((c, i) => { c.start = Math.max(0, was[i] + parts[0].start - w) }); S.forEach(X.seat);
    }
    return parts;
  }
  function ask() {
    const L = X.picks().filter(c => c.type === 'video' || c.type === 'audio'), V = L.filter(c => c.type === 'video'); if (new Set(V.map(c => c.media)).size < 2) { X.toast('Select the clips of at least two cameras'); return } if (L.some(X.locked)) { X.toast('That track is locked'); return }
    const d = document.createElement('div'), A = L.filter(c => c.type === 'audio'), can = L.filter(X.canSync).length > 1, o = (v: string, l: string, on: boolean, name = false) => `<option value="${X.esc(v)}"${on ? ' selected' : ''}${name ? ' translate="no"' : ''}>${X.esc(l)}</option>`;
    d.innerHTML = `${can ? '<label class="opt"><input type="checkbox" id="mcsync" checked> Line them up by their sound first</label>' : ''}<div class="f w"><label for="mcsnd">Sound from</label><select id="mcsnd">${[...A, ...V].map((c, i) => o(c.id, c.name, !i, true)).join('')}${o('', 'Each camera', false)}</select></div><p class="hint">The cameras become one track. The lowest video track is camera 1. While the multicam window is open, keys 1 to 9 cut to a camera at the playhead, also during playback.</p>`;
    X.dialog('Create multicam', [d], [['Cancel', X.closeDlg], ['Create', async () => {
      const snd = d.querySelector('select')!.value, ids = new Set(L.map(c => c.id)), line = d.querySelector<HTMLInputElement>('#mcsync')?.checked; X.closeDlg(); if (line && !await X.sync()) return;
      const r = build(X.P().clips.filter(c => ids.has(c.id)), snd); if (typeof r === 'string') { X.toast(r); return } X.done([r[0].id]); show(true); X.toast(`Multicam with ${camOf(X.P(), r[0])!.cam.angles.length} cameras created`);
    }, true]]);
  }
  /** da janela de mídias: uma multicâmera para cada gravação, uma depois da outra, no fim da timeline */
  function pool(ids: string[]) {
    const P0 = X.P(), V = ids.filter(id => P0.media[id]?.kind === 'video' && P0.media[id].path); if (V.length < 2) { X.toast('Select the videos of at least two cameras'); return }
    const d = document.createElement('div'); d.innerHTML = `<p>${ids.filter(id => P0.media[id]?.kind !== 'image').length} files selected. They are lined up by their sound, and each recording becomes its own multicam at the end of the timeline.</p><div class="f w"><label for="mcsnd">Sound from</label><select id="mcsnd"><option value="one">Separate recording, or camera 1</option><option value="each">Each camera</option></select></div><p class="hint">Cameras are numbered by file name. A separate audio recording can be selected together with the videos.</p>`;
    X.dialog('Create multicam', [d], [['Cancel', X.closeDlg], ['Create', async () => {
      const one = d.querySelector('select')!.value === 'one', ep = X.epoch(); X.closeDlg(); const T = await X.takes(ids); if (!T || X.epoch() !== ep) return; if (!T.length) { X.toast('No two videos have matching sound'); return }
      const P = X.P(), made: Clip[] = [], used = new Set<string>(); let why = '';
      for (const q of T) {
        const cams = [...q.cams].sort((a, b) => P.media[a].name.localeCompare(P.media[b].name, undefined, { numeric: true, sensitivity: 'base' })), L: Clip[] = [], F = 1 / P.fps; if (cams.length > CAMS_MAX) { why = `A multicam has ${CAMS_MAX} cameras at most`; continue }
        for (const id of cams) L.push(await X.clipOf(id)); const snd = one && q.sound ? await X.clipOf(q.sound) : null; if (X.epoch() !== ep) return;
        const end = Math.max(0, ...P.clips.filter(c => !X.packed() || (!isA(c) && c.track === 0)).map(c => c.start + c.dur)), t0 = Math.min(...cams.map(id => q.at[id]));
        // o começo cai no quadro, e a sobra vai para dentro do arquivo: a sincronia não perde a fração do quadro
        L.forEach((c, i) => { const e = q.at[cams[i]] - t0, s = Math.ceil(e * P.fps - 1e-4) / P.fps; c.start = onFrame(end + s, P.fps); c.srcIn = Math.max(0, +(s - e).toFixed(6)); c.dur = +(Math.max(1, Math.floor(((P.media[cams[i]].dur || c.dur) - c.srcIn) * P.fps + .01)) * F).toFixed(6); c.track = i });
        if (snd) { const z = Math.max(...L.map(c => c.start + c.dur)) - end, e = q.at[q.sound!] - t0, s = Math.max(0, e); snd.start = onFrame(end + Math.ceil(s * P.fps - 1e-4) / P.fps, P.fps); snd.srcIn = Math.max(0, +(snd.start - end - e).toFixed(6)); snd.dur = +Math.min(z - (snd.start - end), P.media[q.sound!].dur! - snd.srcIn).toFixed(6); P.clips.push(snd); X.seat(snd) }
        const r = build(snd ? [...L, snd] : L, snd ? snd.id : one ? L[0].id : ''); if (typeof r === 'string') { why = r; if (snd) P.clips = P.clips.filter(c => c !== snd); continue }
        made.push(...r); for (const id of [...cams, ...(q.sound ? [q.sound] : [])]) used.add(id);
      }
      if (!made.length) { X.toast(why); return } X.done([made[0].id]); show(true); const n = new Set(made.map(c => c.cam!.id)).size, left = ids.filter(id => P.media[id]?.kind !== 'image' && !used.has(id)).length;
      X.toast(`${n} ${n > 1 ? 'multicams' : 'multicam'} created${left ? `. ${left} ${left > 1 ? 'files' : 'file'} left out` : ''}`);
    }, true]]);
  }
  /** o pedaço de multicâmera sob o cursor: o selecionado, se for ele, ou o da pista mais alta */
  function here(t = X.t()): Clip | null {
    const P = X.P(), h = .5 / P.fps, L = P.clips.filter(c => camOf(P, c) && t > c.start - h && t < c.start + c.dur - h && !P.vt[c.track]?.off), s = X.cur(); return s && L.includes(s) ? s : L.sort((a, b) => b.track - a.track)[0] || null;
  }
  /** a câmera k entra no cursor, com um corte, ou no pedaço inteiro */
  function go(k: number, all = false) {
    const P = X.P(), c = here(); if (!c) { X.toast('Put the playhead inside a multicam clip'); return } if (X.locked(c)) { X.toast('That track is locked'); return }
    const n = P.clips.length, was = c.media, r = switchCam(P, c, k, all ? null : X.t(), X.cut); if (typeof r === 'string') { X.toast(r); return } if (r !== c || r.media !== was || n !== P.clips.length) X.done(X.playing() ? undefined : [r.id]);
  }

  // ---------- janela ----------
  function show(on: boolean) { open = on; box.hidden = !on; document.querySelector('#bcams')!.setAttribute('aria-pressed', String(on)); sig = ''; cancelAnimationFrame(rq); if (on) { place(); loop() } else grid.innerHTML = '' }
  function place(x?: number, y?: number) {
    const w = box.offsetWidth, h = box.offsetHeight, p = JSON.parse(localStorage.getItem('camPos') || 'null') || [90, 60]; x ??= +p[0] || 0; y ??= +p[1] || 0; box.style.left = clamp(x, 0, Math.max(0, innerWidth - w)) + 'px'; box.style.top = clamp(y, 0, Math.max(0, innerHeight - h)) + 'px';
  }
  function loop() {
    if (!open) return; rq = requestAnimationFrame(loop); const P = X.P(); if (!P) return; const c = here(), q = c && camOf(P, c), t = X.t(), play = X.playing();
    const s = q ? c!.cam!.id + q.cam.angles.map(a => a.media + (X.ready(a.media).url || '')).join() : 'none' + Object.keys(P.cams || {}).length;
    if (s !== sig) {
      sig = s; grid.style.setProperty('--n', String(q ? Math.ceil(Math.sqrt(q.cam.angles.length)) : 1));
      grid.innerHTML = q ? q.cam.angles.map((a, i) => { const r = X.ready(a.media); return `<button type="button" data-cam="${i}" title="Click: cut here. ⌥ click: change the whole clip">${r.url ? `<video muted playsinline preload="auto" src="${X.esc(r.url)}"${r.pic ? ` poster="${X.esc(r.pic)}"` : ''}></video>` : r.pic ? `<img src="${X.esc(r.pic)}" alt="">` : ''}<span><b>${i + 1}</b> <i translate="no">${X.esc(a.name)}</i></span></button>` }).join('') : `<p class="hint">${Object.keys(P.cams || {}).length ? 'Put the playhead inside a multicam clip' : 'No multicam yet. Select the videos of two or more cameras, on the timeline or in the Media window, then right-click and choose Create multicam.'}</p>`;
    }
    if (!q || !c) return; const g = srcAt(c, clamp(t - c.start, 0, c.dur)) - q.cam.angles[q.k].off, v = rate(c);
    for (const [i, b] of [...grid.children].entries()) {
      const a = q.cam.angles[i], at = a.off + g, dur = P.media[a.media]?.dur || 0, off = at < -.02 || at > dur + .02; b.classList.toggle('on', i === q.k); b.classList.toggle('out', off); const e = b.querySelector('video'); if (!e || e.readyState < 1) continue;
      if (play && !off) { if (e.playbackRate !== v) e.playbackRate = clamp(v, .1, 8); if (e.paused) { e.currentTime = at; void e.play().catch(() => { /* recusa quando a pausa vem logo depois */ }) } else if (Math.abs(e.currentTime - at) > .15 && !e.seeking) e.currentTime = at }
      else { if (!e.paused) e.pause(); if (!off && Math.abs(e.currentTime - at) > .02 && !e.seeking) e.currentTime = Math.max(0, at) }
    }
  }
  grid.onclick = e => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-cam]'); if (b) { go(+b.dataset.cam!, e.altKey); b.blur() } };
  box.querySelector<HTMLElement>('#camx')!.onclick = () => show(false);
  head.addEventListener('pointerdown', e => {
    if (e.button || (e.target as HTMLElement).closest('button')) return; e.preventDefault(); const r = box.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top, mv = (ev: PointerEvent) => place(ev.clientX - dx, ev.clientY - dy);
    const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); localStorage.setItem('camPos', JSON.stringify([box.offsetLeft, box.offsetTop])) }; addEventListener('pointermove', mv); addEventListener('pointerup', up);
  });
  addEventListener('resize', () => { if (open) place(box.offsetLeft, box.offsetTop) });
  /** seção do inspetor */
  function html(c: Clip): string {
    const P = X.P(), q = camOf(P, c); if (!q) return ''; return `<div class="f w"><label for="camk">Camera</label><select id="camk">${q.cam.angles.map((a, i) => `<option value="${i}"${i === q.k ? ' selected' : ''}${camSpan(P, c, i) ? '' : ' disabled'} translate="no">${i + 1} · ${X.esc(a.name)}</option>`).join('')}</select></div><div class="acts sm"><button type="button" id="camopen">Open the multicam window</button></div><p class="hint">Each camera keeps its own look: a new cut copies it from the nearest cut of the same camera.</p>`;
  }
  /** tecla de número com a janela aberta. true: foi usada */
  function key(e: KeyboardEvent): boolean { const m = /^(?:Digit|Numpad)([1-9])$/.exec(e.code); if (!open || !m || e.metaKey || e.ctrlKey || e.shiftKey || +m[1] > CAMS_MAX) return false; if (!e.repeat) go(+m[1] - 1, e.altKey); return true }
  return { ask, pool, build, show, isOpen: () => open, html, key, go, change: (c: Clip, k: number) => { const r = switchCam(X.P(), c, k, null, X.cut); if (typeof r === 'string') X.toast(r); else X.done([r.id]) } };
}
