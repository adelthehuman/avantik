// Estabilização na interface: analisar o movimento da câmera e os controles do painel. As contas ficam em src/engine/stab.ts.
import { Clip, Project, srcAt } from '../engine/model';
import { lockOf, stabAt, stabGap, stabOn, type Lock, type Region, type Stab } from '../engine/stab';

interface Ctx {
  P(): Project; /** clipes de todas as timelines do projeto */ all(): Clip[]; epoch(): number; locked(c: Clip): boolean; toast(s: string): void; fail(e: unknown, about?: string): void; failLock(e: unknown, about?: string): void; show(): void; /** redesenha e guarda no histórico */ done(): void;
  /** a pessoa desenha a caixa na prévia; devolve a região no arquivo e o instante dele, um texto se não der, ou null se desistir */ pick(c: Clip): Promise<{ box: Region; at: number } | string | null>;
  follow(path: string, media: string, a: number, b: number, at: number, box: Region): Promise<Lock | { cancelled: true } | { lost: true }>;
  run(path: string, a: number, b: number): Promise<Stab | { cancelled: true }>; stop(): void;
}
/** trecho do arquivo que o clipe mostra, em segundos */
export const spanIn = (c: Clip): [number, number] => { if (c.p.freeze) { const f = Math.max(0, +c.p.freezeT || 0); return [f, f + .05] } const a = Math.max(0, srcAt(c, 0)), b = Math.max(0, srcAt(c, c.dur)); return [Math.min(a, b), Math.max(a, b)] };
export function makeSteady(X: Ctx) {
  let live: { id: string; /** Lock on: o clipe */ clip?: string; pct: number } | null = null;
  const file = (c: Clip) => c.media ? X.P().media[c.media] : undefined;
  /** analisa o que falta e liga a estabilização. Devolve texto quando não dá para começar */
  async function analyze(c: Clip): Promise<Stab | null | string> {
    const m = file(c), id = c.media!; if (c.type !== 'video' || !m?.path) return 'This clip has no video file'; if (live) return 'Already stabilizing a video. Wait for it to end';
    // com 1 s de sobra, para aparar o clipe sem analisar de novo; e junto com os outros pedaços do mesmo vídeo que já usam a estabilização
    const L = X.all().filter(o => o.media === id && stabOn(o)).concat(c).map(spanIn), end = m.dur || Infinity, a = Math.max(0, Math.min(...L.map(s => s[0])) - 1), b = Math.min(end, Math.max(...L.map(s => s[1])) + 1);
    const go = X.run(m.path, a, b).then(r => 'cancelled' in r ? null : r), mine = live = { id, pct: 0 }; X.show(); try { return await go } finally { if (live === mine) live = null; X.show() }
  }
  async function start(c: Clip) {
    if (X.locked(c)) return; const ep = X.epoch(), id = c.id, name = file(c)?.name;
    try {
      const r = await analyze(c); if (ep !== X.epoch()) return; if (typeof r === 'string') { X.toast(r); return } const q = X.P().clips.find(o => o.id === id), m = q && file(q); if (!r || !q || !m || q.media !== c.media) return;
      m.stab = r; if (!stabOn(q)) q.p.stab = .5; X.done(); X.toast('Video stabilized');
    } catch (e) { if (ep === X.epoch()) X.fail(e, name) }
  }
  /** segue a região e devolve o caminho, sem mexer no projeto. Texto: o motivo de não dar */
  async function chase(c: Clip, box: Region, at: number): Promise<Lock | null | string> {
    const m = file(c), id = c.media!; if (c.type !== 'video' || !m?.path) return 'This clip has no video file'; if (c.p.freeze) return 'A frozen frame has no movement to follow'; if (live) return 'Already stabilizing a video. Wait for it to end';
    const [a, b] = spanIn(c), mine = live = { id, clip: c.id, pct: 0 }; X.show();
    try { const r = await X.follow(m.path, id, Math.max(0, a - 1), Math.min(m.dur || Infinity, b + 1), at, box); return 'cancelled' in r ? null : 'lost' in r ? 'There is not enough detail to follow there. Draw a box around something with clear edges' : r } finally { if (live === mine) live = null; X.show() }
  }
  async function lock(c: Clip) {
    if (X.locked(c)) return; if (live) { X.toast('Already stabilizing a video. Wait for it to end'); return } const ep = X.epoch(), id = c.id, name = file(c)?.name;
    try {
      const p = await X.pick(c); if (ep !== X.epoch() || !p) return; if (typeof p === 'string') { X.toast(p); return } const was = c.media, r = await chase(c, p.box, p.at); if (ep !== X.epoch()) return; if (typeof r === 'string') { X.toast(r); return }
      const q = X.P().clips.find(o => o.id === id); if (!r || !q || q.media !== was) return; q.lockOn = r; X.done(); X.toast(lostIn(q) ? 'Locked. The subject was lost in part of the clip' : 'Locked in place');
    } catch (e) { if (ep === X.epoch()) X.failLock(e, name) }
  }
  /** o assunto sumiu dentro do trecho que o clipe mostra */
  function lostIn(c: Clip) { const K = lockOf(c); if (!K) return false; const [a, b] = spanIn(c), f = (s: number) => s * K.fps - K.i0; return f(a) < K.ok[0] - 1.5 || f(b) > K.ok[1] + 2.5 }
  function lockHtml(c: Clip, num: (p: string, l: string, st: number, mul: number, anim: boolean) => string, chk: (p: string, l: string) => string): string {
    if (live?.clip === c.id) return `<div class="acts sm"><button type="button" id="stabno">Stop: ${live.pct}%</button></div><p class="hint">Following the subject. You can keep editing.</p>`; const K = lockOf(c);
    if (!K) return '<div class="acts sm"><button type="button" id="lkgo">Choose the subject…</button></div><p class="hint">Holds a face or an object in one spot while the world moves around it. Put the playhead where it shows well, then drag a box around it on the preview.</p>';
    const gap = stabGap(K, spanIn(c));
    return chk('lkMid', 'Move it to the center') + chk('lkRot', 'Cancel its rotation') + chk('lkSize', 'Keep its size') + num('lkZ', 'Zoom limit %', 1, 100, false) + chk('lkEdge', 'Hold even if the edges show')
      + `<p class="hint">Zoomed to about ${Math.round(info(c).zoom * 100)}%. If the subject slides away, raise the zoom limit or let the edges show.${gap ? ' This clip shows a part of the video that was not followed yet: choose the subject again.' : lostIn(c) ? ' The subject was lost in part of the clip: from there the picture stays still.' : ''}</p>`
      + '<div class="acts sm"><button type="button" id="lkgo">Choose again…</button><button type="button" id="lkoff">Turn off</button></div>';
  }
  function info(c: Clip) { const F = stabAt(file(c), c, spanIn(c)[0]), S = file(c)?.stab; return { gap: stabGap(S, spanIn(c)), zoom: F ? zoomOf(F, c) : 1 } }
  const zoomOf = (F: number[], c: Clip) => { let z = Infinity; const [a, b] = spanIn(c), m = file(c); for (let i = 0; i <= 12; i++) { const f = stabAt(m, c, a + (b - a) * i / 12); if (f) z = Math.min(z, Math.hypot(f[0], f[1])) } return Math.max(1, isFinite(z) ? z : Math.hypot(F[0], F[1])) };
  function html(c: Clip, num: (p: string, l: string, st: number, mul: number, anim: boolean) => string, chk: (p: string, l: string) => string): string {
    if (lockOf(c)) return '<p class="hint">Lock on is holding this clip. Turn it off to stabilize the whole picture.</p>';
    if (live && !live.clip && live.id === c.media) return `<div class="acts sm"><button type="button" id="stabno">Stop: ${live.pct}%</button></div><p class="hint">Following the camera movement. You can keep editing.</p>`;
    if (!stabOn(c)) return '<div class="acts sm"><button type="button" id="stabgo">Stabilize</button></div><p class="hint">Smooths shaky handheld video. The picture is zoomed in a little to hide the moving edges.</p>';
    const S = file(c)?.stab, i = info(c);
    return (c.p.stabFix ? '' : num('stab', 'Smoothing %', 1, 100, false)) + chk('stabFix', 'Hold still, like a tripod') + num('stabZ', 'Zoom limit %', 1, 100, false)
      + (i.gap ? `<div class="acts sm"><button type="button" id="stabgo">${S ? 'Analyze the new part' : 'Analyze'}</button></div><p class="hint">This clip shows a part of the video that was not analyzed yet.</p>` : `<p class="hint">Zoomed to about ${Math.round(i.zoom * 100)}%. If it still shakes, raise the zoom limit.</p>`)
      + '<div class="acts sm"><button type="button" id="staboff">Turn off</button></div>';
  }
  return { html, lockHtml, lock, chase, start, analyze, info, running: () => live, tell(p: number) { if (live) { live.pct = p; const b = document.querySelector('#stabno'); if (b) b.textContent = `Stop: ${p}%` } }, stop: () => X.stop(), clear() { if (live) X.stop(); live = null } };
}
