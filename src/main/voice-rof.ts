// Voz isolada no Mac pelo Mel-Band RoFormer (pesos de Kimberley Jensen, MIT), na placa de vídeo (WebGPU) ou no processador.
// uso: voice-rof modelo.onnx entrada.f32 voz.f32 — som cru, 44,1 kHz, estéreo, float de 32 bits. Escreve "p 0.42" a cada passo, e "gpu" antes de usar a placa.
// O modelo vê 8 s por vez, como espectro (4 canais: E re, E im, D re, D im). Os trechos andam 6 s e se cruzam em 1 s.
// Só o trecho da vez fica na memória: uma gravação de horas não precisa caber nela.
import fs from 'node:fs';
import * as ort from 'onnxruntime-node';
import { cpuSession, openSession, rememberCpu } from './ep';

const C = 352800, STEP = 264600, PAD = C - STEP, FADE = 44100, N = 2048, HOP = 441, BINS = N / 2 + 1, T = 801, HALF = N / 2;
const [, , model, input, output] = process.argv;
function die(s: string): never { fs.writeSync(2, s + '\n'); process.exit(1) }

const win = Float64Array.from({ length: N }, (_, i) => .5 - .5 * Math.cos(2 * Math.PI * i / N));
const cos = Float64Array.from({ length: HALF }, (_, i) => Math.cos(2 * Math.PI * i / N)), sin = Float64Array.from({ length: HALF }, (_, i) => -Math.sin(2 * Math.PI * i / N));
const rev = Uint16Array.from({ length: N }, (_, i) => { let r = 0; for (let b = 1, q = N >> 1; b < N; b <<= 1, q >>= 1) if (i & b) r |= q; return r });
/** FFT no lugar. Os dois canais vão juntos: um na parte real, o outro na imaginária */
function fft(re: Float64Array, im: Float64Array) {
  for (let i = 0; i < N; i++) { const j = rev[i]; if (j > i) { let q = re[i]; re[i] = re[j]; re[j] = q; q = im[i]; im[i] = im[j]; im[j] = q } }
  for (let len = 2; len <= N; len <<= 1) for (let h = len >> 1, st = N / len, i = 0; i < N; i += len) for (let k = 0; k < h; k++) {
    const a = i + k, b = a + h, c = cos[k * st], s = sin[k * st], x = re[b] * c - im[b] * s, y = re[b] * s + im[b] * c;
    re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
  }
}
const re = new Float64Array(N), im = new Float64Array(N);
/** reflete as pontas, sem repetir a amostra da borda */
const mirror = (i: number, n: number) => { if (n < 2) return 0; const q = 2 * (n - 1); i = ((i % q) + q) % q; return i < n ? i : q - i };

function spectrum(L: Float32Array, R: Float32Array) {
  const X = new Float32Array(4 * BINS * T), Q = BINS * T;
  for (let t = 0; t < T; t++) {
    const at = t * HOP - HALF;
    for (let i = 0; i < N; i++) { const j = mirror(at + i, C); re[i] = L[j] * win[i]; im[i] = R[j] * win[i] }
    fft(re, im);
    for (let k = 0; k < BINS; k++) {
      const m = (N - k) % N, p = k * T + t;
      X[p] = (re[k] + re[m]) / 2; X[Q + p] = (im[k] - im[m]) / 2; X[2 * Q + p] = (im[k] + im[m]) / 2; X[3 * Q + p] = (re[m] - re[k]) / 2;
    }
  }
  return X;
}
const weight = new Float64Array(C + N); for (let t = 0; t < T; t++) for (let i = 0; i < N; i++) weight[t * HOP + i] += win[i] * win[i];
function sound(Y: Float32Array) {
  const L = new Float64Array(C + N), R = new Float64Array(C + N), Q = BINS * T;
  for (let t = 0; t < T; t++) {
    for (let k = 0; k < BINS; k++) {
      const p = k * T + t, edge = k === 0 || k === HALF, a = Y[p], b = edge ? 0 : Y[Q + p], c = Y[2 * Q + p], d = edge ? 0 : Y[3 * Q + p], m = (N - k) % N;
      re[m] = a + d; im[m] = c - b; re[k] = a - d; im[k] = b + c;
    }
    for (let i = 0; i < N; i++) im[i] = -im[i]; // a inversa é a direta do conjugado
    fft(re, im);
    for (let i = 0, at = t * HOP; i < N; i++) { L[at + i] += re[i] / N * win[i]; R[at + i] -= im[i] / N * win[i] }
  }
  const l = new Float32Array(C), r = new Float32Array(C);
  for (let i = 0; i < C; i++) { const w = Math.max(weight[HALF + i], 1e-3); l[i] = L[HALF + i] / w; r[i] = R[HALF + i] / w }
  return [l, r];
}

async function main() {
  if (!model || !input || !output) die('uso: voice-rof modelo.onnx entrada.f32 voz.f32');
  const fi = fs.openSync(input, 'r'), fo = fs.openSync(output, 'w'), total = Math.floor(fs.fstatSync(fi).size / 8); if (!total) die('empty sound');
  /** o trecho [a, a + C) do arquivo; fora dele, o som refletido */
  const read = (a: number) => {
    const lo = Math.max(0, a), hi = Math.min(total, a + C), from = a < 0 || a + C > total ? Math.max(0, Math.min(lo, total - 1 - C)) : lo, to = a < 0 ? Math.min(total, Math.max(hi, C + 1)) : hi;
    const b = Buffer.alloc((to - from) * 8); fs.readSync(fi, b, 0, b.length, from * 8); const x = new Float32Array(b.buffer, b.byteOffset, b.length / 4), L = new Float32Array(C), R = new Float32Array(C);
    for (let i = 0; i < C; i++) { const j = (mirror(a + i, total) - from) * 2; L[i] = x[j]; R[i] = x[j + 1] }
    return [L, R];
  };
  let S = await openSession(model, 'voice', () => fs.writeSync(1, 'gpu\n'));
  const run = async (X: Float32Array) => {
    const r = await S.session.run({ mix_spec: new ort.Tensor('float32', X, [1, 4, BINS, T]) }), y = r.stems_spec?.data as Float32Array | undefined;
    if (!y || y.length !== X.length || !y.every(Number.isFinite)) throw new Error('voice model returned invalid sound'); return y;
  };
  const accL = new Float64Array(C), accR = new Float64Array(C), accW = new Float64Array(C), n = Math.max(1, Math.ceil((total + PAD - FADE) / STEP));
  for (let k = 0; k < n; k++) {
    const a = k * STEP - PAD, [L, R] = read(a), X = spectrum(L, R); let Y: Float32Array;
    try { Y = await run(X) } catch (e) {
      if (S.ep === 'cpu') throw e;
      rememberCpu(S.mark); await S.session.release().catch(() => { /* a placa já caiu: não há o que liberar */ });
      S = { session: await cpuSession(model), ep: 'cpu', mark: S.mark }; Y = await run(X);
    }
    const [l, r] = sound(Y);
    for (let i = 0; i < C; i++) { const w = Math.min(1, (i + .5) / FADE, (C - i - .5) / FADE); accL[i] += l[i] * w; accR[i] += r[i] * w; accW[i] += w }
    // o que nenhum trecho seguinte alcança já pode ir para o arquivo
    const end = k === n - 1 ? total : Math.min(total, a + STEP), beg = Math.max(0, a), out = new Float32Array(Math.max(0, end - beg) * 2);
    for (let p = beg; p < end; p++) { const i = p - a, w = accW[i] || 1; out[(p - beg) * 2] = accL[i] / w; out[(p - beg) * 2 + 1] = accR[i] / w }
    fs.writeSync(fo, Buffer.from(out.buffer));
    for (const q of [accL, accR, accW]) { q.copyWithin(0, STEP); q.fill(0, C - STEP) }
    fs.writeSync(1, `p ${((k + 1) / n).toFixed(3)}\n`);
  }
  fs.closeSync(fi); fs.closeSync(fo);
}
main().then(() => process.exit(0), e => die(String(e?.message || e)));
