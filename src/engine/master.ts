// Som da mixagem inteira: ganho até o volume pedido e limitador de pico. A mesma função roda na prévia (dentro do worklet) e na
// exportação (no processo principal, sobre o WAV mixado), então o que se ouve é o que sai no arquivo.
import type { Project } from './model';

/** target: LUFS pedidos, ou null para não mexer no volume; ceil: teto de pico em dBTP; gain: dB medidos da última vez */
export interface Master { on: boolean; target: number | null; ceil: number; gain: number }
export const MASTER_DEF: Master = { on: false, target: -14, ceil: -1, gain: 0 };
export const MASTER_TARGETS: [string, string][] = [['-14', '−14 LUFS (YouTube, Instagram, TikTok)'], ['-16', '−16 LUFS (Podcast)'], ['-23', '−23 LUFS (TV)'], ['', 'Keep the volume, only limit peaks']];
/** quanto a mixagem pode subir ou descer, em dB */ export const MASTER_GAIN = 24;
const num = (v: unknown, d: number, a: number, b: number) => typeof v === 'number' && isFinite(v) ? Math.min(b, Math.max(a, v)) : d;
export function normMaster(q: any): Master | undefined {
  if (!q || typeof q !== 'object') return undefined;
  const target = q.target === null ? null : num(q.target, -14, -40, -5); return { on: !!q.on, target, ceil: num(q.ceil, -1, -12, 0), gain: target === null ? 0 : num(q.gain, 0, -MASTER_GAIN, MASTER_GAIN) };
}
export const masterOn = (P: Pick<Project, 'master'>) => !!P.master?.on;

/**
 * Limitador com antecipação. O detector olha também entre as amostras (4 vezes mais pontos), porque o pico de verdade cai entre elas.
 * O ganho necessário é segurado durante a antecipação e alisado por uma média do mesmo tamanho: quando o pico chega, a redução já está inteira.
 * Sem nada de fora do corpo: o texto desta função vai para dentro do worklet
 */
export function makeLimiter(rate: number) {
  const HALF = 6, LOOK = Math.round(rate * .005), LAT = LOOK + HALF, SIZE = 1024, MASK = SIZE - 1, REL = 1 - Math.exp(-1 / (rate * .12));
  const taps: number[][] = [.25, .5, .75].map(f => { const T: number[] = []; let s = 0; for (let k = 0; k < HALF * 2; k++) { const x = k - (HALF - 1) - f, w = .5 + .5 * Math.cos(Math.PI * x / HALF), v = Math.abs(x) < 1e-9 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x) * w; T.push(v); s += v } return T.map(v => v / s) });
  const L = new Float64Array(SIZE), R = new Float64Array(SIZE), box = new Float64Array(LOOK).fill(1), dq = new Float64Array(SIZE), dv = new Float64Array(SIZE);
  let n = 0, head = 0, tail = 0, rel = 1, sum = LOOK, bi = 0, low = 1;
  return {
    /** atraso da saída, em amostras */ latency: LAT,
    /** menor ganho aplicado desde a última leitura */ take() { const v = low; low = 1; return v },
    /** processa `len` amostras; entrada e saída podem ser as mesmas. off e step servem para o som intercalado */
    run(il: any, ir: any, ol: any, or: any, len: number, gain: number, ceil: number, off = 0, step = 1) {
      for (let i = 0; i < len; i++) {
        const at = off + i * step; L[n & MASK] = il[at] * gain; R[n & MASK] = ir[at] * gain;
        // o detector mede a amostra HALF atrás e os três pontos até a seguinte
        const c = n - HALF; let pk = Math.max(Math.abs(L[c & MASK]), Math.abs(R[c & MASK]));
        if (pk > ceil * .5) for (let q = 0; q < 3; q++) { const T = taps[q]; let a = 0, b = 0; for (let k = 0; k < HALF * 2; k++) { const j = (c + k - (HALF - 1)) & MASK; a += L[j] * T[k]; b += R[j] * T[k] } pk = Math.max(pk, Math.abs(a), Math.abs(b)) }
        const need = pk > ceil ? ceil / pk : 1;
        while (tail > head && dv[(tail - 1) & MASK] >= need) tail--; dv[tail & MASK] = need; dq[tail & MASK] = n; tail++; while (dq[head & MASK] < n - LOOK) head++;
        const min = dv[head & MASK]; rel = min < rel ? min : rel + (min - rel) * REL;
        sum += rel - box[bi]; box[bi] = rel; bi = (bi + 1) % LOOK; if (!bi) { sum = 0; for (let k = 0; k < LOOK; k++) sum += box[k] }
        const g = Math.min(1, sum / LOOK), o = (n - LAT) & MASK; if (g < low) low = g; ol[at] = n >= LAT ? L[o] * g : 0; or[at] = n >= LAT ? R[o] * g : 0; n++;
      }
    },
  };
}
/** o ganho que leva a mixagem ao alvo. null: silêncio, ou curta demais para medir */
export const masterGain = (lufs: number | null, target: number) => lufs === null ? null : Math.round(Math.min(MASTER_GAIN, Math.max(-MASTER_GAIN, target - lufs)) * 100) / 100;
export const dB = (v: number) => Math.pow(10, v / 20);
