// Confere a cartela de cor: desenha cartelas com defeitos conhecidos (luz, contraste, saturação, perspectiva) e mede o quanto a correção chega perto.
import { bake, calibrate, CHARTS, convex, curveOf, deltaE, labLin, linLab, normCheck, pins, Pt, quadMap, lookalike, mirror, retone, solve, turn } from '../src/engine/checker';
import { normProject, mk } from '../src/engine/model';
import { isGraded } from '../src/engine/grade';

let bad = 0; const ok = (v: boolean, s: string) => { if (v) console.log('ok   ' + s); else { bad++; console.error('FALHOU ' + s) } }, eq = (a: number, b: number, e = 1e-3) => Math.abs(a - b) < e;
const enc = (v: number) => v <= 0 ? 0 : v >= 1 ? 1 : v <= .0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - .055, W = 960, H = 540;
type Cam = (c: number[], x: number, y: number) => number[];
let sd = 7; const rnd = () => (sd = sd * 16807 % 2147483647) / 2147483647 - .5;
/** quadro com a cartela no quadrilátero q, vista pela câmera cam. O fundo é um cinza com textura */
function shot(k: string, q: number[], cam: Cam) {
  const data = new Uint8ClampedArray(W * H * 4), at = quadMap(pins(q).map(([x, y]) => [x * W, y * H] as Pt));
  const put = (x: number, y: number, c: number[]) => { const o = (y * W + x) * 4, v = cam(c, x / W, y / H); for (let i = 0; i < 3; i++) data[o + i] = Math.round(v[i] * 255 + rnd() * 5); data[o + 3] = 255 };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) put(x, y, [.03, .03, .03]);
  for (const c of CHARTS[k].cells) { const l = labLin(c.lab).map(v => Math.max(0, v)), n = Math.ceil(Math.max(W, H) * Math.max(c.w, c.h)); for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) { const [x, y] = at(c.x + (i / n - .5) * c.w, c.y + (j / n - .5) * c.h); if (x >= 0 && y >= 0 && x < W && y < H) put(x | 0, y | 0, l) } }
  return { width: W, height: H, data };
}
const mat = (c: number[], s: number) => { const l = .2126 * c[0] + .7152 * c[1] + .0722 * c[2]; return c.map(v => l + (v - l) * s) };
const CAMS: Record<string, Cam> = {
  'luz quente e escura': c => [c[0] * .8, c[1] * .55, c[2] * .3].map(enc), 'luz fria': c => [c[0] * .5, c[1] * .68, c[2] * .85].map(enc),
  'pouca saturação': c => mat(c, .6).map(v => enc(v * .85)), 'gravação em log': c => mat(c, .7).map((v, i) => .12 + .25 * Math.log10(1 + 60 * v * [1.05, .95, .8][i])), 'luz desigual': (c, x) => c.map((v, i) => enc(v * [.75, .65, .5][i] * (1 - .25 * x))),
};
const Q = [.2, .15, .78, .2, .82, .83, .17, .78]; // em perspectiva

ok(eq(deltaE([50, 2.6772, -79.7751], [50, 0, -82.7485]), 2.0425) && eq(deltaE([50, 2.5, 0], [73, 25, -18]), 27.1492) && eq(deltaE([22.7233, 20.0904, -46.694], [23.0331, 14.973, -42.5619]), 2.0373), 'CIEDE2000 bate com os valores de referência');
ok(linLab(labLin([51, 20, -30])).every((v, i) => eq(v, [51, 20, -30][i], .01)) && labLin([100, 0, 0]).every(v => eq(v, 1)), 'Lab e sRGB vão e voltam');
{ const f = quadMap(pins(Q)); ok([[0, 0], [1, 0], [1, 1], [0, 1]].every(([u, v], i) => { const p = f(u, v); return eq(p[0], Q[i * 2]) && eq(p[1], Q[i * 2 + 1]) }), 'a grade cai nos quatro cantos'); ok(convex(pins(Q)) && !convex(pins([0, 0, 1, 1, 1, 0, 0, 1])), 'cantos cruzados são recusados') }
for (const [k, c] of Object.entries(CHARTS)) ok(c.cells.length === ({ cc24: 24, cc24old: 24, sg: 140, sgold: 140, spy24: 24, spy48: 48, spyph: 48, bw3: 3, gray: 1, num24: 24 } as any)[k] && c.cells.every(p => p.lab.length === 3 && p.lab.every(isFinite) && p.x - p.w / 2 > -1e-9 && p.x + p.w / 2 < 1 + 1e-9), `${k}: grade completa`);
for (const k in CHARTS) if (!CHARTS[k].wb) for (const n in CAMS) for (const tone of [false, true]) {
  const r = calibrate(shot(k, Q, CAMS[n]), k, Q, tone); if (typeof r === 'string') { ok(false, `${k}, ${n}${tone ? ', com brilho' : ''}: ${r}`); continue }
  ok(r.fit.e[1] < (k === 'num24' ? 3.6 : 3.2) /* o cartão numerado tem cores mais fortes, que o log de 8 bits aperta mais */ && r.fit.e[1] < r.fit.e[0] * .5 && !!normCheck(r.fit), `${k}, ${n}${tone ? ', com brilho' : ''}: erro ${r.fit.e[0]} → ${r.fit.e[1]}`);
}
{ const im = shot('cc24', Q, CAMS['luz fria']), a = calibrate(im, 'cc24', Q) as any; for (const [q, s] of [[turn(turn(Q)), 'de cabeça para baixo'], [turn(Q), 'de lado'], [mirror(Q), 'num espelho'], [turn(mirror(Q)), 'num espelho e de lado']] as const) { const r = calibrate(im, 'cc24', q) as any; ok(r.fit?.q.join() === a.fit.q.join(), `cartela ${s}: acha a posição`) }
  ok(calibrate(im, 'spy24', Q) === 'match' && calibrate(im, 'sg', Q) === 'match', 'cartela errada é recusada'); ok(calibrate(im, 'cc24', Q.map((v, i) => i % 2 ? v : v - .3)) === 'out', 'grade fora da imagem é recusada'); ok(typeof calibrate(im, 'cc24', [.02, .02, .1, .02, .1, .1, .02, .1]) === 'string', 'fundo liso é recusado') }
{ const r = calibrate(shot('cc24', Q, c => c.map(v => enc(v * 1.25))), 'cc24', Q) as any; ok(r.lost > 0 && r.fit.e[1] < 4, `branco estourado fica de fora (${r.lost}), erro ${r.fit?.e[1]}`) ; ok(calibrate(shot('cc24', Q, () => [1, 1, 1]), 'cc24', Q) === 'light', 'cartela toda estourada é recusada') }
{ // cartão imitação filmado por um celular: cores lidas de verdade. A primeira versão escurecia tudo e deixava a pele rosa
  const S = '156 115 88 241 197 151 116 183 227 105 151 67 200 224 233 128 255 219 255 180 70 87 130 243 255 107 130 119 90 146 184 250 23 255 215 20 31 61 200 99 210 109 255 44 66 255 249 7 255 101 212 34 189 229 249 255 254 218 237 226 208 231 223 155 173 168 118 130 127 48 50 47'.split(' ').map(Number), seen = CHARTS.cc24.cells.map((_, i) => S.slice(i * 3, i * 3 + 3).map(v => v / 255) as [number, number, number]);
  const r = solve(CHARTS.cc24, seen) as any, C = bake({ ...r, k: 'cc24' }).cube, n = C.n, at = (c: number[]) => { const p = c.map(v => Math.round(v / 255 * (n - 1))), o = (p[0] + p[1] * n + p[2] * n * n) * 4; return { i: p.map(v => v / (n - 1)), o: [C.data[o], C.data[o + 1], C.data[o + 2]] } }, L = (c: number[]) => .2126 * c[0] + .7152 * c[1] + .0722 * c[2];
  const skin = at([217, 158, 130]), wall = at([176, 180, 160]); ok(Math.abs(L(skin.o) - L(skin.i)) < .05 && Math.abs(L(wall.o) - L(wall.i)) < .05, 'cartão imitação: o brilho fica'); ok(skin.o[0] > skin.o[1] && skin.o[1] > skin.o[2], 'cartão imitação: a pele não fica rosa'); ok(r.m.every((v: number) => Math.abs(v) < .05) && r.r < .5, 'cartão imitação: as cores quase não mudam, e o painel avisa');
  const g = r.c.map((k: number[], i: number) => curveOf(k)(seen[21][i])); ok(Math.max(...g) - Math.min(...g) < .02, `cartão imitação: o cinza fica neutro (${g.map((v: number) => v.toFixed(3)).join(' ')})`); ok(solve(CHARTS.cc24, seen, true) === 'gray', 'cartão imitação: o brilho dele é recusado');
}
{ // o cartão de 001 a 024 em cinco gravações de verdade: com a cartela dele, o brilho é aceito e os vídeos ficam parecidos entre si
  const V: Record<string, string> = {
    celular: '156 116 88 241 198 152 117 183 227 105 152 68 200 224 233 127 255 220 255 182 69 87 132 242 255 108 130 118 90 147 184 251 22 255 216 22 31 63 201 99 210 111 255 44 68 255 250 8 255 103 213 33 190 229 250 255 254 219 238 227 208 232 225 154 173 169 117 130 127 48 51 46',
    log: '162 142 127 205 186 168 163 177 188 146 150 127 192 195 196 180 200 195 227 183 141 144 164 192 212 168 155 145 139 151 192 194 153 221 190 142 97 130 171 161 174 154 203 147 124 216 203 158 205 172 181 141 176 192 218 217 212 204 203 198 198 200 197 172 173 171 149 150 147 118 115 109',
    mlog: '142 113 97 204 170 142 141 158 191 121 131 98 189 190 203 158 202 201 222 135 2 111 125 192 206 107 85 120 103 131 179 195 83 220 167 16 62 80 161 132 164 134 186 48 1 216 198 30 197 122 162 88 155 194 219 218 220 201 198 201 195 195 199 156 155 160 126 125 130 62 59 61',
    preset: '99 82 78 150 124 114 98 109 146 85 93 77 137 138 160 117 150 155 179 105 28 78 83 148 156 83 83 82 71 95 130 148 90 171 124 5 54 59 124 97 120 104 138 50 5 168 155 68 145 88 128 74 108 148 176 174 186 156 154 164 149 148 160 113 112 123 91 91 98 35 30 32',
    es3: '81 47 38 178 133 114 77 119 175 51 77 27 140 154 181 76 168 162 221 116 32 50 80 189 201 74 105 67 44 100 124 173 1 210 145 2 4 25 141 60 128 66 190 33 43 195 188 1 190 77 169 5 123 180 185 190 202 164 169 181 155 164 179 111 116 131 74 78 97 34 36 42',
  };
  const look = (C: any, c: number[]) => { const n = C.n, b = c.map(v => Math.min(n - 2, Math.floor(v * (n - 1)))), f = c.map((v, i) => v * (n - 1) - b[i]), o = [0, 0, 0]; for (let h = 0; h < 8; h++) { const d = [h & 1, h >> 1 & 1, h >> 2], w = d.reduce((m, v, i) => m * (v ? f[i] : 1 - f[i]), 1), at = ((b[0] + d[0]) + (b[1] + d[1]) * n + (b[2] + d[2]) * n * n) * 4; for (let k = 0; k < 3; k++) o[k] += w * C.data[at + k] } return o }; // como a placa de vídeo lê o cubo
  const ln = (v: number) => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4, was: any[] = [], now: any[] = [];
  for (const n in V) {
    const s = V[n].split(' ').map(Number), seen = CHARTS.num24.cells.map((_, i) => s.slice(i * 3, i * 3 + 3).map(v => v / 255) as [number, number, number]), F: any = { k: 'cc24', q: Q, s, t: false, ...(solve(CHARTS.cc24, seen) as any) }, L = lookalike(F), r = solve(CHARTS.num24, seen, true) as any;
    ok(L?.k === 'num24' && !L.t && !!normCheck(L), `${n}: o cartão é reconhecido`); ok(r.e?.[1] < 5, `${n}: com brilho, erro ${r.e?.[1] ?? r}`); if (typeof r === 'string') continue;
    was.push(seen.map(c => linLab(c.map(ln)))); now.push(seen.map(c => linLab(look(bake(r).cube, c).map(ln))));
  }
  const gap = (A: any[]) => { let t = 0, k = 0; for (let i = 0; i < A.length; i++) for (let j = 0; j < i; j++) for (let p = 0; p < 24; p++) { t += deltaE(A[i][p], A[j][p]); k++ } return t / k }; ok(gap(now) < 6.5 && gap(now) < gap(was) * .4, `cinco câmeras: diferença entre os vídeos ${gap(was).toFixed(1)} → ${gap(now).toFixed(1)}`);
  const g = shot('cc24', Q, CAMS['luz fria']); ok(lookalike((calibrate(g, 'cc24', Q) as any).fit) === null, 'um ColorChecker de verdade não é confundido com o cartão');
}
{ // o mesmo cartão no iPhone: um clipe com o balanço de branco certo e outro errado de propósito, os dois num espelho
  const T = { errado: '148 95 82 225 154 127 140 158 199 124 133 79 197 187 199 141 203 179 245 110 58 104 115 209 239 88 109 124 87 130 185 202 45 240 147 33 50 62 157 124 164 104 223 42 60 228 185 22 228 94 164 61 159 209 199 180 176 191 175 174 192 177 179 161 149 152 119 110 112 30 23 25', certo: '101 71 57 192 139 110 101 133 175 82 103 54 161 171 182 108 184 164 239 113 41 78 103 199 221 82 99 84 66 102 153 188 33 224 143 17 30 61 170 94 152 90 201 39 53 218 193 2 204 88 157 33 133 182 208 214 210 182 184 182 174 178 180 127 131 133 89 91 94 22 22 25' }, ln = (v: number) => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
  for (const [n, t] of Object.entries(T)) {
    const s = t.split(' ').map(Number), seen = CHARTS.num24.cells.map((_, i) => s.slice(i * 3, i * 3 + 3).map(v => v / 255) as [number, number, number]), r = solve(CHARTS.num24, seen) as any, f = r.c.map(curveOf);
    const tint = Math.max(...[18, 19, 20, 21, 22].map(i => { const g = linLab(seen[i].map((v, k) => ln(f[k](v)))); return Math.hypot(g[1], g[2]) })), raw = Math.max(...[18, 19, 20, 21, 22].map(i => { const g = linLab(seen[i].map(ln)); return Math.hypot(g[1], g[2]) }));
    ok(r.e[1] < 3 && tint < 3.5 && tint < raw * .6, `iPhone, balanço ${n}: cor nos cinzas ${raw.toFixed(1)} → ${tint.toFixed(1)}, erro ${r.e[1]}`); ok(!!lookalike({ k: 'cc24', q: Q, s, t: false, ...(solve(CHARTS.cc24, seen) as any) }), `iPhone, balanço ${n}: o cartão é reconhecido`);
  }
}
{ const im = shot('cc24', Q, CAMS['gravação em log']), a = calibrate(im, 'cc24', Q) as any, b = calibrate(im, 'cc24', Q, true) as any; ok(retone(a.fit, true)?.e[1] === b.fit.e[1] || Math.abs(retone(a.fit, true)!.e[1] - b.fit.e[1]) < .05, 'ligar o brilho depois dá na mesma') }
for (const k of ['gray', 'bw3']) { const r = calibrate(shot(k, Q, CAMS['luz quente e escura']), k, Q) as any, f = r.fit.c.map(curveOf), v = CAMS['luz quente e escura'](labLin([50, 0, 0]), 0, 0), o = f.map((g: any, i: number) => g(v[i])); ok(Math.max(...o) - Math.min(...o) < .012, `${k}: o cinza fica neutro`); ok(f.every((g: any) => g(0) === 0 && g(1) === 1), `${k}: preto e branco puros ficam`) }
{ const r = calibrate(shot('cc24', Q, CAMS['luz quente e escura']), 'cc24', Q) as any, C = bake(r.fit), n = C.cube.n, f = r.fit.c.map(curveOf); ok(C === bake(JSON.parse(JSON.stringify(r.fit))), 'a mesma correção usa o mesmo cubo');
  ok(f.every((g: any) => { let p = -1; for (let i = 0; i <= 500; i++) { const y = g(i / 500); if (!(y >= p && y <= 1)) return false; p = y } return true }), 'as curvas só sobem, sem estourar'); ok([0, 1, 2].every(i => C.cube.data[i] === 0 && C.cube.data[(n ** 3 - 1) * 4 + i] === 1), 'preto continua preto e branco continua branco');
  const c = mk('video', { media: 'm', start: 0, dur: 2 }, 100, 100); ok(!isGraded(c), 'sem correção o vídeo não passa pela cor'); c.p.chk = r.fit; c.p.chkMix = 5; const P = normProject({ clips: [c], media: {} } as any); ok(!!P.clips[0].p.chk && P.clips[0].p.chkMix === 1 && isGraded(P.clips[0]), 'a correção é guardada no projeto');
  ok([{}, { ...r.fit, k: 'constructor' }, { ...r.fit, c: [[.5, .2, .3, .4], r.fit.c[1], r.fit.c[2]] }, { ...r.fit, m: [1, 2] }, 'x', { ...r.fit, q: [NaN] }].every(v => normCheck(v) === null), 'correção estragada no arquivo é descartada') }
console.log(bad ? `${bad} falhas` : 'color checker checks passed'); process.exit(bad ? 1 : 0);
