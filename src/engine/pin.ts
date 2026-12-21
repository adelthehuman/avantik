// Corner Pin (homografia projetiva exata de 4 cantos -> CSS matrix3d)
// e geradores determinísticos de mapas de deslocamento (ripple, bulge/fisheye, swirl, glitch).
import { Clip, PIN_KEYS } from './model';

export type Pt2 = [number, number];

export const hasPin = (c: Clip) => PIN_KEYS.some(k => Math.abs(+c.p[k] || 0) > 1e-4 || !!c.kf[k]?.length);

/**
 * Resolve a matriz projetiva 4×4 (column-major para CSS `matrix3d(...)`) que leva os 4 cantos
 * (0,0), (w,0), (w,h), (0,h) exatamente para `dst = [TL, TR, BR, BL]` em pixels locais.
 * Devolve null se o quadrilátero for degenerado.
 */
export function cornerPinMatrix(w: number, h: number, dst: [Pt2, Pt2, Pt2, Pt2]): number[] | null {
  if (!(w > 1e-3 && h > 1e-3)) return null;
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = dst;
  const dx1 = x1 - x2, dy1 = y1 - y2;
  const dx2 = x3 - x2, dy2 = y3 - y2;
  const sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3;
  const det = dx1 * dy2 - dx2 * dy1;
  if (Math.abs(det) < 1e-7) return null;
  const g = (sx * dy2 - sy * dx2) / det;
  const hh = (dx1 * sy - dy1 * sx) / det;
  const a = (x1 - x0 + g * x1) / w;
  const b = (x3 - x0 + hh * x3) / h;
  const c = x0;
  const d = (y1 - y0 + g * y1) / w;
  const e = (y3 - y0 + hh * y3) / h;
  const f = y0;
  const p = g / w;
  const q = hh / h;
  // column-major 4×4 para CSS matrix3d()
  return [
    a, d, 0, p,
    b, e, 0, q,
    0, 0, 1, 0,
    c, f, 0, 1,
  ];
}

/** calcula os 4 cantos de destino em pixels locais [TL, TR, BR, BL] a partir dos deslocamentos em % */
export function pinCorners(w: number, h: number, p: Record<string, number>): [Pt2, Pt2, Pt2, Pt2] {
  return [
    [(p.cpTLx || 0) * w * 0.01, (p.cpTLy || 0) * h * 0.01],
    [w + (p.cpTRx || 0) * w * 0.01, (p.cpTRy || 0) * h * 0.01],
    [w + (p.cpBRx || 0) * w * 0.01, h + (p.cpBRy || 0) * h * 0.01],
    [(p.cpBLx || 0) * w * 0.01, h + (p.cpBLy || 0) * h * 0.01],
  ];
}

/** aplica a matriz 4×4 do cornerPinMatrix num ponto local (x, y) — usado em testes e conferência */
export function applyPinMatrix(m: number[], x: number, y: number): Pt2 {
  const w = m[3] * x + m[7] * y + m[15];
  const iw = Math.abs(w) > 1e-9 ? 1 / w : 1;
  return [(m[0] * x + m[4] * y + m[12]) * iw, (m[1] * x + m[5] * y + m[13]) * iw];
}

/** gera a string CSS matrix3d(...) pronta, ou '' se identidade/degenerado */
export function cornerPinCSS(w: number, h: number, p: Record<string, number>): string {
  if (Math.abs(p.cpTLx || 0) < 1e-4 && Math.abs(p.cpTLy || 0) < 1e-4
    && Math.abs(p.cpTRx || 0) < 1e-4 && Math.abs(p.cpTRy || 0) < 1e-4
    && Math.abs(p.cpBLx || 0) < 1e-4 && Math.abs(p.cpBLy || 0) < 1e-4
    && Math.abs(p.cpBRx || 0) < 1e-4 && Math.abs(p.cpBRy || 0) < 1e-4) return '';
  const m = cornerPinMatrix(w, h, pinCorners(w, h, p));
  return m ? `matrix3d(${m.map(v => (+v.toFixed(7))).join(',')})` : '';
}

/* ---------- mapas de deslocamento gerados (SVG feDisplacementMap) ---------- */

const mapCache = new Map<string, string>();
const clamp255 = (v: number) => Math.max(0, Math.min(255, Math.round(v)));

/** cria um data URL PNG de um mapa de deslocamento onde R=dx e G=dy (128 = neutro) */
function makeDispCanvas(w: number, h: number, fn: (u: number, v: number) => [number, number]): string {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d')!, img = ctx.createImageData(w, h), d = img.data;
  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / h;
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w;
      const [dx, dy] = fn(u, v);
      const k = (y * w + x) << 2;
      d[k] = clamp255(128 + dx * 127);
      d[k + 1] = clamp255(128 + dy * 127);
      d[k + 2] = 128;
      d[k + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return cv.toDataURL();
}

/** mapa radial de lente (bulge/fisheye quando scale > 0, pincushion quando scale < 0) */
export function bulgeDispMap(): string {
  const k = 'bulge';
  const hit = mapCache.get(k); if (hit) return hit;
  const url = makeDispCanvas(256, 256, (u, v) => {
    const x = u * 2 - 1, y = v * 2 - 1, r = Math.hypot(x, y);
    if (r >= 1 || r < 1e-5) return [0, 0];
    // deslocamento radial suave: 0 no centro (r=0) e 0 na borda (r=1), pico em r≈0.58
    const f = Math.sin(r * Math.PI) * (1 - r * 0.25);
    return [Math.max(-1, Math.min(1, -(x / r) * f)), Math.max(-1, Math.min(1, -(y / r) * f))];
  });
  mapCache.set(k, url);
  return url;
}

/** mapa de um quadradinho do mosaico: cada ponto aponta para o centro. Repetido lado a lado, com scale = tamanho do quadradinho */
export function mosaicDispMap(): string {
  const k = 'mosaic';
  const hit = mapCache.get(k); if (hit) return hit;
  const url = makeDispCanvas(256, 256, (u, v) => [1 - 2 * u, 1 - 2 * v]);
  mapCache.set(k, url);
  return url;
}

/** mapa exato de redemoinho / vórtice (rotação tangencial suave sem singularidade no centro) */
export function swirlDispMap(): string {
  const k = 'swirl';
  const hit = mapCache.get(k); if (hit) return hit;
  const url = makeDispCanvas(256, 256, (u, v) => {
    const x = u * 2 - 1, y = v * 2 - 1, r = Math.hypot(x, y);
    if (r >= 1 || r < 1e-5) return [0, 0];
    // rotaciona o ponto (x,y) por um ângulo θ que decai suavemente até 0 na borda r=1
    const th = (1 - r) * (1 - r) * 2.6;
    const cs = Math.cos(th), sn = Math.sin(th);
    const rx = x * cs - y * sn, ry = x * sn + y * cs;
    // normaliza pelo deslocamento máximo (~0.52) para aproveitar toda a faixa 0..255 do canal R/G
    return [Math.max(-1, Math.min(1, (rx - x) * 1.9)), Math.max(-1, Math.min(1, (ry - y) * 1.9))];
  });
  mapCache.set(k, url);
  return url;
}

/** ladrilho senoidal contínuo para ondas / onda de calor (ripple / heat haze) */
export function rippleDispMap(tile = 96): string {
  const s = Math.max(16, Math.min(256, Math.round(tile)));
  const k = 'rip:' + s;
  const hit = mapCache.get(k); if (hit) return hit;
  const url = makeDispCanvas(s, s, (u, v) => [
    Math.sin(v * Math.PI * 2) * 0.75 + Math.cos(u * Math.PI * 2) * 0.25,
    Math.cos(u * Math.PI * 2) * 0.75 + Math.sin(v * Math.PI * 2) * 0.25,
  ]);
  mapCache.set(k, url);
  return url;
}

/** ladrilho periódico de turbulência suave (fBm senoidal sem costura, média zero) para deslocamento turbulento */
export function turbDispMap(tile = 128): string {
  const s = Math.max(32, Math.min(256, Math.round(tile)));
  const k = 'turb:' + s;
  const hit = mapCache.get(k); if (hit) return hit;
  const T = Math.PI * 2;
  const url = makeDispCanvas(s, s, (u, v) => {
    const a = u * T, b = v * T;
    // 3 oitavas periódicas com fases cruzadas: encaixa perfeitamente nas 4 bordas
    const dx =
      Math.sin(a + 0.4) * Math.cos(b + 1.1) * 0.50 +
      Math.sin(2 * a - b + 2.3) * 0.30 +
      Math.cos(3 * a + 2 * b + 0.7) * 0.20;
    const dy =
      Math.cos(a + 1.7) * Math.sin(b + 0.3) * 0.50 +
      Math.cos(a + 2 * b + 1.9) * 0.30 +
      Math.sin(2 * a - 3 * b + 2.8) * 0.20;
    return [dx, dy];
  });
  mapCache.set(k, url);
  return url;
}

/** tira vertical única com 24 quadros determinísticos de faixas glitch (sem trocar href por quadro = zero atraso de decodificação) */
export function glitchDispStrip(frames = 24): string {
  const k = 'glstrip:' + frames;
  const hit = mapCache.get(k); if (hit) return hit;
  const fh = 64, fw = 16, totalH = fh * frames;
  const perFrame: { y0: number; y1: number; dx: number; dy: number }[][] = [];
  for (let q = 0; q < frames; q++) {
    let seed = (q + 1) * 7919 + 1337;
    const rnd = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647 };
    const bands: { y0: number; y1: number; dx: number; dy: number }[] = [];
    for (let i = 0; i < 16; i++) {
      const y0 = rnd(), h = 0.015 + rnd() * 0.075;
      const dir = rnd() < 0.5 ? -1 : 1;
      const dx = rnd() < 0.8 ? dir * (0.35 + rnd() * 0.65) : 0;
      const dy = rnd() < 0.2 ? (rnd() * 0.35 - 0.175) : 0;
      bands.push({ y0, y1: y0 + h, dx, dy });
    }
    perFrame.push(bands);
  }
  const url = makeDispCanvas(fw, totalH, (_u, v) => {
    const f = Math.min(frames - 1, Math.floor(v * frames));
    const lv = v * frames - f;
    let dx = 0, dy = 0;
    for (const b of perFrame[f]) if (lv >= b.y0 && lv <= b.y1) { dx += b.dx; dy += b.dy }
    return [Math.max(-1, Math.min(1, dx)), Math.max(-1, Math.min(1, dy))];
  });
  mapCache.set(k, url);
  return url;
}

/** mapa de faixas horizontais pseudo-aleatórias determinístico por quadro (glitch displace) */
export function glitchDispMap(step: number): string {
  const q = ((step % 24) + 24) % 24;
  const k = 'gl:' + q;
  const hit = mapCache.get(k); if (hit) return hit;
  // 24 quadros em loop determinístico (mesmo quadro na prévia e na exportação)
  let seed = (q + 1) * 7919 + 1337;
  const rnd = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647 };
  const bands: { y0: number; y1: number; dx: number; dy: number }[] = [];
  for (let i = 0; i < 18; i++) {
    const y0 = rnd(), h = 0.012 + rnd() * 0.065;
    const dir = rnd() < 0.5 ? -1 : 1;
    const dx = rnd() < 0.78 ? dir * (0.35 + rnd() * 0.65) : 0;
    const dy = rnd() < 0.22 ? (rnd() * 0.35 - 0.175) : 0;
    bands.push({ y0, y1: y0 + h, dx, dy });
  }
  const url = makeDispCanvas(32, 256, (_u, v) => {
    let dx = 0, dy = 0;
    for (const b of bands) if (v >= b.y0 && v <= b.y1) { dx += b.dx; dy += b.dy }
    return [Math.max(-1, Math.min(1, dx)), Math.max(-1, Math.min(1, dy))];
  });
  mapCache.set(k, url);
  return url;
}
