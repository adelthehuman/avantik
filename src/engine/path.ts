// Formas livres: caminhos Bézier guardados em coordenadas 0..1 da caixa do clipe.
// Cada nó é [x, y, entradaX, entradaY, saídaX, saídaY] (alças em coordenadas absolutas).
export type Node6 = number[];
export interface Sub { c: boolean; p: Node6[] }

const n4 = (v: number) => +v.toFixed(5);

export function pathD(subs: Sub[]): string {
  let d = '';
  for (const s of subs) {
    const p = s.p; if (!p.length) continue;
    d += `M${n4(p[0][0])} ${n4(p[0][1])}`;
    const seg = (a: Node6, b: Node6) => { d += `C${n4(a[4])} ${n4(a[5])} ${n4(b[2])} ${n4(b[3])} ${n4(b[0])} ${n4(b[1])}` };
    for (let i = 1; i < p.length; i++) seg(p[i - 1], p[i]);
    if (s.c) { if (p.length > 1) seg(p[p.length - 1], p[0]); d += 'Z' }
  }
  return d;
}

export const mapPath = (subs: Sub[], f: (x: number, y: number) => number[]): Sub[] =>
  subs.map(s => ({ c: s.c, p: s.p.map(q => [...f(q[0], q[1]), ...f(q[2], q[3]), ...f(q[4], q[5])]) }));

/** ponto de um trecho cúbico */
export function bez(a: Node6, b: Node6, u: number): [number, number] {
  const v = 1 - u, A = v * v * v, B = 3 * v * v * u, C = 3 * v * u * u, D = u * u * u;
  return [A * a[0] + B * a[4] + C * b[2] + D * b[0], A * a[1] + B * a[5] + C * b[3] + D * b[1]];
}
export function segs(s: Sub): [number, number][] {
  const o: [number, number][] = []; for (let i = 0; i + 1 < s.p.length; i++) o.push([i, i + 1]);
  if (s.c && s.p.length > 1) o.push([s.p.length - 1, 0]); return o;
}

/** caixa exata, com os extremos das curvas */
export function pathBox(subs: Sub[]) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (x: number, y: number) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y) };
  for (const s of subs) {
    for (const q of s.p) add(q[0], q[1]);
    for (const [i, j] of segs(s)) {
      const a = s.p[i], b = s.p[j];
      for (const k of [0, 1]) {
        const p0 = a[k], p1 = a[4 + k], p2 = b[2 + k], p3 = b[k];
        const A = -p0 + 3 * p1 - 3 * p2 + p3, B = 2 * (p0 - 2 * p1 + p2), C = p1 - p0;
        const r: number[] = [];
        if (Math.abs(A) < 1e-9) { if (Math.abs(B) > 1e-9) r.push(-C / B) }
        else { const D = B * B - 4 * A * C; if (D >= 0) r.push((-B + Math.sqrt(D)) / (2 * A), (-B - Math.sqrt(D)) / (2 * A)) }
        for (const u of r) if (u > 0 && u < 1) { const q = bez(a, b, u); add(q[0], q[1]) }
      }
    }
  }
  if (!isFinite(x0)) return { x: 0, y: 0, w: 1, h: 1 };
  // traços perfeitamente retos ainda precisam de uma caixa com área
  const m = Math.max(x1 - x0, y1 - y0, 1e-6) * 1e-3;
  if (x1 - x0 < m) { x0 -= m / 2; x1 += m / 2 } if (y1 - y0 < m) { y0 -= m / 2; y1 += m / 2 }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
/** leva o caminho para 0..1 e devolve a caixa original */
export function normPath(subs: Sub[]) {
  const b = pathBox(subs);
  return { path: mapPath(subs, (x, y) => [(x - b.x) / b.w, (y - b.y) / b.h]), box: b };
}

/** divide um trecho em dois sem mudar o desenho */
export function splitSeg(s: Sub, i: number, u: number) {
  const j = (i + 1) % s.p.length, a = s.p[i], b = s.p[j], L = (p: number[], q: number[]) => [p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u];
  const p0 = [a[0], a[1]], p1 = [a[4], a[5]], p2 = [b[2], b[3]], p3 = [b[0], b[1]];
  const q0 = L(p0, p1), q1 = L(p1, p2), q2 = L(p2, p3), r0 = L(q0, q1), r1 = L(q1, q2), m = L(r0, r1);
  a[4] = q0[0]; a[5] = q0[1]; b[2] = q2[0]; b[3] = q2[1];
  s.p.splice(i + 1, 0, [m[0], m[1], r0[0], r0[1], r1[0], r1[1]]); return i + 1;
}

/** arco SVG -> curvas cúbicas */
function arc(x0: number, y0: number, rx: number, ry: number, rot: number, la: number, sw: number, x: number, y: number): number[][] {
  rx = Math.abs(rx); ry = Math.abs(ry); if (!rx || !ry || (x0 === x && y0 === y)) return [[x0, y0, x, y, x, y]];
  const f = rot * Math.PI / 180, cf = Math.cos(f), sf = Math.sin(f), dx = (x0 - x) / 2, dy = (y0 - y) / 2;
  const a = cf * dx + sf * dy, b = -sf * dx + cf * dy, l = a * a / (rx * rx) + b * b / (ry * ry);
  if (l > 1) { rx *= Math.sqrt(l); ry *= Math.sqrt(l) }
  const n = rx * rx * ry * ry - rx * rx * b * b - ry * ry * a * a, d = rx * rx * b * b + ry * ry * a * a;
  const k = (la === sw ? -1 : 1) * Math.sqrt(Math.max(0, n / d)), cx1 = k * rx * b / ry, cy1 = -k * ry * a / rx;
  const cx = cf * cx1 - sf * cy1 + (x0 + x) / 2, cy = sf * cx1 + cf * cy1 + (y0 + y) / 2;
  const t0 = Math.atan2((b - cy1) / ry, (a - cx1) / rx); let dt = Math.atan2((-b - cy1) / ry, (-a - cx1) / rx) - t0;
  if (sw && dt < 0) dt += 2 * Math.PI; if (!sw && dt > 0) dt -= 2 * Math.PI;
  const m = Math.max(1, Math.ceil(Math.abs(dt) / (Math.PI / 2) - 1e-6)), s = dt / m, h = 4 / 3 * Math.tan(s / 4), out: number[][] = [];
  const P = (u: number, v: number) => [cx + cf * rx * u - sf * ry * v, cy + sf * rx * u + cf * ry * v];
  for (let i = 0; i < m; i++) {
    const t = t0 + i * s, e = t + s;
    out.push([...P(Math.cos(t) - h * Math.sin(t), Math.sin(t) + h * Math.cos(t)), ...P(Math.cos(e) + h * Math.sin(e), Math.sin(e) - h * Math.cos(e)), ...(i === m - 1 ? [x, y] : P(Math.cos(e), Math.sin(e)))]);
  }
  return out;
}

/** lê o atributo "d" do SVG (todos os comandos) */
export function parsePath(d: string): Sub[] {
  const subs: Sub[] = []; let S: Sub | null = null, x = 0, y = 0, sx = 0, sy = 0, lc = '', cx = 0, cy = 0;
  const line = (X: number, Y: number) => curve(x, y, X, Y, X, Y);
  const open = () => { if (!S) { S = { c: false, p: [[x, y, x, y, x, y]] }; subs.push(S) } };
  const curve = (a: number, b: number, c: number, e: number, X: number, Y: number) => {
    open(); const L = S!.p[S!.p.length - 1]; L[4] = a; L[5] = b; S!.p.push([X, Y, c, e, X, Y]); x = X; y = Y;
  };
  for (const m of d.matchAll(/([MLHVCSQTAZ])([^MLHVCSQTAZ]*)/gi)) {
    const C = m[1], U = C.toUpperCase(), rel = C !== U;
    const a: number[] = []; let r = m[2];
    // nos arcos as duas bandeiras podem vir coladas ("a1 1 0 01.5 2")
    const re = /^[\s,]*([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)/i;
    for (; ;) {
      const flag = U === 'A' && (a.length % 7 === 3 || a.length % 7 === 4), q = (flag ? /^[\s,]*([01])/ : re).exec(r);
      if (!q) break; a.push(+q[1]); r = r.slice(q[0].length);
    }
    if (U === 'Z') { if (S) { const s = S as Sub, f = s.p[0], l = s.p[s.p.length - 1]; s.c = true; if (s.p.length > 1 && Math.hypot(f[0] - l[0], f[1] - l[1]) < 1e-6) { f[2] = l[2]; f[3] = l[3]; s.p.pop() } } S = null; x = sx; y = sy; lc = 'Z'; continue }
    const n = ({ M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7 } as any)[U];
    for (let i = 0; i + n <= a.length; i += n) {
      const v = a.slice(i, i + n), ox = rel ? x : 0, oy = rel ? y : 0;
      if (U === 'M' && i === 0) { x = v[0] + ox; y = v[1] + oy; sx = x; sy = y; S = null; open(); lc = 'M'; continue }
      if (U === 'M' || U === 'L') line(v[0] + ox, v[1] + oy);
      else if (U === 'H') line(v[0] + ox, y);
      else if (U === 'V') line(x, v[0] + oy);
      else if (U === 'C') { cx = v[2] + ox; cy = v[3] + oy; curve(v[0] + ox, v[1] + oy, cx, cy, v[4] + ox, v[5] + oy) }
      else if (U === 'S') { const s = lc === 'C' || lc === 'S', a1 = s ? 2 * x - cx : x, b1 = s ? 2 * y - cy : y; cx = v[0] + ox; cy = v[1] + oy; curve(a1, b1, cx, cy, v[2] + ox, v[3] + oy) }
      else if (U === 'Q' || U === 'T') {
        if (U === 'Q') { cx = v[0] + ox; cy = v[1] + oy } else { const s = lc === 'Q' || lc === 'T'; cx = s ? 2 * x - cx : x; cy = s ? 2 * y - cy : y }
        const X = v[n - 2] + ox, Y = v[n - 1] + oy, x0 = x, y0 = y; curve(x0 + 2 / 3 * (cx - x0), y0 + 2 / 3 * (cy - y0), X + 2 / 3 * (cx - X), Y + 2 / 3 * (cy - Y), X, Y);
      } else if (U === 'A') for (const q of arc(x, y, v[0], v[1], v[2], v[3], v[4], v[5] + ox, v[6] + oy)) curve(q[0], q[1], q[2], q[3], q[4], q[5]);
      lc = U;
    }
  }
  return subs.filter(s => s.p.length > 1);
}

const reg = (n: number, f = 1, r0 = -90) => 'M' + Array.from({ length: f < 1 ? n * 2 : n }, (_, i) => { const a = (r0 + i * 360 / (f < 1 ? n * 2 : n)) * Math.PI / 180, r = 50 * (f < 1 && i % 2 ? f : 1); return `${(50 + r * Math.cos(a)).toFixed(3)} ${(50 + r * Math.sin(a)).toFixed(3)}` }).join('L') + 'Z';
export const roundRect = (w: number, h: number, r: number) => { r = Math.min(r, w / 2, h / 2); return r > 0 ? `M${r} 0H${w - r}A${r} ${r} 0 0 1 ${w} ${r}V${h - r}A${r} ${r} 0 0 1 ${w - r} ${h}H${r}A${r} ${r} 0 0 1 0 ${h - r}V${r}A${r} ${r} 0 0 1 ${r} 0Z` : `M0 0H${w}V${h}H0Z` };

/** biblioteca: nome -> desenho */
export const LIB: [string, string][] = [
  ['Heart', 'M50 90C20 66 5 50 5 30C5 15 16 6 28 6C38 6 46 12 50 21C54 12 62 6 72 6C84 6 95 15 95 30C95 50 80 66 50 90Z'],
  ['Speech bubble', 'M16 8H84A12 12 0 0 1 96 20V58A12 12 0 0 1 84 70H46L24 92V70H16A12 12 0 0 1 4 58V20A12 12 0 0 1 16 8Z'],
  ['Arrow', 'M4 36H58V14L96 50L58 86V64H4Z'],
  ['Curved arrow', 'M6 88C6 48 28 28 60 28V8L96 42L60 76V54C38 54 22 64 6 88Z'],
  ['Pentagon', reg(5)], ['Hexagon', reg(6)], ['Octagon', reg(8, 1, -67.5)],
  ['Diamond', 'M50 4L96 50L50 96L4 50Z'], ['4-point star', 'M50 2C53 36 64 47 98 50C64 53 53 64 50 98C47 64 36 53 2 50C36 47 47 36 50 2Z'],
  ['Seal', reg(16, .84)], ['Burst', reg(12, .6)],
  ['Cross', 'M35 5H65V35H95V65H65V95H35V65H5V35H35Z'], ['Check', 'M6 54L22 38L40 56L78 16L94 32L40 88Z'],
  ['Lightning', 'M58 2L14 56H44L36 98L86 40H54Z'], ['Drop', 'M50 3C68 30 84 46 84 64A34 34 0 0 1 16 64C16 46 32 30 50 3Z'],
  ['Cloud', 'M26 82A22 22 0 0 1 22 38.4A28 28 0 0 1 75 34A24 24 0 0 1 76 82Z'],
  ['Moon', 'M62 4A46 46 0 1 0 96 66A38 38 0 0 1 62 4Z'], ['Ring', 'M50 3A47 47 0 1 1 49.9 3ZM50 25A25 25 0 1 0 50.1 25Z'],
  ['Semicircle', 'M2 75A48 48 0 0 1 98 75Z'], ['Parallelogram', 'M28 20H98L72 80H2Z'], ['Trapezoid', 'M26 20H74L98 80H2Z'],
  ['Blob', 'M58 6C82 4 96 24 92 46C89 62 98 76 80 88C62 100 48 88 32 92C12 96 2 78 8 60C12 47 2 36 14 22C26 8 40 8 58 6Z'],
  ['Ribbon', 'M2 24H98L84 50L98 76H2L16 50Z'], ['Wave', 'M2 40C18 20 34 20 50 40S82 60 98 40V68C82 88 66 88 50 68S18 48 2 68Z'],
];
