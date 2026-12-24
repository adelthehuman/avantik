// Contador numérico e tremor procedural. Puro: a prévia e a exportação chamam as mesmas funções.
// O valor depende só do instante, nunca de Math.random nem do caminho até o quadro.
import { Bez, Clip, Project, SHAPES, Xf, byId, clamp, compose, easeFn, heldT, inv, kv, liveSpan, marked, normBez, stepped, topOf } from './model';
import { bez, segs, Sub } from './path';
import { clockOf, isClock } from './clock';

const LIM = 1e12;
const BZ: Bez = [0.42, 0, 0.58, 1];

export const canShake = (type: string) => type === 'text' || type === 'image' || type === 'video' || type === 'fx' || SHAPES.has(type);

export interface CountFmt { dec: number; dot: string; thou: string; pre: string; suf: string; pad: number }

/** arredonda com toFixed e só então separa milhar e decimal. Não deixa "-0" nem lixo de ponto flutuante. */
export function formatCount(v: number, o: CountFmt): string {
  const dec = clamp(Math.round(isFinite(o.dec) ? o.dec : 0), 0, 6);
  const pad = clamp(Math.round(isFinite(o.pad) ? o.pad : 0), 0, 8);
  let pre = String(o.pre ?? '').slice(0, 32), suf = String(o.suf ?? '').slice(0, 32);
  const dot = o.dot === ',' ? ',' : '.';
  let thou = o.thou === ',' || o.thou === '.' || o.thou === ' ' ? o.thou : '';
  if (thou === dot) thou = '';
  let n = isFinite(v) ? v : 0;
  if (n > LIM) n = LIM; else if (n < -LIM) n = -LIM;
  let s = n.toFixed(dec);
  if (/^-0(?:\.0+)?$/.test(s)) s = s.slice(1);
  const neg = s[0] === '-';
  if (neg) s = s.slice(1);
  let [int, frac = ''] = s.split('.');
  if (pad > int.length) int = int.padStart(pad, '0');
  if (thou) { const parts: string[] = []; for (let i = int.length; i > 0; i -= 3) parts.unshift(int.slice(Math.max(0, i - 3), i)); int = parts.join(thou) }
  const body = dec > 0 ? int + dot + frac.padEnd(dec, '0') : int;
  if (pre === '+' && neg) pre = '';
  return pre + (neg ? '-' : '') + body + suf;
}

const local = (lt: number) => isFinite(lt) && lt > 0 ? lt : 0;

/** número no tempo local do clipe. Antes da janela fica no começo; depois, no fim. nDur 0 troca na hora. */
export function countValue(c: Clip, lt: number): number {
  const p = c.p, a = isFinite(+p.n0) ? +p.n0 : 0, b = isFinite(+p.n1) ? +p.n1 : 0;
  const at = Math.max(0, isFinite(+p.nAt) ? +p.nAt : 0), dur = Math.max(0, isFinite(+p.nDur) ? +p.nDur : 0), t = local(lt);
  if (!(dur > 0)) return t < at ? a : b;
  if (t <= at) return a;
  if (t >= at + dur) return b;
  const u = (t - at) / dur, ease = p.nEase === 'bezier' ? 'bezier' : (p.nEase || 'smooth');
  const f = easeFn({ t: 0, v: 0, e: ease, ...(ease === 'bezier' ? { bz: normBez(p.nBz) || BZ } : {}) });
  return a + (b - a) * f(u);
}

export function countText(c: Clip, lt: number): string {
  if (isClock(c)) return clockOf(c, lt);
  const p = c.p;
  return formatCount(countValue(c, lt), { dec: p.nDec, dot: p.nDot, thou: p.nThou, pre: p.nPre, suf: p.nSuf, pad: p.nPad });
}

/** se a direção pedida contradiz os números, troca as pontas. Iguais, a direção pedida fica. */
export function aimCounter(from: number, to: number, direction?: 'up' | 'down'): { from: number; to: number; direction: 'up' | 'down' } {
  let a = from, b = to;
  if (direction === 'down' && a < b) { const t = a; a = b; b = t }
  else if (direction === 'up' && a > b) { const t = a; a = b; b = t }
  const way: 'up' | 'down' = a === b ? (direction === 'down' ? 'down' : 'up') : b < a ? 'down' : 'up';
  return { from: a, to: b, direction: way };
}

/** nomes do MCP ("comma") ou o caractere já gravado */
export function thouMark(v: string): string {
  const m: Record<string, string> = { none: '', comma: ',', dot: '.', space: ' ', '': '', ',': ',', '.': '.', ' ': ' ' };
  return Object.hasOwn(m, v) ? m[v] : v;
}

export function counterProof(c: Clip): string {
  const at = Math.max(0, isFinite(+c.p.nAt) ? +c.p.nAt : 0), dur = Math.max(0, isFinite(+c.p.nDur) ? +c.p.nDur : 0);
  return [countText(c, at), countText(c, at + dur / 2), countText(c, dur > 0 ? at + dur : at)].join(' → ');
}

/* ---------- tremor ---------- */
export function hash32(n: number): number {
  let x = n | 0;
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  return (x ^ (x >>> 16)) >>> 0;
}
function noiseAt(i: number, salt: number): number {
  return hash32(Math.imul(i | 0, 0x9e3779b1) ^ salt) / 4294967295 * 2 - 1;
}
const saltOf = (seed: number, ch: number) => (Math.imul(seed | 0, 3) + ch) | 0;

/** integral de 0 a u da curva unitária. linear, smooth, in, out, hold e back têm fórmula; o resto, trapézio fixo. */
function easeArea(k: { e?: string; bz?: Bez }, u: number): number {
  if (!(u > 0)) return 0;
  const x = u >= 1 ? 1 : u, e = k.e || 'smooth';
  if (e === 'linear') return x * x / 2;
  if (e === 'smooth') return x <= .5 ? x ** 4 : (x - .5) + (1 - x) ** 4;
  if (e === 'in') return x ** 4 / 4;
  if (e === 'out') return x + (1 - x) ** 4 / 4 - .25;
  if (e === 'hold') return 0;
  if (e === 'back') { const F = (z: number) => z + .675 * (z - 1) ** 4 + (1.7 / 3) * (z - 1) ** 3; return F(x) - F(0) }
  const f = easeFn({ t: 0, v: 0, e: k.e, ...(k.bz ? { bz: k.bz } : {}) }), n = 12, h = x / n; let s = f(0) + f(x);
  for (let i = 1; i < n; i++) s += 2 * f(i * h);
  return s * h / 2;
}

/** integral da velocidade de uma propriedade (skS ou flkS) desde o início do clipe */
function speedPhase(c: Clip, prop: 'skS' | 'flkS', lt: number): number {
  const t = local(lt), raw = c.kf[prop];
  const keys = (raw || []).filter(k => isFinite(k.t) && isFinite(+k.v)).map(k => ({ t: k.t, v: Math.max(0, +k.v), e: k.e, bz: k.bz })).sort((a, b) => a.t - b.t);
  if (!keys.length) return t * Math.max(0, isFinite(+c.p[prop]) ? +c.p[prop] : 0);
  const v0 = keys[0].v;
  if (t <= keys[0].t) return t * v0;
  let acc = keys[0].t * v0;
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i], b = keys[i + 1], dur = b.t - a.t;
    if (!(dur > 1e-9)) continue;
    const end = Math.min(t, b.t), u = (end - a.t) / dur;
    acc += dur * (a.v * u + (b.v - a.v) * easeArea(a, u));
    if (t <= b.t + 1e-12) return acc;
  }
  const last = keys[keys.length - 1];
  if (t > last.t) acc += (t - last.t) * last.v;
  return acc;
}
/** fase = integral da velocidade desde o começo do clipe. Velocidade 0 não anda. Não usa o fps. */
export const shakePhase = (c: Clip, lt: number): number => speedPhase(c, 'skS', lt);
/** fase da cintilação de luminância, determinística e integrando keyframes de flkS */
export const flickerPhase = (c: Clip, lt: number): number => speedPhase(c, 'flkS', lt);
/** multiplicador de luminância da cintilação no instante local lt. 1 quando desligado (flk = 0). */
export function flickerBright(c: Clip, lt: number): number {
  const t = local(lt), amp = clamp(+kv(c, 'flk', t) || 0, 0, 1);
  if (!(amp > 1e-4)) return 1;
  const phase = flickerPhase(c, t);
  const wave = 0.5 + 0.5 * Math.sin(phase * 2 * Math.PI);
  const organic = 0.5 + 0.5 * sample(phase * 2, 0x517cc1b7, 0.35);
  const mix = 0.65 * wave + 0.35 * organic;
  return +((1 - 0.85 * amp) + 1.2 * amp * mix).toFixed(4);
}

export function sample(phase: number, salt: number, sm: number): number {
  if (!isFinite(phase) || phase < 0) phase = 0;
  const i = Math.floor(phase + 1e-4), f = Math.max(0, phase - i), a = noiseAt(i, salt); // a folga: num quadro que cai bem na troca, o arredondamento do tempo não escolhe o lado
  if (!(sm > 0) || f === 0) return a;
  const b = noiseAt(i + 1, salt), s = f * f * (3 - 2 * f), soft = a + (b - a) * s;
  return a + (soft - a) * sm;
}

/** deslocamento em pixels e graus, somado à posição e à rotação. Intensidade 0 zera x e y; a rotação é à parte. */
export function shakeOffset(c: Clip, lt: number): { x: number; y: number; r: number } | null {
  if (!c.p.skOn || !canShake(c.type)) return null;
  const t = local(lt), amp = Math.max(0, +kv(c, 'skI', t) || 0), ax = +kv(c, 'skX', t), ay = +kv(c, 'skY', t), ar = Math.max(0, +kv(c, 'skR', t) || 0);
  if (!(amp > 0) && !(ar > 0)) return { x: 0, y: 0, r: 0 };
  const phase = shakePhase(c, t), seed = Math.round(+c.p.skSeed) || 1, sm = clamp(isFinite(+c.p.skSm) ? +c.p.skSm : 0, 0, 1);
  const nx = amp > 0 ? sample(phase, saltOf(seed, 1), sm) : 0, ny = amp > 0 ? sample(phase, saltOf(seed, 2), sm) : 0, nr = ar > 0 ? sample(phase, saltOf(seed, 3), sm) : 0;
  return { x: nx * amp * (isFinite(ax) ? ax : 1), y: ny * amp * (isFinite(ay) ? ay : 1), r: nr * ar };
}

const numAt = (v: any, d: number) => { const n = +v; return isFinite(n) ? n : d };
/** centro do clipe no espaço da timeline dele, já com os pais. Sem DOM: a prévia e a exportação usam a mesma conta */
export function placeOf(P: Project, c: Clip, t: number): Xf {
  const chain: Clip[] = [];
  for (let k: Clip | undefined = c, n = 0; k && n++ < 64; k = byId(P, k.parent)) chain.push(k);
  let xf: Xf | null = null;
  for (const o of chain.reverse()) {
    const lt = heldT(o, t) - o.start;
    xf = compose(xf, { x: numAt(kv(o, 'x', lt), 0), y: numAt(kv(o, 'y', lt), 0), rot: numAt(kv(o, 'rot', lt), 0), scale: numAt(kv(o, 'scale', lt), 1) });
  }
  return xf || { x: 0, y: 0, rot: 0, scale: 1 };
}
/** o centro cai dentro da área da camada (retângulo ou elipse) e da máscara dela, já com o giro e a escala */
function underLayer(P: Project, fx: Clip, x: number, y: number, t: number): boolean {
  const lt = heldT(fx, t) - fx.start, w = Math.max(1, numAt(kv(fx, 'w', lt), 1)), h = Math.max(1, numAt(kv(fx, 'h', lt), 1));
  const [lx, ly] = inv(placeOf(P, fx, t), x, y), hx = w / 2, hy = h / 2;
  if (fx.p.area === 'ellipse' ? (lx / hx) ** 2 + (ly / hy) ** 2 > 1 + 1e-6 : Math.abs(lx) > hx + 1e-6 || Math.abs(ly) > hy + 1e-6) return false;
  return !fx.p.mask || inMask(fx, lx, ly, w, h, lt) !== !!fx.p.mInv;
}
/** o ponto, relativo ao centro da camada, cai dentro da forma da máscara. A borda suave não conta: vale a linha do desenho */
function inMask(c: Clip, x: number, y: number, w: number, h: number, lt: number): boolean {
  const v = (k: string) => numAt(kv(c, k, lt), 0), a = -v('mRot') * Math.PI / 180, C = Math.cos(a), S = Math.sin(a), dx = x - v('mX') / 100 * w, dy = y - v('mY') / 100 * h;
  const px = dx * C - dy * S, py = dx * S + dy * C, bw = Math.max(.01, v('mW') / 100 * w), bh = Math.max(.01, v('mH') / 100 * h);
  if (c.p.mask === 'ellipse') return (px / bw * 2) ** 2 + (py / bh * 2) ** 2 <= 1 + 1e-6;
  if (c.p.mask !== 'path') { const r = Math.max(0, Math.min(v('mRad'), bw / 2, bh / 2)), qx = Math.abs(px) - bw / 2 + r, qy = Math.abs(py) - bh / 2 + r; return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) <= r + 1e-6 }
  // desenho: conta quantas bordas há à direita do ponto (par ou ímpar, como o evenodd da máscara)
  const ux = px / bw + .5, uy = py / bh + .5; let on = false;
  for (const s0 of (c.p.mPath || []) as Sub[]) { const s = { ...s0, c: true }; for (const [i, j] of segs(s)) { let p = bez(s.p[i], s.p[j], 0); for (let k = 1; k <= 24; k++) { const q = bez(s.p[i], s.p[j], k / 24); if (p[1] > uy !== q[1] > uy && ux < p[0] + (uy - p[1]) / (q[1] - p[1]) * (q[0] - p[0])) on = !on; p = q } } }
  return on;
}
/**
 * Tremor das camadas de efeito acima deste clipe. A camada em si não se move: o deslocamento vai para os
 * elementos sem pai nas pistas de baixo, dentro da área, na mesma timeline. Um filho acompanha o pai.
 */
export function layerShake(P: Project, c: Clip, t: number): { x: number; y: number; r: number } | null {
  const L = shakers(P, c, t); if (!L.length) return null;
  let x = 0, y = 0, r = 0, any = false;
  for (const fx of L) { const s = shakeOffset(fx, heldT(fx, t) - fx.start); if (s) { x += s.x; y += s.y; r += s.r; any = true } }
  return any ? { x, y, r } : null;
}
/** camadas de tremor que alcançam este clipe no instante t */
function shakers(P: Project, c: Clip, t: number): Clip[] {
  if (c.parent || c.type === 'audio' || c.type === 'fx' || !isFinite(t)) return [];
  const scope = c.up?.id || '', here = placeOf(P, c, t), L: Clip[] = [];
  for (const fx of P.clips) {
    if (fx.type !== 'fx' || !fx.p.skOn || fx.track <= c.track || (fx.up?.id || '') !== scope || marked(P, fx, 'off')) continue;
    const [a, b] = liveSpan(P, fx);
    if (t < a - 1e-6 || t >= b) continue;
    if (underLayer(P, fx, here.x, here.y, t)) L.push(fx);
  }
  return L;
}
/** Tremor do próprio clipe mais o das camadas acima. A camada de efeito não entra no próprio deslocamento. */
export function clipShake(P: Project, c: Clip, t: number): { x: number; y: number; r: number } | null {
  let x = 0, y = 0, r = 0, any = false;
  const add = (s: { x: number; y: number; r: number } | null) => { if (!s) return; x += s.x; y += s.y; r += s.r; any = true };
  if (c.type !== 'fx' && c.p.skOn && canShake(c.type)) add(shakeOffset(c, heldT(c, t) - c.start));
  add(layerShake(P, c, t));
  return any ? { x, y, r } : null;
}
/**
 * Tremor dentro do obturador, para o motion blur. O tremor anda aos saltos quando a suavização não é total: amostrar o
 * valor de cada instante juntaria as cópias em dois lugares, e a imagem ficaria dupla. Aqui o caminho é contínuo, em
 * linha reta do quadro anterior a este e deste ao próximo. `f` é a distância do quadro `now`, em quadros: 0 é a posição dele.
 * Um tremor em menos quadros não anda enquanto a pose está parada, e nada atravessa o começo e o fim de cada tremor.
 */
export function sweepShake(P: Project, c: Clip, now: number, f: number): { x: number; y: number; r: number } | null {
  let x = 0, y = 0, r = 0, any = false; const d = 1 / P.fps, k = Math.abs(f);
  const add = (q: Clip) => {
    const o = shakeOffset(q, heldT(q, now) - q.start); if (!o) return; x += o.x; y += o.y; r += o.r; any = true;
    if (!k || stepped(q)) return;
    const [a, b] = liveSpan(P, q), u = now + (f < 0 ? -d : d); if (u < a - 1e-5 || u >= b - 1e-5) return;
    const n = shakeOffset(q, u - q.start); if (n) { x += (n.x - o.x) * k; y += (n.y - o.y) * k; r += (n.r - o.r) * k }
  };
  if (c.type !== 'fx' && c.p.skOn && canShake(c.type)) add(c);
  for (const fx of shakers(P, c, now)) add(fx);
  return any ? { x, y, r } : null;
}
/** há alguma camada ligada que pode atingir este clipe. O quadro decide se o centro está dentro da área */
export function hasLayerShake(P: Project, c: Clip): boolean {
  if (c.parent || c.type === 'audio' || c.type === 'fx') return false;
  const scope = c.up?.id || '';
  return P.clips.some(fx => fx.type === 'fx' && fx.p.skOn && fx.track > c.track && (fx.up?.id || '') === scope);
}
/** o clipe pode receber motion blur vindo do tremor (próprio ou de uma camada de efeito acima) */
export function hasShakeBlur(P: Project, c: Clip): boolean {
  if (c.type === 'audio' || c.type === 'fx' || c.type === 'null') return false;
  if (c.p.skOn && c.p.skMb && canShake(c.type)) return true;
  const top = topOf(P, c), scope = top.up?.id || '';
  return P.clips.some(fx => fx.type === 'fx' && fx.p.skOn && fx.p.skMb && fx.track > top.track && (fx.up?.id || '') === scope);
}
/** no instante t, a força do motion blur do tremor que age sobre este clipe (1 = obturador de 180°). 0 é sem borrão; com vários, vale o maior */
export function shakeBlurAt(P: Project, c: Clip, t: number): number {
  let amt = 0; const amtOf = (q: Clip) => { const n = +q.p.skMbA; return isFinite(n) ? n : 2 };
  if (c.type === 'audio' || c.type === 'fx' || c.type === 'null' || !isFinite(t)) return 0;
  if (c.p.skOn && c.p.skMb && canShake(c.type)) {
    const [a, b] = liveSpan(P, c);
    if (t >= a - 1e-5 && t < b - 1e-5) amt = amtOf(c);
  }
  const top = topOf(P, c);
  if (top.parent || top.type === 'audio' || top.type === 'fx') return amt;
  const scope = top.up?.id || '', here = placeOf(P, top, t);
  for (const fx of P.clips) {
    if (fx.type !== 'fx' || !fx.p.skOn || !fx.p.skMb || fx.track <= top.track || (fx.up?.id || '') !== scope || marked(P, fx, 'off')) continue;
    const [a, b] = liveSpan(P, fx);
    if (t < a - 1e-5 || t >= b - 1e-5) continue;
    if (underLayer(P, fx, here.x, here.y, t)) amt = Math.max(amt, amtOf(fx));
  }
  return amt;
}
