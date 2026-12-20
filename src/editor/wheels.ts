// Rodas de cor interativas (Lift / Gamma / Gain) no painel Color do inspetor.
// Funciona igual em camadas de efeito (SVG feComponentTransfer) e em vídeos/fotos (shader WebGL2).
import { Clip, clamp, kv, r2, WHEEL_KEYS, WHEELS_DEF } from '../engine/model';
import { wheelDiskToRgb, wheelRgbToDisk } from '../engine/grade';

export interface WheelsCtx {
  cur(): Clip | null;
  t(): number;
  locked(c: Clip): boolean;
  setVal(c: Clip, k: string, v: number): void;
  toggleKeys(c: Clip, keys: readonly string[]): void;
  hasKeyAt(c: Clip, keys: readonly string[]): boolean;
  hasAnyKey(c: Clip, keys: readonly string[]): boolean;
  live(c: Clip): void;
  commit(): void;
  toggleScopes(): void;
  scopesOn(): boolean;
}

type WheelId = 'L' | 'M' | 'H';
const WHEEL_META: { id: WheelId; title: string; sub: string; rk: string; gk: string; bk: string; yk: string }[] = [
  { id: 'L', title: 'Lift', sub: 'Shadows', rk: 'wLr', gk: 'wLg', bk: 'wLb', yk: 'wLy' },
  { id: 'M', title: 'Gamma', sub: 'Midtones', rk: 'wMr', gk: 'wMg', bk: 'wMb', yk: 'wMy' },
  { id: 'H', title: 'Gain', sub: 'Highlights', rk: 'wHr', gk: 'wHg', bk: 'wHb', yk: 'wHy' },
];

/** HTML do bloco de 3 rodas de cor (montado dentro da aba Color do inspetor) */
export function wheelsHTML(scopesOn: boolean, kfOn: boolean, kfHas: boolean): string {
  const cards = WHEEL_META.map(w => `
    <div class="wh-card" data-wh="${w.id}">
      <div class="wh-hdr"><strong>${w.title}</strong><small>${w.sub}</small></div>
      <canvas class="wh-cv" data-wh="${w.id}" width="180" height="180" title="Drag to shift color. Shift: fine control. Double-click: reset"></canvas>
      <div class="wh-lum">
        <input type="range" class="wh-y" data-wh="${w.id}" min="-1" max="1" step="0.01" value="0" aria-label="${w.title} luminance" title="Luminance. Double-click to reset">
        <output class="wh-yv" data-wh="${w.id}">0.00</output>
      </div>
      <div class="wh-rgb" data-wh="${w.id}">0.00 · 0.00 · 0.00</div>
    </div>`).join('');
  return `<div class="wh-grid">${cards}</div>
    <div class="acts sm wh-acts">
      <button type="button" id="whkf" class="${kfHas ? 'on' : ''}" aria-pressed="${kfOn}" title="Keyframe color wheels at playhead">◆ Keyframe</button>
      <button type="button" id="whzero">Reset wheels</button>
      <button type="button" id="whscopes" aria-pressed="${scopesOn}">Scopes</button>
    </div>`;
}

/** gera uma vez o disco HSV de fundo alinhado aos eixos R=-120°, G=0°, B=+120° */
let diskBg: HTMLCanvasElement | null = null;
function getDiskBg(size = 180): HTMLCanvasElement {
  if (diskBg && diskBg.width === size) return diskBg;
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const d = img.data, half = size * 0.5, rad = half - 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x + 0.5 - half) / rad, dy = (y + 0.5 - half) / rad;
      const dist = Math.hypot(dx, dy);
      if (dist > 1.01) continue;
      const aa = dist > 0.98 ? clamp((1.01 - dist) / 0.03, 0, 1) : 1;
      const [rr, gg, bb] = wheelDiskToRgb(dx, dy);
      // mistura cor neutra escura no centro para saturação suave e agradável na borda
      const sat = Math.pow(Math.min(1, dist), 0.9) * 0.88;
      const base = 0.24 + 0.34 * sat;
      const r = clamp(base + rr * 0.62 * sat, 0, 1);
      const g = clamp(base + gg * 0.62 * sat, 0, 1);
      const b = clamp(base + bb * 0.62 * sat, 0, 1);
      const i = (y * size + x) * 4;
      d[i] = Math.round(r * 255);
      d[i + 1] = Math.round(g * 255);
      d[i + 2] = Math.round(b * 255);
      d[i + 3] = Math.round(aa * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  diskBg = cv;
  return cv;
}

export function makeWheels(X: WheelsCtx) {
  const insp = document.querySelector('#insp') as HTMLElement;

  const fmt = (v: number) => (v >= 0.005 ? '+' : v <= -0.005 ? '−' : ' ') + Math.abs(v).toFixed(2);

  function draw() {
    const c = X.cur();
    const cvs = insp.querySelectorAll<HTMLCanvasElement>('.wh-cv');
    if (!c || !cvs.length) return;
    const lt = clamp(X.t() - c.start, 0, c.dur);
    const dpr = devicePixelRatio || 1;
    const bg = getDiskBg(180);

    for (const w of WHEEL_META) {
      const cv = insp.querySelector<HTMLCanvasElement>(`.wh-cv[data-wh="${w.id}"]`);
      if (!cv) continue;
      const r = +kv(c, w.rk, lt) || 0, g = +kv(c, w.gk, lt) || 0, b = +kv(c, w.bk, lt) || 0, y = +kv(c, w.yk, lt) || 0;
      const [px, py] = wheelRgbToDisk(r, g, b);
      const cssW = cv.clientWidth || 96;
      const sz = Math.max(64, Math.round(cssW * dpr));
      if (cv.width !== sz || cv.height !== sz) { cv.width = sz; cv.height = sz }
      const ctx = cv.getContext('2d')!;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, sz, sz);
      ctx.drawImage(bg, 0, 0, sz, sz);

      const cx = sz * 0.5, cy = sz * 0.5, rad = cx - 2 * dpr;
      // anéis de guia e mira central
      ctx.strokeStyle = 'rgba(255,255,255,0.16)';
      ctx.lineWidth = Math.max(1, dpr);
      ctx.beginPath(); ctx.arc(cx, cy, rad, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.10)';
      ctx.beginPath(); ctx.arc(cx, cy, rad * 0.5, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - rad * 0.16, cy); ctx.lineTo(cx + rad * 0.16, cy);
      ctx.moveTo(cx, cy - rad * 0.16); ctx.lineTo(cx, cy + rad * 0.16);
      ctx.stroke();

      // vetor e ponto móvel da roda
      const hx = cx + px * rad * 0.92, hy = cy + py * rad * 0.92;
      if (Math.hypot(px, py) > 0.01) {
        ctx.strokeStyle = 'rgba(255,255,255,0.55)';
        ctx.lineWidth = Math.max(1, 1.2 * dpr);
        ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(hx, hy); ctx.stroke();
      }
      const cr = Math.round(clamp(0.55 + r * 0.45, 0, 1) * 255);
      const cg = Math.round(clamp(0.55 + g * 0.45, 0, 1) * 255);
      const cb = Math.round(clamp(0.55 + b * 0.45, 0, 1) * 255);
      ctx.fillStyle = `rgb(${cr},${cg},${cb})`;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(1.5, 1.8 * dpr);
      ctx.beginPath(); ctx.arc(hx, hy, 5.2 * dpr, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

      const yEl = insp.querySelector<HTMLInputElement>(`.wh-y[data-wh="${w.id}"]`);
      const yOut = insp.querySelector<HTMLElement>(`.wh-yv[data-wh="${w.id}"]`);
      const rgbOut = insp.querySelector<HTMLElement>(`.wh-rgb[data-wh="${w.id}"]`);
      if (yEl && document.activeElement !== yEl) yEl.value = String(r2(y));
      if (yOut) yOut.textContent = fmt(y).trim();
      if (rgbOut) rgbOut.textContent = `${fmt(r)} ${fmt(g)} ${fmt(b)}`;
    }

    const kfBtn = insp.querySelector<HTMLButtonElement>('#whkf');
    if (kfBtn) {
      kfBtn.setAttribute('aria-pressed', String(X.hasKeyAt(c, WHEEL_KEYS)));
      kfBtn.classList.toggle('on', X.hasAnyKey(c, WHEEL_KEYS));
    }
    const scBtn = insp.querySelector<HTMLButtonElement>('#whscopes');
    if (scBtn) scBtn.setAttribute('aria-pressed', String(X.scopesOn()));
  }

  let drag: { id: WheelId; cv: HTMLCanvasElement; startX: number; startY: number; basePx: number; basePy: number } | null = null;

  insp.addEventListener('pointerdown', e => {
    const cv = (e.target as HTMLElement).closest('.wh-cv') as HTMLCanvasElement | null;
    if (!cv) return;
    const c = X.cur(); if (!c || X.locked(c)) return;
    const id = cv.dataset.wh as WheelId;
    const meta = WHEEL_META.find(w => w.id === id); if (!meta) return;
    e.preventDefault();
    cv.setPointerCapture(e.pointerId);
    const rect = cv.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5, cy = rect.top + rect.height * 0.5, rad = Math.max(10, rect.width * 0.46);
    const lt = clamp(X.t() - c.start, 0, c.dur);
    const [curPx, curPy] = wheelRgbToDisk(+kv(c, meta.rk, lt) || 0, +kv(c, meta.gk, lt) || 0, +kv(c, meta.bk, lt) || 0);
    if (e.shiftKey) {
      drag = { id, cv, startX: e.clientX, startY: e.clientY, basePx: curPx, basePy: curPy };
    } else {
      let px = (e.clientX - cx) / rad, py = (e.clientY - cy) / rad;
      const len = Math.hypot(px, py); if (len > 1) { px /= len; py /= len }
      const [r, g, b] = wheelDiskToRgb(px, py);
      X.setVal(c, meta.rk, r2(r)); X.setVal(c, meta.gk, r2(g)); X.setVal(c, meta.bk, r2(b));
      X.live(c); draw();
      drag = { id, cv, startX: e.clientX, startY: e.clientY, basePx: px, basePy: py };
    }
  });

  insp.addEventListener('pointermove', e => {
    if (!drag) return;
    const c = X.cur(); if (!c) return;
    const meta = WHEEL_META.find(w => w.id === drag!.id); if (!meta) return;
    const rect = drag.cv.getBoundingClientRect();
    const rad = Math.max(10, rect.width * 0.46);
    const gain = e.shiftKey ? 0.25 : 1;
    let px: number, py: number;
    if (e.shiftKey) {
      px = drag.basePx + ((e.clientX - drag.startX) / rad) * gain;
      py = drag.basePy + ((e.clientY - drag.startY) / rad) * gain;
    } else {
      px = (e.clientX - (rect.left + rect.width * 0.5)) / rad;
      py = (e.clientY - (rect.top + rect.height * 0.5)) / rad;
    }
    const len = Math.hypot(px, py); if (len > 1) { px /= len; py /= len }
    const [r, g, b] = wheelDiskToRgb(px, py);
    X.setVal(c, meta.rk, r2(r)); X.setVal(c, meta.gk, r2(g)); X.setVal(c, meta.bk, r2(b));
    X.live(c); draw();
  });

  const endDrag = () => { if (!drag) return; drag = null; X.commit() };
  insp.addEventListener('pointerup', endDrag);
  insp.addEventListener('pointercancel', endDrag);

  insp.addEventListener('dblclick', e => {
    const c = X.cur(); if (!c || X.locked(c)) return;
    const cv = (e.target as HTMLElement).closest('.wh-cv') as HTMLCanvasElement | null;
    if (cv) {
      const meta = WHEEL_META.find(w => w.id === cv.dataset.wh); if (!meta) return;
      X.setVal(c, meta.rk, 0); X.setVal(c, meta.gk, 0); X.setVal(c, meta.bk, 0);
      X.live(c); X.commit(); draw(); return;
    }
    const yEl = (e.target as HTMLElement).closest('.wh-y') as HTMLInputElement | null;
    if (yEl) {
      const meta = WHEEL_META.find(w => w.id === yEl.dataset.wh); if (!meta) return;
      X.setVal(c, meta.yk, 0); X.live(c); X.commit(); draw();
    }
  });

  insp.addEventListener('input', e => {
    const yEl = (e.target as HTMLElement).closest('.wh-y') as HTMLInputElement | null;
    if (!yEl) return;
    const c = X.cur(); if (!c || X.locked(c)) return;
    const meta = WHEEL_META.find(w => w.id === yEl.dataset.wh); if (!meta) return;
    X.setVal(c, meta.yk, r2(clamp(parseFloat(yEl.value) || 0, -1, 1)));
    X.live(c); draw();
  });
  insp.addEventListener('change', e => {
    if ((e.target as HTMLElement).closest('.wh-y')) X.commit();
  });

  insp.addEventListener('click', e => {
    const tg = e.target as HTMLElement;
    if (tg.id === 'whscopes') { X.toggleScopes(); draw(); return }
    const c = X.cur(); if (!c) return;
    if (tg.id === 'whkf') { if (!X.locked(c)) { X.toggleKeys(c, WHEEL_KEYS); draw() } return }
    if (tg.id === 'whzero') {
      if (X.locked(c)) return;
      for (const k of WHEEL_KEYS) { delete c.kf[k]; c.p[k] = (WHEELS_DEF as any)[k] }
      X.live(c); X.commit(); draw();
    }
  });

  return { draw };
}
