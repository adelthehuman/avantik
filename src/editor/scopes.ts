// Escopos de vídeo ao vivo (Vectorscope Rec.709, Luma Waveform, RGB Parade e Histograma)
// num painel flutuante arrastável e redimensionável. Lê o palco composto via capturePage só quando aberto.
import { clamp } from '../engine/model';

export type ScopeMode = 'quad' | 'vector' | 'wave' | 'parade' | 'hist';
export interface ScopePref { on: boolean; mode: ScopeMode; x?: number; y?: number; w?: number; h?: number }

export interface ScopeCtx {
  stage(): HTMLElement | null;
  /** a prévia está em outra janela, e o painel não a cobre */ apart?(): boolean;
  capture(rect: { x: number; y: number; width: number; height: number }, maxW?: number): Promise<{ w: number; h: number; bgra: Uint8Array } | null>;
  isPlaying(): boolean;
  onToggle?: (on: boolean) => void;
  save(): void;
}

/** Rec.709 Y (0..1), Cb (-0.5..0.5), Cr (-0.5..0.5) a partir de RGB (0..1) */
export function rec709YCbCr(r: number, g: number, b: number): [number, number, number] {
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const cb = (b - y) / 1.8556;
  const cr = (r - y) / 1.5748;
  return [y, cb, cr];
}

/** alvos padrão Rec.709 a 75% de saturação para o Vectorscope */
export const SCOPE_TARGETS: { label: string; r: number; g: number; b: number; cb: number; cr: number; css: string }[] = (
  [
    ['R', 0.75, 0, 0, '#ff595e'],
    ['Mg', 0.75, 0, 0.75, '#f15bb5'],
    ['B', 0, 0, 0.75, '#4d96ff'],
    ['Cy', 0, 0.75, 0.75, '#00d9e8'],
    ['G', 0, 0.75, 0, '#52e078'],
    ['Yl', 0.75, 0.75, 0, '#ffd23f'],
  ] as const
).map(([label, r, g, b, css]) => {
  const [, cb, cr] = rec709YCbCr(r, g, b);
  return { label, r, g, b, cb, cr, css };
});

/** histograma de 256 níveis (R, G, B e Luma Rec.709) a partir de um buffer BGRA */
export function computeHistogram(bgra: Uint8Array, w: number, h: number) {
  const R = new Uint32Array(256), G = new Uint32Array(256), B = new Uint32Array(256), Y = new Uint32Array(256);
  const n = Math.min(w * h, bgra.length >> 2);
  for (let i = 0; i < n; i++) {
    const k = i << 2;
    const b = bgra[k], g = bgra[k + 1], r = bgra[k + 2];
    const y = Math.min(255, Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b));
    R[r]++; G[g]++; B[b]++; Y[y]++;
  }
  return { R, G, B, Y, total: n };
}

/** pool reutilizável de canvas offscreen + ImageData para evitar alocações a cada quadro dos escopos */
interface OffPool { cv: HTMLCanvasElement; ctx: CanvasRenderingContext2D; img: ImageData; w: number; h: number }
function getOff(slot: OffPool | null, w: number, h: number): OffPool {
  if (slot && slot.w === w && slot.h === h) { slot.img.data.fill(0); return slot }
  const cv = slot ? slot.cv : document.createElement('canvas');
  cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d')!;
  return { cv, ctx, img: ctx.createImageData(w, h), w, h };
}
let vecOff: OffPool | null = null, vecCnt = new Uint16Array(0), vecR = new Uint32Array(0), vecG = new Uint32Array(0), vecB = new Uint32Array(0);
let waveOff: OffPool | null = null, waveBins = new Uint16Array(0);
let parOff: OffPool | null = null, parR = new Uint16Array(0), parG = new Uint16Array(0), parB = new Uint16Array(0);

/** desenha o Vectorscope Rec.709 com linha de tom de pele (I-line) e alvos 75% */
function drawVectorscope(ctx: CanvasRenderingContext2D, bgra: Uint8Array, fw: number, fh: number, ox: number, oy: number, w: number, h: number) {
  ctx.save();
  ctx.beginPath(); ctx.rect(ox, oy, w, h); ctx.clip();
  ctx.fillStyle = '#0d0d10';
  ctx.fillRect(ox, oy, w, h);

  const cx = ox + w * 0.5, cy = oy + h * 0.5;
  const rad = Math.max(16, Math.min(w, h) * 0.44);
  const scale = rad / 0.62;

  // grade circular + eixos + linha I de tom de pele (123° no plano Cb/Cr)
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.arc(cx, cy, rad, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.07)';
  ctx.beginPath(); ctx.arc(cx, cy, rad * 0.75, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - rad, cy); ctx.lineTo(cx + rad, cy);
  ctx.moveTo(cx, cy - rad); ctx.lineTo(cx, cy + rad);
  ctx.stroke();

  // linha de tom de pele (I-line ~123°)
  const iAng = 123 * Math.PI / 180;
  ctx.strokeStyle = 'rgba(255,176,120,0.42)';
  ctx.setLineDash([3, 3]);
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(iAng) * rad, cy - Math.sin(iAng) * rad);
  ctx.stroke();
  ctx.setLineDash([]);

  // caixas alvo 75% (R, Mg, B, Cy, G, Yl)
  ctx.font = '600 9px Inter, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const t of SCOPE_TARGETS) {
    const tx = cx + t.cb * scale, ty = cy - t.cr * scale;
    ctx.strokeStyle = t.css;
    ctx.globalAlpha = 0.55;
    ctx.strokeRect(tx - 4.5, ty - 4.5, 9, 9);
    ctx.fillStyle = t.css;
    ctx.globalAlpha = 0.85;
    const lx = cx + t.cb * scale * 1.18, ly = cy - t.cr * scale * 1.18;
    ctx.fillText(t.label, lx, ly);
  }
  ctx.globalAlpha = 1;

  // acumula nuvem de pontos em grade local reutilizável
  const gw = Math.max(32, Math.floor(w)), gh = Math.max(32, Math.floor(h)), cells = gw * gh;
  if (vecCnt.length !== cells) { vecCnt = new Uint16Array(cells); vecR = new Uint32Array(cells); vecG = new Uint32Array(cells); vecB = new Uint32Array(cells) }
  else { vecCnt.fill(0); vecR.fill(0); vecG.fill(0); vecB.fill(0) }
  const cnt = vecCnt, rSum = vecR, gSum = vecG, bSum = vecB;
  const lcx = gw * 0.5, lcy = gh * 0.5;
  const lScale = (Math.min(gw, gh) * 0.44) / 0.62;
  const n = Math.min(fw * fh, bgra.length >> 2);
  let peak = 1;
  for (let i = 0; i < n; i++) {
    const k = i << 2;
    const b = bgra[k], g = bgra[k + 1], r = bgra[k + 2];
    const [, cb, cr] = rec709YCbCr(r / 255, g / 255, b / 255);
    const gx = Math.round(lcx + cb * lScale), gy = Math.round(lcy - cr * lScale);
    if (gx < 0 || gy < 0 || gx >= gw || gy >= gh) continue;
    const idx = gy * gw + gx;
    const c = ++cnt[idx];
    if (c > peak) peak = c;
    rSum[idx] += r; gSum[idx] += g; bSum[idx] += b;
  }

  vecOff = getOff(vecOff, gw, gh);
  const d = vecOff.img.data;
  const invLog = 1 / Math.log1p(Math.max(4, peak * 0.45));
  for (let i = 0; i < cnt.length; i++) {
    const c = cnt[i];
    if (!c) continue;
    const intensity = Math.min(1, Math.log1p(c * 2.2) * invLog);
    const rr = rSum[i] / c, gg = gSum[i] / c, bb = bSum[i] / c;
    // clareia levemente tons escuros para permanecerem legíveis no fundo preto
    const lift = 68 + 80 * intensity;
    const k = i << 2;
    d[k] = Math.min(255, Math.round(rr * 0.8 + lift));
    d[k + 1] = Math.min(255, Math.round(gg * 0.8 + lift));
    d[k + 2] = Math.min(255, Math.round(bb * 0.8 + lift));
    d[k + 3] = Math.min(255, Math.round(intensity * 245));
  }
  vecOff.ctx.putImageData(vecOff.img, 0, 0);
  ctx.drawImage(vecOff.cv, ox, oy, w, h);

  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  ctx.font = '600 10px Inter, system-ui, sans-serif';
  ctx.textAlign = 'left'; ctx.textBaseline = 'top';
  ctx.fillText('Vectorscope', ox + 7, oy + 5);
  ctx.restore();
}

/** grade horizontal de 0 a 100 IRE para Waveform e RGB Parade */
function drawIreGrid(ctx: CanvasRenderingContext2D, ox: number, oy: number, w: number, h: number, padL: number, padT: number, padB: number) {
  const ih = Math.max(8, h - padT - padB);
  ctx.strokeStyle = 'rgba(255,255,255,0.10)';
  ctx.fillStyle = 'rgba(255,255,255,0.42)';
  ctx.lineWidth = 1;
  ctx.font = '500 9px Inter, system-ui, sans-serif';
  ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
  for (const ire of [0, 20, 40, 60, 80, 100]) {
    const y = Math.round(oy + padT + ih * (1 - ire / 100)) + 0.5;
    ctx.beginPath(); ctx.moveTo(ox + padL, y); ctx.lineTo(ox + w - 4, y); ctx.stroke();
    ctx.fillText(String(ire), ox + padL - 4, y);
  }
}

/** desenha o Luma Waveform (Rec.709 Y em 0..100 IRE) */
function drawWaveform(ctx: CanvasRenderingContext2D, bgra: Uint8Array, fw: number, fh: number, ox: number, oy: number, w: number, h: number) {
  ctx.save();
  ctx.beginPath(); ctx.rect(ox, oy, w, h); ctx.clip();
  ctx.fillStyle = '#0d0d10';
  ctx.fillRect(ox, oy, w, h);

  const padL = 24, padT = 18, padB = 8, padR = 5;
  const pw = Math.max(16, Math.floor(w - padL - padR)), ph = Math.max(16, Math.floor(h - padT - padB));
  drawIreGrid(ctx, ox, oy, w, h, padL, padT, padB);

  if (waveBins.length !== pw * ph) waveBins = new Uint16Array(pw * ph); else waveBins.fill(0);
  const bins = waveBins;
  let peak = 1;
  for (let y = 0; y < fh; y++) {
    const row = y * fw;
    for (let x = 0; x < fw; x++) {
      const k = (row + x) << 2;
      const luma = (0.2126 * bgra[k + 2] + 0.7152 * bgra[k + 1] + 0.0722 * bgra[k]) / 255;
      const sx = Math.min(pw - 1, Math.floor((x / fw) * pw));
      const sy = Math.min(ph - 1, Math.max(0, Math.round((1 - luma) * (ph - 1))));
      const c = ++bins[sy * pw + sx];
      if (c > peak) peak = c;
    }
  }

  waveOff = getOff(waveOff, pw, ph);
  const d = waveOff.img.data;
  const invLog = 1 / Math.log1p(Math.max(4, peak * 0.5));
  for (let i = 0; i < bins.length; i++) {
    const c = bins[i];
    if (!c) continue;
    const t = Math.min(1, Math.log1p(c * 2.5) * invLog);
    const k = i << 2;
    d[k] = Math.round(70 + 170 * t * t);
    d[k + 1] = Math.round(190 + 65 * t);
    d[k + 2] = Math.round(150 + 95 * t * t);
    d[k + 3] = Math.min(255, Math.round(t * 245));
  }
  waveOff.ctx.putImageData(waveOff.img, 0, 0);
  ctx.drawImage(waveOff.cv, ox + padL, oy + padT, w - padL - padR, h - padT - padB);

  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  ctx.font = '600 10px Inter, system-ui, sans-serif';
  ctx.textAlign = 'left'; ctx.textBaseline = 'top';
  ctx.fillText('Luma Waveform', ox + padL, oy + 4);
  ctx.restore();
}

/** desenha o RGB Parade (R, G e B lado a lado em 0..100 IRE) */
function drawParade(ctx: CanvasRenderingContext2D, bgra: Uint8Array, fw: number, fh: number, ox: number, oy: number, w: number, h: number) {
  ctx.save();
  ctx.beginPath(); ctx.rect(ox, oy, w, h); ctx.clip();
  ctx.fillStyle = '#0d0d10';
  ctx.fillRect(ox, oy, w, h);

  const padL = 24, padT = 18, padB = 8, padR = 5;
  const pw = Math.max(24, Math.floor(w - padL - padR)), ph = Math.max(16, Math.floor(h - padT - padB));
  drawIreGrid(ctx, ox, oy, w, h, padL, padT, padB);

  const gap = 3;
  const cw = Math.max(6, Math.floor((pw - gap * 2) / 3));
  const pCells = cw * ph;
  if (parR.length !== pCells) { parR = new Uint16Array(pCells); parG = new Uint16Array(pCells); parB = new Uint16Array(pCells) }
  else { parR.fill(0); parG.fill(0); parB.fill(0) }
  const binsR = parR, binsG = parG, binsB = parB;
  let peak = 1;

  for (let y = 0; y < fh; y++) {
    const row = y * fw;
    for (let x = 0; x < fw; x++) {
      const k = (row + x) << 2;
      const sx = Math.min(cw - 1, Math.floor((x / fw) * cw));
      const ry = Math.min(ph - 1, Math.round((1 - bgra[k + 2] / 255) * (ph - 1)));
      const gy = Math.min(ph - 1, Math.round((1 - bgra[k + 1] / 255) * (ph - 1)));
      const by = Math.min(ph - 1, Math.round((1 - bgra[k] / 255) * (ph - 1)));
      const cr = ++binsR[ry * cw + sx], cg = ++binsG[gy * cw + sx], cb = ++binsB[by * cw + sx];
      if (cr > peak) peak = cr;
      if (cg > peak) peak = cg;
      if (cb > peak) peak = cb;
    }
  }

  parOff = getOff(parOff, pw, ph);
  const d = parOff.img.data;
  const invLog = 1 / Math.log1p(Math.max(4, peak * 0.5));

  const paintChan = (bins: Uint16Array, xOff: number, cr: number, cg: number, cb: number) => {
    for (let y = 0; y < ph; y++) {
      for (let x = 0; x < cw; x++) {
        const c = bins[y * cw + x];
        if (!c) continue;
        const t = Math.min(1, Math.log1p(c * 2.5) * invLog);
        const core = t * t * 130;
        const idx = (y * pw + xOff + x) << 2;
        d[idx] = Math.min(255, Math.round(cr * t + core));
        d[idx + 1] = Math.min(255, Math.round(cg * t + core));
        d[idx + 2] = Math.min(255, Math.round(cb * t + core));
        d[idx + 3] = Math.min(255, Math.round(t * 245));
      }
    }
  };
  paintChan(binsR, 0, 255, 70, 75);
  paintChan(binsG, cw + gap, 65, 235, 115);
  paintChan(binsB, (cw + gap) * 2, 75, 145, 255);
  parOff.ctx.putImageData(parOff.img, 0, 0);
  ctx.drawImage(parOff.cv, ox + padL, oy + padT, w - padL - padR, h - padT - padB);

  // divisórias sutis entre os canais
  const segW = (w - padL - padR) / 3;
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.beginPath();
  ctx.moveTo(ox + padL + segW, oy + padT); ctx.lineTo(ox + padL + segW, oy + h - padB);
  ctx.moveTo(ox + padL + segW * 2, oy + padT); ctx.lineTo(ox + padL + segW * 2, oy + h - padB);
  ctx.stroke();

  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  ctx.font = '600 10px Inter, system-ui, sans-serif';
  ctx.textAlign = 'left'; ctx.textBaseline = 'top';
  ctx.fillText('RGB Parade', ox + padL, oy + 4);
  ctx.restore();
}

/** desenha o Histograma (R, G, B preenchidos + curva Luma) */
function drawHistogram(ctx: CanvasRenderingContext2D, bgra: Uint8Array, fw: number, fh: number, ox: number, oy: number, w: number, h: number) {
  ctx.save();
  ctx.beginPath(); ctx.rect(ox, oy, w, h); ctx.clip();
  ctx.fillStyle = '#0d0d10';
  ctx.fillRect(ox, oy, w, h);

  const padL = 8, padR = 8, padT = 20, padB = 10;
  const pw = Math.max(16, w - padL - padR), ph = Math.max(16, h - padT - padB);

  // marcas verticais em 25%, 50%, 75%
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = 1;
  for (const f of [0.25, 0.5, 0.75]) {
    const x = Math.round(ox + padL + pw * f) + 0.5;
    ctx.beginPath(); ctx.moveTo(x, oy + padT); ctx.lineTo(x, oy + padT + ph); ctx.stroke();
  }

  const { R, G, B, Y } = computeHistogram(bgra, fw, fh);
  // ignora os extremos 0 e 255 na normalização para que barras pretas não esmaguem o meio
  let peak = 1;
  for (let i = 4; i < 252; i++) {
    const m = Math.max(R[i], G[i], B[i], Y[i]);
    if (m > peak) peak = m;
  }
  peak = Math.max(peak, 4);

  const drawCurve = (arr: Uint32Array, fill: string, stroke: string) => {
    ctx.beginPath();
    ctx.moveTo(ox + padL, oy + padT + ph);
    for (let i = 0; i < 256; i++) {
      const x = ox + padL + (i / 255) * pw;
      const v = Math.min(1, arr[i] / peak);
      const y = oy + padT + ph * (1 - v);
      ctx.lineTo(x, y);
    }
    ctx.lineTo(ox + padL + pw, oy + padT + ph);
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill() }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1.25; ctx.stroke() }
  };

  ctx.globalCompositeOperation = 'screen';
  drawCurve(R, 'rgba(255,80,85,0.42)', 'rgba(255,110,115,0.75)');
  drawCurve(G, 'rgba(70,225,115,0.42)', 'rgba(100,245,145,0.75)');
  drawCurve(B, 'rgba(75,145,255,0.42)', 'rgba(115,175,255,0.75)');
  ctx.globalCompositeOperation = 'source-over';
  drawCurve(Y, '', 'rgba(244,244,245,0.85)');

  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  ctx.font = '600 10px Inter, system-ui, sans-serif';
  ctx.textAlign = 'left'; ctx.textBaseline = 'top';
  ctx.fillText('Histogram', ox + padL, oy + 4);
  ctx.restore();
}

export function makeScopes(X: ScopeCtx) {
  const root = document.querySelector('#scopes') as HTMLElement;
  const hdr = document.querySelector('#scphdr') as HTMLElement;
  const cv = document.querySelector('#scpcv') as HTMLCanvasElement;
  const btn = document.querySelector('#bscopes') as HTMLButtonElement | null;
  const closeBtn = document.querySelector('#scpx') as HTMLButtonElement | null;
  const resizer = document.querySelector('#scprs') as HTMLElement | null;
  const warn = document.querySelector('#scpwarn') as HTMLElement | null;
  const tabs = [...root.querySelectorAll<HTMLButtonElement>('[data-scpmode]')];

  let on = false;
  let mode: ScopeMode = 'quad';
  let pos = { x: 0, y: 0, w: 460, h: 310, placed: false };
  let lastFrame: { w: number; h: number; bgra: Uint8Array } | null = null;
  let busy = false, dirty = false, timer: number | null = null, loopId: number | null = null;

  function clampBox() {
    const vw = window.innerWidth, vh = window.innerHeight;
    pos.w = clamp(pos.w, 300, Math.max(320, vw - 24));
    pos.h = clamp(pos.h, 210, Math.max(220, vh - 24));
    if (!pos.placed) {
      pos.x = Math.max(12, 92);
      pos.y = Math.max(56, vh - pos.h - 24);
      pos.placed = true;
    }
    pos.x = clamp(pos.x, 8, Math.max(8, vw - pos.w - 8));
    pos.y = clamp(pos.y, 44, Math.max(44, vh - pos.h - 8));
    root.style.left = Math.round(pos.x) + 'px';
    root.style.top = Math.round(pos.y) + 'px';
    root.style.width = Math.round(pos.w) + 'px';
    root.style.height = Math.round(pos.h) + 'px';
  }

  function renderFrame() {
    if (!on || !cv) return;
    const dpr = devicePixelRatio || 1;
    const w = Math.max(160, cv.clientWidth || 320), h = Math.max(120, cv.clientHeight || 200);
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
    }
    const ctx = cv.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#0d0d10';
    ctx.fillRect(0, 0, w, h);

    if (!lastFrame) {
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.font = '12px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('Waiting for preview…', w * 0.5, h * 0.5);
      return;
    }

    const { bgra, w: fw, h: fh } = lastFrame;
    if (mode === 'vector') drawVectorscope(ctx, bgra, fw, fh, 0, 0, w, h);
    else if (mode === 'wave') drawWaveform(ctx, bgra, fw, fh, 0, 0, w, h);
    else if (mode === 'parade') drawParade(ctx, bgra, fw, fh, 0, 0, w, h);
    else if (mode === 'hist') drawHistogram(ctx, bgra, fw, fh, 0, 0, w, h);
    else {
      const hw = w * 0.5, hh = h * 0.5;
      drawVectorscope(ctx, bgra, fw, fh, 0, 0, hw, hh);
      drawParade(ctx, bgra, fw, fh, hw, 0, hw, hh);
      drawWaveform(ctx, bgra, fw, fh, 0, hh, hw, hh);
      drawHistogram(ctx, bgra, fw, fh, hw, hh, hw, hh);
      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(Math.round(hw) + 0.5, 0); ctx.lineTo(Math.round(hw) + 0.5, h);
      ctx.moveTo(0, Math.round(hh) + 0.5); ctx.lineTo(w, Math.round(hh) + 0.5);
      ctx.stroke();
    }
  }

  function checkOverlap(stRect: DOMRect) {
    if (!warn) return;
    const r = root.getBoundingClientRect();
    const over = r.left < stRect.right && r.right > stRect.left && r.top < stRect.bottom && r.bottom > stRect.top;
    warn.hidden = !over || !!X.apart?.();
  }

  async function sampleNow() {
    if (!on || busy) { if (on) dirty = true; return }
    const st = X.stage(); if (!st) return;
    const r = st.getBoundingClientRect();
    if (r.width < 12 || r.height < 12) return;
    checkOverlap(r);
    busy = true; dirty = false;
    try {
      const cap = await X.capture({ x: r.left, y: r.top, width: r.width, height: r.height }, 320);
      if (cap && on) { lastFrame = cap; renderFrame() }
    } catch { /* falha isolada de captura: tenta de novo no próximo quadro */ }
    finally {
      busy = false;
      if (dirty && on) bump(true);
    }
  }

  function bump(soon = false) {
    if (!on) return;
    if (timer !== null) return;
    timer = window.setTimeout(() => {
      timer = null;
      requestAnimationFrame(() => { void sampleNow() });
    }, soon ? 24 : 38);
  }

  function syncLoop() {
    if (loopId !== null) { clearInterval(loopId); loopId = null }
    if (on) {
      loopId = window.setInterval(() => {
        if (on && X.isPlaying()) void sampleNow();
      }, 66);
    }
  }

  function setMode(m: ScopeMode, save = true) {
    mode = m;
    for (const b of tabs) b.setAttribute('aria-pressed', String(b.dataset.scpmode === m));
    renderFrame();
    if (save) X.save();
  }

  function toggle(force?: boolean, save = true) {
    const next = force === undefined ? !on : force;
    if (next === on) return;
    on = next;
    root.hidden = !on;
    btn?.setAttribute('aria-pressed', String(on));
    X.onToggle?.(on);
    syncLoop();
    if (on) { clampBox(); bump(true) }
    else if (timer !== null) { clearTimeout(timer); timer = null }
    if (save) X.save();
  }

  // arrasto pela barra de título
  hdr?.addEventListener('pointerdown', e => {
    if ((e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    hdr.setPointerCapture(e.pointerId);
    const sx = e.clientX, sy = e.clientY, bx = pos.x, by = pos.y;
    const move = (ev: PointerEvent) => {
      pos.x = bx + (ev.clientX - sx);
      pos.y = by + (ev.clientY - sy);
      clampBox();
      const st = X.stage(); if (st) checkOverlap(st.getBoundingClientRect());
    };
    const up = () => {
      hdr.removeEventListener('pointermove', move);
      hdr.removeEventListener('pointerup', up);
      hdr.removeEventListener('pointercancel', up);
      X.save(); bump(true);
    };
    hdr.addEventListener('pointermove', move);
    hdr.addEventListener('pointerup', up);
    hdr.addEventListener('pointercancel', up);
  });

  // redimensionamento pelo canto inferior direito
  resizer?.addEventListener('pointerdown', e => {
    e.preventDefault();
    resizer.setPointerCapture(e.pointerId);
    const sx = e.clientX, sy = e.clientY, bw = pos.w, bh = pos.h;
    const move = (ev: PointerEvent) => {
      pos.w = bw + (ev.clientX - sx);
      pos.h = bh + (ev.clientY - sy);
      clampBox();
      renderFrame();
    };
    const up = () => {
      resizer.removeEventListener('pointermove', move);
      resizer.removeEventListener('pointerup', up);
      resizer.removeEventListener('pointercancel', up);
      X.save();
    };
    resizer.addEventListener('pointermove', move);
    resizer.addEventListener('pointerup', up);
    resizer.addEventListener('pointercancel', up);
  });

  for (const b of tabs) b.onclick = () => setMode(b.dataset.scpmode as ScopeMode);
  if (btn) btn.onclick = () => toggle();
  if (closeBtn) closeBtn.onclick = () => toggle(false);
  window.addEventListener('resize', () => { if (on) { clampBox(); renderFrame() } });

  return {
    isOn: () => on,
    toggle,
    bump,
    state: (): ScopePref => ({ on, mode, ...(pos.placed ? { x: Math.round(pos.x), y: Math.round(pos.y), w: Math.round(pos.w), h: Math.round(pos.h) } : {}) }),
    restore(s?: Partial<ScopePref> | null) {
      if (!s) return;
      if (s.mode && ['quad', 'vector', 'wave', 'parade', 'hist'].includes(s.mode)) setMode(s.mode, false);
      if (typeof s.w === 'number' && typeof s.h === 'number') { pos.w = s.w; pos.h = s.h }
      if (typeof s.x === 'number' && typeof s.y === 'number') { pos.x = s.x; pos.y = s.y; pos.placed = true }
      if (s.on) toggle(true, false);
    },
  };
}
