// Motion blur e máscaras. As duas coisas dependem do valor exato das animações em instantes que não são
// o da tela, então cada clipe ganha uma "pose" (anim.ts): os mesmos movimentos em números, em qualquer
// instante. O motor desenha as duas depois das animações, e tudo sai igual na prévia e na exportação.
import { fillBack } from './textbg';
import { Clip, Project, Hom, byId, homAp, homMul, topOf, MASKK, liveSpan, transHold, transAt, heldT, stepped } from './model';
import { clipShake, hasShakeBlur, shakeBlurAt, sweepShake } from './count';
import { pathD } from './path';
import type { Entry } from './engine';

export const FXCHAIN = 'blur(calc(var(--blur)*1px)) brightness(var(--bri)) brightness(var(--flk,1)) contrast(var(--con)) saturate(var(--sat)) hue-rotate(calc(var(--hue)*1deg)) grayscale(var(--gry)) sepia(var(--sep,0)) invert(var(--inv,0)) var(--shadow,)';
export const POSE = new Set(['x', 'y', 'rotation', 'scale', 'z', 'rotationX', 'rotationY', 'width', 'height', 'fontSize', '--pp', ...MASKK]);
const able = (c: Clip) => c.type !== 'null' && c.type !== 'fx' && c.type !== 'audio';
export const usesMask = (c: Clip) => !!c.p.mask && (able(c) || c.type === 'fx');
export const usesBlur = (c: Clip) => !!c.p.mb && able(c);
export const hasTrans = (P: Project, c: Clip) => { if (!able(c)) return false; const h = transHold(P, c); return h.pre > 1e-4 || h.post > 1e-4 };
export const needsPose = (P: Project) => P.clips.some(c => usesMask(c) || usesBlur(c) || hasTrans(P, c) || hasShakeBlur(P, c));

type Get = (id: string) => Entry | undefined;
type Pose = Record<string, number>;
/** pose no instante amostrado (`sk`: quantos quadros o tremor anda por segundo de obturador), com o tremor e a transição daquele instante (não os do quadro atual). O que anima em menos quadros fica na pose da tela, `now` */
const at = (P: Project, e: Entry, u: number, now: number, sk = 0): Pose => {
  const t = stepped(e.c) ? heldT(e.c, now) : u, o = e.pt!.at(t), s = sk ? sweepShake(P, e.c, now, (u - now) * sk) : clipShake(P, e.c, now), tr = transAt(P, e.c, t);
  if (s) { o.x += s.x; o.y += s.y; o.rotation += s.r }
  if (tr.on) { o.x += tr.dx; o.y += tr.dy; o.rotation += tr.rot; o.scale *= tr.s }
  return o;
};

/** plano do clipe -> tela no instante t (a mesma conta do engine.hom, mas a partir das poses) */
function hom(P: Project, get: Get, d3: Set<string>, c: Clip, t: number, now: number, sk = 0): { H: Hom; p: Pose } | null {
  const chain: [Entry, Pose][] = []; let k: Clip | undefined = c, n = 0;
  while (k && n++ < 64) { const q = get(k.id); if (!q?.pt) return null; chain.unshift([q, at(P, q, t, now, sk)]); k = byId(P, k.parent) }
  const p = chain[chain.length - 1][1];
  if (!d3.has(c.id)) {
    let H: Hom = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    for (const [, o] of chain) { const a = o.rotation * Math.PI / 180, C = Math.cos(a) * o.scale, S = Math.sin(a) * o.scale; H = homMul(H, [C, -S, o.x, S, C, o.y, 0, 0, 1]) }
    return { H, p };
  }
  let M = new DOMMatrix();
  for (const [q, o] of chain) { const s = o.scale || 1e-4; M = M.translate(o.x, o.y, o.z).rotateAxisAngle(0, 0, 1, o.rotation).rotateAxisAngle(0, 1, 0, o.rotationY).rotateAxisAngle(1, 0, 0, o.rotationX).scale(s, s, s).translate(0, 0, q.x3d ? +q.c.p.th / 2 : 0) }
  const top = topOf(P, c), o = chain[0][1], own = top.p.pvo !== 'comp', ox = own ? o.x : P.W / 2, oy = own ? o.y : P.H / 2, q = Math.max(60, o['--pp']);
  const V = new DOMMatrix().translate(ox, oy).multiply(new DOMMatrix([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, -1 / q, 0, 0, 0, 1])).translate(-ox, -oy).multiply(M);
  return { H: [V.m11, V.m21, V.m41, V.m12, V.m22, V.m42, V.m14, V.m24, V.m44], p };
}
function invH([a, b, c, d, e, f, g, h, i]: Hom): Hom | null {
  const D = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g); if (Math.abs(D) < 1e-9) return null;
  return [e * i - f * h, c * h - b * i, b * f - c * e, f * g - d * i, a * i - c * g, c * d - a * f, d * h - e * g, b * g - a * h, a * e - b * d].map(v => v / D);
}

/** instantes em que o clipe (ou um pai) salta de propósito: o borrão não atravessa esses cortes */
function cuts(P: Project, c: Clip) {
  const L: number[] = []; let k: Clip | undefined = c, n = 0;
  while (k && n++ < 64) { for (const a of Object.values(k.kf)) for (let i = 0; i < a.length - 1; i++) if (a[i].e === 'hold' || a[i + 1].t - a[i].t < 2e-3) L.push(k.start + a[i + 1].t); k = byId(P, k.parent) }
  return L;
}

const clean = (n: Element) => { for (const q of [n, ...n.querySelectorAll('*')]) { q.removeAttribute('id'); if (q instanceof HTMLImageElement) q.decoding = 'sync' } for (const q of n.querySelectorAll('defs')) q.remove() };
const own = (V: HTMLElement) => [...V.children].filter(q => !q.classList.contains('mbg') && !q.classList.contains('aux')) as HTMLElement[];

/** copia o quadro atual do vídeo para as amostras */
export function copyGhosts(e: Entry) {
  if (!e.gh || !e.cv || !e.V.classList.contains('mbon') || !e.cv.width) return;
  for (const g of e.gh.L) {
    const v = g.style.display === 'none' ? null : g.querySelector('canvas'); if (!v) continue;
    if (v.width !== e.cv.width || v.height !== e.cv.height) { v.width = e.cv.width; v.height = e.cv.height }
    const x = v.getContext('2d')!; x.globalCompositeOperation = 'copy'; x.drawImage(e.cv, 0, 0);
  }
}
/** volta a mostrar o conteúdo normal */
export function stopBlur(e: Entry) { if (e.V.classList.contains('mbon')) e.V.classList.remove('mbon'); if (e.gh) e.gh.g.style.display = 'none'; if (e.bf) { e.bf.el.style.filter = e.bf.was; e.bf = undefined } }
/** apaga as peças criadas aqui (o conteúdo do clipe vai ser refeito) */
export function resetMotion(e: Entry) { stopBlur(e); for (const q of [...e.V.children]) if (q.classList.contains('mbg') || q.classList.contains('aux')) q.remove(); e.gh = undefined; e.mk = undefined }

/** filtro de desfoque direcional do clipe */
function dirBlur(e: Entry, x: number, y: number) {
  const id = 'mbf_' + e.c.id; let f = e.V.querySelector(':scope>.mbs feGaussianBlur');
  if (!f) { e.V.insertAdjacentHTML('beforeend', `<svg class="aux mbs" width="0" height="0"><filter id="${id}" x="-50%" y="-50%" width="200%" height="200%" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="0"/></filter></svg>`); f = e.V.querySelector(':scope>.mbs feGaussianBlur')! }
  f.setAttribute('stdDeviation', `${x.toFixed(2)} ${y.toFixed(2)}`); return `url(#${id})`;
}
const TT = [0, .25, .5, .75, 1], GRID = [-.5, -.25, 0, .25, .5], THIRD = [0, .5, 1];
/** pontos do clipe (no plano dele) que caem dentro do quadro: só o que aparece conta como movimento */
function seen(FW: number, FH: number, H: Hom, I: Hom, w: number, h: number) {
  const L: [number, number][] = [], m = 40;
  for (const u of GRID) for (const v of GRID) { const q = homAp(H, u * w, v * h); if (q[0] > -m && q[0] < FW + m && q[1] > -m && q[1] < FH + m) L.push([u * w, v * h]) }
  for (const u of THIRD) for (const v of THIRD) { const q = homAp(I, u * FW, v * FH); if (Math.abs(q[0]) < w / 2 && Math.abs(q[1]) < h / 2) L.push(q) } // clipe maior que o quadro
  return L;
}
/** transformação plana mais próxima da perspectiva nesses pontos */
function affine(H: Hom, pts: [number, number][]): number[] {
  let s1 = 0, sx = 0, sy = 0, xx = 0, xy = 0, yy = 0; const r = [0, 0, 0, 0, 0, 0], T = pts.map(([x, y]) => homAp(H, x, y));
  pts.forEach(([x, y], i) => { s1++; sx += x; sy += y; xx += x * x; xy += x * y; yy += y * y; for (const j of [0, 1]) { r[j * 3] += T[i][j] * x; r[j * 3 + 1] += T[i][j] * y; r[j * 3 + 2] += T[i][j] } });
  const A = invH([xx, xy, sx, xy, yy, sy, sx, sy, s1]); if (!A) { const q = homAp(H, 0, 0); return [1, 0, 0, 1, q[0], q[1]] } // fino demais: só desloca
  const sol = (j: number) => [0, 1, 2].map(i => A[i * 3] * r[j * 3] + A[i * 3 + 1] * r[j * 3 + 1] + A[i * 3 + 2] * r[j * 3 + 2]), X = sol(0), Y = sol(1);
  return [X[0], Y[0], X[1], Y[1], X[2], Y[2]];
}

/**
 * Cópias somadas aos pares, em árvore: metade de cada uma, depois metade de cada par, até `MAXN`. Numa soma direta, cada
 * cópia entraria com 1/N e seria arredondada em 8 bits, e um degradê (parede, céu) viraria faixas de N níveis; em pares, o erro é de 1.
 */
const MAXN = 16;
function slot(e: Entry, i: number): HTMLElement {
  const G = e.gh!; if (G.S[i]) return G.S[i];
  let p = G.g; for (let z = MAXN / 2; z > 1; z /= 2) { const k = `${z}_${Math.floor(i / z)}`; let d = G.N.get(k); if (!d) { d = document.createElement('div'); d.className = 'gh gp'; p.append(d); G.N.set(k, d) } p = d }
  const d = document.createElement('div'); d.className = 'gh'; for (const q of own(e.V)) { const n = q.cloneNode(true) as Element; clean(n); d.append(n) } p.append(d); G.L.push(d); return G.S[i] = d;
}

/** motion blur: várias cópias do conteúdo, cada uma na posição de um instante do obturador, somadas com peso igual */
export function blur(P: Project, get: Get, d3: Set<string>, e: Entry, t: number) {
  const { c, V } = e, [la, lb] = liveSpan(P, c), sa = shakeBlurAt(P, c, t), mine = usesBlur(c) ? (c.p.mbA ?? 1) : 1, amp = mine || (sa ? .02 : 0), sk = Math.max(sa, usesBlur(c) ? mine : 0) / (amp || 1) * P.fps; // o tremor tem a força dele
  const w2 = .25 * amp / P.fps; let a = Math.max(la, t - w2), b = Math.min(lb, t + w2);
  for (const q of cuts(P, c)) { if (q <= t + 1e-4) a = Math.max(a, q + 1e-4); else b = Math.min(b, q - 1e-4) }
  if (b - a < 1e-4) return stopBlur(e);
  const R = hom(P, get, d3, c, t, t), I = R && invH(R.H); if (!R || !I) return stopBlur(e);
  const tx = c.type === 'text', w = tx ? V.offsetWidth : R.p.width, h = tx ? V.offsetHeight : R.p.height;
  /** plano do clipe no instante u, já com o tamanho daquele instante */
  const plane = (u: number): Hom | null => { const q = hom(P, get, d3, c, u, t, sk); if (!q) return null; const sx = tx ? q.p.fontSize / R.p.fontSize : q.p.width / (w || 1), sy = tx ? sx : q.p.height / (h || 1); return homMul(q.H, [sx, 0, 0, 0, sy, 0, 0, 0, 1]) };
  // quanto os cantos andam durante o obturador, em pixels da composição
  const pts = seen(c.fr?.[0] || P.W, c.fr?.[1] || P.H, R.H, I, w, h), M = pts.length; if (!M) return stopBlur(e);
  const S = TT.map(k => { const H = plane(a + (b - a) * k)!; return pts.map(([x, y]) => homAp(H, x, y)) }), L = pts.map(() => 0); let dx = 0, dy = 0;
  for (let i = 1; i < TT.length; i++) for (let j = 0; j < M; j++) { const x = Math.abs(S[i][j][0] - S[i - 1][j][0]), y = Math.abs(S[i][j][1] - S[i - 1][j][1]); L[j] += Math.hypot(x, y); dx += x / M; dy += y / M }
  const D = Math.max(...L), k0 = Math.max(1e-3, Math.hypot(R.H[0], R.H[3]) / R.H[8]); if (!(D > 1.2)) return stopBlur(e); // menos que isso não se vê
  // volume 3D extrudado: borrão na direção do movimento
  if (e.x3d) {
    const el = e.pv && !e.kids ? e.pv : e.x3d;
    const u = dirBlur(e, dx * .29, dy * .29);
    if (!e.bf) { e.bf = { el, was: el.style.filter }; el.style.filter = `${el.classList.contains('fx') ? FXCHAIN + ' ' : ''}${u}` } return;
  }
  // o conteúdo de um aninhado se move por conta própria e uma cópia ficaria parada no tempo: o mesmo borrão direcional, no plano dele
  if (c.type === 'nest') {
    const a = Math.atan2(R.H[3], R.H[0]), C = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a)), u = dirBlur(e, (dx * C + dy * s) / k0 * .29, (dx * s + dy * C) / k0 * .29);
    if (!e.bf) { e.bf = { el: V, was: V.style.filter }; V.style.filter = `${V.classList.contains('fx') ? FXCHAIN + ' ' : ''}${u}` } return;
  }
  const N = Math.min(MAXN, 2 ** Math.ceil(Math.log2(Math.max(2, Math.ceil(D / 2) + 1)))), step = MAXN / N;
  if (!e.gh) { const g = document.createElement('div'); g.className = 'mbg'; V.append(g); e.gh = { g, L: [], S: [], N: new Map() } }
  const G = e.gh; G.g.style.display = '';
  for (let i = 0; i < N; i++) slot(e, i * step);
  for (const [k, d] of G.N) { const [z, j] = k.split('_').map(Number); d.style.display = z >= step || z * j % step === 0 ? '' : 'none'; d.style.opacity = z >= step ? '.5' : '1' }
  G.S.forEach((d, s) => {
    const i = s / step, q = Number.isInteger(i) ? plane(a + (b - a) * (i + .5) / N) : null, H = q && homMul(I, q); if (!H || Math.abs(H[8]) < 1e-6) { d.style.display = 'none'; return }
    d.style.display = ''; d.style.opacity = step === 1 ? '.5' : '1';
    // sempre a cópia plana mais próxima: em 3D, cada uma viraria uma camada enorme na placa de vídeo e, sem memória, a interface inteira falhava.
    // Nos pontos que aparecem no quadro, a perspectiva quase não muda durante o obturador.
    d.style.transform = `matrix(${affine(H, pts).map(v => v.toFixed(8)).join()})`;
  });
  // passos grandes entre as amostras: um desfoque mínimo tira o efeito de degraus
  G.g.style.filter = D / N > 2.5 ? dirBlur(e, dx / N / k0 * .5, dy / N / k0 * .5) : '';
  if (tx) { const A = V.querySelector<HTMLElement>(':scope > .txt')?.querySelectorAll<HTMLElement>('.ch'); if (A?.length) for (const g of G.L) g.querySelectorAll<HTMLElement>('.ch').forEach((q, i) => { q.style.opacity = A[i].style.opacity }) } // texto digitado letra a letra
  if (tx && c.p.num) { const s = V.querySelector(':scope > .txt')?.textContent ?? ''; for (const g of G.L) { const sp = g.querySelector('.txt'); if (sp && sp.textContent !== s) sp.textContent = s; const b = g.querySelector('.tbg'); if (b) fillBack(b, c, s) } } // o contador muda; a cópia é reaproveitada
  if (tx) { const b = V.querySelector<HTMLElement>(':scope > .tbg > .tbo'); if (b) for (const g of G.L) { const q = g.querySelector<HTMLElement>('.tbo'); if (!q) continue; q.style.opacity = b.style.opacity; const d = b.querySelector('.tbs path')?.getAttribute('d'); if (d) q.querySelector('.tbs path')?.setAttribute('d', d) } }
  if (!V.classList.contains('mbon')) V.classList.add('mbon');
  copyGhosts(e);
}

/** cria a máscara do clipe e prende no conteúdo dele (não na moldura: a sombra acompanha o recorte).
 *  Na camada de efeito não há conteúdo: o efeito está no fundo da própria moldura, e é ela que leva a máscara */
export function makeMask(e: Entry) {
  const { c, V } = e, p = c.p, id = 'mk_' + c.id, tag = p.mask === 'ellipse' ? 'ellipse' : p.mask === 'path' ? 'path' : 'rect';
  for (const q of c.type === 'fx' ? [V] : own(V)) q.style.mask = `url(#${id})`;
  const d = tag === 'path' ? ` d="${pathD((p.mPath || []).map((s: any) => ({ ...s, c: true })))}" fill-rule="evenodd"` : '';
  V.insertAdjacentHTML('beforeend', `<svg class="aux mks" width="0" height="0"><defs><filter id="${id}f" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="0"/></filter><mask id="${id}" maskUnits="userSpaceOnUse" maskContentUnits="userSpaceOnUse"><rect class="bg" fill="${p.mInv ? '#fff' : '#000'}"/><g class="bl"><${tag} class="sh" fill="${p.mInv ? '#000' : '#fff'}"${d}/></g></mask></defs></svg>`);
  const q = (s: string) => V.querySelector(':scope>.mks ' + s)!; e.mk = { m: q('mask'), bg: q('.bg'), bl: q('.bl'), sh: q('.sh'), f: q('filter'), sig: '' };
}
/** caixa da máscara em pixels, relativa ao centro do clipe */
export const maskBox = (p: Record<string, any>, w: number, h: number) => ({ x: p.mX / 100 * w, y: p.mY / 100 * h, w: Math.max(.01, p.mW / 100 * w), h: Math.max(.01, p.mH / 100 * h) });
export function drawMask(P: Project, e: Entry, t: number) {
  const K = e.mk; if (!K) return; const o = at(P, e, t, t), tx = e.c.type === 'text', w = tx ? e.V.offsetWidth : o.width, h = tx ? e.V.offsetHeight : o.height, B = maskBox(o, w, h);
  const sig = [w, h, B.x, B.y, B.w, B.h, o.mRot, o.mRad, o.mFe].map(v => v.toFixed(3)).join(); if (sig === K.sig) return; K.sig = sig;
  const set = (el: Element, A: Record<string, any>) => { for (const k in A) el.setAttribute(k, String(A[k])) }, reg = { x: -w / 2, y: -h / 2, width: 2 * w, height: 2 * h };
  set(K.m, reg); set(K.bg, reg); set(K.f, reg); const T = `translate(${w / 2 + B.x} ${h / 2 + B.y}) rotate(${o.mRot})`, g = e.c.p.mask;
  if (g === 'ellipse') set(K.sh, { rx: B.w / 2, ry: B.h / 2, transform: T });
  else if (g === 'path') set(K.sh, { transform: `${T} translate(${-B.w / 2} ${-B.h / 2}) scale(${B.w} ${B.h})` });
  else set(K.sh, { x: -B.w / 2, y: -B.h / 2, width: B.w, height: B.h, rx: Math.max(0, Math.min(o.mRad, B.w / 2, B.h / 2)), transform: T });
  if (o.mFe > .05) { K.f.firstElementChild!.setAttribute('stdDeviation', String(o.mFe / 2)); K.bl.setAttribute('filter', `url(#mk_${e.c.id}f)`) } else K.bl.removeAttribute('filter');
}
