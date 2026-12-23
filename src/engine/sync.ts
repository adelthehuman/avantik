// Sincronização de múltiplos clipes por áudio: correlação cruzada via FFT em dois estágios
// (envelope/fluxo a 200 Hz imune a diferença de tom/atempo + refinamento GCC-PHAT a 4 kHz). Sem Electron.
import { f3, onFrame, srcAt, type Clip } from './model';

export const SYNC_RATE = 4000;
const ENV_HOP = 20; // 4000 / 20 = 200 Hz (5 ms por quadro de envelope)
const ENV_WIN = 40; // janela de 10 ms
const ENV_RATE = SYNC_RATE / ENV_HOP;

/** FFT radix-2 iterativa in-place (N precisa ser potência de 2) */
function fft(re: Float64Array, im: Float64Array, inverse = false) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let t = re[i]; re[i] = re[j]; re[j] = t;
      t = im[i]; im[i] = im[j]; im[j] = t;
    }
  }
  const sign = inverse ? 1 : -1;
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (2 * Math.PI / len) * sign;
    const wRe = Math.cos(ang), wIm = Math.sin(ang);
    const half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let curRe = 1, curIm = 0;
      for (let j = 0; j < half; j++) {
        const uRe = re[i + j], uIm = im[i + j];
        const vRe = re[i + j + half] * curRe - im[i + j + half] * curIm;
        const vIm = re[i + j + half] * curIm + im[i + j + half] * curRe;
        re[i + j] = uRe + vRe; im[i + j] = uIm + vIm;
        re[i + j + half] = uRe - vRe; im[i + j + half] = uIm - vIm;
        const nRe = curRe * wRe - curIm * wIm;
        curIm = curRe * wIm + curIm * wRe;
        curRe = nRe;
      }
    }
  }
  if (inverse) {
    for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n }
  }
}

const nextPow2 = (n: number) => { let p = 1; while (p < n) p <<= 1; return p };

/** normaliza vetor para média 0 e desvio 1; devolve false se for silêncio */
function normalizeVec(v: Float64Array): boolean {
  const n = v.length;
  if (n < 4) return false;
  let mean = 0;
  for (let i = 0; i < n; i++) mean += v[i];
  mean /= n;
  let sq = 0;
  for (let i = 0; i < n; i++) { const d = v[i] - mean; v[i] = d; sq += d * d }
  const std = Math.sqrt(sq / n);
  if (!(std > 1e-7)) return false;
  for (let i = 0; i < n; i++) v[i] /= std;
  return true;
}

/** extrai envelope log-RMS e fluxo positivo de ataques (200 Hz), invariantes a fase, EQ e diferença de tom */
function buildFeatures(samples: Float32Array, sr = SYNC_RATE): { env: Float64Array; flux: Float64Array; rate: number } | null {
  const hop = Math.max(1, Math.round(sr / ENV_RATE));
  const win = Math.max(hop, Math.round(ENV_WIN * sr / SYNC_RATE));
  const frames = Math.floor((samples.length - win) / hop) + 1;
  if (frames < 12) return null;
  const env = new Float64Array(frames);
  const flux = new Float64Array(frames);
  let maxRms = 0;
  for (let k = 0; k < frames; k++) {
    const off = k * hop;
    let sum = 0;
    for (let i = 0; i < win; i++) { const s = samples[off + i]; if (isFinite(s)) sum += s * s }
    const rms = Math.sqrt(sum / win);
    if (rms > maxRms) maxRms = rms;
    env[k] = rms;
  }
  if (maxRms < 1e-4) return null;
  // compressão logarítmica relativa ao pico do clipe (elimina diferença de ganho entre microfones)
  const scale = 24 / maxRms;
  for (let k = 0; k < frames; k++) env[k] = Math.log1p(env[k] * scale);
  for (let k = 1; k < frames; k++) {
    const d = env[k] - env[k - 1];
    flux[k] = d > 0 ? d : 0;
  }
  if (!normalizeVec(env)) return null;
  normalizeVec(flux); // se fluxo for nulo (tom contínuo), continua usando só o envelope
  return { env, flux, rate: sr / hop };
}

/** correlação cruzada linear: out[idx] = sum_i A[i + lag] * B[i] para lag em [-(lenB-1), lenA-1] */
function xcorrLinear(a: Float64Array, b: Float64Array, phat = false): Float64Array {
  const nA = a.length, nB = b.length;
  const N = nextPow2(nA + nB - 1);
  const aRe = new Float64Array(N), aIm = new Float64Array(N);
  const bRe = new Float64Array(N), bIm = new Float64Array(N);
  aRe.set(a); bRe.set(b);
  fft(aRe, aIm, false);
  fft(bRe, bIm, false);
  let meanMag = 0;
  if (phat) {
    for (let i = 0; i < N; i++) {
      const re = aRe[i] * bRe[i] + aIm[i] * bIm[i];
      const im = aIm[i] * bRe[i] - aRe[i] * bIm[i];
      meanMag += Math.hypot(re, im);
    }
    meanMag = (meanMag / N) * 0.05 + 1e-8;
  }
  for (let i = 0; i < N; i++) {
    // A * conj(B)
    let re = aRe[i] * bRe[i] + aIm[i] * bIm[i];
    let im = aIm[i] * bRe[i] - aRe[i] * bIm[i];
    if (phat) {
      const denom = Math.hypot(re, im) + meanMag;
      re /= denom; im /= denom;
    }
    aRe[i] = re; aIm[i] = im;
  }
  fft(aRe, aIm, true);
  // reorganiza lags de [-(nB - 1) .. (nA - 1)] para [0 .. nA + nB - 2]
  const out = new Float64Array(nA + nB - 1);
  for (let k = 0; k < nB - 1; k++) out[k] = aRe[N - (nB - 1) + k];
  for (let k = 0; k < nA; k++) out[nB - 1 + k] = aRe[k];
  return out;
}

/** interpolação parabólica sub-amostra em torno do pico idx */
function peakRefine(arr: Float64Array, idx: number): number {
  if (idx <= 0 || idx >= arr.length - 1) return idx;
  const y0 = arr[idx - 1], y1 = arr[idx], y2 = arr[idx + 1];
  const d = y0 - 2 * y1 + y2;
  if (Math.abs(d) < 1e-12) return idx;
  const shift = 0.5 * (y0 - y2) / d;
  return idx + Math.max(-0.5, Math.min(0.5, shift));
}

export interface SyncMatch {
  /** atraso em segundos: target(0) alinha com ref(lagSec) -> target.start = ref.start + lagSec */
  lagSec: number;
  /** escore z do pico em relação ao ruído de fundo da correlação */
  confidence: number;
  /** true quando o refinamento GCC-PHAT em forma de onda travou na amostra exata */
  refined: boolean;
}

/** estágio 1: busca global no envelope + fluxo a 200 Hz (funciona mesmo com atempo vs varispeed ou microfones diferentes) */
function coarseEnvelopeLag(ref: Float32Array, tgt: Float32Array, sr = SYNC_RATE): { lagSec: number; confidence: number } | null {
  const fA = buildFeatures(ref, sr), fB = buildFeatures(tgt, sr);
  if (!fA || !fB) return null;
  const nA = fA.env.length, nB = fB.env.length;
  const cEnv = xcorrLinear(fA.env, fB.env, false);
  const cFlux = xcorrLinear(fA.flux, fB.flux, false);

  // exige uma sobreposição mínima razoável para não casar ruído nas pontas
  const minOv = Math.max(12, Math.min(Math.round(fA.rate * 0.6), Math.floor(Math.min(nA, nB) * 0.35)));
  const totalLags = nA + nB - 1;
  const scores = new Float64Array(totalLags);

  let bestIdx = -1, bestVal = -Infinity;
  let sum = 0, sumSq = 0, count = 0;

  for (let idx = 0; idx < totalLags; idx++) {
    const lag = idx - (nB - 1);
    const ovStart = Math.max(0, lag), ovEnd = Math.min(nA, lag + nB);
    const ov = ovEnd - ovStart;
    if (ov < minOv) { scores[idx] = -Infinity; continue }
    // normaliza pela sobreposição com leve peso para sobreposições maiores (sqrt(ov))
    const norm = ov + Math.min(nA, nB) * 0.08;
    const val = (0.58 * cEnv[idx] + 0.42 * cFlux[idx]) / norm;
    scores[idx] = val;
    sum += val; sumSq += val * val; count++;
    if (val > bestVal) { bestVal = val; bestIdx = idx }
  }
  if (bestIdx < 0 || count < 8) return null;

  // calcula média e desvio excluindo uma janela de ±0.5 s em volta do pico para não inflar o piso
  const guard = Math.round(fA.rate * 0.5);
  let bgSum = 0, bgSq = 0, bgN = 0;
  for (let idx = 0; idx < totalLags; idx++) {
    if (Math.abs(idx - bestIdx) <= guard) continue;
    const v = scores[idx];
    if (!isFinite(v)) continue;
    bgSum += v; bgSq += v * v; bgN++;
  }
  const mean = bgN > 10 ? bgSum / bgN : sum / count;
  const variance = bgN > 10 ? Math.max(1e-12, bgSq / bgN - mean * mean) : Math.max(1e-12, sumSq / count - mean * mean);
  const z = (bestVal - mean) / Math.sqrt(variance);
  const subIdx = peakRefine(scores, bestIdx);
  const lagFrames = subIdx - (nB - 1);
  return { lagSec: lagFrames / fA.rate, confidence: z };
}

/** estágio 2: refinamento fino por GCC-PHAT a 4 kHz numa janela de ±85 ms em torno do pico do estágio 1 */
function refineGccPhat(ref: Float32Array, tgt: Float32Array, coarseLagSec: number, sr = SYNC_RATE): number | null {
  const coarseSamples = Math.round(coarseLagSec * sr);
  const ovStartA = Math.max(0, coarseSamples);
  const ovEndA = Math.min(ref.length, coarseSamples + tgt.length);
  const ovLen = ovEndA - ovStartA;
  if (ovLen < sr * 0.4) return null;

  // usa no máximo 24 s do trecho sobreposto de maior energia para manter a FFT instantânea
  const maxWin = sr * 24;
  let winStartA = ovStartA, winLen = Math.min(ovLen, maxWin);
  if (ovLen > maxWin) {
    let bestE = -1;
    const step = Math.max(1, Math.floor((ovLen - maxWin) / 6));
    for (let s = ovStartA; s <= ovEndA - maxWin; s += step) {
      let e = 0;
      for (let i = 0; i < maxWin; i += 8) { const v = ref[s + i]; e += v * v }
      if (e > bestE) { bestE = e; winStartA = s }
    }
  }
  const winStartB = winStartA - coarseSamples;
  if (winStartB < 0 || winStartB + winLen > tgt.length) return null;

  const a = new Float64Array(winLen), b = new Float64Array(winLen);
  for (let i = 0; i < winLen; i++) {
    const va = ref[winStartA + i], vb = tgt[winStartB + i];
    a[i] = isFinite(va) ? va : 0; b[i] = isFinite(vb) ? vb : 0;
  }
  if (!normalizeVec(a) || !normalizeVec(b)) return null;

  const corr = xcorrLinear(a, b, true);
  const center = winLen - 1;
  const radius = Math.min(center - 1, Math.round(sr * 0.085));
  if (radius < 4) return null;

  let bestIdx = center, bestVal = -Infinity;
  for (let idx = center - radius; idx <= center + radius; idx++) {
    const v = corr[idx];
    if (v > bestVal) { bestVal = v; bestIdx = idx }
  }
  // exige pico bem destacado sobre os vizinhos (rejeita quando atempo/varispeed quebrou a coerência de fase)
  let bgSum = 0, bgSq = 0, bgN = 0;
  for (let idx = center - radius; idx <= center + radius; idx++) {
    if (Math.abs(idx - bestIdx) <= 3) continue;
    const v = corr[idx];
    bgSum += v; bgSq += v * v; bgN++;
  }
  if (bgN < 10) return null;
  const mean = bgSum / bgN;
  const std = Math.sqrt(Math.max(1e-12, bgSq / bgN - mean * mean));
  const z = (bestVal - mean) / std;
  if (z < 7.5) return null;

  const refinedIdx = peakRefine(corr, bestIdx);
  const deltaSamples = refinedIdx - center;
  return (coarseSamples + deltaSamples) / sr;
}

/** encontra o deslocamento temporal (em segundos) que alinha `tgt` ao áudio de referência `ref` */
export function findAudioLag(ref: Float32Array, tgt: Float32Array, sr = SYNC_RATE): SyncMatch | null {
  const coarse = coarseEnvelopeLag(ref, tgt, sr);
  if (!coarse || coarse.confidence < 3.6) return null;
  const fine = refineGccPhat(ref, tgt, coarse.lagSec, sr);
  if (fine !== null) return { lagSec: fine, confidence: coarse.confidence, refined: true };
  return { lagSec: coarse.lagSec, confidence: coarse.confidence, refined: false };
}

/** remapeia PCM mono da fonte para o tempo da timeline em clipes com rampa de velocidade */
export function resampleMonoRamp(raw: Float32Array, srcIn: number, sr: number, clip: Clip): Float32Array {
  const outLen = Math.max(1, Math.round(clip.dur * sr));
  const out = new Float32Array(outLen);
  const maxIdx = raw.length - 1;
  if (maxIdx <= 0) return out;
  for (let i = 0; i < outLen; i++) {
    const lt = i / sr;
    const pos = (srcAt(clip, lt) - srcIn) * sr;
    if (pos <= 0) out[i] = raw[0];
    else if (pos >= maxIdx) out[i] = raw[maxIdx];
    else {
      const k = Math.floor(pos), frac = pos - k;
      out[i] = raw[k] + (raw[k + 1] - raw[k]) * frac;
    }
  }
  return out;
}

export interface SyncCandidate {
  id: string;
  isAudio: boolean;
  track: number;
  start: number;
}

/** escolhe o clipe-âncora: vídeo na pista mais baixa (V1 < V2); para só áudio, pista mais alta na tela (A1 < A2) */
export function pickSyncAnchor<T extends SyncCandidate>(clips: T[]): T {
  return [...clips].sort((a, b) =>
    (a.isAudio !== b.isAudio ? (a.isAudio ? 1 : -1) : 0)
    || (a.track - b.track)
    || (a.start - b.start)
  )[0];
}

/** calcula as novas posições iniciais, mantendo o âncora parado (ou empurrando o grupo para >= 0 se necessário) */
export function planAudioSync<T extends SyncCandidate>(
  anchor: T,
  matches: { clip: T; lagSec: number }[],
  fps: number,
): Map<string, number> {
  const raw = new Map<string, number>();
  raw.set(anchor.id, anchor.start);
  let minStart = anchor.start;
  for (const { clip, lagSec } of matches) {
    const s = anchor.start + lagSec;
    raw.set(clip.id, s);
    if (s < minStart) minStart = s;
  }
  const lift = minStart < 0 ? Math.ceil(-minStart * fps) / fps : 0;
  const out = new Map<string, number>();
  const all: T[] = [anchor, ...matches.map(m => m.clip)];
  for (const c of all) {
    const s = Math.max(0, (raw.get(c.id) ?? c.start) + lift);
    out.set(c.id, c.isAudio ? f3(s) : onFrame(s, fps));
  }
  return out;
}

/** o som dos dois é mesmo o mesmo. Quem escolhe dois clipes sabe que combinam; para separar gravações, a exigência é maior */
export const sameSound = (m: SyncMatch | null): m is SyncMatch => !!m && (m.refined || m.confidence > 9);
/**
 * Junta arquivos gravados ao mesmo tempo. `lag(a, b)` dá quantos segundos depois de `a` começa `b`, ou null se os sons não combinam.
 * Dois que não se encontram ficam juntos se um terceiro os liga. Devolve os grupos, com o começo de cada arquivo.
 */
export async function groupBySound(dur: number[], lag: (a: number, b: number) => Promise<number | null>): Promise<Map<number, number>[]> {
  const G: Map<number, number>[] = [];
  for (const f of dur.map((_, i) => i).sort((a, b) => dur[b] - dur[a])) {
    const hits: { g: Map<number, number>; at: number }[] = [];
    for (const g of G) for (const [m, s] of g) { const d = await lag(m, f); if (d !== null) { hits.push({ g, at: s + d }); break } }
    if (!hits.length) { G.push(new Map([[f, 0]])); continue }
    const [a, ...rest] = hits; a.g.set(f, a.at); for (const h of rest) { for (const [m, s] of h.g) a.g.set(m, s + a.at - h.at); G.splice(G.indexOf(h.g), 1) }
  }
  return G;
}
/** divide um grupo nas tomadas: um gravador que não parou liga várias, mas cada uma é uma multicâmera. Devolve só as que têm duas câmeras ou mais */
export function takes(g: Map<number, number>, dur: number[], video: (i: number) => boolean): { cams: number[]; sound: number | null }[] {
  const V = [...g.keys()].filter(video).sort((a, b) => g.get(a)! - g.get(b)!), out: { cams: number[]; a: number; b: number }[] = [];
  for (const i of V) { const a = g.get(i)!, b = a + dur[i], L = out[out.length - 1]; if (L && a < L.b - .5) { L.cams.push(i); L.b = Math.max(L.b, b) } else out.push({ cams: [i], a, b }) }
  const over = (i: number, q: { a: number; b: number }) => Math.min(q.b, g.get(i)! + dur[i]) - Math.max(q.a, g.get(i)!);
  return out.filter(q => q.cams.length > 1).map(q => ({ cams: q.cams, sound: [...g.keys()].filter(i => !video(i) && over(i, q) > .5).sort((x, y) => over(y, q) - over(x, q))[0] ?? null }));
}
