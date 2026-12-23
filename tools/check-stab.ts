// Conferência da estabilização, do Lock on, do limitador da mixagem e do caminho na prévia. Sem Electron.
import { follower, lockOf, motion, normLock, normStab, packLock, packStab, pyramid, smoothPath, stabAt, stabPoint, unstabPoint, zoomFor, type Move } from '../src/engine/stab';
import { dB, makeLimiter, masterGain, normMaster } from '../src/engine/master';
import { mk, normProject } from '../src/engine/model';
import { movePoint, pathTimes } from '../src/editor/path';

let failed = 0;
const ok = (c: unknown, m: string) => { if (!c) { failed++; console.error('FAIL', m) } }, near = (a: number, b: number, e: number, m: string) => ok(Math.abs(a - b) <= e, `${m} (${a} longe de ${b})`);

// ---------- uma cena inventada, vista por uma câmera que anda ----------
const W = 480, H = 270; let sd = 3; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
const blobs = Array.from({ length: 420 }, () => [rnd() * 1.6 - .8, rnd() * 1 - .5, .004 + rnd() * .02, rnd() * 200 - 100]);
const scene = (x: number, y: number) => { let v = 128; for (const [bx, by, r, a] of blobs) { const d = (x - bx) ** 2 + (y - by) ** 2; if (d < r * r * 9) v += a * Math.exp(-d / r / r) } return v };
/** quadro em que o ponto p da cena aparece em giro·tamanho·p + (x, y), em larguras */
function shoot(m: Move, extra?: (x: number, y: number) => number | null) { const g = new Uint8Array(W * H), c = Math.cos(m.a) / Math.exp(m.s), s = Math.sin(m.a) / Math.exp(m.s); for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const X = (i - (W - 1) / 2) / W, Y = (j - (H - 1) / 2) / W, e = extra?.(X, Y), x = X - m.x, y = Y - m.y; g[j * W + i] = Math.max(0, Math.min(255, e ?? scene(c * x + s * y, -s * x + c * y))) } return pyramid(g, W, H) }
const still = { x: 0, y: 0, a: 0, s: 0 }, A = shoot(still);
for (const m of [{ x: .01, y: -.006, a: .01, s: .01 }, { x: -.05, y: .03, a: -.03, s: -.02 }, { x: .0007, y: 0, a: 0, s: 0 }]) { const r = motion(A, shoot(m)); ok(r, 'achou o movimento'); if (r) { near(r.x, m.x, 2e-4, 'x'); near(r.y, m.y, 2e-4, 'y'); near(r.a, m.a, 6e-4, 'giro'); near(r.s, m.s, 6e-4, 'tamanho') } }
const other = motion(A, shoot({ x: .02, y: 0, a: 0, s: 0 }, (x, y) => Math.abs(x) < .13 && Math.abs(y) < .13 ? scene(x * 2 + .3, y * 2 + .2) : null)); near(other?.x ?? 9, .02, 4e-4, 'alguém passando na frente não muda a conta');
ok(!motion(A, pyramid(new Uint8Array(W * H).fill(90), W, H)), 'corte para uma tela lisa');

// ---------- caminho liso ----------
const N = 300, pan = (i: number) => i * .001, jit = Array.from({ length: N }, () => (rnd() - .5) * .01), pos = (i: number) => pan(i) + jit[i], L = Array.from({ length: N }, (_, i): Move | null => i ? { x: pos(i) - pos(i - 1), y: 0, a: 0, s: 0 } : null), S = packStab(30, 0, 9 / 16, L);
ok(normStab(JSON.parse(JSON.stringify(S))), 'sobrevive ao arquivo'); ok(!normStab({ ...S, n: 5 }) && !normStab({ ...S, d: '%' }), 'análise estragada é recusada');
const sm = smoothPath(S, { amount: .5, fix: false, max: 1.3 }), rough = (f: (i: number) => number) => { let v = 0; for (let i = 2; i < N; i++) v += Math.abs(f(i) - 2 * f(i - 1) + f(i - 2)); return v };
ok(rough(i => pos(i) + sm.x[i]) < rough(pos) * .03, 'o tremor sai'); near(pos(200) + sm.x[200] - pos(100) - sm.x[100], .1, .004, 'o movimento de propósito fica'); ok(sm.zoom > 1 && sm.zoom < 1.05, 'ampliação pequena ' + sm.zoom);
const fix = smoothPath(S, { amount: 1, fix: true, max: 3 }); near(pos(250) + fix.x[250], pos(20) + fix.x[20], 6e-4, 'câmera parada');
const cut = smoothPath(packStab(30, 0, 9 / 16, L.map((m, i) => i === 150 ? null : m)), { amount: 1, fix: false, max: 1.3 }); ok(Math.abs(cut.x[149]) < .02 && Math.abs(cut.x[150]) < .02, 'cada lado de um corte por si');
const P = normProject({ W: 1920, H: 1080, fps: 30, media: { m: { kind: 'video', name: 'm', w: 1920, h: 1080, dur: 10, stab: S } }, clips: [mk('video', { media: 'm', dur: 10 })] }), c = P.clips[0];
ok(stabAt(P.media.m, c, 1) === null, 'desligada por padrão'); c.p.stab = .8; c.p.stabZ = 1.02;
let bare = 0; for (let i = 0; i < N; i++) { const F = stabAt(P.media.m, c, i / 30)!; for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const [u, v] = unstabPoint(F, 9 / 16, x, y); if (u < -1e-4 || v < -1e-4 || u > 1.0001 || v > 1.0001) bare++ } } ok(!bare, 'nenhuma borda aparece, mesmo com o limite de ampliação baixo: ' + bare);
const F = stabAt(P.media.m, c, 3)!, q = unstabPoint(F, 9 / 16, ...stabPoint(F, 9 / 16, .3, .7)); near(q[0], .3, 1e-9, 'ida e volta'); near(q[1], .7, 1e-9, 'ida e volta');
near(zoomFor(.05, 0, 0, 0, 9 / 16), .5 / .45, 1e-6, 'ampliação para esconder 5% de um lado');

// ---------- Lock on ----------
const box = { x: .4, y: .45, w: .16, h: .2 }, bx = box.x - .5, by = (box.y - .5) * 9 / 16, path = (i: number): Move => ({ x: .004 * i, y: .02 * Math.sin(i / 6), a: .01 * i, s: .004 * i });
const obj = (m: Move) => (X: number, Y: number) => { const c = Math.cos(m.a) / Math.exp(m.s), s = Math.sin(m.a) / Math.exp(m.s), x = X - bx - m.x, y = Y - by - m.y, u = c * x + s * y, v = -s * x + c * y; return Math.hypot(u, v * 1.4) < .075 ? scene(u * .9 - .35, v * .9 + .3) : null }, bg = (i: number): Move => ({ x: -.002 * i, y: 0, a: 0, s: 0 });
const T = follower(shoot(still, obj(still)), box), seenAt: Move[] = [still]; ok(T.ok, 'a região tem detalhe'); for (let i = 1; i <= 40; i++) { const r = T.step(shoot(bg(i), obj(path(i)))); ok(r, 'não perde no quadro ' + i); seenAt.push(r || seenAt[i - 1]) }
near(seenAt[40].x, path(40).x, 1.2e-3, 'assunto em x'); near(seenAt[40].y, path(40).y, 1.2e-3, 'assunto em y'); near(seenAt[40].a, .4, .03, 'assunto girando'); near(seenAt[40].s, .16, .02, 'assunto crescendo');
ok(!follower(pyramid(new Uint8Array(W * H).fill(80), W, H), box).ok, 'região lisa é recusada');
c.lockOn = normLock(JSON.parse(JSON.stringify(packLock('m', 30, 0, 9 / 16, box, seenAt, [0, 40]))))!; ok(lockOf(c), 'lock guardado'); Object.assign(c.p, { lkZ: 4, lkRot: true, lkSize: true });
const where = (i: number) => stabPoint(stabAt(P.media.m, c, i / 30)!, 9 / 16, box.x + seenAt[i].x, box.y + seenAt[i].y * 16 / 9), w0 = where(0); for (const i of [7, 20, 40]) { near(where(i)[0], w0[0], 3e-4, 'preso em x, quadro ' + i); near(where(i)[1], w0[1], 3e-4, 'preso em y, quadro ' + i) }
c.p.lkMid = true; c.p.lkEdge = true; near(where(33)[0], .5, 3e-4, 'no meio'); near(where(33)[1], .5, 3e-4, 'no meio'); c.media = 'x'; ok(!lockOf(c), 'outra mídia: não vale');

// ---------- limitador ----------
const R = 48000, n = R, x = new Float32Array(n * 2); for (let i = 0; i < n; i++) x[i * 2] = x[i * 2 + 1] = Math.sin(i * .9) * (i > 20000 && i < 26000 ? 1 : .1) * .8; const y = new Float32Array(x), lim = makeLimiter(R), ceil = dB(-1); lim.run(y, y.subarray(1), y, y.subarray(1), n, dB(9), ceil, 0, 2);
let pk = 0; for (const v of y) pk = Math.max(pk, Math.abs(v)); ok(pk <= ceil * 1.001 && pk > ceil * .9, 'nada passa do teto ' + pk);
near(y[(10000 + lim.latency) * 2], x[20000] * dB(9), 1e-4, 'o som baixo só ganha volume'); const z = new Float32Array(x), l2 = makeLimiter(R); for (let i = 0; i < n; i += 128) { const k = Math.min(128, n - i); l2.run(z.subarray(i * 2), z.subarray(i * 2 + 1), z.subarray(i * 2), z.subarray(i * 2 + 1), k, dB(9), ceil, 0, 2) } ok(z.every((v, i) => v === y[i]), 'em blocos ou de uma vez, igual');
near(masterGain(-20.5, -14)!, 6.5, 1e-9, 'ganho'); ok(masterGain(null, -14) === null, 'silêncio'); ok(normMaster({ on: 1, target: null, ceil: 9 })!.ceil === 0 && !normMaster(0), 'ajuste conferido');

// ---------- caminho do movimento ----------
const d = mk('rect', { dur: 4 }); d.p.y = 50; d.kf.x = [{ t: 0, v: 0, e: 'linear' }, { t: 1, v: 100, e: 'inOut' }, { t: 2, v: 200, e: 'linear' }]; ok(pathTimes(d).length === 3, 'três pontos'); movePoint(d, 1, 120, 50); ok(d.kf.x[1].v === 120 && !d.kf.y?.length, 'só x muda');
movePoint(d, 1, 120, 90); ok(d.kf.y.map(k => k.v).join() === '50,90,50' && d.kf.y[1].e === 'inOut', 'y ganha keyframes sem mexer no resto');
console.log(failed ? `estabilização: ${failed} falharam` : 'estabilização, Lock on e limitador conferidos'); if (failed) process.exit(1);
