// Painéis de equalizador e compressor: gráfico com pontos arrastáveis, espectro ao vivo e medidor de redução.
import { tint } from './theme';
import type { Clip } from '../engine/model';
import { clamp } from '../engine/model';
import { Rig, BANDS, eqCurve, reduction } from '../engine/audio';
import { tr } from './i18n';

interface Ctx { cur(): Clip | null; rig: Rig; media(c: Clip): HTMLMediaElement | undefined; change(c: Clip): void; commit(): void; playing(): boolean }
const FMIN = 20, FMAX = 20000, GMAX = 18, DOT = ['#b59cff', '#875bff', '#6f86ff', '#58c4c0', '#83e6a1', '#f4f4f5'];
/** uma casa decimal, com a mesma vírgula ou ponto dos campos numéricos (formato do sistema) */
const n1 = (v: number) => v.toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const NAMES = ['Low cut', 'Lows', 'Mid 1', 'Mid 2', 'Highs', 'High cut'];
export const eqHTML = '<canvas id="eqg" class="graph" style="height:150px" role="img" aria-label="Equalizer curve"></canvas><p class="hint" id="eqh"></p>';
export const compHTML = '<canvas id="cpg" class="graph" style="height:120px" role="img" aria-label="Compressor curve"></canvas><div class="gr"><span>Reduction</span><i><b id="grb"></b></i><output id="grv">0 dB</output></div>';

export function makeSound(X: Ctx) {
  const cv = (id: string) => document.getElementById(id) as HTMLCanvasElement | null;
  const xOf = (f: number, w: number) => Math.log(f / FMIN) / Math.log(FMAX / FMIN) * w, fOf = (x: number, w: number) => FMIN * (FMAX / FMIN) ** (x / w);
  const yOf = (g: number, h: number) => h / 2 - g / GMAX * (h / 2 - 8);
  const prep = (c: HTMLCanvasElement) => { const w = c.clientWidth, h = c.clientHeight, d = devicePixelRatio || 1; if (c.width !== Math.round(w * d) || c.height !== Math.round(h * d)) { c.width = Math.round(w * d); c.height = Math.round(h * d) } const g = c.getContext('2d')!; g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h); g.font = '11px Inter,system-ui'; return { g, w, h } };
  const dots = (c: Clip, w: number, h: number) => BANDS.map(([t, f, g], i) => { const F = c.p[f] || (t === 'highpass' ? FMIN : FMAX); return { i, x: clamp(xOf(F, w), 7, w - 7), y: g ? yOf(clamp(c.p[g], -GMAX, GMAX), h) : h - 10 } });
  let drag = -1, hov = -1;
  let fftBuf = new Float32Array(0), freqBuf = new Float32Array(0), freqW = 0, eqSig = '', eqRes: Float32Array | null = null;
  function eq(c: Clip) {
    const el = cv('eqg'); if (!el || !el.clientWidth) return; const { g, w, h } = prep(el), on = c.p.eqOn;
    g.strokeStyle = tint('--line'); g.fillStyle = tint('--mut'); g.lineWidth = 1;
    for (const [f, l] of [[100, '100'], [1000, '1k'], [10000, '10k']] as const) { const x = xOf(f, w); g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); g.fillText(l, x + 3, h - 4) }
    for (const d of [-12, 0, 12]) { const y = yOf(d, h); g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); g.fillText((d > 0 ? '+' : '') + d, 3, y - 3) }
    const an = X.playing() ? X.rig.of(X.media(c))?.an : null;
    if (an) { // espectro do som já equalizado (buffer reutilizado sem alocar a cada quadro)
      if (fftBuf.length !== an.frequencyBinCount) fftBuf = new Float32Array(an.frequencyBinCount);
      an.getFloatFrequencyData(fftBuf); const hz = an.context.sampleRate / an.fftSize;
      g.beginPath(); g.moveTo(0, h); for (let x = 0; x <= w; x += 2) { const i0 = Math.floor(fOf(x, w) / hz), i1 = Math.max(i0 + 1, Math.floor(fOf(x + 2, w) / hz)); let m = -120; for (let i = i0; i < i1 && i < fftBuf.length; i++) m = Math.max(m, fftBuf[i]); g.lineTo(x, h - clamp((m + 100) / 80, 0, 1) * h) } g.lineTo(w, h); g.fillStyle = 'rgba(47,143,78,.45)'; g.fill();
    }
    const n = Math.ceil(w);
    if (freqW !== n) { freqW = n; freqBuf = new Float32Array(n); for (let i = 0; i < n; i++) freqBuf[i] = fOf(i, w); eqSig = '' }
    const sig = `${n}|${c.p.hpF},${c.p.loF},${c.p.loG},${c.p.m1F},${c.p.m1G},${c.p.m1Q},${c.p.m2F},${c.p.m2G},${c.p.m2Q},${c.p.hiF},${c.p.hiG},${c.p.lpF}`;
    if (sig !== eqSig || !eqRes) { eqSig = sig; eqRes = eqCurve(c.p, freqBuf) }
    g.beginPath(); eqRes.forEach((v, i) => g.lineTo(i, yOf(v, h))); g.strokeStyle = on ? tint('--acc') : '#6b6b76'; g.lineWidth = 2; g.stroke();
    for (const d of dots(c, w, h)) { g.beginPath(); g.arc(d.x, d.y, d.i === drag || d.i === hov ? 7 : 5, 0, 7); g.fillStyle = on ? DOT[d.i] : '#6b6b76'; g.fill(); g.strokeStyle = tint('--bg'); g.lineWidth = 1.5; g.stroke() }
    const H = document.getElementById('eqh')!, k = drag >= 0 ? drag : hov, s = k < 0 ? 'Drag the points. The mouse wheel changes how wide the mids are.' : `${NAMES[k]}: ${c.p[BANDS[k][1]] ? Math.round(c.p[BANDS[k][1]]) + ' Hz' : 'off'}${BANDS[k][2] ? `, ${n1(c.p[BANDS[k][2]!])} dB` : ''}${BANDS[k][3] ? `, Q ${n1(c.p[BANDS[k][3]!])}` : ''}`;
    const T = tr(s); if (H.textContent !== T) H.textContent = T; // já na língua da tela
  }
  function comp(c: Clip) {
    const el = cv('cpg'); if (!el || !el.clientWidth) return; const { g, w, h } = prep(el), LO = -60, X0 = (d: number) => (d - LO) / -LO * w, Y0 = (d: number) => h - (d - LO) / -LO * h;
    g.strokeStyle = tint('--line'); g.fillStyle = tint('--mut'); for (const d of [-40, -20]) { g.beginPath(); g.moveTo(X0(d), 0); g.lineTo(X0(d), h); g.moveTo(0, Y0(d)); g.lineTo(w, Y0(d)); g.stroke(); g.fillText(d + ' dB', X0(d) + 3, h - 4) }
    g.setLineDash([3, 4]); g.beginPath(); g.moveTo(0, h); g.lineTo(w, 0); g.strokeStyle = tint('--mut'); g.stroke(); g.setLineDash([]);
    g.beginPath(); for (let d = LO; d <= 0; d += .5) g.lineTo(X0(d), Y0(d - reduction(d, c.p.cT, c.p.cR, c.p.cK) + c.p.cM)); g.strokeStyle = c.p.cOn ? tint('--acc') : '#6b6b76'; g.lineWidth = 2; g.stroke();
    const gr = X.playing() && c.p.cOn ? X.rig.of(X.media(c))?.gr || 0 : 0; document.getElementById('grb')!.style.width = clamp(gr / 24 * 100, 0, 100) + '%';
    document.getElementById('grv')!.textContent = gr > .05 ? '−' + n1(gr) + ' dB' : '0 dB';
  }
  function draw() { const c = X.cur(); if (c && (c.type === 'audio' || c.type === 'video')) { eq(c); comp(c) } }
  const at = (e: MouseEvent, el: HTMLElement) => { const r = el.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] };
  const near = (c: Clip, el: HTMLElement, x: number, y: number) => { let b = -1, m = 18; for (const d of dots(c, el.clientWidth, el.clientHeight)) { const q = Math.hypot(d.x - x, d.y - y); if (q < m) { m = q; b = d.i } } return b };
  const I = document.getElementById('insp')!;
  I.addEventListener('pointerdown', e => {
    const el = e.target as HTMLElement, c = X.cur(); if (el.id !== 'eqg' || !c) return; const p = at(e, el); drag = near(c, el, p[0], p[1]); if (drag < 0) return; e.preventDefault(); let moved = false;
    const mv = (ev: PointerEvent) => {
      moved = true; const [x, y] = at(ev, el), w = el.clientWidth, h = el.clientHeight, [t, f, g] = BANDS[drag]; let F = Math.round(clamp(fOf(clamp(x, 0, w), w), FMIN, FMAX));
      if (t === 'highpass' && F < 24) F = 0; if (t === 'lowpass' && F > 19000) F = 0; // na borda, o corte desliga
      c.p.eqOn = true; c.p[f] = F; if (g) { const v = (h / 2 - y) / (h / 2 - 8) * GMAX; c.p[g] = Math.abs(v) < .5 ? 0 : Math.round(clamp(v, -GMAX, GMAX) * 10) / 10 }
      X.change(c); draw();
    };
    const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); drag = -1; if (moved) X.commit(); draw() };
    addEventListener('pointermove', mv); addEventListener('pointerup', up);
  });
  I.addEventListener('pointermove', e => { const el = e.target as HTMLElement, c = X.cur(); const h = el.id === 'eqg' && c ? near(c, el, ...at(e, el) as [number, number]) : -1; if (h !== hov && drag < 0) { hov = h; if (c) draw() } });
  let wt: any; I.addEventListener('wheel', e => {
    const el = e.target as HTMLElement, c = X.cur(); if (el.id !== 'eqg' || !c) return; const p = at(e, el), k = near(c, el, p[0], p[1]), q = k >= 0 && BANDS[k][3]; if (!q) return;
    e.preventDefault(); c.p[q] = Math.round(clamp(c.p[q] * (e.deltaY < 0 ? 1.12 : 1 / 1.12), .2, 12) * 100) / 100; X.change(c); draw(); clearTimeout(wt); wt = setTimeout(X.commit, 300);
  }, { passive: false });
  return { draw };
}
