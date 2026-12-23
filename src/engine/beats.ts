// Batidas de uma música: ataques do som (fluxo espectral), andamento pela autocorrelação e a sequência de batidas por
// programação dinâmica (Ellis, 2007). Só contas, no próprio computador; quem chama traz o som mono em BEAT_RATE.
import type { Beats } from './model';

export const BEAT_RATE = 12000;
/** o que se analisa de um arquivo muito longo, em segundos */
export const BEAT_MAX = 1200;
const HOP = 120, N = 512, FPS = BEAT_RATE / HOP, BANDS = 24, LO = 60, HI = 200;

/** FFT real de N pontos: devolve a magnitude de 0 a N/2 */
const cosT = new Float64Array(N / 2), sinT = new Float64Array(N / 2), win = new Float64Array(N), rev = new Uint16Array(N);
for (let i = 0; i < N / 2; i++) { cosT[i] = Math.cos(2 * Math.PI * i / N); sinT[i] = Math.sin(2 * Math.PI * i / N) }
for (let i = 0; i < N; i++) { win[i] = .5 - .5 * Math.cos(2 * Math.PI * i / N); let r = 0; for (let b = 1, v = i; b < N; b <<= 1, v >>= 1) r = r << 1 | v & 1; rev[i] = r }
function spectrum(x: Float32Array, at: number, re: Float64Array, im: Float64Array) {
  for (let i = 0; i < N; i++) { const v = x[at + i]; re[rev[i]] = (v === v ? v : 0) * win[i]; im[i] = 0 }
  for (let s = 2; s <= N; s <<= 1) { const h = s >> 1, k = N / s; for (let i = 0; i < N; i += s) for (let j = 0; j < h; j++) {
    const c = cosT[j * k], d = -sinT[j * k], p = i + j, q = p + h, a = re[q] * c - im[q] * d, b = re[q] * d + im[q] * c; re[q] = re[p] - a; im[q] = im[p] - b; re[p] += a; im[p] += b } }
}
const edges = Array.from({ length: BANDS + 1 }, (_, i) => Math.max(i + 1, Math.round(2 * ((N / 2 - 1) / 2) ** (i / BANDS))));
/** força dos ataques, 100 vezes por segundo, sem a média em volta */
async function onsets(x: Float32Array, pause: () => Promise<void>): Promise<Float64Array> {
  const n = Math.max(0, Math.floor((x.length - N) / HOP) + 1), out = new Float64Array(n), re = new Float64Array(N), im = new Float64Array(N); let was = new Float64Array(BANDS), now = new Float64Array(BANDS), peak = 1e-9;
  for (let i = 0; i < x.length; i += 7) { const v = Math.abs(x[i]); if (v > peak) peak = v } if (peak < 1e-3) return out;
  for (let f = 0; f < n; f++) {
    if (f % 1500 === 1499) await pause(); spectrum(x, f * HOP, re, im); let s = 0;
    for (let b = 0; b < BANDS; b++) { let e = 0; const a = edges[b], z = Math.max(a + 1, edges[b + 1]); for (let k = a; k < z; k++) e += Math.hypot(re[k], im[k]); now[b] = Math.log1p(e / (z - a) / peak * 20); if (f && now[b] > was[b]) s += now[b] - was[b] }
    out[f] = s; [was, now] = [now, was];
  }
  const w = 40, sum = new Float64Array(n + 1), o = new Float64Array(n); for (let i = 0; i < n; i++) sum[i + 1] = sum[i] + out[i];
  let sq = 0; for (let i = 0; i < n; i++) { const a = Math.max(0, i - w), b = Math.min(n, i + w + 1); o[i] = Math.max(0, out[i] - (sum[b] - sum[a]) / (b - a)); sq += o[i] ** 2 }
  const sd = Math.sqrt(sq / Math.max(1, n)); if (sd > 1e-6) for (let i = 0; i < n; i++) o[i] = Math.min(8, o[i] / sd); return o;
}
/** quadros por batida e quanto o som se repete nesse ritmo (0 a 1) */
function tempo(o: Float64Array): { lag: number; conf: number } {
  const top = Math.min(o.length - 1, Math.ceil(FPS * 60 / LO) * 4 + 2), ac = new Float64Array(top + 1); for (let l = 0; l <= top; l++) { let s = 0; for (let i = l; i < o.length; i++) s += o[i] * o[i - l]; ac[l] = s / (o.length - l) }
  let mean = 0; for (let i = 0; i < o.length; i++) mean += o[i]; mean = (mean / o.length) ** 2; const v0 = ac[0] - mean; if (!(v0 > 1e-9)) return { lag: 0, conf: 0 };
  const at = (l: number) => { const i = Math.floor(l), u = l - i; return i + 1 > top ? 0 : (ac[i] * (1 - u) + ac[i + 1] * u - mean) / v0 }, near = (l: number) => Math.max(at(l - 1), at(l), at(l + 1));
  let best = 0, lag = 0; for (let l = FPS * 60 / HI; l <= FPS * 60 / LO; l += .1) { const s = (at(l) + .5 * near(2 * l) + .25 * near(4 * l)) * Math.exp(-.5 * (Math.log2(60 * FPS / l / 120) / .9) ** 2); if (s > best) { best = s; lag = l } }
  return { lag, conf: lag ? (near(lag) + near(2 * lag)) / 2 : 0 };
}
/** as batidas do som, em segundos. null: sem ritmo firme (fala, ambiente, silêncio) */
export async function findBeats(x: Float32Array, pause: () => Promise<void> = async () => { }): Promise<Beats | null> {
  const o = await onsets(x, pause), n = o.length; if (n < FPS * 3) return null; const { lag, conf } = tempo(o); if (!lag || conf < .12) return null;
  // cada batida vale o ataque dela mais o melhor caminho até ali, com desconto para quem foge do andamento
  const sm = new Float64Array(n); for (let i = 0; i < n; i++) { let s = 0; for (let k = -3; k <= 3; k++) s += (o[i + k] || 0) * Math.exp(-.5 * (k / 1.2) ** 2); sm[i] = s }
  const score = new Float64Array(n), from = new Int32Array(n).fill(-1), a = Math.round(lag / 2), b = Math.round(lag * 2), cost = new Float64Array(b + 1); for (let d = a; d <= b; d++) cost[d] = 60 * Math.log(d / lag) ** 2;
  for (let i = 0; i < n; i++) { let m = -1e9, w = -1; for (let d = a; d <= b && d <= i; d++) { const s = score[i - d] - cost[d]; if (s > m) { m = s; w = i - d } } score[i] = sm[i] + Math.max(0, m); from[i] = m > 0 ? w : -1 }
  let e = n - 1; for (let i = Math.max(0, n - Math.round(lag * 1.2)); i < n; i++) if (score[i] > score[e]) e = i;
  const F: number[] = []; for (let i = e; i >= 0; i = from[i]) F.push(i); F.reverse();
  // as pontas sem som não têm batida
  let sum = 0; for (const f of F) sum += sm[f] ** 2; const low = .3 * Math.sqrt(sum / Math.max(1, F.length)), loud = (i: number) => sm[F[i]] > low; let i0 = 0, i1 = F.length - 1; while (i0 < i1 && !loud(i0)) i0++; while (i1 > i0 && !loud(i1)) i1--;
  const G = F.slice(i0, i1 + 1); if (G.length < 4) return null;
  // a janela percebe o ataque quando ele chega perto do fim dela
  const T = G.map(f => { let c = f; if (f > 0 && f < n - 1) { const y0 = sm[f - 1], y1 = sm[f], y2 = sm[f + 1], d = y0 - 2 * y1 + y2; if (d < -1e-9) c = f + Math.max(-.5, Math.min(.5, .5 * (y0 - y2) / d)) } return +Math.max(0, (c * HOP + N * LATE) / BEAT_RATE).toFixed(3) });
  const D = T.slice(1).map((t, i) => t - T[i]).sort((p, q) => p - q), mid = D.slice(Math.floor(D.length * .25), Math.ceil(D.length * .75)), step = mid.reduce((s, d) => s + d, 0) / mid.length; return { bpm: +(60 / step).toFixed(1), t: T };
}
const LATE = .75;
