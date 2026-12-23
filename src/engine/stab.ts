// Estabilização. A primeira parte acha quanto a câmera andou entre dois quadros (pontos seguidos por Lucas-Kanade e um ajuste que
// ignora quem se mexe na cena). A segunda alisa esse caminho e diz como deslocar, girar e ampliar cada quadro. Só contas, sem DOM nem
// Electron: igual no Mac e no Windows, na prévia e na exportação.
import type { Clip, Media } from './model';

/** movimento entre quadros vizinhos do arquivo, a partir do quadro i0. d: Int16 em base64, quatro por quadro (x, y, giro, tamanho) */
export interface Stab { fps: number; i0: number; n: number; /** altura dividida pela largura */ ar: number; d: string }
/** do quadro anterior para este: x e y em larguras do quadro, a partir do centro; a em radianos; s é o logaritmo do tamanho. null: corte, ou nada para seguir */
export interface Move { x: number; y: number; a: number; s: number }
export const STAB_DEF = { /** 0 desliga; 1 é o mais liso */ stab: 0, /** câmera parada, como num tripé */ stabFix: false, /** ampliação máxima para esconder as bordas */ stabZ: 1.2 };
const KX = 20000, KA = 10000, CUT = -32768;

// ---------- movimento entre dois quadros ----------
interface Level { w: number; h: number; p: Float32Array }
export type Pyr = Level[];
/** quadro em cinza e as cópias menores dele */
export function pyramid(g: Uint8Array, w: number, h: number): Pyr {
  const L: Pyr = [{ w, h, p: Float32Array.from(g) }];
  while (L.length < 5 && Math.min(L[L.length - 1].w, L[L.length - 1].h) >= 40) {
    const a = L[L.length - 1], W = a.w >> 1, H = a.h >> 1, p = new Float32Array(W * H), s = a.p, q = a.w;
    for (let y = 0; y < H; y++) for (let x = 0, i = y * 2 * q, o = y * W; x < W; x++, i += 2) p[o + x] = (s[i] + s[i + 1] + s[i + q] + s[i + q + 1]) / 4;
    L.push({ w: W, h: H, p });
  }
  return L;
}
/** os cantos mais marcados, um por casa de uma grade: espalhados, o assunto do meio não decide sozinho */
function corners(L: Level, box?: number[]): number[] {
  const { w, h, p } = L, [bx0, by0, bx1, by1] = box || [0, 0, w, h], GX = box ? 14 : 18, GY = Math.max(6, Math.min(18, Math.round(GX * (by1 - by0) / (bx1 - bx0)))), st = box && Math.min(bx1 - bx0, by1 - by0) < 90 ? 1 : 2, out: number[] = [], M = 9; let top = 0; const best: [number, number, number][] = [];
  for (let gy = 0; gy < GY; gy++) for (let gx = 0; gx < GX; gx++) {
    const x0 = Math.max(M, Math.floor(bx0 + gx * (bx1 - bx0) / GX)), x1 = Math.min(w - M, Math.floor(bx0 + (gx + 1) * (bx1 - bx0) / GX)), y0 = Math.max(M, Math.floor(by0 + gy * (by1 - by0) / GY)), y1 = Math.min(h - M, Math.floor(by0 + (gy + 1) * (by1 - by0) / GY)); let bs = 0, bx = 0, by = 0;
    for (let y = y0; y < y1; y += st) for (let x = x0; x < x1; x += st) {
      let xx = 0, yy = 0, xy = 0; for (let v = -2; v <= 2; v++) for (let u = -2; u <= 2; u++) { const i = (y + v) * w + x + u, dx = p[i + 1] - p[i - 1], dy = p[i + w] - p[i - w]; xx += dx * dx; yy += dy * dy; xy += dx * dy }
      const e = (xx + yy) / 2 - Math.sqrt((xx - yy) ** 2 / 4 + xy * xy); if (e > bs) { bs = e; bx = x; by = y }
    }
    if (bs > 0) { best.push([bs, bx, by]); top = Math.max(top, bs) }
  }
  for (const [s, x, y] of best) if (s > Math.max(120, top * .004)) out.push(x, y); return out;
}
const bil = (L: Level, x: number, y: number) => { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, o = j * L.w + i, p = L.p; return (p[o] * (1 - u) + p[o + 1] * u) * (1 - v) + (p[o + L.w] * (1 - u) + p[o + L.w + 1] * u) * v };
const R = 5, SIDE = R * 2 + 1, tv = new Float32Array(SIDE * SIDE), tx = new Float32Array(SIDE * SIDE), ty = new Float32Array(SIDE * SIDE);
/** onde o ponto (x, y) de A foi parar em B. null: saiu do quadro ou não dá para saber */
/** `guess`: deslocamento já conhecido; aí só as três maiores escalas afinam. `turn`: giro e tamanho já conhecidos, para comparar a mesma aparência */
function track(A: Pyr, B: Pyr, x: number, y: number, guess?: [number, number], turn: [number, number] = [1, 0]): [number, number] | null {
  const tn = turn[0] ** 2 + turn[1] ** 2, C = turn[0] / tn, S = turn[1] / tn, ext = Math.ceil((R + 1) * (Math.abs(C) + Math.abs(S))) + 1, top = guess ? Math.min(2, A.length - 1) : A.length - 1; let dx = (guess?.[0] || 0) / 2 ** (top + 1), dy = (guess?.[1] || 0) / 2 ** (top + 1);
  for (let l = top; l >= 0; l--) {
    const a = A[l], b = B[l], k = 1 / (1 << l), px = (x + .5) * k - .5, py = (y + .5) * k - .5; dx *= 2; dy *= 2;
    if (px < ext || py < ext || px > a.w - ext - 1 || py > a.h - ext - 1) { if (l) continue; return null }
    let xx = 0, yy = 0, xy = 0, n = 0;
    for (let v = -R; v <= R; v++) for (let u = -R; u <= R; u++, n++) { const X = px + C * u + S * v, Y = py - S * u + C * v, gx = (bil(a, X + C, Y - S) - bil(a, X - C, Y + S)) / 2, gy = (bil(a, X + S, Y + C) - bil(a, X - S, Y - C)) / 2; tv[n] = bil(a, X, Y); tx[n] = gx; ty[n] = gy; xx += gx * gx; yy += gy * gy; xy += gx * gy }
    const det = xx * yy - xy * xy; if (det < 1e-3 * (xx + yy) ** 2 + 1) { if (l) continue; return null }
    for (let it = 0; it < 12; it++) {
      const qx = px + dx, qy = py + dy; if (qx < R + 1 || qy < R + 1 || qx > b.w - R - 2 || qy > b.h - R - 2) { if (l) break; return null }
      let ex = 0, ey = 0; n = 0; for (let v = -R; v <= R; v++) for (let u = -R; u <= R; u++, n++) { const d = tv[n] - bil(b, qx + u, qy + v); ex += d * tx[n]; ey += d * ty[n] }
      const mx = (yy * ex - xy * ey) / det, my = (xx * ey - xy * ex) / det; dx += mx; dy += my; if (mx * mx + my * my < 4e-4) break;
    }
  }
  let err = 0, n = 0; for (let v = -R; v <= R; v++) for (let u = -R; u <= R; u++, n++) err += Math.abs(tv[n] - bil(B[0], Math.min(B[0].w - 2, Math.max(0, x + dx + u)), Math.min(B[0].h - 2, Math.max(0, y + dy + v))));
  return err / n < 22 ? [x + dx, y + dy] : null;
}
/** semelhança (giro, tamanho e deslocamento) que melhor leva os pontos escolhidos de um quadro ao outro */
function fit(Q: number[][], I: number[]): [number, number, number, number] | null {
  let ax = 0, ay = 0, bx = 0, by = 0; const n = I.length; if (n < 2) return null; for (const i of I) { const q = Q[i]; ax += q[0]; ay += q[1]; bx += q[2]; by += q[3] } ax /= n; ay /= n; bx /= n; by /= n;
  let c = 0, s = 0, d = 0; for (const i of I) { const q = Q[i], x = q[0] - ax, y = q[1] - ay, u = q[2] - bx, v = q[3] - by; c += x * u + y * v; s += x * v - y * u; d += x * x + y * y } if (d < 1e-6) return null; c /= d; s /= d;
  return [c, s, bx - (c * ax - s * ay), by - (s * ax + c * ay)];
}
/** movimento da câmera de A para B */
export function motion(A: Pyr, B: Pyr): Move | null {
  const { w, h } = A[0], C = corners(A[0]), Q: number[][] = [], cx = (w - 1) / 2, cy = (h - 1) / 2;
  for (let i = 0; i < C.length; i += 2) { const q = track(A, B, C[i], C[i + 1]); if (q) Q.push([C[i] - cx, C[i + 1] - cy, q[0] - cx, q[1] - cy]) }
  if (Q.length < 8 || Q.length < C.length / 2 * .3) return null;
  const all = Q.map((_, i) => i), off = (m: number[], q: number[]) => Math.hypot(m[0] * q[0] - m[1] * q[1] + m[2] - q[2], m[1] * q[0] + m[0] * q[1] + m[3] - q[3]);
  let seed = 7, best: number[] = []; const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n }; // sorteio sempre igual: o mesmo arquivo dá o mesmo resultado
  for (let it = 0; it < 120; it++) { const i = rnd(Q.length), j = rnd(Q.length); if (i === j || Math.hypot(Q[i][0] - Q[j][0], Q[i][1] - Q[j][1]) < w * .12) continue; const m = fit(Q, [i, j]); if (!m || Math.abs(Math.hypot(m[0], m[1]) - 1) > .25) continue; const L = all.filter(k => off(m, Q[k]) < 1.2); if (L.length > best.length) best = L }
  if (best.length < 6 || best.length < Q.length * .3) return null;
  let m = fit(Q, best)!; for (let k = 0; k < 3; k++) { const L = all.filter(i => off(m, Q[i]) < .8); if (L.length < 6) break; m = fit(Q, L) || m }
  return { x: m[2] / w, y: m[3] / w, a: Math.atan2(m[1], m[0]), s: Math.log(Math.hypot(m[0], m[1])) };
}

// ---------- acompanhar uma região (Lock on) ----------
type Sim = [number, number, number, number];
const put = (m: Sim, x: number, y: number): [number, number] => [m[0] * x - m[1] * y + m[2], m[1] * x + m[0] * y + m[3]];
/** m depois de k */ const join = (m: Sim, k: Sim): Sim => { const [x, y] = put(m, k[2], k[3]); return [m[0] * k[0] - m[1] * k[1], m[1] * k[0] + m[0] * k[1], x, y] };
/** ajuste que ignora os pontos que não andam com a maioria. `min`: distância mínima do par sorteado */
function robust(Q: number[][], min: number, near = 1.2): { m: Sim; n: number } | null {
  if (Q.length < 4) return null; const all = Q.map((_, i) => i), off = (m: Sim, q: number[]) => { const [x, y] = put(m, q[0], q[1]); return Math.hypot(x - q[2], y - q[3]) }; let seed = 11, best: number[] = []; const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n };
  for (let it = 0; it < 100; it++) { const i = rnd(Q.length), j = rnd(Q.length); if (i === j || Math.hypot(Q[i][0] - Q[j][0], Q[i][1] - Q[j][1]) < min) continue; const m = fit(Q, [i, j]); if (!m || Math.abs(Math.hypot(m[0], m[1]) - 1) > .3) continue; const L = all.filter(k => off(m, Q[k]) < near); if (L.length > best.length) best = L }
  if (best.length < 5 || best.length < Q.length * .3) return null; let m = fit(Q, best)!, n = best.length; for (let k = 0; k < 2; k++) { const L = all.filter(i => off(m, Q[i]) < near * .7); if (L.length < 4) break; m = fit(Q, L) || m; n = L.length } return { m, n };
}
/** caixa no arquivo, de 0 a 1, com x e y no centro */
export interface Region { x: number; y: number; w: number; h: number }
/** segue uma região a partir do quadro inicial. Compara sempre com um quadro de referência, para o erro não somar; quando o assunto muda demais, troca a referência */
export function follower(first: Pyr, box: Region) {
  const { w, h } = first[0], cx = box.x * w - .5, cy = box.y * h - .5, bw = Math.max(16, box.w * w), bh = Math.max(16, box.h * h), min = Math.hypot(bw, bh) * .15;
  let ref = first, base: Sim = [1, 0, 0, 0], now: Sim = [1, 0, 0, 0], prev = first, miss = 0, pts = seeds(first, base);
  /** cantos dentro da região, já levada para o quadro L por m, com a elipse deixando os cantos da caixa (o fundo) de fora */
  function seeds(L: Pyr, m: Sim) {
    const [x, y] = put(m, cx, cy), k = Math.hypot(m[0], m[1]), rw = bw * k / 2, rh = bh * k / 2, C = corners(L[0], [x - rw, y - rh, x + rw, y + rh]), o: number[] = [];
    for (let i = 0; i < C.length; i += 2) if (((C[i] - x) / rw) ** 2 + ((C[i + 1] - y) / rh) ** 2 <= .72) o.push(C[i], C[i + 1]); return o.length >= 12 ? o : C;
  }
  return {
    /** a região tem detalhe para seguir */ ok: pts.length >= 10,
    /** null: perdeu. Senão, o deslocamento do centro em larguras, o giro e o tamanho, desde o quadro inicial */
    step(cur: Pyr): Move | null {
      if (miss > 20) return null; const seedsOf = seeds(prev, now), Q: number[][] = [];
      for (let i = 0; i < seedsOf.length; i += 2) { const q = track(prev, cur, seedsOf[i], seedsOf[i + 1]); if (q) Q.push([seedsOf[i], seedsOf[i + 1], q[0], q[1]]) }
      const d = robust(Q, min * Math.hypot(now[0], now[1]));
      let next = d ? join(d.m, now) : now; const rel = unjoin(next, base); const Z: number[][] = [];
      for (let i = 0; i < pts.length; i += 2) { const [x, y] = put(rel, pts[i], pts[i + 1]), q = track(ref, cur, pts[i], pts[i + 1], [x - pts[i], y - pts[i + 1]], [rel[0], rel[1]]); if (q && Math.hypot(q[0] - x, q[1] - y) < (d ? 4 : 14)) Z.push([pts[i], pts[i + 1], q[0], q[1]]) }
      const r = Z.length >= pts.length / 2 * .45 ? robust(Z, min) : null; if (!r && !d) { miss++; return null } if (r) next = join(r.m, base); now = next; prev = cur; miss = 0;
      if (!r) { ref = cur; base = now; pts = seeds(cur, now) }
      const [x, y] = put(now, cx, cy); return { x: (x - cx) / w, y: (y - cy) / w, a: Math.atan2(now[1], now[0]), s: Math.log(Math.hypot(now[0], now[1])) };
    },
  };
}
/** o k que faz join(k, b) = m */
function unjoin(m: Sim, b: Sim): Sim { const d = b[0] * b[0] + b[1] * b[1], c = (m[0] * b[0] + m[1] * b[1]) / d, s = (m[1] * b[0] - m[0] * b[1]) / d; return [c, s, m[2] - (c * b[2] - s * b[3]), m[3] - (s * b[2] + c * b[3])] }

// ---------- guardar no projeto ----------
export function packStab(fps: number, i0: number, ar: number, L: (Move | null)[]): Stab {
  const v = new Int16Array(L.length * 4), q = (n: number) => Math.min(32767, Math.max(-32767, Math.round(n)));
  // o resto de cada arredondamento passa para o quadro seguinte: somados, os quadros não fogem do caminho
  let rest = [0, 0, 0, 0]; L.forEach((m, i) => { if (!m) { v[i * 4] = CUT; rest = [0, 0, 0, 0]; return } [m.x * KX, m.y * KX, m.a * KA, m.s * KX].forEach((n, k) => { const w = q(n + rest[k]); rest[k] = Math.abs(n) < 32000 ? n + rest[k] - w : 0; v[i * 4 + k] = w }) });
  const b = new Uint8Array(v.buffer); let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return { fps, i0, n: L.length, ar, d: btoa(s) };
}
const nums = (S: Pick<Stab, 'd' | 'n'>) => { const s = atob(S.d), b = new Uint8Array(S.n * 8); for (let i = 0; i < b.length; i++) b[i] = s.charCodeAt(i); return new Int16Array(b.buffer) };
export function normStab(q: any): Stab | undefined {
  if (!q || !(q.fps > 0 && q.fps <= 1000) || !Number.isInteger(q.i0) || q.i0 < 0 || !Number.isInteger(q.n) || q.n < 2 || !(q.ar > 0) || typeof q.d !== 'string') return undefined;
  try { if (atob(q.d).length !== q.n * 8) return undefined } catch { return undefined /* texto estragado: vale como não analisado */ } return { fps: q.fps, i0: q.i0, n: q.n, ar: q.ar, d: q.d };
}

/** assunto preso no lugar: m é a mídia seguida; p, o centro dele no quadro em que foi escolhido (0 a 1); d, quatro Int16 por quadro, contados desse quadro */
export interface Lock { m: string; fps: number; i0: number; n: number; ar: number; p: [number, number]; /** quadros seguidos de verdade, o primeiro e o último: fora deles o assunto se perdeu */ ok: [number, number]; d: string }
export const LOCK_DEF = { /** leva o assunto para o meio da tela */ lkMid: false, lkRot: false, lkSize: false, lkZ: 2, /** segura mesmo mostrando a borda */ lkEdge: false };
const KP = 16000;
export function packLock(m: string, fps: number, i0: number, ar: number, box: Region, L: Move[], ok: [number, number]): Lock {
  const v = new Int16Array(L.length * 4), q = (n: number) => Math.min(32767, Math.max(-32767, Math.round(n))); L.forEach((o, i) => { v[i * 4] = q(o.x * KP); v[i * 4 + 1] = q(o.y * KP); v[i * 4 + 2] = q(o.a * KA); v[i * 4 + 3] = q(o.s * KA) });
  const b = new Uint8Array(v.buffer); let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return { m, fps, i0, n: L.length, ar, p: [box.x, box.y], ok, d: btoa(s) };
}
export function normLock(q: any): Lock | undefined {
  const S = normStab(q); if (!S || typeof q.m !== 'string' || !Array.isArray(q.p) || !q.p.every((v: any) => v >= 0 && v <= 1) || q.p.length !== 2) return undefined;
  const ok = Array.isArray(q.ok) && q.ok.length === 2 && q.ok.every(Number.isInteger) ? q.ok : [0, S.n - 1]; return { m: q.m, ...S, p: [q.p[0], q.p[1]], ok: [ok[0], ok[1]] };
}
export const lockOf = (c: Clip) => c.type === 'video' && c.lockOn && c.lockOn.m === c.media ? c.lockOn : null;
function lockPath(S: Lock, o: { mid: boolean; rot: boolean; size: boolean; max: number; edges: boolean }): Smooth {
  const v = nums(S), n = S.n, cor = [0, 1, 2, 3].map(() => new Float32Array(n)), px = S.p[0] - .5, py = (S.p[1] - .5) * S.ar;
  for (let i = 0; i < n; i++) {
    // o assunto está em (x, y); gira e muda de tamanho em volta do centro do quadro e depois anda até o lugar dele
    const x = px + v[i * 4] / KP, y = py + v[i * 4 + 1] / KP, a = o.rot ? -v[i * 4 + 2] / KA : 0, s = o.size ? -v[i * 4 + 3] / KA : 0, k = Math.exp(s), C = Math.cos(a) * k, D = Math.sin(a) * k;
    cor[0][i] = (o.mid ? 0 : px) - (C * x - D * y); cor[1][i] = (o.mid ? 0 : py) - (D * x + C * y); cor[2][i] = a; cor[3][i] = s;
  }
  return cover(cor, { lo: new Int32Array(n), hi: new Int32Array(n).fill(n - 1), fps: S.fps, ar: S.ar, max: o.max, share: 1, edges: o.edges });
}

// ---------- caminho liso ----------
/** correção de cada quadro, em larguras do quadro e a partir do centro, e a ampliação, que é uma só: não pulsa */
export interface Smooth { x: Float32Array; y: Float32Array; a: Float32Array; s: Float32Array; zoom: number }
/** quanto é preciso ampliar para esta correção não mostrar borda nenhuma */
export function zoomFor(x: number, y: number, a: number, s: number, ar: number) {
  // cada canto da tela, levado de volta para o quadro, tem de cair dentro dele
  const c = Math.cos(a), n = Math.sin(a), k = Math.exp(s); let z = 1;
  for (const [u, v] of [[-.5, -.5], [.5, -.5], [.5, .5], [-.5, .5]]) { const X = u, Y = v * ar, rx = (c * X + n * Y) / k, ry = (-n * X + c * Y) / k, dx = (c * x + n * y) / k, dy = (-n * x + c * y) / k; for (const [r, d, lim] of [[rx, dx, .5], [ry, dy, .5 * ar]]) z = Math.max(z, Math.abs(r) / Math.max(1e-3, lim + Math.sign(r) * d)) }
  return z;
}
/** acha a ampliação e, onde ela não chega, diminui a correção. edges: mantém a correção inteira, mesmo mostrando a borda */
function cover(cor: Float32Array[], o: { lo: Int32Array; hi: Int32Array; fps: number; ar: number; max: number; share: number; edges: boolean }): Smooth {
  const { lo, hi, fps, ar, max, share, edges } = o;
  const [x, y, a, s] = cor, n = x.length, need = Float64Array.from({ length: n }, (_, i) => zoomFor(x[i], y[i], a[i], s[i], ar)), zoom = Math.min(Math.max(1, max), share < 1 ? Math.max(...sample(need)) : need.reduce((p, q) => Math.max(p, q), 1));
  // onde a ampliação não chega, a correção diminui aos poucos em vez de mostrar a borda
  const f = new Float64Array(n).fill(1); let hard = false;
  for (let i = 0; i < n; i++) if (!edges && need[i] > zoom + 1e-6) { hard = true; let a0 = 0, a1 = 1; for (let q = 0; q < 14; q++) { const m = (a0 + a1) / 2; if (zoomFor(x[i] * m, y[i] * m, a[i] * m, s[i] * m, ar) <= zoom) a0 = m; else a1 = m } f[i] = a0 }
  if (hard) { const W = Math.max(2, Math.round(fps * .4)), m = new Float64Array(n); for (let i = 0; i < n; i++) { let q = 1; for (let j = Math.max(lo[i], i - W); j <= Math.min(hi[i], i + W); j++) if (f[j] < q) q = f[j]; m[i] = q } for (let i = 0; i < n; i++) { let q = 0, w = 0; for (let j = i - W; j <= i + W; j++) { q += m[Math.min(hi[i], Math.max(lo[i], j))]; w++ } const g = Math.min(f[i], q / w); x[i] *= g; y[i] *= g; a[i] *= g; s[i] *= g } }
  return { x, y, a, s, zoom: zoom > 1 ? zoom + .002 : 1 };
}
export function smoothPath(S: Stab, o: { amount: number; fix: boolean; max: number }): Smooth {
  const v = nums(S), n = S.n, raw = [0, 1, 2, 3].map(() => new Float64Array(n)), lo = new Int32Array(n), hi = new Int32Array(n);
  for (let i = 0; i < n; i++) { const cut = !i || v[i * 4] === CUT; lo[i] = cut ? i : lo[i - 1]; for (let k = 0; k < 4; k++) raw[k][i] = cut ? 0 : raw[k][i - 1] + v[i * 4 + k] / (k === 2 ? KA : KX) } for (let i = n - 1; i >= 0; i--) hi[i] = i + 1 < n && lo[i + 1] === lo[i] ? hi[i + 1] : i;
  const sig = Math.max(1, (.12 + 1.6 * Math.min(1, Math.max(0, o.amount)) ** 1.5) * S.fps), rad = Math.ceil(sig * 2.6), G = Float64Array.from({ length: rad + 1 }, (_, d) => Math.exp(-d * d / 2 / sig / sig)), cor = raw.map(() => new Float32Array(n));
  for (let k = 0; k < 4; k++) for (let i = 0; i < n; i++) {
    let t = 0;
    if (o.fix) { if (i > lo[i]) { cor[k][i] = cor[k][i - 1] + raw[k][i - 1] - raw[k][i]; continue } for (let j = lo[i]; j <= hi[i]; j++) t += raw[k][j]; t /= hi[i] - lo[i] + 1 }
    else { // nas pontas o caminho continua espelhado: o liso chega ao primeiro e ao último quadro sem puxão
      const A = lo[i], B = hi[i], p = raw[k]; let w = 0; for (let d = -rad; d <= rad; d++) { let j = i + d, val: number; if (j < A) { j = Math.min(B, 2 * A - j); val = 2 * p[A] - p[j] } else if (j > B) { j = Math.max(A, 2 * B - j); val = 2 * p[B] - p[j] } else val = p[j]; const g = G[d < 0 ? -d : d]; t += val * g; w += g } t /= w;
    }
    cor[k][i] = t - raw[k][i];
  }
  return cover(cor, { lo, hi, fps: S.fps, ar: S.ar, max: o.max, share: .98, edges: false });
}
/** a maior ampliação que vale a pena: 2% dos quadros, os dos trancos, podem ficar de fora e corrigir menos */
const sample = (need: Float64Array) => { const L = Float64Array.from(need).sort(); return [1, L[Math.min(L.length - 1, Math.floor(L.length * .98))]] };

const done = new WeakMap<object, Map<string, Smooth>>();
export const stabOn = (c: Clip) => c.type === 'video' && +c.p.stab > 0;
/** matriz [a, b, c, d, x, y] que leva o quadro de `src` segundos do arquivo ao lugar estabilizado. x e y em larguras, a partir do centro. null: fica como está */
export type Fix = [number, number, number, number, number, number];
export function stabAt(m: Media | undefined, c: Clip, src: number): Fix | null {
  const K = lockOf(c), S = K || (stabOn(c) ? m?.stab : null); if (!S) return null; const o = { amount: +c.p.stab, fix: !!c.p.stabFix, max: +c.p.stabZ || 1 }, l = { mid: !!c.p.lkMid, rot: !!c.p.lkRot, size: !!c.p.lkSize, max: +c.p.lkZ || 1, edges: !!c.p.lkEdge }, key = Object.values(K ? l : o).join('|');
  let M = done.get(S); if (!M) done.set(S, M = new Map()); let q = M.get(key); if (!q) { if (M.size > 6) M.delete(M.keys().next().value!); M.set(key, q = K ? lockPath(K, l) : smoothPath(S, o)) }
  const f = Math.min(S.n - 1, Math.max(0, src * S.fps - S.i0)), i = Math.floor(f + 1e-3), u = Math.max(0, f - i), j = Math.min(S.n - 1, i + 1), at = (L: Float32Array) => u < 2e-3 ? L[i] : L[i] + (L[j] - L[i]) * u;
  const a = at(q.a), k = Math.exp(at(q.s)) * q.zoom, C = Math.cos(a) * k, D = Math.sin(a) * k; return [C, D, -D, C, at(q.x) * q.zoom, at(q.y) * q.zoom];
}
/** altura dividida pela largura do vídeo que stabAt corrigiu */
export const stabRatio = (m: Media | undefined, c: Clip) => (lockOf(c) || m?.stab)?.ar || 1;
/** leva um ponto do quadro (0 a 1) ao lugar estabilizado, e de volta */
export function stabPoint(F: Fix, ar: number, x: number, y: number): [number, number] { const u = x - .5, v = (y - .5) * ar; return [F[0] * u + F[2] * v + F[4] + .5, (F[1] * u + F[3] * v + F[5]) / ar + .5] }
export function unstabPoint(F: Fix, ar: number, x: number, y: number): [number, number] { const u = x - .5 - F[4], v = (y - .5) * ar - F[5], d = F[0] * F[3] - F[1] * F[2]; return [(F[3] * u - F[2] * v) / d + .5, (F[0] * v - F[1] * u) / d / ar + .5] }
/** falta analisar alguma parte deste trecho do arquivo, em segundos? */
export function stabGap(S: Pick<Stab, 'fps' | 'i0' | 'n'> | undefined, need: [number, number]): boolean { return !S || need[0] < S.i0 / S.fps - 1.5 / S.fps || need[1] > (S.i0 + S.n) / S.fps + 1.5 / S.fps }

/** desenha `src` estabilizado num canvas 2D. Prévia e exportação passam as duas por aqui */
export function drawSteady(x: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, src: CanvasImageSource, w: number, h: number, F: Fix) {
  x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.globalCompositeOperation = 'source-over'; x.clearRect(0, 0, w, h); x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
  x.setTransform(F[0], F[1], F[2], F[3], F[4] * w + w / 2, F[5] * w + h / 2); x.drawImage(src, -w / 2, -h / 2, w, h); x.restore();
}
