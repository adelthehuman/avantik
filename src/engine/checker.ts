// Cartela de cor: das cores lidas em cada quadradinho à correção (uma curva por canal, pelos cinzas, e uma matriz, pelas cores). Só contas, sem DOM.
// A correção vem antes da cor criativa: grade.ts a transforma num cubo, igual na prévia e na exportação.
import type { Cube } from './grade';

type V3 = [number, number, number];
export type Pt = [number, number];
/** quadradinho: centro e tamanho na grade (de 0 a 1, de borda a borda dos quadradinhos de fora) e a cor medida pelo fabricante, em Lab D50 */
export interface Patch { x: number; y: number; w: number; h: number; lab: V3 }
export interface Chart { name: string; /** largura sobre altura */ ar: number; cells: Patch[]; /** só cinzas sem valor conhecido: acerta o branco e deixa o brilho */ wb?: boolean }
/** correção guardada em `chk` do clipe: cartela, os 4 cantos no arquivo (TL, TR, BR, BL, de 0 a 1), curvas [x, y, …] por canal, matriz (fora da diagonal), o erro médio antes e depois, as cores lidas (0 a 255, para refazer a conta sem a imagem) se o brilho e o contraste também seguem a cartela, e o quanto as cores confirmam a cartela (0 a 1) */
export interface Check { k: string; q: number[]; c: number[][]; m: number[]; e: [number, number]; s: number[]; t: boolean; r: number }

const lab = (s: string): V3[] => { const n = s.split(' ').map(Number), o: V3[] = []; for (let i = 0; i < n.length; i += 3) o.push([n[i], n[i + 1], n[i + 2]]); return o };
// Valores publicados pelos fabricantes: ColorChecker (X-Rite, 2016), pela biblioteca colour-science (BSD-3), e SpyderCheckr (Datacolor), pelo darktable (GPL-3.0). Linha por linha, de cima para baixo.
const CC24_OLD = lab('37.99 13.55 14.06 65.71 18.13 17.81 49.93 -4.88 -21.91 43.14 -13.1 21.91 55.11 8.84 -25.4 70.72 -33.4 -0.2 62.66 36.07 57.1 40.02 10.41 -45.96 51.12 48.24 16.25 30.32 22.98 -21.59 72.53 -23.71 57.26 71.94 19.36 67.86 28.78 14.18 -50.3 55.26 -38.34 31.37 42.1 53.38 28.19 81.73 4.04 79.82 51.94 49.99 -14.57 51.04 -28.63 -28.64 96.54 -0.42 1.19 81.26 -0.64 -0.34 66.77 -0.73 -0.5 50.87 -0.15 -0.27 35.66 -0.42 -1.23 20.46 -0.08 -0.97');
const CC24 = lab('37.54 14.37 14.92 64.66 19.27 17.5 49.32 -3.82 -22.54 43.46 -12.74 22.72 54.94 9.61 -24.79 70.48 -32.26 -0.37 62.73 35.83 56.5 39.43 10.75 -45.17 50.57 48.64 16.67 30.1 22.54 -20.87 71.77 -24.13 58.19 71.51 18.24 67.37 28.37 15.42 -49.8 54.38 -39.72 32.27 42.43 51.05 28.62 81.8 2.67 80.41 50.63 51.28 -14.12 49.57 -29.71 -28.32 95.19 -1.03 2.93 81.29 -0.57 0.44 66.89 -0.75 -0.06 50.76 -0.13 0.14 35.63 -0.46 -0.48 20.64 0.07 -0.46');
const SG_OLD = lab('96.55 -0.91 0.57 49.72 -0.19 0.02 6.5 -0.03 -0.67 96.56 -0.91 0.59 49.74 -0.19 0.03 6.53 -0.05 -0.61 96.56 -0.93 0.59 49.75 -0.21 0.01 6.67 -0.05 -0.64 96.58 -0.9 0.61 49.79 -0.2 0.03 6.77 -0.05 -0.44 49.77 -0.19 0.04 96.48 -0.88 0.68 6.43 -0.06 -0.41 32.6 51.58 -10.85 21.82 17.33 -18.35 84.19 -1.95 -8.23 31.91 18.62 21.99 63.42 20.19 19.22 46.37 -5.09 -24.46 38.18 -16.99 30.87 51.56 9.16 -26.88 68.93 -34.58 -0.34 85.17 10.89 17.26 21.85 34.37 7.83 41.84 62.05 10.01 49.69 -0.18 0.03 49.7 -0.18 0.03 60.75 26.22 -18.69 41.53 18.48 -37.26 84.75 14.55 0.23 60.74 38.66 70.97 34.94 11.64 -50.7 47.08 52.97 20.49 21.31 29.14 -27.51 70.83 -24.26 64.77 69.65 20.09 78.57 89.74 -16.52 6.19 42.66 67.43 48.42 19.78 29.16 -7.85 6.39 -0.04 -0.33 96.5 -0.89 0.59 28.69 48.28 -39 19.99 -0.16 -36.29 84.87 -19.07 -0.82 19.35 22.23 -58.86 52.03 -44.15 39.04 36.04 64.92 38.51 80.57 3.85 89.61 48.06 55.33 -15.61 47.79 -33.18 -30.21 84.55 5.07 -6.12 60.33 36.56 3.56 39.56 65.98 33.71 96.54 -0.9 0.67 6.5 -0.06 -0.44 49.38 -15.43 -48.48 60.16 -18.45 -31.42 85.15 13.48 6.82 96.52 -0.91 0.62 79.43 0.29 -0.17 65.05 0 -0.32 49.71 -0.2 0.03 35.26 -0.09 -0.24 15.94 -0.42 -1.2 84.02 -13.87 -8.72 61.22 36.61 17.32 52.39 68.33 47.84 49.72 -0.18 0.05 49.66 -0.2 0.01 60.63 -30.77 -26.23 19.94 -17.92 -20.96 84.17 -10.45 26.78 6.66 0 -0.3 30.67 -0.14 -0.53 40.14 -0.19 -0.38 60.27 0.08 -0.41 75.16 0.25 -0.2 89.02 -0.36 -0.48 70.76 0.07 -0.35 62.07 52.8 77.14 81.23 24.12 87.51 6.49 -0.03 -0.41 96.52 -0.91 0.58 19.29 -26.37 -6.15 60.68 -6.05 -32.81 61.74 31.06 36.42 76.51 20.81 22.72 63.6 14.44 26.07 43.77 16.46 27.12 67.34 14.45 16.9 44.54 26.27 38.93 63.43 25.44 26.25 45.59 -0.05 0.23 72.42 -9.82 89.66 81.8 6.78 95.75 96.51 -0.9 0.69 6.49 -0.02 -0.28 60.15 -41.77 -12.6 50.81 -49.8 -9.63 64.37 20.82 18.92 72.79 29.15 24.18 64.37 14.5 17.05 64.39 17 16.59 64.69 16.95 18.57 35.91 16.59 26.46 65.75 22.06 27.82 20.3 0.07 -0.32 62.03 3.53 57.01 71.72 -16.23 76.28 49.7 -0.19 0.07 49.72 -0.2 0.04 21.42 1.67 8.79 60.65 -39.77 20.76 50.4 -53.22 14.62 22.33 -20.7 5.75 60.01 -44.33 8.49 60.79 -29.74 41.5 51.12 -49.31 44.41 61.49 -52.73 47.3 61.47 17.1 50.72 61.79 -13.41 55.42 71.95 -27.34 73.69 20.31 14.45 16.74 6.47 0 -0.38 96.43 -0.91 0.67 49.69 -0.2 0.01 6.53 -0.03 -0.43 96.51 -0.89 0.65 49.7 -0.19 0.01 6.63 -0.01 -0.47 96.48 -0.89 0.64 49.7 -0.2 0.02 6.59 -0.05 -0.5 96.53 -0.89 0.66 49.72 -0.19 0.02 6.59 -0.04 -0.45 49.68 -0.19 0.05 96.46 -0.89 0.71');
const SG = lab('96.71 -0.62 2.06 49.7 0.12 0.68 8.13 0.15 -0.76 96.79 -0.66 1.99 49.79 0.13 0.66 8.09 0.19 -0.69 96.7 -0.66 1.97 49.74 0.14 0.68 8.1 0.19 -0.93 96.69 -0.67 1.95 49.72 0.12 0.64 8.08 0.13 -0.81 49.71 0.12 0.62 96.79 -0.67 1.97 8.05 0.17 -0.69 33.02 52 -10.3 19.65 20.42 -18.82 84 -1.7 -8.37 32.77 19.91 22.33 63.88 20.34 19.93 45.84 -3.74 -25.32 38.29 -17.44 30.22 51.36 9.52 -26.98 68.71 -35.41 -1.11 85.68 10.75 18.39 23.03 33.95 8.88 42.52 63.55 11.43 49.78 0.12 0.65 49.76 0.11 0.72 61.4 27.14 -18.42 41.7 18.9 -37.42 85.48 15.15 0.79 62.28 37.56 68.87 35.28 12.93 -51.17 47.6 53.66 22.15 20.76 31.66 -28.04 71.62 -24.77 64.1 70.39 19.37 79.73 89.35 -16.38 6.41 44.35 67.94 50.62 18.09 32.61 -5.9 8.23 0.18 -0.82 96.72 -0.63 2.06 30.54 50.39 -41.79 20.25 0.26 -36.44 84.56 -19.74 -1.13 19.92 25.07 -61.05 52.75 -44.12 38.68 36.88 65.72 41.63 81.43 2.41 88.98 48.75 57.24 -14.45 47.42 -30.91 -32.27 84.59 5.21 -5.87 60.91 36.55 4.15 40.66 65.54 31.98 96.73 -0.67 1.99 8.17 0.15 -0.65 49.56 -13.9 -49.65 60.13 -17.88 -32.08 85.26 13.37 7.95 96.78 -0.66 2.01 79.65 -0.08 0.62 65.22 -0.27 0.16 49.71 0.12 0.69 34.85 -0.21 0.73 15.43 -0.24 -0.25 83.63 -12.47 -8.89 62.2 37.45 18.18 53.13 68.44 49.57 49.8 0.11 0.67 49.68 0.14 0.74 60.62 -29.91 -27.54 19.75 -17.79 -22.37 84.38 -11.97 27.16 8.07 0.12 -0.93 30.32 -0.1 0.22 39.55 -0.37 -0.09 60.04 0.09 0.05 75.36 0.35 0.26 88.85 -0.59 0.25 70.6 -0.24 0.07 63.33 51.3 81.88 82.08 23.39 87.24 8.18 0.15 -0.84 96.6 -0.62 2.11 20.13 -24.81 -7.5 60.43 -5.12 -32.79 62.35 29.94 36.89 77.37 20.28 24.27 63.46 13.53 26.37 44.49 16.06 26.79 67.6 14.47 17.12 45.14 26.38 41.24 64 25.09 27.14 45.14 -0.04 0.86 73.74 -11.45 85.07 82.5 5.29 96.68 96.73 -0.65 2.01 7.99 0.21 -0.75 60.32 -40.29 -13.25 50.46 -47.9 -11.56 64.17 21.34 19.36 74.01 29 25.8 64.44 14.31 17.63 64.97 15.89 16.79 64.75 17.3 18.88 36.2 16.7 27.06 66.65 22.21 28.81 20.33 0.4 -0.21 62.35 1.96 57.52 71.9 -17.32 77.72 49.75 0.13 0.67 49.67 0.15 0.73 19.62 1.77 11.99 60.53 -40.75 19.37 50.48 -53.21 12.65 20.33 -23.98 7.2 60.05 -44 7.27 60.77 -30.19 40.76 51.26 -50.65 43.8 61.65 -54.33 46.18 62.05 16.45 51.74 62.33 -14.54 54.58 72.77 -29.09 71.26 21.95 13.41 16.36 8.11 0.15 -0.9 96.51 -0.63 2.11 49.68 0.15 0.78 8.09 0.19 -0.69 96.57 -0.64 2 49.72 0.14 0.71 8.08 0.18 -0.78 96.71 -0.64 2.01 49.76 0.14 0.71 7.97 0.14 -0.8 96.71 -0.64 2.02 49.74 0.14 0.69 8.13 0.15 -0.86 49.74 0.12 0.69 96.55 -0.64 2.02');
const SPY24 = lab('70.19 -31.85 1.98 54.38 8.84 -25.71 42.03 -15.78 22.93 48.82 -5.11 -23.08 65.1 18.14 18.68 36.13 14.15 15.78 60.94 38.21 61.31 37.8 7.3 -43.04 49.81 48.5 15.76 28.88 19.36 -24.48 72.45 -23.57 60.47 71.65 23.74 72.28 47.12 -32.52 -28.75 50.49 53.45 -13.55 83.61 3.36 87.02 41.05 60.75 31.17 54.14 -40.76 34.75 24.75 13.78 -49.48 96.04 2.16 2.6 80.44 1.17 2.05 65.52 0.69 1.86 49.62 0.58 1.56 33.55 0.35 1.4 16.91 1.43 -0.81');
const SPY48 = lab('61.35 34.81 18.38 82.68 5.03 3.02 85.42 9.41 14.49 92.72 1.89 2.76 96.04 2.16 2.6 47.12 -32.52 -28.75 60.94 38.21 61.31 70.19 -31.85 1.98 75.5 5.84 50.42 82.25 -2.42 3.78 74.28 9.05 27.21 88.85 1.59 2.27 80.44 1.17 2.05 50.49 53.45 -13.55 37.8 7.3 -43.04 54.38 8.84 -25.71 66.82 -25.06 23.47 82.29 2.2 -2.04 64.57 12.39 37.24 73.42 0.99 1.89 65.52 0.69 1.86 83.61 3.36 87.02 49.81 48.5 15.76 42.03 -15.78 22.93 60.53 -22.62 -20.4 24.89 4.43 0.78 44.49 17.23 26.24 57.15 0.57 1.19 49.62 0.58 1.56 41.05 60.75 31.17 28.88 19.36 -24.48 48.82 -5.11 -23.08 59.66 -2.03 -28.46 25.16 -3.88 2.13 25.29 7.95 8.87 41.57 0.24 1.45 33.55 0.35 1.4 54.14 -40.76 34.75 72.45 -23.57 60.47 65.1 18.14 18.68 59.15 30.83 -5.72 26.13 2.61 -5.03 22.67 2.11 -1.1 25.65 1.24 0.05 16.91 1.43 -0.81 24.75 13.78 -49.48 71.65 23.74 72.28 36.13 14.15 15.78');
const SPYP = lab('61.51 32.31 14.43 82.02 2.79 1.48 84.13 7.62 11.25 90.49 0.26 1.91 93.14 0.29 1.91 49.21 -29.74 -28.15 61.6 31.83 55.23 70.31 -31.39 -0.56 74.71 4.09 47.99 81.67 -3.3 1.34 74.2 8.73 24.67 86.98 0.29 0.56 80.04 0.3 0.32 50.22 48.19 -14.47 39.85 6.59 -43.46 56.1 7.42 -25.07 67.34 -25.92 23.07 81.53 1.66 -3.51 64.18 13.06 34.44 74.28 0.13 0.24 66.83 0.1 0.03 81.87 3.4 81.35 50.75 47.22 13.05 42.79 -14 20.46 61.13 -22.28 -21.58 29.74 5.74 3.05 45.98 15.67 23.86 59.81 0.57 -0.65 51.5 0.77 -0.42 43.77 51.98 24.51 32.44 22.62 -21.32 50.34 -7.34 -23.06 59.55 -4.22 -29.44 29.69 -4.49 2.82 25.33 5.05 7.14 43.95 1.11 -0.33 36.87 1.07 -0.03 54.47 -35.36 33.08 70.22 -21.64 58.34 65.88 16.24 16.82 57.31 33.77 -7.32 29.19 2.76 -4.28 22.04 2.15 0.69 29.49 0.71 0.07 14.41 0.45 1.21 31.48 12.72 -42.34 70.31 18.33 64.52 37.51 14.65 13.49');

// Cartão imitação vendido sem marca, numerado de 001 a 024. A tabela de RGB impressa no verso é a genérica do ColorChecker e não descreve o cartão: diz 020 e 021 bem
// diferentes (230 e 200) e o 005 violeta forte, e nele os dois são quase iguais e o 005 é claro. Estes valores são ESTIMADOS de cinco gravações com câmeras diferentes; em duas
// gravações de iPhone que ficaram fora da conta, erraram menos que a tabela (2,5 e 2,4 contra 3,3 e 3,2).
const NUM24 = lab('47.9 20.8 19.5 77.3 19.6 29.7 66.1 -5.7 -28.5 48.3 -20.5 40.6 81.5 1.1 -9.7 79.5 -37.3 2.3 75.5 42.5 80.7 56.4 10 -55.2 68.3 60.9 18.8 43.6 19.3 -20.6 77.3 -28.5 75.5 79.3 26.7 82.1 38.8 19.6 -61.1 62.5 -40.9 41.1 59.6 76.5 39.8 85.6 -2.1 84.5 70.4 56.7 -17.8 62.8 -23.4 -36.1 95.2 0 0 86.8 0 0 84.4 0 0 65.3 0 0 50.6 0 0 20.6 0 0');

/** monta a grade a partir dos centros das colunas e das linhas e do tamanho do quadradinho, tudo na mesma unidade */
function grid(name: string, X: number[], Y: number[], size: number, L: V3[], wb = false): Chart {
  const x0 = X[0] - size / 2, y0 = Y[0] - size / 2, W = X[X.length - 1] + size / 2 - x0, H = Y[Y.length - 1] + size / 2 - y0;
  return { name, ar: W / H, wb, cells: Y.flatMap((y, j) => X.map((x, i) => ({ x: (x - x0) / W, y: (y - y0) / H, w: size / W, h: size / H, lab: L[j * X.length + i] }))) };
}
const seq = (n: number, step: number, at = 0) => Array.from({ length: n }, (_, i) => at + i * step);
export const CHARTS: Record<string, Chart> = {
  cc24: grid('ColorChecker Classic, Passport (2014 on)', seq(6, 46), seq(4, 46), 40, CC24),
  cc24old: grid('ColorChecker Classic (before Nov 2014)', seq(6, 46), seq(4, 46), 40, CC24_OLD),
  num24: grid('24-color card numbered 001 to 024', seq(6, 46), seq(4, 46), 40, NUM24),
  sg: grid('ColorChecker Digital SG (2014 on)', seq(14, 20), seq(10, 20), 17, SG),
  sgold: grid('ColorChecker Digital SG (before Nov 2014)', seq(14, 20), seq(10, 20), 17, SG_OLD),
  spy24: grid('SpyderCheckr 24', seq(6, 31), seq(4, 31), 26, SPY24),
  spy48: grid('SpyderCheckr (48 colors)', [...seq(4, 31), ...seq(4, 31, 162)], seq(6, 31), 26, SPY48),
  spyph: grid('SpyderCheckr Photo', [...seq(4, 15), ...seq(4, 15, 84.6)], seq(6, 15), 12.5, SPYP),
  bw3: grid('White, gray and black card', seq(3, 1), [0], .96, [[95, 0, 0], [50, 0, 0], [20, 0, 0]], true),
  gray: grid('Gray card', [0], [0], 1, [[50, 0, 0]], true),
};

// ---------- cor ----------
const lin = (v: number) => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4, enc = (v: number) => v <= 0 ? 0 : v >= 1 ? 1 : v <= .0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - .055;
const LUM = (c: number[]) => .2126 * c[0] + .7152 * c[1] + .0722 * c[2];
const WP = [.96422, 1, .82521], finv = (t: number) => t > 6 / 29 ? t ** 3 : (t - 4 / 29) * 3 * (6 / 29) ** 2, fwd = (t: number) => t > (6 / 29) ** 3 ? Math.cbrt(t) : t / (3 * (6 / 29) ** 2) + 4 / 29;
/** Lab D50 em sRGB linear (Bradford para D65 já na matriz) */
export function labLin([L, a, b]: V3): V3 {
  const f = (L + 16) / 116, X = WP[0] * finv(f + a / 500), Y = finv(f), Z = WP[2] * finv(f - b / 200);
  return [3.1338561 * X - 1.6168667 * Y - .4906146 * Z, -.9787684 * X + 1.9161415 * Y + .033454 * Z, .0719453 * X - .2289914 * Y + 1.4052427 * Z];
}
export function linLab([r, g, b]: number[]): V3 {
  const x = fwd((.4360747 * r + .3850649 * g + .1430804 * b) / WP[0]), y = fwd(.2225045 * r + .7168786 * g + .0606169 * b), z = fwd((.0139322 * r + .0971045 * g + .7141733 * b) / WP[2]);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
/** diferença de cor CIEDE2000: perto de 1 é o limite do que o olho percebe */
export function deltaE(p: V3, q: V3): number {
  const rad = Math.PI / 180, [L1, a1, b1] = p, [L2, a2, b2] = q, Cm = (Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2, G = .5 * (1 - Math.sqrt(Cm ** 7 / (Cm ** 7 + 25 ** 7)));
  const A1 = a1 * (1 + G), A2 = a2 * (1 + G), C1 = Math.hypot(A1, b1), C2 = Math.hypot(A2, b2), hue = (b: number, a: number) => a || b ? (Math.atan2(b, a) / rad + 360) % 360 : 0, h1 = hue(b1, A1), h2 = hue(b2, A2);
  let dh = C1 * C2 ? h2 - h1 : 0; if (dh > 180) dh -= 360; else if (dh < -180) dh += 360;
  const dH = 2 * Math.sqrt(C1 * C2) * Math.sin(dh / 2 * rad), Lm = (L1 + L2) / 2, C = (C1 + C2) / 2; let h = h1 + h2; if (C1 * C2) h = Math.abs(h1 - h2) <= 180 ? h / 2 : h < 360 ? (h + 360) / 2 : (h - 360) / 2;
  const T = 1 - .17 * Math.cos((h - 30) * rad) + .24 * Math.cos(2 * h * rad) + .32 * Math.cos((3 * h + 6) * rad) - .2 * Math.cos((4 * h - 63) * rad);
  const SL = 1 + .015 * (Lm - 50) ** 2 / Math.sqrt(20 + (Lm - 50) ** 2), SC = 1 + .045 * C, SH = 1 + .015 * C * T, RT = -Math.sin(60 * Math.exp(-(((h - 275) / 25) ** 2)) * rad) * 2 * Math.sqrt(C ** 7 / (C ** 7 + 25 ** 7));
  const l = (L2 - L1) / SL, c = (C2 - C1) / SC, H = dH / SH; return Math.sqrt(Math.max(0, l * l + c * c + H * H + RT * c * H));
}

// ---------- grade na imagem ----------
/** leva um ponto da grade (0 a 1) para o quadrilátero dos cantos TL, TR, BR, BL, em perspectiva */
export function quadMap(q: Pt[]): (u: number, v: number) => Pt {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q, dx1 = x1 - x2, dx2 = x3 - x2, sx = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, sy = y0 - y1 + y2 - y3, D = dx1 * dy2 - dx2 * dy1 || 1e-12;
  const g = (sx * dy2 - dx2 * sy) / D, h = (dx1 * sy - sx * dy1) / D, a = x1 - x0 + g * x1, b = x3 - x0 + h * x3, d = y1 - y0 + g * y1, e = y3 - y0 + h * y3;
  return (u, v) => { const w = g * u + h * v + 1; return [(a * u + b * v + x0) / w, (d * u + e * v + y0) / w] };
}
/** os cantos formam um quadrilátero convexo e com área */
export function convex(q: Pt[], min = 0): boolean {
  let s = 0, area = 0; for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4], c = q[(i + 2) % 4], k = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]); area += a[0] * b[1] - b[0] * a[1]; if (Math.abs(k) < 1e-12 || (s && Math.sign(k) !== s)) return false; s = Math.sign(k) }
  return Math.abs(area) / 2 > min;
}
export const pins = (q: number[]): Pt[] => [0, 2, 4, 6].map(i => [q[i], q[i + 1]]);
/** média das cores de cada quadradinho, só no miolo e sem os extremos (poeira, reflexo). null: caiu fora da imagem */
export function readCells(im: { width: number; height: number; data: Uint8ClampedArray }, ch: Chart, q: number[]): (V3 | null)[] {
  const at = quadMap(pins(q).map(([x, y]) => [x * im.width, y * im.height] as Pt)), N = 17;
  return ch.cells.map(c => {
    const S: number[][] = [[], [], []];
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const [x, y] = at(c.x + ((i + .5) / N - .5) * c.w * .5, c.y + ((j + .5) / N - .5) * c.h * .5), X = Math.floor(x), Y = Math.floor(y); if (!(X >= 0 && Y >= 0 && X < im.width && Y < im.height)) return null;
      const o = (Y * im.width + X) * 4; for (let k = 0; k < 3; k++) S[k].push(im.data[o + k] / 255);
    }
    return S.map(v => { v.sort((a, b) => a - b); const t = Math.floor(v.length * .2), m = v.slice(t, v.length - t); return m.reduce((a, b) => a + b, 0) / m.length }) as V3;
  });
}

// ---------- correção ----------
/** curva crescente que passa pelos pontos [x, y, …]. Fora deles, vai com a mesma inclinação e chega macia a 0 e a 1: nada estoura antes da hora */
export function curveOf(k: number[]): (x: number) => number {
  const n = k.length / 2, X = Array.from({ length: n }, (_, i) => k[i * 2]), Y = Array.from({ length: n }, (_, i) => k[i * 2 + 1]), s = X.slice(1).map((x, i) => (Y[i + 1] - Y[i]) / (x - X[i]));
  const m = n === 1 ? [Y[0] / X[0]] : X.map((_, i) => { if (!i) return s[0]; if (i === n - 1) return s[n - 2]; const a = s[i - 1], b = s[i]; if (a * b <= 0) return 0; const h0 = X[i] - X[i - 1], h1 = X[i + 1] - X[i], p = 2 * h1 + h0, r = h1 + 2 * h0; return (p + r) / (p / a + r / b) });
  const end = (u: number, slope: number) => { const g = Math.min(60, Math.max(.05, slope)); return g * u / (1 + (g - 1) * u) }, top = X[n - 1], yt = Y[n - 1];
  return x => {
    if (x <= 0) return 0; if (x >= 1) return 1;
    if (x < X[0]) return Y[0] * (1 - end((X[0] - x) / X[0], m[0] * X[0] / Y[0]));
    if (x >= top) return yt + (1 - yt) * end((x - top) / (1 - top), m[n - 1] * (1 - top) / (1 - yt));
    let i = 0; while (i < n - 2 && x >= X[i + 1]) i++; const h = X[i + 1] - X[i], u = (x - X[i]) / h, u2 = u * u, u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * Y[i] + (u3 - 2 * u2 + u) * h * m[i] + (3 * u2 - 2 * u3) * Y[i + 1] + (u3 - u2) * h * m[i + 1];
  };
}
/** a correção numa cor de tela (0 a 1), em luz linear, ainda sem limitar */
function solver(F: Pick<Check, 'c' | 'm'>) {
  const f = F.c.map(curveOf), [rg, rb, gr, gb, br, bg] = F.m;
  return (r: number, g: number, b: number): V3 => { const R = lin(f[0](r)), G = lin(f[1](g)), B = lin(f[2](b)); return [R + rg * (G - R) + rb * (B - R), G + gr * (R - G) + gb * (B - G), B + br * (R - B) + bg * (G - B)] };
}
const usable = (c: V3 | null): c is V3 => !!c && c.every(v => v > .012 && v < .985);
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / Math.max(1, v.length), mid = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1] || 0;
/** peso de cada ponto pelo quanto ele destoa dos outros: um quadradinho fora do padrão (cartela imitação, reflexo, dedo) quase não conta */
const trust = (res: number[], floor: number) => { const k = Math.max(floor, 2 * mid(res)); return res.map(r => 1 / (1 + (r / k) ** 2) ** 2) };
/** mínimos quadrados: base[i] . x = y[i], com peso e um puxão `pull` para o valor `rest` */
function fitTo(base: number[][], y: number[], w: number[], pull: number[], rest: number[]): number[] {
  const n = rest.length, A = Array.from({ length: n }, (_, i) => [...Array.from({ length: n }, (_, j) => i === j ? pull[i] : 0), pull[i] * rest[i]]);
  base.forEach((b, r) => { for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) A[i][j] += w[r] * b[i] * b[j]; A[i][n] += w[r] * b[i] * y[r] } });
  for (let i = 0; i < n; i++) { let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r; [A[i], A[p]] = [A[p], A[i]]; const d = A[i][i] || 1e-12; for (let r = 0; r < n; r++) if (r !== i) { const f = A[r][i] / d; for (let c = i; c <= n; c++) A[r][c] -= f * A[i][c] } }
  return A.map((r, i) => r[n] / (r[i] || 1e-12));
}
function robust(base: number[][], y: number[], w: number[], pull: number[], rest: number[], floor: number): number[] {
  let k = w, x = rest; for (let n = 0; n < 12; n++) { x = fitTo(base, y, k, pull, rest); const t = trust(base.map((b, i) => Math.abs(b.reduce((a, v, j) => a + v * x[j], 0) - y[i])), floor); k = w.map((v, i) => v * t[i]) } return x;
}
const KX = [.06, .14, .24, .36, .5, .64, .78, .9];
/** pontos de uma curva lisa, sempre crescentes, nos instantes de KX entre a e b */
function points(f: (x: number) => number, a: number, b: number): number[] {
  const o: number[] = []; let last = 0; for (const x of KX) { if (x < a || x > b) continue; const y = Math.min(.985, Math.max(last + .004, f(x))); if (y >= .985 && o.length) break; o.push(x, +y.toFixed(5)); last = y } return o;
}
export type Bad = 'out' | 'light' | 'match' | 'gray';
/** acha a correção a partir das cores lidas. Sem `tone`, só a cor muda: o brilho e o contraste do vídeo ficam. Texto: por que não deu ('out' fora da imagem, 'light' claro ou escuro demais, 'match' não parece essa cartela, 'gray' os cinzas não têm o brilho dela) */
export function solve(ch: Chart, seen: (V3 | null)[], tone = false): Omit<Check, 'k' | 'q' | 's' | 't'> & { /** quadradinhos estourados ou sem luz, que ficaram de fora */ lost: number } | Bad {
  if (seen.some(s => !s)) return 'out';
  const L = ch.cells.map((c, i) => ({ lab: c.lab, ref: labLin(c.lab).map(v => Math.max(0, v)) as V3, s: seen[i]! })).filter(c => usable(c.s)), lost = seen.length - L.length;
  const N = L.filter(o => ch.wb || Math.hypot(o.lab[1], o.lab[2]) < 3.5).sort((a, b) => a.lab[0] - b.lab[0]); if (N.length < (ch.wb ? 1 : 3)) return 'light';
  if (!ch.wb) { // os cinzas têm de clarear na ordem da cartela
    let up = 0, all = 0; for (const a of N) for (const b of N) if (a.lab[0] - b.lab[0] > 3) { all++; if (LUM(a.s) > LUM(b.s)) up++ } const Y = N.map(o => LUM(o.s)); if (!all || up < all * .9 || Math.max(...Y) - Math.min(...Y) < .08) return 'match';
  }
  // balanço de branco: em cada canal, um ganho e um expoente em luz linear, lisos, para os cinzas ficarem neutros com o brilho que têm (ou com a cor de fábrica deles)
  const wb = [0, 1, 2].map(k => {
    const x = N.map(o => Math.log(lin(o.s[k]))), y = N.map(o => Math.log(LUM(o.s.map(lin)) * (ch.wb ? 1 : o.ref[k] / LUM(o.ref)))), [a, b] = robust(x.map(v => [1, v]), y, N.map(o => enc(LUM(o.s.map(lin))) ** 2), [1e-6, N.length * .05], [0, 1], .04) /* o escuro pesa menos: nele, um nível de ruído já parece cor */;
    return (v: number) => enc(Math.exp(a + Math.min(1.35, Math.max(.7, b)) * Math.log(lin(Math.max(.001, v)))));
  });
  // brilho e contraste: uma curva só para os três canais, também lisa
  let T = (v: number) => v; const lum = (o: { s: V3 }) => enc(LUM(o.s.map((v, k) => lin(wb[k](v)))));
  if (tone && !ch.wb) {
    const x = N.map(lum), y = N.map(o => enc(LUM(o.ref))), deg = N.length > 7 ? 4 : 3, base = x.map(v => Array.from({ length: deg }, (_, i) => v ** i)), C = robust(base, y, N.map(() => 1), Array.from({ length: deg }, (_, i) => i > 1 ? 1e-4 : 1e-7), Array.from({ length: deg }, (_, i) => i === 1 ? 1 : 0), .02), f = (v: number) => C.reduce((a, c, i) => a + c * v ** i, 0);
    if (Math.max(...x.map((v, i) => Math.abs(f(v) - y[i]))) > .065) return 'gray';
    const lo = Math.min(...x), hi = Math.max(...x), at = (v: number) => (f(v + .005) - f(v - .005)) / .01; // fora dos cinzas lidos, segue reto
    T = v => v < lo ? f(lo) + Math.max(.1, at(lo)) * (v - lo) : v > hi ? f(hi) + Math.max(.1, at(hi)) * (v - hi) : f(v);
  }
  // os três canais usam os mesmos pontos: se um perdesse um ponto no escuro, a sombra ganharia cor
  const S = N.flatMap(o => o.s), one = N.length < 3 || !tone, c = [0, 1, 2].map(k => points(v => T(wb[k](v)), one ? 0 : Math.min(...S) - .1, one ? 1 : Math.max(...S) + .1)); if (c.some(k => k.length < 2)) return 'match';
  if (ch.wb) return { c, m: [0, 0, 0, 0, 0, 0], e: [0, 0], lost, r: 1 };
  // cada cor é comparada com a de fábrica no mesmo brilho, a não ser que o brilho também siga a cartela
  const f = c.map(curveOf), whole = L.filter(o => N.includes(o) || Math.min(...o.s) > .05), G = (whole.length > N.length + 4 ? whole : L).map(o => { const g = o.s.map((v, k) => lin(f[k](v))), n = tone ? 1 : LUM(g) / Math.max(1e-3, LUM(o.ref)); return { g, r: o.ref.map(v => v * n), w: 1 / (.03 + LUM(g)), s: o.s, n } });
  // cada linha da matriz soma 1, para os cinzas não saírem do lugar; o peso puxa para "não mexer" quando as cores não bastam
  let t = G.map(() => 1), m = [0, 0, 0, 0, 0, 0];
  for (let n = 0; n < 12; n++) {
    m = [0, 1, 2].flatMap(k => { const [i, j] = [0, 1, 2].filter(q => q !== k); return fitTo(G.map(({ g, w }) => [w * (g[i] - g[k]), w * (g[j] - g[k])]), G.map(({ g, r, w }) => w * (r[k] - g[k])), t, [.08, .08], [0, 0]).map(v => +Math.min(1.5, Math.max(-1.5, v)).toFixed(5)) });
    const go = solver({ c, m }); t = trust(G.map(({ r, w, s }) => { const o = go(...s); return Math.hypot(...o.map((v, k) => (v - r[k]) * w)) }), .08);
  }
  const near = (v: number[]) => linLab(v.map(x => Math.min(1, Math.max(0, x)))), goal = G.map(o => near(o.r)), err = (k: number[]) => { const go = solver({ c, m: k }); return mean(G.map((o, i) => deltaE(near(go(...o.s)), goal[i]))) };
  // a matriz só mexe o quanto prova que ajuda além do balanço de branco: numa cartela imitação, ou com as cores estouradas, ela inventaria tons de pele
  const e0 = mean(G.map((o, i) => deltaE(linLab(o.s.map(lin)), goal[i]))), plain = err([0, 0, 0, 0, 0, 0]), sure = Math.min(1, Math.max(0, (1 - err(m) / Math.max(1e-6, plain)) * 2.5 - .15)); m = m.map(v => +(v * sure).toFixed(5)); const e1 = err(m);
  return e1 > 10 ? 'match' : { c, m, e: [+e0.toFixed(2), +e1.toFixed(2)], lost, r: plain < 1 ? 1 : +sure.toFixed(2) };
}
/** os mesmos cantos com a cartela girada um quarto de volta */
export const turn = (q: number[]) => [...q.slice(2), ...q.slice(0, 2)];
/** os mesmos cantos com a cartela vista num espelho (selfie, câmera frontal) */
export const mirror = (q: number[]) => [q[2], q[3], q[0], q[1], q[6], q[7], q[4], q[5]];
/** lê a cartela na imagem e corrige. Se ela estiver de lado, de cabeça para baixo ou espelhada, acha a posição certa sozinha */
export function calibrate(im: { width: number; height: number; data: Uint8ClampedArray }, k: string, q: number[], tone = false): { fit: Check; lost: number } | Bad {
  const ch = CHARTS[k]; let best: { fit: Check; lost: number } | null = null, why: Bad = 'match', p = q;
  for (let i = 0; i < (ch.wb ? 1 : 8); i++, p = i === 4 ? mirror(q) : turn(p)) {
    const seen = readCells(im, ch, p), r = solve(ch, seen, tone); if (typeof r === 'string') { if (!i || r !== 'match') why = r; if (r === 'out') break; continue }
    const { lost, ...f } = r; if (!best || f.e[1] < best.fit.e[1]) best = { fit: { k, q: p.map(v => +v.toFixed(5)), ...f, s: seen.flatMap(v => v!.map(x => +(x * 255).toFixed(1))), t: tone && !ch.wb }, lost };
  }
  return best || why;
}
/** refaz a conta com as cores já lidas, ligando ou desligando o brilho */
export function retone(F: Check, tone: boolean): Check | null { const S: V3[] = []; for (let i = 0; i < F.s.length; i += 3) S.push([F.s[i] / 255, F.s[i + 1] / 255, F.s[i + 2] / 255]); const r = solve(CHARTS[F.k], S, tone); if (typeof r === 'string') return null; const { lost: _, ...f } = r; return { ...F, ...f, t: tone } }
/** a cartela escolhida é a original, mas os quadradinhos são os do cartão numerado (os cinzas só batem com ele, ou as cores batem bem mais): a correção refeita com ele, ou null */
export function lookalike(F: Check): Check | null {
  if (!F.k.startsWith('cc24')) return null; const N = { ...F, k: 'num24' }, n = retone(N, false), o = retone(F, false); if (!n || !o) return null;
  return (!retone(F, true) && retone(N, true)) || (o.e[1] > 2 && n.e[1] < o.e[1] * .92) ? n : null;
}
/** confere uma correção que veio de um arquivo; null se não presta */
export function normCheck(v: any): Check | null {
  const nums = (a: any, n0: number, n1: number, lim: number): a is number[] => Array.isArray(a) && a.length >= n0 && a.length <= n1 && a.every(x => typeof x === 'number' && Math.abs(x) <= lim);
  if (!v || typeof v !== 'object' || !Object.hasOwn(CHARTS, v.k) || !nums(v.q, 8, 8, 10) || !nums(v.m, 6, 6, 1.5) || !nums(v.s, CHARTS[v.k].cells.length * 3, CHARTS[v.k].cells.length * 3, 255) || !Array.isArray(v.c) || v.c.length !== 3) return null;
  for (const c of v.c) { if (!nums(c, 2, 80, 1) || c.length % 2) return null; for (let i = 0; i < c.length; i += 2) if (!(c[i] > 0 && c[i] < 1 && c[i + 1] > 0 && c[i + 1] < 1) || (i && !(c[i] > c[i - 2] && c[i + 1] >= c[i - 1]))) return null }
  return { k: v.k, q: [...v.q], c: v.c.map((c: number[]) => [...c]), m: [...v.m], e: nums(v.e, 2, 2, 1000) ? [v.e[0], v.e[1]] : [0, 0], s: [...v.s], t: !!v.t, r: typeof v.r === 'number' && v.r >= 0 && v.r <= 1 ? v.r : 1 };
}

/** o cubo da correção, com um número próprio. Clipes com a mesma correção usam o mesmo */
export interface Baked { id: number; cube: Cube }
const baked = new Map<string, Baked>(), known = new WeakMap<object, Baked>(); let made = 0;
export function bake(F: Check): Baked {
  let b = known.get(F); if (b) return b; const key = JSON.stringify([F.c, F.m]); b = baked.get(key);
  if (!b) {
    const n = 33, data = new Float32Array(n ** 3 * 4), go = solver(F); for (let i = 0; i < n ** 3; i++) { const v = go(i % n / (n - 1), Math.floor(i / n) % n / (n - 1), Math.floor(i / n / n) / (n - 1)); data.set([enc(v[0]), enc(v[1]), enc(v[2]), 1], i * 4) }
    if (baked.size > 15) baked.delete(baked.keys().next().value!); baked.set(key, b = { id: ++made, cube: { n, data, min: [0, 0, 0], max: [1, 1, 1] } });
  }
  known.set(F, b); return b;
}
