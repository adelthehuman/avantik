// Volume e limitador da mixagem na exportação: mede o som pronto, acha o ganho que leva ao alvo e passa o limitador de src/engine/master.ts.
import fs from 'node:fs';
import { dB, makeLimiter, Master, MASTER_GAIN, masterGain } from '../engine/master';
import { loudnessRaw } from './media';

/** before e after em LUFS; peak em dBTP, depois do limitador; gain em dB. null: silêncio, ou curto demais para medir */
export interface Mastered { gain: number; before: number | null; after: number | null; peak: number | null }
const CHUNK = 1 << 16;
async function pass(src: string, out: string, gain: number, ceil: number, halted: () => boolean) {
  const lim = makeLimiter(48000), a = await fs.promises.open(src, 'r'), b = await fs.promises.open(out, 'w'), n = Math.floor((await a.stat()).size / 8); let skip = lim.latency;
  try {
    // o atraso do limitador sai do começo e volta como silêncio no fim: o som continua no lugar
    for (let at = 0; at < n + lim.latency && !halted(); at += CHUNK) {
      const len = Math.min(CHUNK, n + lim.latency - at), x = new Float32Array(len * 2), real = Math.max(0, Math.min(len, n - at)); if (real) await a.read(new Uint8Array(x.buffer, 0, real * 8), 0, real * 8, at * 8);
      lim.run(x, x.subarray(1), x, x.subarray(1), len, gain, ceil, 0, 2); const cut = Math.min(skip, len); skip -= cut; if (len > cut) await b.write(new Uint8Array(x.buffer, cut * 8, (len - cut) * 8));
    }
  } finally { await a.close(); await b.close() }
}
/** o limitador tira um pouco do volume: até três voltas, corrigindo pelo que foi medido */
export async function masterFile(file: string, m: Master, halted: () => boolean): Promise<{ file: string; info: Mastered }> {
  const first = m.target === null ? null : await loudnessRaw(file), before = first?.lufs ?? null, out = file + '.master'; let gain = m.target === null ? 0 : masterGain(before, m.target) ?? 0, end = { lufs: null as number | null, peak: null as number | null };
  for (let k = 0; k < 3 && !halted(); k++) {
    await pass(file, out, dB(gain), dB(m.ceil), halted); end = await loudnessRaw(out); if (m.target === null || end.lufs === null) break;
    const miss = m.target - end.lufs, next = Math.min(MASTER_GAIN, Math.max(-MASTER_GAIN, Math.round((gain + miss) * 100) / 100)); if (Math.abs(miss) < .2 || k === 2 || Math.abs(next - gain) < .05) break; gain = next;
  }
  return { file: out, info: { gain, before, after: end.lufs, peak: end.peak } };
}
