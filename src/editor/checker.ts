// Cartela de cor na interface: a grade com quatro cantos na prévia e o painel Color checker. As contas ficam em src/engine/checker.ts.
import { Clip, Project, clamp } from '../engine/model';
import { CHARTS, calibrate, convex, labLin, lookalike, pins, Pt, quadMap, retone, turn } from '../engine/checker';

interface Ctx {
  P(): Project; t(): number; ks(): number; esc(s: string): string; toast(s: string): void; locked(c: Clip): boolean; epoch(): number;
  /** ponto da tela do projeto para o do arquivo (0 a 1), e de volta */ toFile(c: Clip, x: number, y: number): Pt | null; toScreen(c: Clip, x: number, y: number): Pt | null;
  /** a imagem do arquivo na playhead, sem correção nem ajustes. null: ainda não chegou */ pixels(c: Clip): Promise<ImageData | null>;
  /** fecha os outros modos da prévia, e para */ clear(): void; /** nenhum outro modo da prévia aberto */ free(): boolean; show(): void; /** redesenha a grade */ ov(): void; fail(e: unknown, about?: string): void;
  done(L: Clip[]): void; point(e: PointerEvent): number[];
}
const opts = (k: string, esc: (s: string) => string) => Object.entries(CHARTS).map(([id, c]) => `<option value="${id}"${id === k ? ' selected' : ''}>${esc(c.name)}</option>`).join('');
const hex = (lab: [number, number, number]) => '#' + labLin(lab).map(v => { const x = Math.min(1, Math.max(0, v)); return Math.round((x <= .0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - .055) * 255).toString(16).padStart(2, '0') }).join('');
const WHY = { out: 'Part of the grid is outside the picture', light: 'The chart is too bright or too dark to read here. Try another moment of the video', match: 'These colors do not match this chart. Check the chart type, and that every square sits inside its patch', gray: 'The gray steps are not as bright as this chart says, so the brightness was left alone' };

export function makeChecker(X: Ctx) {
  let ed: { id: string; k: string; q: number[] } | null = null, busy = false, kind = localStorage.getItem('chart') || 'cc24'; if (!Object.hasOwn(CHARTS, kind)) kind = 'cc24';
  const tints = new Map<string, string[]>(), tint = (k: string) => { let L = tints.get(k); if (!L) tints.set(k, L = CHARTS[k].cells.map(c => hex(c.lab))); return L };
  const over = (c: Clip) => X.t() >= c.start - 1e-6 && X.t() < c.start + c.dur - 1e-6, on = (c: Clip | null) => !!c && ed?.id === c.id && over(c) && X.free();
  const warped = (c: Clip) => ['TL', 'TR', 'BR', 'BL'].some(k => ['x', 'y'].some(a => +c.p[`cp${k}${a}`] || c.kf[`cp${k}${a}`]?.length));
  const quad = (c: Clip): Pt[] | null => { const L = pins(ed!.q).map(([x, y]) => X.toScreen(c, x, y)); return L.every(Boolean) ? L as Pt[] : null };
  /** grade nova: no centro da parte que aparece na tela, na proporção da cartela */
  function fresh(c: Clip, k: string): number[] | null {
    const P = X.P(), ar = CHARTS[k].ar, h = Math.min(P.H * .45, P.W * .5 / ar), w = h * ar, L = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => X.toFile(c, P.W / 2 + a * w / 2, P.H / 2 + b * h / 2));
    if (L.every(p => p && p[0] >= 0 && p[0] <= 1 && p[1] >= 0 && p[1] <= 1)) return (L as Pt[]).flat();
    const m = P.media[c.media || ''], r = ar * (m?.h || P.H) / (m?.w || P.W), H = Math.min(.5, .5 / r), W = H * r; return [.5 - W / 2, .5 - H / 2, .5 + W / 2, .5 - H / 2, .5 + W / 2, .5 + H / 2, .5 - W / 2, .5 + H / 2];
  }
  function start(c: Clip) {
    if (X.locked(c)) return; if (!over(c)) { X.toast('Put the playhead where the chart shows, inside this clip'); return } if (warped(c)) { X.toast('Reset the corner pin of this clip first'); return }
    X.clear(); const F = c.p.chk, k = F?.k || kind, q = F ? [...F.q] : fresh(c, k); if (!q) return; ed = { id: c.id, k, q }; X.show(); X.ov();
  }
  async function match(c: Clip) {
    if (!on(c) || busy || X.locked(c)) return; const me = ed!, ep = X.epoch(), P = X.P(), m = P.media[c.media || ''], w = m?.w || P.W, h = m?.h || P.H;
    if (!convex(pins(me.q).map(([x, y]) => [x * w, y * h]), 64)) { X.toast('The corners are crossed. Drag them back into a rectangle'); return }
    busy = true; X.show();
    try {
      const im = await X.pixels(c); if (ep !== X.epoch() || ed !== me || !X.P().clips.includes(c)) return; if (!im) { X.toast('The picture is still loading. Try again in a moment'); return }
      let tone = !!c.p.chk?.t, r = calibrate(im, me.k, me.q, tone); if (r === 'gray') r = calibrate(im, me.k, me.q, tone = false); if (typeof r === 'string') { X.toast(WHY[r]); return }
      c.p.chk = r.fit; if (!c.kf.chkMix?.length && !(c.p.chkMix > 0)) c.p.chkMix = 1; ed = null; X.done([c]);
      X.toast(r.lost ? 'Colors matched. Some patches were too bright or too dark and were left out' : 'Colors matched to the chart');
    } catch (e) { if (ep === X.epoch()) X.fail(e, m?.name) } finally { busy = false; X.show() }
  }
  function stop() { if (!ed) return false; ed = null; return true }
  function html(c: Clip, num: (p: string, l: string, st: number, mul: number) => string): string {
    const F = c.p.chk, sel = (k: string) => `<div class="f w"><label for="chkind">Chart</label><select id="chkind">${opts(k, X.esc)}</select></div>`;
    if (ed?.id === c.id) return sel(ed.k) + `<div class="acts sm"><button type="button" id="chkgo" class="pri"${busy ? ' disabled' : ''}>Match colors</button><button type="button" id="chkturn">Rotate grid</button><button type="button" id="chkno">Cancel</button></div>`
      + (over(c) ? `<p class="hint">${CHARTS[ed.k].wb ? 'Drag the corners so the squares sit on the gray areas. Only the white balance changes, not the brightness.' : 'Drag the four corners until every square sits inside its patch. The small dots show the color each patch should have.'}</p>` : '<p class="hint">Put the playhead back where the chart shows.</p>');
    if (!F) return sel(kind) + '<div class="acts sm"><button type="button" id="chkon">Color checker</button></div><p class="hint">Fixes the colors of the footage from a color chart filmed in the same light. It comes before the color wheels, the LUT and the other color settings.</p>';
    const wb = CHARTS[F.k].wb;
    return num('chkMix', 'Correction %', 1, 100) + (wb ? '<p class="hint">White balance matched to the gray card.</p>' : `<p class="hint">Average color error: ${F.e[0].toFixed(1)} before, ${F.e[1].toFixed(1)} after.</p>${lookalike(F) ? '<p class="hint">The grays look like those of the unbranded card numbered 001 to 024, not of a ColorChecker.</p><div class="acts sm"><button type="button" id="chknum">Use the 001 to 024 card</button></div>' : F.k !== 'num24' && F.r < .5 && F.e[1] > 1.5 ? '<p class="hint">Several patches are far from the published colors of this chart, as on look-alike cards. The white balance is reliable; the other colors barely change.</p>' : ''}<label class="f w"><span>Match brightness</span><input type="checkbox" id="chktone"${F.t ? ' checked' : ''}></label><p class="hint">For log or badly exposed footage. Off keeps the brightness you filmed.</p>`)
      + '<div class="acts sm"><button type="button" id="chkon">Adjust the grid…</button><button type="button" id="chkall">Apply to the whole track</button><button type="button" id="chkoff">Remove correction</button></div><p class="hint">Copy look also carries this correction to other clips.</p>';
  }
  function pick(k: string) {
    if (!Object.hasOwn(CHARTS, k)) return; localStorage.setItem('chart', kind = k); if (ed) ed.k = k; X.show(); X.ov();
  }
  /** clique num botão do painel; false se não é daqui */
  function click(id: string, c: Clip): boolean {
    if (id === 'chkon') start(c); else if (id === 'chkgo') void match(c); else if (id === 'chkno') { stop(); X.show(); X.ov() }
    else if (id === 'chkturn') { if (ed) { ed.q = turn(ed.q); X.ov() } }
    else if (id === 'chknum') { const r = !X.locked(c) && lookalike(c.p.chk); if (r) { c.p.chk = r; localStorage.setItem('chart', kind = r.k); X.done([c]) } }
    else if (id === 'chktone') { if (!X.locked(c)) { const r = retone(c.p.chk, !c.p.chk.t); if (r) { c.p.chk = r; X.done([c]) } else { X.toast(WHY.gray); X.show() } } else X.show() }
    else if (id === 'chkoff') { if (!X.locked(c)) { c.p.chk = null; c.p.chkMix = 1; delete c.kf.chkMix; X.done([c]) } }
    else if (id === 'chkall') {
      const L = X.P().clips.filter(o => o !== c && (o.type === 'video' || o.type === 'image') && o.track === c.track); if (!L.length) { X.toast('There are no other videos or photos on this track'); return true } if (X.locked(c)) return true;
      for (const o of L) { o.p.chk = JSON.parse(JSON.stringify(c.p.chk)); o.p.chkMix = c.p.chkMix; delete o.kf.chkMix; if (c.kf.chkMix?.length) o.kf.chkMix = JSON.parse(JSON.stringify(c.kf.chkMix)) } X.done(L); X.toast(`Color applied to ${L.length} more ${L.length > 1 ? 'clips' : 'clip'} on this track`);
    } else return false;
    return true;
  }
  function svg(c: Clip | null): string {
    if (!c || !on(c)) return ''; const q = quad(c); if (!q) return ''; const ks = X.ks(), at = quadMap(q), f = ([x, y]: Pt) => `${(x * ks).toFixed(1)},${(y * ks).toFixed(1)}`, ch = CHARTS[ed!.k], T = tint(ed!.k);
    const box = (x: number, y: number, w: number, h: number) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => f(at(x + a * w / 2, y + b * h / 2))).join(' ');
    let s = ch.cells.map((p, i) => { const o = box(p.x, p.y, p.w * .8, p.h * .8); return `<polygon points="${o}" fill="none" stroke="#000" stroke-opacity=".55" stroke-width="2.6"/><polygon points="${o}" fill="none" stroke="#fff" stroke-width="1.2"/>` + (ch.wb ? '' : `<polygon points="${box(p.x, p.y, p.w * .22, p.h * .22)}" fill="${T[i]}" stroke="#000" stroke-opacity=".6" stroke-width=".8"/>`) }).join('');
    const o = q.map(f).join(' '); s += `<polygon points="${o}" fill="none" stroke="#fff" stroke-opacity=".7" stroke-width="3"/><polygon points="${o}" fill="none" stroke="var(--acc)" stroke-width="1.8"/>`;
    return s + q.map(p => { const [x, y] = f(p).split(','); return `<circle cx="${x}" cy="${y}" r="9" fill="rgba(16,16,20,.6)" stroke="#fff" stroke-width="2"/><circle cx="${x}" cy="${y}" r="2.5" fill="var(--acc)"/>` }).join('');
  }
  /** canto (0 a 3) ou meio (4) da grade sob o ponto; -1 se nada */
  function hit(c: Clip | null, p: number[]): number {
    if (!c || !on(c)) return -1; const q = quad(c); if (!q) return -1; let best = -1, d = 20; q.forEach(([x, y], i) => { const r = Math.hypot(x - p[0], y - p[1]) * X.ks(); if (r < d) { d = r; best = i } }); if (best >= 0) return best;
    let odd = false; for (let i = 0, j = 3; i < 4; j = i++) { const [xi, yi] = q[i], [xj, yj] = q[j]; if (yi > p[1] !== yj > p[1] && p[0] < (xj - xi) * (p[1] - yi) / (yj - yi) + xi) odd = !odd } return odd ? 4 : -1;
  }
  /** arrasta um canto, ou a grade inteira pelo meio. Enquanto a grade está aberta, o clique não seleciona nem move clipes */
  function down(e: PointerEvent, c: Clip | null, p: number[]): boolean {
    if (!c || !on(c)) return false; e.preventDefault(); const h = hit(c, p), me = ed!, q0 = quad(c); if (h < 0 || busy || !q0) return true;
    const mv = (ev: PointerEvent) => {
      if (ed !== me) return; const a = X.point(ev), dx = a[0] - p[0], dy = a[1] - p[1], N = q0.map(([x, y], i) => h === 4 || h === i ? X.toFile(c, x + dx, y + dy) : null);
      if (h === 4) { if (N.every(Boolean)) me.q = (N as Pt[]).flat().map(v => clamp(v, -2, 3)) } else if (N[h]) { me.q[h * 2] = clamp(N[h]![0], -2, 3); me.q[h * 2 + 1] = clamp(N[h]![1], -2, 3) } X.ov();
    };
    const up = () => { for (const k of ['pointerup', 'pointercancel']) removeEventListener(k, up); removeEventListener('pointermove', mv) };
    addEventListener('pointermove', mv); for (const k of ['pointerup', 'pointercancel']) addEventListener(k, up); return true;
  }
  return { html, click, pick, svg, hit, down, stop, on, /** a pessoa abriu a grade neste clipe */ open: (id: string | null) => !!ed && ed.id === id };
}
