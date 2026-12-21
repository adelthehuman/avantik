// Grão de filme em 8, 16 e 35 mm. A emulsão é a mesma: quanto menor o quadro do filme, mais ele é ampliado e maior o grão.
// Duas texturas de tamanhos diferentes, cada uma num lugar sorteado a cada quadro do filme, se somam: nada desliza nem se repete à vista.
// Tudo depende só do instante, então a prévia e a exportação desenham o mesmo grão.
import { clamp } from './model';
import { hash32, sample } from './count';

export type Gauge = '35' | '16' | '8';
/** ampliação em relação ao 35 mm (larguras de cerca de 25, 12,5 e 5,8 mm), e contraste do grão */
export const GAUGES: Record<Gauge, { name: string; mag: number; amp: number }> = {
  35: { name: '35 mm', mag: 1, amp: .34 }, 16: { name: '16 mm', mag: 2, amp: .5 }, 8: { name: '8 mm', mag: 4.3, amp: .78 },
};
export const gaugeOf = (k: unknown): Gauge => k === '8' || k === '16' ? k : '35';
/** lado da primeira textura, em degraus. A segunda tem cerca de 3/4 dele: com tamanhos diferentes, a soma demora a se repetir */
const SIDES = [512, 384, 256, 192, 128, 96, 64, 48, 32, 24];
/** raio do grão de 35 mm num projeto de 1080 de altura, em pixels */
const BASE_R = .62;

/** ruído gaussiano sem costura, com o grão num só tamanho: borrado em `r` e sem as manchas grandes. RGB independentes, média 128, desvio 40 */
export function grainTile(n: number, r: number, seed: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(n * n * 4).fill(255); let s = hash32(seed) || 1; const rnd = () => { s = Math.imul(s ^ (s >>> 15), 0x2c1b3c6d); s = (s + 0x6d2b79f5) | 0; return ((Math.imul(s ^ (s >>> 13), 0x297a2d39) ^ (s >>> 16)) >>> 0) / 4294967296 };
  const blur = (a: Float32Array, R: number) => { // duas passadas, dando a volta na borda
    const w = Math.max(1, Math.ceil(R * 3)), K = Array.from({ length: 2 * w + 1 }, (_, i) => Math.exp(-((i - w) ** 2) / (2 * R * R))), sum = K.reduce((x, y) => x + y), b = new Float32Array(n * n), c = new Float32Array(n * n);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { let v = 0; for (let k = -w; k <= w; k++) v += K[k + w] * a[y * n + (x + k + n) % n]; b[y * n + x] = v / sum }
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { let v = 0; for (let k = -w; k <= w; k++) v += K[k + w] * b[((y + k + n) % n) * n + x]; c[y * n + x] = v / sum }
    return c;
  };
  for (let ch = 0; ch < 3; ch++) {
    const a = new Float32Array(n * n); for (let i = 0; i < a.length; i++) a[i] = rnd() + rnd() + rnd() - 1.5;
    const f = blur(a, r), g = blur(f, r * 2.2); let q = 0; for (let i = 0; i < f.length; i++) { f[i] -= .8 * g[i]; q += f[i] * f[i] } const k = 40 / Math.sqrt(q / f.length);
    for (let i = 0; i < f.length; i++) out[i * 4 + ch] = 127.5 + f[i] * k;
  }
  return out;
}
const urls = new Map<string, string>();
/** a textura como imagem. O raio vem em degraus de 0,1, para clipes parecidos usarem a mesma */
export function grainUrl(i: number, n: number, r: number): string {
  const key = [i, n, r.toFixed(1)].join('|'), hit = urls.get(key); if (hit) return hit;
  const cv = document.createElement('canvas'); cv.width = cv.height = n; const x = cv.getContext('2d')!, d = x.createImageData(n, n); d.data.set(grainTile(n, r, 0x51ed + i * 7919)); x.putImageData(d, 0, 0);
  const u = cv.toDataURL(); urls.set(key, u); return u;
}

export interface FilmOpts { gauge: unknown; amount: number; size: number; color: number; /** os do projeto: o filme anda sempre junto com ele */ fps: number; weave: number; /** o maior tamanho do clipe, com o tamanho animado: a textura é uma só, porque trocar de imagem no meio da exportação deixaria um quadro sem grão */ top?: number }
/** o que o filtro precisa no tempo local `lt`. `ref`: lado menor do projeto sobre 1080. `side`: lado menor da camada, em pixels */
export function filmParams(o: FilmOpts, lt: number, ref: number, side: number) {
  const G = GAUGES[gaugeOf(o.gauge)], amt = clamp(+o.amount || 0, 0, 2), fps = Math.max(1, +o.fps || 30), f = Math.floor(Math.max(0, lt) * fps + .02), sz = clamp(+o.size || 1, .25, 8), big = Math.max(sz, clamp(+(o.top || 0) || sz, .25, 8)), R = BASE_R * G.mag * big * ref;
  // até 1,2 px a textura já nasce no tamanho; acima disso ela é ampliada, e o grão fica macio
  const tile = Math.round(clamp(R, .4, 1.2) * 10) / 10, most = Math.max(1, R / 1.2), zoom = most * sz / big, pick = (salt: number, n: number) => hash32(Math.imul(f + 1, 0x9e3779b1) ^ salt) % n;
  // a textura inteira tem de caber na camada em qualquer lugar sorteado (até uma vez o lado dela): o navegador corta o que passa, e a parte cortada ficaria sem grão
  const n0 = SIDES.find(n => n * most * 2 <= side) || 24, at = [n0, Math.round(n0 * .38) * 2 + 1].map((n, i) => { const w = +(n * zoom).toFixed(2); return { n, w, x: Math.round(pick(0x1f3d + i * 977, n) * zoom), y: Math.round(pick(0x6b2f + i * 1453, n) * zoom) } });
  const c = clamp(+o.color || 0, 0, 1), a = Math.sqrt(1 - c * c), off = (k: number) => +((1 - k) / 2).toFixed(4), F = (v: number) => +v.toFixed(4);
  // o vermelho serve de base para os três; a cor soma o ruído próprio do verde e do azul, sem mudar a força
  const color = `1 0 0 0 0 ${F(a)} ${F(c)} 0 0 ${off(a + c)} ${F(a)} 0 ${F(c)} 0 ${off(a + c)} 0 0 0 0 1`;
  const w = Math.max(0, +o.weave || 0) * ref, walk = (salt: number) => .6 * sample(f / fps * 2.2, salt, 1) + .4 * sample(f, salt ^ 0x3c6e, 0);
  return { f, tile, at, color, amp: F(amt * G.amp), dx: F(w * .55 * walk(0x2a51)), dy: F(w * walk(0x7d13)) };
}
/** onde o grão aparece, do preto ao branco: mais nos meios-tons, quase nada no branco */
const TONE = '0.22 0.6 0.88 1 0.96 0.84 0.66 0.42 0.16';
/** o quadro balança (por cima dele mesmo, para a borda não ficar preta), e o grão entra por último */
export const FILM_BODY = '<feOffset class="fgO" in="IN" dx="0" dy="0" result="fgo"/><feMerge result="fgI"><feMergeNode in="IN"/><feMergeNode in="fgo"/></feMerge>'
  + '<feImage class="fgA" x="0" y="0" width="512" height="512" preserveAspectRatio="none" result="fga"/><feTile in="fga" result="fgat"/><feImage class="fgB" x="0" y="0" width="389" height="389" preserveAspectRatio="none" result="fgb"/><feTile in="fgb" result="fgbt"/>'
  + '<feComposite in="fgat" in2="fgbt" operator="arithmetic" k1="0" k2="0.707" k3="0.707" k4="-0.207" result="fgs"/><feColorMatrix class="fgC" in="fgs" values="1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 0 1" result="fgc"/>'
  + `<feColorMatrix in="fgI" values="0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0 0 0 0 1" result="fgl"/><feComponentTransfer in="fgl" result="fgm"><feFuncR type="table" tableValues="${TONE}"/><feFuncG type="table" tableValues="${TONE}"/><feFuncB type="table" tableValues="${TONE}"/></feComponentTransfer>`
  + '<feComposite in="fgc" in2="fgm" operator="arithmetic" k1="1" k2="0" k3="-0.5" k4="0.5" result="fgn"/><feComposite class="fgX" in="fgI" in2="fgn" operator="arithmetic" k1="0" k2="1" k3="0" k4="0" result="fgx"/><feComposite in="fgx" in2="fgI" operator="in" result="OUT"/>';
