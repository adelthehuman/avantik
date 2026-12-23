// Cortes secos de um vídeo já montado, a partir de miniaturas dos quadros. Só contas: main/scenes.ts lê o vídeo.
export const SCENE_W = 64, SCENE_H = 36;
/** quanto a imagem precisa mudar de um quadro para o outro, por sensibilidade */
export const SCENE_SENS: Record<string, number> = { low: .3, medium: .18, high: .1 };
const SIZE = SCENE_W * SCENE_H * 3, BINS = 16;
/** diferença entre duas miniaturas, de 0 a 1: ponto a ponto e na distribuição de cores */
export function frameGap(a: Uint8Array, b: Uint8Array): number {
  const ha = new Float64Array(BINS * 3), hb = new Float64Array(BINS * 3); let d = 0;
  for (let i = 0; i < SIZE; i++) { const x = a[i], y = b[i], q = i % 3 * BINS; d += x > y ? x - y : y - x; ha[q + (x >> 4)]++; hb[q + (y >> 4)]++ }
  let h = 0; for (let i = 0; i < ha.length; i++) h += Math.abs(ha[i] - hb[i]); return Math.min(1, d / SIZE / 255 * 2) * .6 + h / SIZE / 2 * .4;
}
/** recebe os quadros em ordem. gap[i]: do quadro i-1 para o i. far[i]: do i-1 para o i+2, que é pequeno quando foi só um clarão */
export class SceneScan {
  gap: number[] = [0]; far: number[] = [0]; private last: Uint8Array[] = [];
  push(f: Uint8Array) { const L = this.last, n = L.length; if (n) this.gap.push(frameGap(L[n - 1], f)); if (n >= 3) this.far.push(frameGap(L[n - 3], f)); L.push(f); if (L.length > 3) L.shift() }
}
/** os quadros que começam uma cena nova: a mudança é grande, bem maior que a dos quadros em volta, e a imagem não volta ao que era */
export function sceneCuts(S: { gap: number[]; far: number[] }, sens: string, fps: number): number[] {
  const thr = SCENE_SENS[sens] ?? SCENE_SENS.medium, out: number[] = [], G = S.gap, apart = Math.max(2, Math.round(fps * .25));
  for (let i = 1; i < G.length; i++) {
    if (G[i] < thr || G[i] < (G[i - 1] || 0) || G[i] <= (G[i + 1] || 0)) continue; const near: number[] = []; for (let j = Math.max(1, i - 6); j <= Math.min(G.length - 1, i + 6); j++) if (j !== i) near.push(G[j]);
    near.sort((a, b) => a - b); if (G[i] < 2.5 * (near[near.length >> 1] || 0) || [i, i - 1, i - 2].some(j => j > 0 && (S.far[j] ?? 1) < thr * .6)) continue; // os três trechos que passam por cima do corte: se um deles volta à mesma imagem, foi clarão
    if (out.length && i - out[out.length - 1] < apart) continue; out.push(i);
  }
  return out;
}
