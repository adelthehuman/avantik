// Rastreamento: transforma as caixas que o Vision achou no arquivo de vídeo em keyframes da máscara de um clipe.
// Só contas, sem DOM nem Electron. As caixas são do quadro inteiro do arquivo, de 0 a 1, com x e y no centro.
import { Clip, Key, Project, Xf, byId, cropPlace, cropRect, lookAt, inv, kv, srcAt, trackMeta, uses3D } from './model';
import { placeOf } from './count';
import { Fix, stabAt, stabPoint, stabRatio, unstabPoint } from './stab';

export interface Box { x: number; y: number; w: number; h: number }
/** caixas por quadro do arquivo, a partir do quadro i0 */
export interface Seen { fps: number; i0: number; boxes: Box[][] }
export type Path = (Box | null)[];
export const TRACKED = ['mX', 'mY', 'mW', 'mH'] as const;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v)), r3 = (v: number) => +v.toFixed(3);

/** quanto vale um pixel do arquivo na tela: lugar da mídia dentro da caixa do clipe, no instante t */
function media(P: Project, v: Clip, t: number) {
  const m = P.media[v.media || ''], lt = t - v.start, w = Math.max(1, kv(v, 'w', lt)), h = Math.max(1, kv(v, 'h', lt)), q = cropPlace(v.p.fit || 'cover', w, h, m?.w || w, m?.h || h, cropRect(v.p), lookAt(v, lt));
  return { x: q.x - w / 2, y: q.y - h / 2, w: q.w, h: q.h };
}
/** a estabilização move a imagem dentro do quadro: as caixas do Vision são do arquivo, e a tela mostra o quadro já corrigido */
const fixOf = (P: Project, v: Clip, t: number): { F: Fix; ar: number } | null => { const m = P.media[v.media || ''], F = stabAt(m, v, v.p.freeze ? Math.max(0, +v.p.freezeT || 0) : srcAt(v, t - v.start)); return F && { F, ar: stabRatio(m, v) } };
/** clipe espelhado (flipX, flipY): o arquivo e a tela têm os lados trocados. A conta é a mesma na ida e na volta */
const flipped = (v: Clip, b: Box): Box => v.p.flipX || v.p.flipY ? { ...b, x: v.p.flipX ? 1 - b.x : b.x, y: v.p.flipY ? 1 - b.y : b.y } : b;
const seen = (P: Project, v: Clip, b: Box, t: number): Box => flipped(v, fixed(P, v, b, t));
const fixed = (P: Project, v: Clip, b: Box, t: number): Box => { const q = fixOf(P, v, t); if (!q) return b; const [x, y] = stabPoint(q.F, q.ar, b.x, b.y), k = Math.hypot(q.F[0], q.F[1]); return { x, y, w: b.w * k, h: b.h * k } };
const inFile = (P: Project, v: Clip, b: Box, t: number): Box => { b = flipped(v, b); const q = fixOf(P, v, t); if (!q) return b; const [x, y] = unstabPoint(q.F, q.ar, b.x, b.y), k = Math.hypot(q.F[0], q.F[1]); return { x, y, w: b.w / k, h: b.h / k } };
const size = (c: Clip, t: number) => ({ w: Math.max(1, kv(c, 'w', t - c.start)), h: Math.max(1, kv(c, 'h', t - c.start)) });

/** o vídeo que a máscara de c acompanha no instante t: ele mesmo, ou o de cima entre os que estão embaixo dele, de preferência sob a máscara */
export function under(P: Project, c: Clip, t: number): Clip | null {
  if (c.type === 'video') return c;
  const [cx, cy] = maskCenter(P, c, t), L = P.clips.filter(v => v.type === 'video' && v.track < c.track && t >= v.start - 1e-6 && t < v.start + v.dur - 1e-6 && !trackMeta(P, v).off).sort((a, b) => b.track - a.track);
  return L.find(v => { const [x, y] = inv(placeOf(P, v, t), cx, cy), s = size(v, t); return Math.abs(x) <= s.w / 2 && Math.abs(y) <= s.h / 2 }) || L[0] || null;
}
/** centro da máscara na tela (o do clipe, sem máscara) */
function maskCenter(P: Project, c: Clip, t: number): [number, number] {
  const o = placeOf(P, c, t), s = size(c, t), lt = t - c.start, x = c.p.mask ? kv(c, 'mX', lt) / 100 * s.w : 0, y = c.p.mask ? kv(c, 'mY', lt) / 100 * s.h : 0, a = o.rot * Math.PI / 180;
  return [o.x + o.scale * (x * Math.cos(a) - y * Math.sin(a)), o.y + o.scale * (x * Math.sin(a) + y * Math.cos(a))];
}
/** 3D no clipe ou nos pais: a conta plana não serve */
export function tilted(P: Project, c: Clip) { let k: Clip | undefined = c, n = 0; while (k && n++ < 64) { if (uses3D(k)) return true; k = byId(P, k.parent) } return false }

/** leva uma caixa do arquivo para o espaço do clipe c (pixels, a partir do centro dele) */
export function toClip(P: Project, v: Clip, c: Clip, b: Box, t: number): Box {
  b = seen(P, v, b, t);
  const m = media(P, v, t), x = m.x + b.x * m.w, y = m.y + b.y * m.h; if (v === c) return { x, y, w: b.w * m.w, h: b.h * m.h };
  const o = placeOf(P, v, t), d = placeOf(P, c, t), a = o.rot * Math.PI / 180, [X, Y] = inv(d, o.x + o.scale * (x * Math.cos(a) - y * Math.sin(a)), o.y + o.scale * (x * Math.sin(a) + y * Math.cos(a))), s = Math.abs(o.scale / (d.scale || 1e-3));
  return { x: X, y: Y, w: b.w * m.w * s, h: b.h * m.h * s };
}
/** máscara de c que cobre uma caixa da tela (centro e tamanho, em pixels do projeto) no instante t */
export function boxOn(P: Project, c: Clip, b: { x: number; y: number; width: number; height: number }, t: number) {
  const o = placeOf(P, c, t), s = size(c, t), [x, y] = inv(o, b.x, b.y), k = Math.abs(o.scale) || 1e-3;
  return { mX: r3(x / s.w * 100), mY: r3(y / s.h * 100), mW: r3(b.width / k / s.w * 100), mH: r3(b.height / k / s.h * 100), mRot: r3(-o.rot) };
}
/** a máscara de c, como caixa reta no arquivo de v */
export function maskBoxIn(P: Project, v: Clip, c: Clip, t: number): Box {
  const lt = t - c.start, s = size(c, t), m = media(P, v, t), o = placeOf(P, v, t), d = placeOf(P, c, t), [x, y] = v === c ? [kv(c, 'mX', lt) / 100 * s.w, kv(c, 'mY', lt) / 100 * s.h] : inv(o, ...maskCenter(P, c, t));
  const k = v === c ? 1 : Math.abs(d.scale / (o.scale || 1e-3)), a = (kv(c, 'mRot', lt) + (v === c ? 0 : d.rot - o.rot)) * Math.PI / 180, C = Math.abs(Math.cos(a)), S = Math.abs(Math.sin(a)), w = kv(c, 'mW', lt) / 100 * s.w * k, h = kv(c, 'mH', lt) / 100 * s.h * k;
  return inFile(P, v, { x: (x - m.x) / m.w, y: (y - m.y) / m.h, w: (w * C + h * S) / m.w, h: (w * S + h * C) / m.h }, t);
}

/** segue um rosto só: começa em `at`, no mais perto de `want` (ou no maior), e vai para os dois lados, sempre para o rosto que combina com o anterior.
 *  Num corte seco nada combina: se por 3 quadros há um rosto só, ele passa a ser o seguido, desde o primeiro desses quadros */
export function follow(F: Box[][], at: number, want: { x: number; y: number } | null): Path {
  const out: Path = F.map(() => null); let s = -1; for (let d = 0; d < F.length && s < 0; d++) for (const i of [at + d, at - d]) if (F[i]?.length) { s = i; break }
  if (s < 0) return out;
  const far = (b: Box, p: { x: number; y: number }) => Math.hypot((b.x - p.x) / b.w, (b.y - p.y) / b.h);
  const b0 = [...F[s]].sort((a, b) => want ? far(a, want) - far(b, want) : b.w * b.h - a.w * a.h)[0]; out[s] = b0;
  for (const step of [1, -1]) {
    let was = b0, gap = 0, solo: number[] = [];
    for (let i = s + step; i >= 0 && i < F.length; i += step) {
      const q = F[i].filter(b => b.w / was.w < 1.8 && was.w / b.w < 1.8).map(b => ({ b, d: far(was, b) })).sort((a, b) => a.d - b.d)[0];
      if (q && q.d < .6 + Math.min(1.4, gap * .1)) { was = out[i] = q.b; gap = 0; solo = []; continue }
      gap++; if (F[i].length === 1) solo.push(i); else solo = [];
      if (solo.length === 3) { for (const k of solo) out[k] = F[k][0]; was = F[i][0]; gap = 0; solo = [] }
    }
  }
  return out;
}
/** completa os buracos em linha reta, segura as pontas e tira a tremida da detecção, sem misturar os dois lados de um corte. null: não há nenhuma caixa */
export function steady(L: Path, soft = 1.5): Box[] | null {
  const ix = L.flatMap((b, i) => b ? [i] : []); if (!ix.length) return null; const K = ['x', 'y', 'w', 'h'] as const; let j = 0;
  const full = L.map((b, i): Box => { if (b) return b; while (j + 1 < ix.length && ix[j + 1] < i) j++; const a = ix[j], z = ix[j + 1]; if (i < a) return L[a]!; if (z === undefined) return L[a]!; const u = (i - a) / (z - a), p = L[a]!, q = L[z]!; return Object.fromEntries(K.map(k => [k, p[k] + (q[k] - p[k]) * u])) as any });
  const jump = (p: Box, q: Box) => Math.abs(p.x - q.x) > .35 * Math.max(p.w, q.w) || Math.abs(p.y - q.y) > .35 * Math.max(p.h, q.h) || Math.max(p.w / q.w, q.w / p.w) > 1.3;
  const lo: number[] = [], hi: number[] = []; full.forEach((b, i) => { lo[i] = i && !jump(full[i - 1], b) ? lo[i - 1] : i }); for (let i = full.length - 1; i >= 0; i--) hi[i] = i + 1 < full.length && lo[i + 1] === lo[i] ? hi[i + 1] : i;
  const blur = (k: typeof K[number], s: number) => { const r = Math.ceil(s * 3); return full.map((_, i) => { let v = 0, n = 0; const m = Math.min(r, i - lo[i], hi[i] - i); for (let d = -m; d <= m; d++) { const g = Math.exp(-d * d / 2 / s / s); v += full[i + d][k] * g; n += g } return v / n }) }; // a janela encolhe nas pontas, sempre simétrica: o movimento não atrasa
  const x = blur('x', soft), y = blur('y', soft), w = blur('w', soft * 3), h = blur('h', soft * 3); return full.map((_, i) => ({ x: x[i], y: y[i], w: w[i], h: h[i] }));
}

/** o quadro de partida traz a caixa desenhada à mão, que nunca bate com a do rastreador e daria um tranco. Fica no lugar dela o que os quadros vizinhos dizem */
export function unseed(L: Path, i: number): Path {
  const K = ['x', 'y', 'w', 'h'] as const, a = L[i - 1], z = L[i + 1], a2 = L[i - 2], z2 = L[i + 2], mix = (p: Box, q: Box, u: number) => Object.fromEntries(K.map(k => [k, p[k] + (q[k] - p[k]) * u])) as unknown as Box;
  const b = a && z ? mix(a, z, .5) : z && z2 ? mix(z, z2, -1) : a && a2 ? mix(a, a2, -1) : null; return b && L[i] ? L.map((q, j) => j === i ? b : q) : L;
}

/** tira os pontos que a reta entre os vizinhos já explica, com erro de no máximo tol */
export function thin(L: { t: number; v: number }[], tol: number): { t: number; v: number }[] {
  if (L.length < 3) return L.length === 2 && Math.abs(L[0].v - L[1].v) <= tol ? [L[0]] : L; const keep = new Set([0, L.length - 1]), todo: [number, number][] = [[0, L.length - 1]];
  while (todo.length) { const [a, b] = todo.pop()!; let m = -1, d = tol; for (let i = a + 1; i < b; i++) { const e = Math.abs(L[i].v - (L[a].v + (L[b].v - L[a].v) * (L[i].t - L[a].t) / (L[b].t - L[a].t))); if (e > d) { d = e; m = i } } if (m > 0) { keep.add(m); todo.push([a, m], [m, b]) } }
  const o = L.filter((_, i) => keep.has(i)); return o.length === 2 && Math.abs(o[0].v - o[1].v) <= tol ? [o[0]] : o;
}

export interface Plan { /** folga do rosto: 1 = a caixa do Vision, da sobrancelha ao queixo */ pad: number; /** o tamanho da máscara também acompanha */ resize: boolean; mode: 'face' | 'object';
  /** objeto: de onde o rastreamento partiu */ from?: From }
/** a caixa seguida e a máscara em relação a ela (distância do centro e tamanho, em partes da caixa): guarda a folga que a pessoa deixou */
export interface From { box: Box; ox: number; oy: number; kw: number; kh: number }
/** ponto de partida no modo objeto: a parte da máscara de c que está dentro do quadro. null: a máscara está fora dele */
export function startAt(P: Project, v: Clip, c: Clip, t: number): From | null {
  const m = maskBoxIn(P, v, c, t), x0 = Math.max(0, m.x - m.w / 2), y0 = Math.max(0, m.y - m.h / 2), x1 = Math.min(1, m.x + m.w / 2), y1 = Math.min(1, m.y + m.h / 2); if (x1 - x0 < .01 || y1 - y0 < .01) return null;
  const box = { x: (x0 + x1) / 2, y: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0 }, g = toClip(P, v, c, box, t), s = size(c, t), q = (k: string) => kv(c, k, t - c.start) / 100;
  return { box, ox: (q('mX') * s.w - g.x) / g.w, oy: (q('mY') * s.h - g.y) / g.h, kw: q('mW') * s.w / g.w, kh: q('mH') * s.h / g.h };
}
/** o trecho em que os dois clipes aparecem juntos */
export const shared = (v: Clip, c: Clip): [number, number] => [Math.max(v.start, c.start), Math.min(v.start + v.dur, c.start + c.dur)];
/** keyframes de mX, mY, mW e mH para o trecho rastreado. Os que já existiam fora dele ficam */
export function keysFor(P: Project, v: Clip, c: Clip, S: { fps: number; i0: number; boxes: Box[] }, o: Plan): Record<string, Key[]> {
  const [a, b] = shared(v, c), f0 = Math.ceil(a * P.fps - 1e-4), f1 = Math.ceil(b * P.fps - 1e-4), raw: Record<string, { t: number; v: number }[]> = { mX: [], mY: [], mW: [], mH: [] };
  let mid = 0; { const A = S.boxes.map(q => q.w * q.h).sort((x, y) => x - y); mid = A[A.length >> 1] || 1 }
  for (let f = f0; f < f1; f++) {
    const t = f / P.fps, i = Math.floor(srcAt(v, t - v.start) * S.fps + 1e-4) - S.i0; if (i < 0 || i >= S.boxes.length) continue;
    const q = S.boxes[i], s = size(c, t); let B: Box;
    if (o.mode === 'face') { const k = o.resize ? 1 : Math.sqrt(mid / (q.w * q.h)), g = toClip(P, v, c, { ...q, y: q.y - q.h * .14 }, t); B = { x: g.x, y: g.y, w: g.w * k * o.pad, h: g.h * k * o.pad * 1.2 } } // a caixa vai da sobrancelha ao queixo: sobe e cresce para caber a cabeça
    else { const z = o.from!, k = o.resize ? Math.sqrt(q.w * q.h / (z.box.w * z.box.h)) : 1, g = toClip(P, v, c, { x: q.x, y: q.y, w: z.box.w * k, h: z.box.h * k }, t); B = { x: g.x + z.ox * g.w, y: g.y + z.oy * g.h, w: g.w * z.kw, h: g.h * z.kh } } // largura e altura mudam juntas: a forma não deforma
    const t0 = +Math.max(0, t - c.start).toFixed(6);
    raw.mX.push({ t: t0, v: B.x / s.w * 100 }); raw.mY.push({ t: t0, v: B.y / s.h * 100 }); raw.mW.push({ t: t0, v: B.w / s.w * 100 }); raw.mH.push({ t: t0, v: B.h / s.h * 100 });
  }
  const out: Record<string, Key[]> = {}; if (!raw.mX.length) return out;
  const t0 = raw.mX[0].t, t1 = raw.mX[raw.mX.length - 1].t, s = size(c, a), px = Math.max(P.W, P.H) / 1920;
  for (const k of TRACKED) {
    const pos = k === 'mX' || k === 'mY', L = thin(raw[k], px * (pos ? 1 : 2) / (k === 'mX' || k === 'mW' ? s.w : s.h) * 100), keep = (c.kf[k] || []).filter(q => q.t < t0 - 1e-4 || q.t > t1 + 1e-4);
    out[k] = [...keep.filter(q => q.t < t0), ...L.map(q => ({ t: q.t, v: r3(clamp(q.v, pos ? -500 : 1, pos ? 500 : 1000)), e: 'linear' })), ...keep.filter(q => q.t > t1)];
  }
  return out;
}

// ---------- um clipe que acompanha o que se move em outro ----------
/** caixa do arquivo de v na tela: centro e lado médio, em pixels do projeto */
function onScreen(P: Project, v: Clip, b: Box, t: number) {
  b = seen(P, v, b, t);
  const m = media(P, v, t), o = placeOf(P, v, t), a = o.rot * Math.PI / 180, x = m.x + b.x * m.w, y = m.y + b.y * m.h;
  return { x: o.x + o.scale * (x * Math.cos(a) - y * Math.sin(a)), y: o.y + o.scale * (x * Math.sin(a) + y * Math.cos(a)), s: Math.sqrt(Math.max(1e-6, b.w * m.w * b.h * m.h)) * Math.abs(o.scale) };
}
/** caixa da tela (centro e tamanho, em pixels do projeto) como caixa do arquivo de v, só a parte de dentro do quadro. null: ficou fora */
export function screenBox(P: Project, v: Clip, b: { x: number; y: number; width: number; height: number }, t: number): Box | null {
  const m = media(P, v, t), o = placeOf(P, v, t), [x, y] = inv(o, b.x, b.y), k = Math.abs(o.scale) || 1e-3, { x: cx, y: cy, w, h } = inFile(P, v, { x: (x - m.x) / m.w, y: (y - m.y) / m.h, w: b.width / k / m.w, h: b.height / k / m.h }, t);
  const x0 = Math.max(0, cx - w / 2), y0 = Math.max(0, cy - h / 2), x1 = Math.min(1, cx + w / 2), y1 = Math.min(1, cy + h / 2); return x1 - x0 < .01 || y1 - y0 < .01 ? null : { x: (x0 + x1) / 2, y: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0 };
}
/** ponto dentro do clipe (pixels, a partir do centro dele) como ponto do arquivo (0 a 1), e de volta, com recorte e estabilização */
export function clipToFile(P: Project, v: Clip, x: number, y: number, t: number): [number, number] { const m = media(P, v, t), q = inFile(P, v, { x: (x - m.x) / m.w, y: (y - m.y) / m.h, w: 0, h: 0 }, t); return [q.x, q.y] }
export function fileToClip(P: Project, v: Clip, x: number, y: number, t: number): [number, number] { const m = media(P, v, t), q = seen(P, v, { x, y, w: 0, h: 0 }, t); return [m.x + q.x * m.w, m.y + q.y * m.h] }
/** o centro de c como ponto do arquivo de v */
export function spotIn(P: Project, v: Clip, c: Clip, t: number): { x: number; y: number } { const m = media(P, v, t), o = placeOf(P, c, t), [x, y] = inv(placeOf(P, v, t), o.x, o.y), q = inFile(P, v, { x: (x - m.x) / m.w, y: (y - m.y) / m.h, w: 0, h: 0 }, t); return { x: q.x, y: q.y } }
/**
 * Keyframes de x e y (e de scale, com `resize`) para c acompanhar o que foi seguido em v. A distância entre os dois é a do instante `at`:
 * o clipe não pula, e com `resize` a distância cresce junto com o tamanho. Os keyframes fora do trecho seguido ficam
 */
export function followKeys(P: Project, v: Clip, c: Clip, S: { fps: number; i0: number; boxes: Box[] }, o: { at: number; resize: boolean }): Record<string, Key[]> {
  const [a, b] = shared(v, c), f0 = Math.ceil(a * P.fps - 1e-4), f1 = Math.ceil(b * P.fps - 1e-4), idx = (t: number) => Math.floor(srcAt(v, t - v.start) * S.fps + 1e-4) - S.i0, out: Record<string, Key[]> = {};
  if (!S.boxes.length || !(b > a)) return out;
  const par = byId(P, c.parent), up = (t: number): Xf | null => par ? placeOf(P, par, t) : null, c0 = placeOf(P, c, o.at), b0 = onScreen(P, v, S.boxes[clamp(idx(o.at), 0, S.boxes.length - 1)], o.at);
  const raw: Record<string, { t: number; v: number }[]> = { x: [], y: [], ...(o.resize ? { scale: [] } : {}) };
  for (let f = f0; f < f1; f++) {
    const t = f / P.fps, i = idx(t); if (i < 0 || i >= S.boxes.length) continue;
    const q = onScreen(P, v, S.boxes[i], t), k = o.resize ? q.s / b0.s : 1, U = up(t), [x, y] = inv(U, q.x + (c0.x - b0.x) * k, q.y + (c0.y - b0.y) * k), t0 = +Math.max(0, t - c.start).toFixed(6);
    raw.x.push({ t: t0, v: x }); raw.y.push({ t: t0, v: y }); if (o.resize) raw.scale.push({ t: t0, v: c0.scale * k / (U?.scale || 1) });
  }
  if (!raw.x.length) return out;
  const t0 = raw.x[0].t, t1 = raw.x[raw.x.length - 1].t, px = Math.max(P.W, P.H) / 1920;
  for (const k of Object.keys(raw)) {
    const keep = (c.kf[k] || []).filter(q => q.t < t0 - 1e-4 || q.t > t1 + 1e-4), L = thin(raw[k], k === 'scale' ? .004 : px * .75);
    out[k] = [...keep.filter(q => q.t < t0), ...L.map(q => ({ t: q.t, v: k === 'scale' ? +q.v.toFixed(4) : r3(q.v), e: 'linear' })), ...keep.filter(q => q.t > t1)];
  }
  return out;
}
