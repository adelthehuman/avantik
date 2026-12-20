// Geometria 3D para extrusão real (WebGL2): contornos de formas e texto (Marching Squares),
// simplificação de contornos, triangulação com furos (ear-clipping) e geração de malha 3D com chanfro.
// Módulo puro (sem DOM nem WebGL) para rodar igual na prévia, na exportação e nos testes.
import { Clip, shapePath } from './model';
import { bez, segs, Sub } from './path';

export type Pt = [number, number];

export interface Mesh3D {
  /** vértices intercalados: x, y, z, nx, ny, nz, u, v, part (0=frente, 1=lateral/chanfro, 2=traseira) */
  verts: Float32Array;
  /** índices dos triângulos */
  indices: Uint32Array;
  /** caixa UV usada para mapear a textura da frente */
  uvBox: { x0: number; y0: number; w: number; h: number };
}

export const VERT_STRIDE = 9;

/** área com sinal em coordenadas +Y para baixo: < 0 = contorno externo (CCW visual), > 0 = furo (CW visual) */
export function signedArea(loop: Pt[]): number {
  let s = 0;
  const n = loop.length;
  for (let i = 0; i < n; i++) {
    const a = loop[i], b = loop[(i + 1) % n];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s * 0.5;
}

/** ponto dentro do polígono (ray casting) */
export function pointInPoly(p: Pt, poly: Pt[]): boolean {
  const [px, py] = p;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** distância ao quadrado de um ponto ao segmento ab */
function distSqSeg(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  if (l2 < 1e-12) return (p[0] - a[0]) ** 2 + (p[1] - a[1]) ** 2;
  let t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2;
  if (t < 0) t = 0; else if (t > 1) t = 1;
  const qx = a[0] + t * dx, qy = a[1] + t * dy;
  return (p[0] - qx) ** 2 + (p[1] - qy) ** 2;
}

/** Ramer-Douglas-Peucker em cadeia aberta */
function rdpOpen(pts: Pt[], epsSq: number): Pt[] {
  const n = pts.length;
  if (n <= 2) return pts.slice();
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;
  const stack: [number, number][] = [[0, n - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let maxD = 0, idx = -1;
    const pa = pts[a], pb = pts[b];
    for (let i = a + 1; i < b; i++) {
      const d = distSqSeg(pts[i], pa, pb);
      if (d > maxD) { maxD = d; idx = i; }
    }
    if (maxD > epsSq && idx > 0) {
      keep[idx] = 1;
      stack.push([a, idx], [idx, b]);
    }
  }
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(pts[i]);
  return out;
}

/** simplifica um contorno fechado mantendo cantos vivos e removendo vértices colineares/duplicados */
export function simplifyLoop(loop: Pt[], eps = 0.45): Pt[] {
  const n = loop.length;
  if (n <= 3) return loop.slice();
  let out = loop;
  if (eps > 0 && n > 4) {
    // divide nos dois pontos mais distantes para não criar quina artificial no ponto 0
    let a = 0, b = 0, maxD = -1;
    const p0 = loop[0];
    for (let i = 1; i < n; i++) {
      const d = (loop[i][0] - p0[0]) ** 2 + (loop[i][1] - p0[1]) ** 2;
      if (d > maxD) { maxD = d; a = i; }
    }
    maxD = -1;
    const pa = loop[a];
    for (let i = 0; i < n; i++) {
      const d = (loop[i][0] - pa[0]) ** 2 + (loop[i][1] - pa[1]) ** 2;
      if (d > maxD) { maxD = d; b = i; }
    }
    if (a !== b) {
      const s1: Pt[] = [], s2: Pt[] = [];
      for (let i = a; ; i = (i + 1) % n) { s1.push(loop[i]); if (i === b) break; }
      for (let i = b; ; i = (i + 1) % n) { s2.push(loop[i]); if (i === a) break; }
      const epsSq = eps * eps;
      const r1 = rdpOpen(s1, epsSq), r2 = rdpOpen(s2, epsSq);
      out = [...r1.slice(0, -1), ...r2.slice(0, -1)];
    }
  }
  return cleanLoop(out);
}

/** remove vértices quase iguais ou colineares */
export function cleanLoop(pts: Pt[], minDist = 1e-3): Pt[] {
  const d2 = minDist * minDist;
  const dedup: Pt[] = [];
  for (const p of pts) {
    const prev = dedup[dedup.length - 1];
    if (!prev || (p[0] - prev[0]) ** 2 + (p[1] - prev[1]) ** 2 > d2) dedup.push(p);
  }
  while (dedup.length > 2) {
    const a = dedup[0], b = dedup[dedup.length - 1];
    if ((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 <= d2) dedup.pop(); else break;
  }
  if (dedup.length < 3) return [];
  const res: Pt[] = [];
  const m = dedup.length;
  for (let i = 0; i < m; i++) {
    const prev = dedup[(i + m - 1) % m], curr = dedup[i], next = dedup[(i + 1) % m];
    const ax = curr[0] - prev[0], ay = curr[1] - prev[1];
    const bx = next[0] - curr[0], by = next[1] - curr[1];
    const cross = Math.abs(ax * by - ay * bx);
    const len = Math.hypot(ax, ay) * Math.hypot(bx, by);
    if (len > 1e-9 && cross > len * 1e-4) res.push(curr);
  }
  return res.length >= 3 ? res : dedup;
}

/**
 * Extrai contornos fechados (externos CCW e furos CW em +Y para baixo) a partir de um mapa alpha (0..255)
 * usando Marching Squares com interpolação sub-pixel.
 */
export function extractContours(alpha: Uint8Array | Uint8ClampedArray, w: number, h: number, threshold = 128, eps = 0.45): Pt[][] {
  if (w < 1 || h < 1) return [];
  const stride = 2 * (w + 2);
  const nextEdge = new Map<number, number>();
  const edgePt = new Map<number, Pt>();

  const sample = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h) ? 0 : alpha[y * w + x];
  const interp = (a: number, b: number) => {
    const d = b - a;
    if (Math.abs(d) < 1e-6) return 0.5;
    const t = (threshold - a) / d;
    return t < 0.002 ? 0.002 : t > 0.998 ? 0.998 : t;
  };

  // chave inteira única para cada aresta da grade (gx em -1..w-1, gy em -1..h-1)
  const key = (gx: number, gy: number, e: number) => {
    const bx = (gx + 1) * 2, by = (gy + 1) * 2;
    if (e === 0) return by * stride + (bx + 1);
    if (e === 1) return (by + 1) * stride + (bx + 2);
    if (e === 2) return (by + 2) * stride + (bx + 1);
    return (by + 1) * stride + bx;
  };

  const ptOf = (gx: number, gy: number, e: number, v0: number, v1: number, v2: number, v3: number): Pt => {
    if (e === 0) return [gx + 0.5 + interp(v0, v1), gy + 0.5];
    if (e === 1) return [gx + 1.5, gy + 0.5 + interp(v1, v2)];
    if (e === 2) return [gx + 0.5 + interp(v3, v2), gy + 1.5];
    return [gx + 0.5, gy + 0.5 + interp(v0, v3)];
  };

  const addSeg = (gx: number, gy: number, eA: number, eB: number, v0: number, v1: number, v2: number, v3: number) => {
    const kA = key(gx, gy, eA), kB = key(gx, gy, eB);
    nextEdge.set(kA, kB);
    if (!edgePt.has(kA)) edgePt.set(kA, ptOf(gx, gy, eA, v0, v1, v2, v3));
    if (!edgePt.has(kB)) edgePt.set(kB, ptOf(gx, gy, eB, v0, v1, v2, v3));
  };

  for (let gy = -1; gy < h; gy++) {
    for (let gx = -1; gx < w; gx++) {
      const v0 = sample(gx, gy), v1 = sample(gx + 1, gy), v2 = sample(gx + 1, gy + 1), v3 = sample(gx, gy + 1);
      const m = (v0 >= threshold ? 8 : 0) | (v1 >= threshold ? 4 : 0) | (v2 >= threshold ? 2 : 0) | (v3 >= threshold ? 1 : 0);
      if (m === 0 || m === 15) continue;
      switch (m) {
        case 1: addSeg(gx, gy, 2, 3, v0, v1, v2, v3); break;
        case 2: addSeg(gx, gy, 1, 2, v0, v1, v2, v3); break;
        case 3: addSeg(gx, gy, 1, 3, v0, v1, v2, v3); break;
        case 4: addSeg(gx, gy, 0, 1, v0, v1, v2, v3); break;
        case 5: {
          const avg = (v0 + v1 + v2 + v3) * 0.25;
          if (avg >= threshold) { addSeg(gx, gy, 0, 3, v0, v1, v2, v3); addSeg(gx, gy, 2, 1, v0, v1, v2, v3); }
          else { addSeg(gx, gy, 0, 1, v0, v1, v2, v3); addSeg(gx, gy, 2, 3, v0, v1, v2, v3); }
          break;
        }
        case 6: addSeg(gx, gy, 0, 2, v0, v1, v2, v3); break;
        case 7: addSeg(gx, gy, 0, 3, v0, v1, v2, v3); break;
        case 8: addSeg(gx, gy, 3, 0, v0, v1, v2, v3); break;
        case 9: addSeg(gx, gy, 2, 0, v0, v1, v2, v3); break;
        case 10: {
          const avg = (v0 + v1 + v2 + v3) * 0.25;
          if (avg >= threshold) { addSeg(gx, gy, 1, 0, v0, v1, v2, v3); addSeg(gx, gy, 3, 2, v0, v1, v2, v3); }
          else { addSeg(gx, gy, 3, 0, v0, v1, v2, v3); addSeg(gx, gy, 1, 2, v0, v1, v2, v3); }
          break;
        }
        case 11: addSeg(gx, gy, 1, 0, v0, v1, v2, v3); break;
        case 12: addSeg(gx, gy, 3, 1, v0, v1, v2, v3); break;
        case 13: addSeg(gx, gy, 2, 1, v0, v1, v2, v3); break;
        case 14: addSeg(gx, gy, 3, 2, v0, v1, v2, v3); break;
      }
    }
  }

  const visited = new Set<number>();
  const loops: Pt[][] = [];
  for (const start of nextEdge.keys()) {
    if (visited.has(start)) continue;
    const raw: Pt[] = [];
    let cur: number | undefined = start;
    while (cur !== undefined && !visited.has(cur)) {
      visited.add(cur);
      const p = edgePt.get(cur);
      if (p) raw.push(p);
      cur = nextEdge.get(cur);
    }
    if (raw.length >= 3) {
      const simp = simplifyLoop(raw, eps);
      if (simp.length >= 3 && Math.abs(signedArea(simp)) >= 1.5) loops.push(simp);
    }
  }
  return loops;
}

/** achata uma curva Bézier cúbica adaptativamente em pixels */
function flattenCubic(a: number[], b: number[], w: number, h: number, tol: number, out: Pt[]) {
  const x0 = a[0] * w, y0 = a[1] * h;
  const x1 = a[4] * w, y1 = a[5] * h;
  const x2 = b[2] * w, y2 = b[3] * h;
  const x3 = b[0] * w, y3 = b[1] * h;
  // segmento reto: só adiciona o ponto final
  const d1 = distSqSeg([x1, y1], [x0, y0], [x3, y3]);
  const d2 = distSqSeg([x2, y2], [x0, y0], [x3, y3]);
  if (Math.max(d1, d2) <= tol * tol * 0.25) {
    out.push([x3 - w * 0.5, y3 - h * 0.5]);
    return;
  }
  const chord = Math.hypot(x3 - x0, y3 - y0);
  const net = Math.hypot(x1 - x0, y1 - y0) + Math.hypot(x2 - x1, y2 - y1) + Math.hypot(x3 - x2, y3 - y2);
  const steps = Math.max(4, Math.min(48, Math.ceil(Math.sqrt(Math.max(1, net - chord + Math.sqrt(Math.max(d1, d2)))) / Math.max(0.25, tol) * 2)));
  for (let i = 1; i <= steps; i++) {
    const q = bez(a, b, i / steps);
    out.push([q[0] * w - w * 0.5, q[1] * h - h * 0.5]);
  }
}

/** contornos analíticos em coordenadas locais centradas [-w/2..+w/2, -h/2..+h/2] para formas e mídia */
export function shapeContours(c: Clip, w: number, h: number, radOverride?: number): Pt[][] {
  const hw = Math.max(0.5, w * 0.5), hh = Math.max(0.5, h * 0.5);
  if (c.type === 'rect' || c.type === 'line' || c.type === 'image' || c.type === 'video') {
    const r = Math.max(0, Math.min(radOverride ?? (+c.p.rad || 0), hw, hh));
    if (r < 0.5) {
      // CCW visual (+Y para baixo): TL -> BL -> BR -> TR
      return [[[-hw, -hh], [-hw, hh], [hw, hh], [hw, -hh]]];
    }
    const seg = Math.max(6, Math.min(20, Math.ceil(r * 0.35)));
    const pts: Pt[] = [];
    // cantos em sentido CCW visual (+Y para baixo): TL -> BL -> BR -> TR
    const arc = (cx: number, cy: number, a0: number, a1: number) => {
      for (let i = 0; i <= seg; i++) {
        const a = a0 + (a1 - a0) * (i / seg);
        pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
      }
    };
    arc(-hw + r, -hh + r, -Math.PI * 0.5, -Math.PI); // topo -> esquerda
    arc(-hw + r, hh - r, Math.PI, Math.PI * 0.5);     // esquerda -> baixo
    arc(hw - r, hh - r, Math.PI * 0.5, 0);            // baixo -> direita
    arc(hw - r, -hh + r, 0, -Math.PI * 0.5);          // direita -> topo
    return [cleanLoop(pts, 0.05)];
  }
  if (c.type === 'ellipse') {
    const n = Math.max(36, Math.min(96, Math.ceil(Math.PI * (hw + hh) / 14)));
    const pts: Pt[] = [];
    // ângulo decrescente em +Y para baixo gera CCW visual
    for (let i = 0; i < n; i++) {
      const a = -(i / n) * Math.PI * 2;
      pts.push([Math.cos(a) * hw, Math.sin(a) * hh]);
    }
    return [pts];
  }
  if (c.type === 'tri') {
    return [[[0, -hh], [-hw, hh], [hw, hh]]];
  }
  if (c.type === 'star') {
    const pts: Pt[] = [];
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 - i * Math.PI / 5, f = i % 2 ? 0.45 : 1;
      pts.push([Math.cos(a) * hw * f, Math.sin(a) * hh * f]);
    }
    return [pts];
  }
  if (c.type === 'poly') {
    const raw = (c.p.pts || []).map(([u, v]: number[]): Pt => [u * w, v * h]);
    const clean = cleanLoop(raw, 0.05);
    if (clean.length < 3) return [];
    if (signedArea(clean) > 0) clean.reverse();
    return [clean];
  }
  // path (formas livres e biblioteca, com múltiplos subcaminhos e furos)
  const subs: Sub[] = shapePath(c, w, h);
  const out: Pt[][] = [];
  for (const s of subs) {
    if (!s.c || s.p.length < 2) continue;
    const pts: Pt[] = [[s.p[0][0] * w - hw, s.p[0][1] * h - hh]];
    for (const [i, j] of segs(s)) flattenCubic(s.p[i], s.p[j], w, h, 0.45, pts);
    pts.pop(); // fecha no primeiro ponto
    const clean = cleanLoop(pts, 0.05);
    if (clean.length >= 3 && Math.abs(signedArea(clean)) > 0.5) out.push(clean);
  }
  return out;
}

export interface PolyGroup {
  outer: Pt[];
  holes: Pt[][];
}

/** agrupa contornos em sólidos externos (CCW visual, área < 0) e seus furos (CW visual, área > 0) */
export function groupContours(loops: Pt[][]): PolyGroup[] {
  const valid = loops.map(l => cleanLoop(l, 0.02)).filter(l => l.length >= 3 && Math.abs(signedArea(l)) > 0.25);
  if (!valid.length) return [];
  const areas = valid.map(l => Math.abs(signedArea(l)));
  const n = valid.length;
  const parents = new Int32Array(n).fill(-1);
  const depths = new Int32Array(n);

  for (let i = 0; i < n; i++) {
    const pt = valid[i][0];
    let bestParent = -1, bestArea = Infinity, depth = 0;
    for (let j = 0; j < n; j++) {
      if (i === j || areas[j] <= areas[i]) continue;
      if (pointInPoly(pt, valid[j])) {
        depth++;
        if (areas[j] < bestArea) { bestArea = areas[j]; bestParent = j; }
      }
    }
    parents[i] = bestParent;
    depths[i] = depth;
  }

  const groupMap = new Map<number, PolyGroup>();
  for (let i = 0; i < n; i++) {
    if (depths[i] % 2 === 0) {
      const outer = valid[i].slice();
      if (signedArea(outer) > 0) outer.reverse(); // garante CCW visual (área < 0)
      groupMap.set(i, { outer, holes: [] });
    }
  }
  for (let i = 0; i < n; i++) {
    if (depths[i] % 2 === 1) {
      const p = parents[i];
      const g = groupMap.get(p);
      if (g) {
        const hole = valid[i].slice();
        if (signedArea(hole) < 0) hole.reverse(); // garante CW visual (área > 0)
        g.holes.push(hole);
      }
    }
  }
  return [...groupMap.values()];
}

const cross2 = (a: Pt, b: Pt, c: Pt) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

function pointInTri(p: Pt, a: Pt, b: Pt, c: Pt): boolean {
  // triângulo (a, b, c) tem orientação CCW visual (cross2 <= 0)
  const c1 = cross2(a, b, p), c2 = cross2(b, c, p), c3 = cross2(c, a, p);
  return c1 <= 1e-8 && c2 <= 1e-8 && c3 <= 1e-8;
}

/** conecta furos ao contorno externo pelo algoritmo do vértice mais à direita (Eberly) */
function bridgeHoles(outer: Pt[], holes: Pt[][]): Pt[] {
  if (!holes.length) return outer.slice();
  const sorted = holes.map(h => {
    let maxIdx = 0;
    for (let i = 1; i < h.length; i++) if (h[i][0] > h[maxIdx][0]) maxIdx = i;
    return { h, maxIdx, maxX: h[maxIdx][0] };
  }).sort((a, b) => b.maxX - a.maxX);

  let poly = outer.slice();
  for (const { h, maxIdx } of sorted) {
    const M = h[maxIdx];
    const [mx, my] = M;
    // raio horizontal para +X a partir de M
    let bestX = Infinity, bestEdge = -1, hitVert = -1;
    const n = poly.length;
    for (let i = 0; i < n; i++) {
      const a = poly[i], b = poly[(i + 1) % n];
      if ((a[1] > my) === (b[1] > my)) {
        // aresta horizontal passando por my
        if (Math.abs(a[1] - my) < 1e-7 && Math.abs(b[1] - my) < 1e-7) {
          if (a[0] >= mx && a[0] < bestX) { bestX = a[0]; hitVert = i; bestEdge = i; }
          if (b[0] >= mx && b[0] < bestX) { bestX = b[0]; hitVert = (i + 1) % n; bestEdge = i; }
        }
        continue;
      }
      const t = (my - a[1]) / (b[1] - a[1]);
      const ix = a[0] + t * (b[0] - a[0]);
      if (ix >= mx - 1e-7 && ix < bestX) {
        bestX = ix;
        bestEdge = i;
        hitVert = Math.abs(t) < 1e-6 ? i : Math.abs(t - 1) < 1e-6 ? (i + 1) % n : -1;
      }
    }

    let bridgeIdx = -1;
    if (hitVert >= 0) {
      bridgeIdx = hitVert;
    } else if (bestEdge >= 0) {
      const aIdx = bestEdge, bIdx = (bestEdge + 1) % n;
      const pIdx = poly[aIdx][0] >= poly[bIdx][0] ? aIdx : bIdx;
      const P = poly[pIdx], I: Pt = [bestX, my];
      // garante orientação CCW visual para o teste de triângulo (M, I, P)
      const ccw = cross2(M, I, P) < 0;
      const tA = M, tB = ccw ? I : P, tC = ccw ? P : I;
      let bestRef = -1, bestTan = Infinity, bestDist = Infinity;
      for (let i = 0; i < n; i++) {
        if (i === pIdx) continue;
        const v = poly[i];
        if (v[0] < mx - 1e-7) continue;
        // só vértices reflexos (cross2 > 0 em CCW visual +Y para baixo) podem bloquear a linha de visão
        const prev = poly[(i + n - 1) % n], next = poly[(i + 1) % n];
        if (cross2(prev, v, next) <= 1e-9) continue;
        if (!pointInTri(v, tA, tB, tC)) continue;
        const dx = v[0] - mx, dy = Math.abs(v[1] - my);
        const tan = dx > 1e-9 ? dy / dx : Infinity;
        const d = dx * dx + dy * dy;
        if (tan < bestTan - 1e-9 || (Math.abs(tan - bestTan) <= 1e-9 && d < bestDist)) {
          bestTan = tan; bestDist = d; bestRef = i;
        }
      }
      bridgeIdx = bestRef >= 0 ? bestRef : pIdx;
    } else {
      // fallback: vértice mais próximo
      let bestD = Infinity;
      for (let i = 0; i < n; i++) {
        const d = (poly[i][0] - mx) ** 2 + (poly[i][1] - my) ** 2;
        if (d < bestD) { bestD = d; bridgeIdx = i; }
      }
    }

    if (bridgeIdx >= 0) {
      const hn = h.length;
      const splice: Pt[] = [];
      for (let k = 0; k < hn; k++) splice.push(h[(maxIdx + k) % hn]);
      splice.push(h[maxIdx], poly[bridgeIdx]);
      poly = [...poly.slice(0, bridgeIdx + 1), ...splice, ...poly.slice(bridgeIdx + 1)];
    }
  }
  return poly;
}

/** triangula um grupo (contorno externo CCW + furos CW), devolvendo lista de pontos e índices de triângulos CCW visuais */
export function triangulateGroup(group: PolyGroup): { pts: Pt[]; tris: number[] } {
  const poly = bridgeHoles(group.outer, group.holes);
  const n = poly.length;
  if (n < 3) return { pts: poly, tris: [] };
  if (n === 3) return { pts: poly, tris: [0, 1, 2] };

  const idx = Array.from({ length: n }, (_, i) => i);
  const tris: number[] = [];

  const samePt = (a: Pt, b: Pt) => Math.abs(a[0] - b[0]) < 1e-7 && Math.abs(a[1] - b[1]) < 1e-7;

  const isEar = (i: number, eps: number): boolean => {
    const m = idx.length;
    const i0 = idx[(i + m - 1) % m], i1 = idx[i], i2 = idx[(i + 1) % m];
    const a = poly[i0], b = poly[i1], c = poly[i2];
    // em +Y para baixo, triângulo CCW visual tem cross2(a, b, c) < 0
    if (cross2(a, b, c) >= -eps) return false;
    const minX = Math.min(a[0], b[0], c[0]) - 1e-7, maxX = Math.max(a[0], b[0], c[0]) + 1e-7;
    const minY = Math.min(a[1], b[1], c[1]) - 1e-7, maxY = Math.max(a[1], b[1], c[1]) + 1e-7;
    for (let k = 0; k < m; k++) {
      const ik = idx[k];
      if (ik === i0 || ik === i1 || ik === i2) continue;
      const p = poly[ik];
      if (p[0] < minX || p[0] > maxX || p[1] < minY || p[1] > maxY) continue;
      if (samePt(p, a) || samePt(p, b) || samePt(p, c)) continue;
      if (pointInTri(p, a, b, c)) return false;
    }
    return true;
  };

  let guard = n * n + 10;
  while (idx.length > 3 && guard-- > 0) {
    let clipped = false;
    for (let i = 0; i < idx.length; i++) {
      if (isEar(i, 1e-9)) {
        const m = idx.length;
        tris.push(idx[(i + m - 1) % m], idx[i], idx[(i + 1) % m]);
        idx.splice(i, 1);
        clipped = true;
        break;
      }
    }
    if (!clipped) {
      // remove vértice colinear ou orelha quase plana antes do fallback
      let fixed = false;
      for (let i = 0; i < idx.length; i++) {
        const m = idx.length;
        const a = poly[idx[(i + m - 1) % m]], b = poly[idx[i]], c = poly[idx[(i + 1) % m]];
        if (Math.abs(cross2(a, b, c)) < 1e-6) {
          idx.splice(i, 1);
          fixed = true;
          break;
        }
      }
      if (!fixed) {
        // fallback: pega o menor triângulo convexo para nunca travar em caminhos degenerados
        let bestI = -1, bestArea = Infinity;
        const m = idx.length;
        for (let i = 0; i < m; i++) {
          const cr = cross2(poly[idx[(i + m - 1) % m]], poly[idx[i]], poly[idx[(i + 1) % m]]);
          if (cr < 0 && -cr < bestArea) { bestArea = -cr; bestI = i; }
        }
        const pick = bestI >= 0 ? bestI : 0;
        tris.push(idx[(pick + m - 1) % m], idx[pick], idx[(pick + 1) % m]);
        idx.splice(pick, 1);
      }
    }
  }
  if (idx.length === 3) tris.push(idx[0], idx[1], idx[2]);
  return { pts: poly, tris };
}

/** recua um contorno para dentro em `inset` pixels, com limite de dobra seguro para chanfros 3D */
function offsetLoop(loop: Pt[], inset: number): Pt[] | null {
  const n = loop.length;
  if (n < 3 || inset <= 0) return loop.slice();
  const out: Pt[] = new Array(n);
  const miterLimit = 1.65;
  for (let i = 0; i < n; i++) {
    const prev = loop[(i + n - 1) % n], curr = loop[i], next = loop[(i + 1) % n];
    const d1x = curr[0] - prev[0], d1y = curr[1] - prev[1], l1 = Math.hypot(d1x, d1y);
    const d2x = next[0] - curr[0], d2y = next[1] - curr[1], l2 = Math.hypot(d2x, d2y);
    if (l1 < 1e-7 || l2 < 1e-7) return null;
    // normal para fora = (-dy, dx)/l; normal para dentro = (dy, -dx)/l (vale para externos CCW e furos CW)
    const in1x = d1y / l1, in1y = -d1x / l1;
    const in2x = d2y / l2, in2y = -d2x / l2;
    let bx = in1x + in2x, by = in1y + in2y;
    const bl = Math.hypot(bx, by);
    if (bl < 1e-5) {
      out[i] = [curr[0] + in1x * inset, curr[1] + in1y * inset];
    } else {
      bx /= bl; by /= bl;
      const cosHalf = bx * in1x + by * in1y;
      const dist = cosHalf > 0.25 ? Math.min(inset / cosHalf, inset * miterLimit) : inset * miterLimit;
      out[i] = [curr[0] + bx * dist, curr[1] + by * dist];
    }
  }
  // rejeita se alguma aresta inverteu ou se a área trocou de sinal (traço fino demais para esse chanfro)
  const origSign = Math.sign(signedArea(loop));
  const newArea = signedArea(out);
  if (Math.sign(newArea) !== origSign || Math.abs(newArea) < 0.5) return null;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const odx = loop[j][0] - loop[i][0], ody = loop[j][1] - loop[i][1];
    const ndx = out[j][0] - out[i][0], ndy = out[j][1] - out[i][1];
    if (odx * ndx + ody * ndy <= 0) return null;
  }
  return out;
}

/** tenta gerar o grupo recuado; reduz o chanfro pela metade até não se cruzar em letras finas */
function insetGroup(g: PolyGroup, bevel: number): { cap: PolyGroup; effBevel: number } {
  if (bevel <= 0.05) return { cap: g, effBevel: 0 };
  let b = bevel;
  for (let attempt = 0; attempt < 6; attempt++) {
    const o = offsetLoop(g.outer, b);
    if (o) {
      let ok = true;
      const holes: Pt[][] = [];
      for (const h of g.holes) {
        const hi = offsetLoop(h, b);
        if (!hi) { ok = false; break; }
        holes.push(hi);
      }
      if (ok) return { cap: { outer: o, holes }, effBevel: b };
    }
    b *= 0.5;
    if (b < 0.2) break;
  }
  return { cap: g, effBevel: 0 };
}

/** calcula a normal para fora de cada aresta de um contorno (CCW externo ou CW furo em +Y para baixo) */
function edgeNormals(loop: Pt[]): Pt[] {
  const n = loop.length;
  const out: Pt[] = new Array(n);
  for (let i = 0; i < n; i++) {
    const a = loop[i], b = loop[(i + 1) % n];
    const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
    out[i] = [-dy / l, dx / l];
  }
  return out;
}

const CREASE_COS = Math.cos(38 * Math.PI / 180);

/**
 * Constrói a malha 3D extrudada (frente, chanfro opcional, paredes laterais com normais suaves/vivas e traseira).
 * `loops` estão em coordenadas locais centradas; `uvBox` define o retângulo da textura da frente.
 */
export function buildExtrudedMesh(
  loops: Pt[][],
  uvBox: { x0: number; y0: number; w: number; h: number },
  th: number,
  bevel = 0,
): Mesh3D {
  const groups = groupContours(loops);
  const verts: number[] = [];
  const indices: number[] = [];
  const halfZ = Math.max(0.1, th) * 0.5;
  const maxBev = Math.min(Math.max(0, bevel), halfZ * 0.85);
  const invW = 1 / Math.max(1e-4, uvBox.w);
  const invH = 1 / Math.max(1e-4, uvBox.h);

  const pushV = (x: number, y: number, z: number, nx: number, ny: number, nz: number, part: number) => {
    const idx = verts.length / VERT_STRIDE;
    const u = (x - uvBox.x0) * invW;
    const v = (y - uvBox.y0) * invH;
    verts.push(x, y, z, nx, ny, nz, u, v, part);
    return idx;
  };

  /** gera uma faixa lateral entre o anel A (em zA) e o anel B (em zB, zB < zA) com normais suaves/vivas */
  const addStrip = (ringA: Pt[], zA: number, ringB: Pt[], zB: number, tiltZ: number) => {
    const n = ringA.length;
    const en = edgeNormals(ringB);
    const kXY = tiltZ === 0 ? 1 : Math.SQRT1_2;
    const kZ = tiltZ * Math.SQRT1_2;

    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const ePrev = en[(i + n - 1) % n], eCurr = en[i], eNext = en[j];

      // normal no vértice i: suaviza se o ângulo com a aresta anterior for menor que 38°
      let n0x = eCurr[0], n0y = eCurr[1];
      if (ePrev[0] * eCurr[0] + ePrev[1] * eCurr[1] > CREASE_COS) {
        const sx = ePrev[0] + eCurr[0], sy = ePrev[1] + eCurr[1], sl = Math.hypot(sx, sy);
        if (sl > 1e-6) { n0x = sx / sl; n0y = sy / sl; }
      }
      // normal no vértice j: suaviza com a aresta seguinte
      let n1x = eCurr[0], n1y = eCurr[1];
      if (eCurr[0] * eNext[0] + eCurr[1] * eNext[1] > CREASE_COS) {
        const sx = eCurr[0] + eNext[0], sy = eCurr[1] + eNext[1], sl = Math.hypot(sx, sy);
        if (sl > 1e-6) { n1x = sx / sl; n1y = sy / sl; }
      }

      const a0 = pushV(ringA[i][0], ringA[i][1], zA, n0x * kXY, n0y * kXY, kZ, 1);
      const b0 = pushV(ringB[i][0], ringB[i][1], zB, n0x * kXY, n0y * kXY, kZ, 1);
      const b1 = pushV(ringB[j][0], ringB[j][1], zB, n1x * kXY, n1y * kXY, kZ, 1);
      const a1 = pushV(ringA[j][0], ringA[j][1], zA, n1x * kXY, n1y * kXY, kZ, 1);
      // orientação CCW em WebGL (verificada algebricamente: (e1 x e2) . normal < 0 no espaço CSS)
      indices.push(a0, b0, b1, a0, b1, a1);
    }
  };

  for (const g of groups) {
    const { cap, effBevel } = insetGroup(g, maxBev);
    const tri = triangulateGroup(cap);

    // tampa da frente (z = +halfZ, normal = (0, 0, +1))
    const fBase = verts.length / VERT_STRIDE;
    for (const [x, y] of tri.pts) pushV(x, y, halfZ, 0, 0, 1, 0);
    for (let i = 0; i < tri.tris.length; i += 3) {
      indices.push(fBase + tri.tris[i], fBase + tri.tris[i + 1], fBase + tri.tris[i + 2]);
    }

    // tampa traseira (z = -halfZ, normal = (0, 0, -1), triângulos invertidos)
    const bBase = verts.length / VERT_STRIDE;
    for (const [x, y] of tri.pts) pushV(x, y, -halfZ, 0, 0, -1, 2);
    for (let i = 0; i < tri.tris.length; i += 3) {
      indices.push(bBase + tri.tris[i], bBase + tri.tris[i + 2], bBase + tri.tris[i + 1]);
    }

    // paredes laterais e chanfros para o contorno externo e cada furo
    const origRings = [g.outer, ...g.holes];
    const capRings = [cap.outer, ...cap.holes];
    for (let r = 0; r < origRings.length; r++) {
      const full = origRings[r], inset = capRings[r];
      if (effBevel > 0 && inset.length === full.length) {
        const zF = halfZ - effBevel;
        const zB = -halfZ + effBevel;
        addStrip(inset, halfZ, full, zF, 1);
        if (zF - zB > 1e-4) addStrip(full, zF, full, zB, 0);
        addStrip(full, zB, inset, -halfZ, -1);
      } else {
        addStrip(full, halfZ, full, -halfZ, 0);
      }
    }
  }

  return {
    verts: new Float32Array(verts),
    indices: new Uint32Array(indices),
    uvBox,
  };
}

/**
 * Monta as matrizes 4×4 (column-major) MVP e Model compatíveis com a câmera CSS do Avantik
 * (`perspective(pp)`, `perspective-origin(ox, oy)` e `DOMMatrix` do motor).
 */
export function buildMVP(
  FW: number,
  FH: number,
  pp: number,
  ox: number,
  oy: number,
  mCenter: {
    m11: number; m12: number; m13: number; m14: number;
    m21: number; m22: number; m23: number; m24: number;
    m31: number; m32: number; m33: number; m34: number;
    m41: number; m42: number; m43: number; m44: number;
  },
): { mvp: Float32Array; model: Float32Array; normalMat: Float32Array } {
  const q = Math.max(60, pp);
  const near = Math.max(1, q * 0.02);
  const far = Math.max(q * 30, 30000);
  const wNear = near / q;
  const wFar = far / q;
  const A = (wFar + wNear) / (wFar - wNear);
  const B = (-2 * wNear * wFar) / (wFar - wNear);

  // projeção CSS -> WebGL clip-space (column-major)
  const P = new Float32Array([
    2 / FW, 0, 0, 0,
    0, -2 / FH, 0, 0,
    (1 - (2 * ox) / FW) / q, ((2 * oy) / FH - 1) / q, -A / q, -1 / q,
    -1, 1, A + B, 1,
  ]);

  // matriz modelo (column-major, igual a DOMMatrix)
  const M = new Float32Array([
    mCenter.m11, mCenter.m12, mCenter.m13, mCenter.m14,
    mCenter.m21, mCenter.m22, mCenter.m23, mCenter.m24,
    mCenter.m31, mCenter.m32, mCenter.m33, mCenter.m34,
    mCenter.m41, mCenter.m42, mCenter.m43, mCenter.m44,
  ]);

  // MVP = P * M (column-major)
  const mvp = new Float32Array(16);
  for (let col = 0; col < 4; col++) {
    const c = col * 4;
    const m0 = M[c], m1 = M[c + 1], m2 = M[c + 2], m3 = M[c + 3];
    for (let row = 0; row < 4; row++) {
      mvp[c + row] = P[row] * m0 + P[4 + row] * m1 + P[8 + row] * m2 + P[12 + row] * m3;
    }
  }

  // matriz normal 3×3 = transposta da inversa do bloco 3×3 superior esquerdo de M
  const a00 = M[0], a01 = M[4], a02 = M[8];
  const a10 = M[1], a11 = M[5], a12 = M[9];
  const a20 = M[2], a21 = M[6], a22 = M[10];
  const c00 = a11 * a22 - a12 * a21;
  const c01 = -(a10 * a22 - a12 * a20);
  const c02 = a10 * a21 - a11 * a20;
  const c10 = -(a01 * a22 - a02 * a21);
  const c11 = a00 * a22 - a02 * a20;
  const c12 = -(a00 * a21 - a01 * a20);
  const c20 = a01 * a12 - a02 * a11;
  const c21 = -(a00 * a12 - a02 * a10);
  const c22 = a00 * a11 - a01 * a10;
  const det = a00 * c00 + a01 * c01 + a02 * c02;
  const invD = Math.abs(det) > 1e-12 ? 1 / det : 1;
  // column-major: col 0 = (c00, c10, c20) * invD ... (cofator em column-major = transposta da inversa!)
  const normalMat = new Float32Array([
    c00 * invD, c10 * invD, c20 * invD,
    c01 * invD, c11 * invD, c21 * invD,
    c02 * invD, c12 * invD, c22 * invD,
  ]);

  return { mvp, model: M, normalMat };
}
