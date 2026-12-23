// Confere slip/slide/roll, multicâmera, solo e a conta dos cortes de cena.
import { mk, normProject, flat, marked, srcAt, onFrame, Clip } from '../src/engine/model';
import { beside, hold, moveIn, roll, rollRange, slide, slideRange, slip, slipRange } from '../src/editor/trims';
import { camOf, camSpan, planCams, camClip, switchCam, joinCams, normCams } from '../src/engine/cams';
import { frameGap, SCENE_H, SCENE_W, sceneCuts, SceneScan } from '../src/engine/scenes';
import { findAudioLag, groupBySound, sameSound, takes } from '../src/engine/sync';
import { applyV1Moves, packedTargets } from '../src/editor/link';

let bad = 0; const ok = (v: boolean, s: string) => { if (v) console.log('ok   ' + s); else { bad++; console.error('FALHOU ' + s) } }, eq = (a: number, b: number) => Math.abs(a - b) < 1e-4;
const R = { fps: 30, len: (c: Clip) => c.type === 'video' || c.type === 'audio' ? 10 : 1e9 };
const v = (start: number, dur: number, srcIn = 0, media = 'm', x: any = {}): Clip => { const c = mk('video', { name: media, media, start, dur, ...x }, 1920, 1080); c.srcIn = srcIn; return c };

// ---------- slip, slide, roll ----------
{
  const a = v(0, 3, 1), b = v(3, 2, 4), c = v(5, 3, 2), L = [a, b, c];
  ok(JSON.stringify(slipRange(b, R)) === JSON.stringify([-4, 4]), 'slip: 4 s para cada lado');
  slip(b, 1); ok(eq(b.srcIn!, 3) && b.start === 3 && b.dur === 2, 'slip para a direita mostra o que vinha antes'); slip(b, -1);
  const fast = v(0, 2); fast.speed = 2; const r = slipRange(fast, R) as [number, number]; ok(eq(r[0], -3) && r[1] === 0, 'slip a 2x: 6 s de sobra viram 3 s'); slip(fast, -3); ok(eq(fast.srcIn!, 6), 'slip a 2x anda o dobro na mídia');
  ok(typeof slipRange(v(0, 10), R) === 'string', 'slip num clipe que usa o arquivo todo é recusado'); ok(typeof slipRange(mk('image', { start: 0, dur: 2 }, 100, 100), R) === 'string', 'slip em imagem é recusado');
  const back = hold(L), s = slideRange(L, b, R) as [number, number]; ok(eq(s[0], -2) && eq(s[1], 3 - 1 / 30), 'slide: limitado pela mídia do seguinte e pelo tamanho dele');
  slide(L, b, -1, 30); ok(eq(a.dur, 2) && eq(b.start, 2) && eq(b.srcIn!, 4) && eq(c.start, 4) && eq(c.dur, 4) && eq(c.srcIn!, 1), 'slide: os vizinhos se ajustam e o conteúdo fica'); back(); ok(eq(a.dur, 3) && eq(c.srcIn!, 2), 'hold devolve tudo');
  const q = rollRange(a, b, R); ok(eq(q[0], -(3 - 1 / 30)) && eq(q[1], 2 - 1 / 30), 'roll: pelo menos um quadro de cada lado'); const seen = srcAt(b, 1); roll(a, b, .5, 30); ok(eq(a.dur, 3.5) && eq(b.start, 3.5) && eq(b.dur, 1.5) && eq(srcAt(b, .5), seen), 'roll: o mesmo quadro no mesmo instante'); back();
  b.kf = { x: [{ t: 1, v: 5 }] }; moveIn(b, .5, 30); ok(eq(b.kf.x[0].t, .5), 'os keyframes ficam no lugar');
  ok(typeof slideRange([a], a, R) === 'string', 'slide sozinho é recusado'); const N = beside([a, c], c, 30); ok(N.prev === a && !N.cutA, 'vão não conta como encostado');
}
// ---------- No gaps: esticar empurra ----------
{
  const P = normProject({ fps: 30, clips: [v(0, 2), v(2, 2), v(4, 2), v(4, 1, 0, 'm', { track: 1 })], media: { m: { kind: 'video', name: 'm', dur: 10 } } }), L = P.clips, starts = new Map(L.map(c => [c.id, c.start])), places = new Map(L.map(c => [c.id, { start: c.start, dur: c.dur, track: c.track }]));
  L[0].dur = 3; applyV1Moves(P, packedTargets(P.clips, [], -1, 30, starts, () => false), { link: true, locked: () => false }, places as any);
  ok(eq(L[1].start, 3) && eq(L[2].start, 5) && eq(L[3].start, 5), 'esticar o primeiro clipe empurra a V1 e o que está ligado a ela');
}
// ---------- solo ----------
{
  const P = normProject({ fps: 30, tracks: 2, atracks: 1, clips: [v(0, 2), v(0, 2, 0, 'm', { track: 1 })], vt: [{ mute: true, solo: true }, {}], media: { m: { kind: 'video', name: 'm', dur: 10 } } }); ok(P.vt[0].solo === true, 'o solo é salvo');
  ok(marked(P, P.clips[1], 'mute') && marked(P, P.clips[0], 'mute'), 'solo cala as outras pistas, e o mudo continua valendo'); P.vt[0].mute = false; ok(!marked(P, P.clips[0], 'mute') && !marked(P, P.clips[1], 'off'), 'a pista em solo toca e a imagem não muda');
  const n = mk('nest', { start: 0, dur: 2 }, 1920, 1080); n.nest = 'N'; const Q = normProject({ fps: 30, clips: [n], tracks: 1, media: P.media, nests: { N: { W: 1920, H: 1080, tracks: 2, atracks: 0, vt: [{ solo: true }, {}], at: [], clips: [v(0, 2), v(0, 2, 0, 'm', { track: 1 })] } } }), F = flat(Q), I = F.clips.filter(c => c.type === 'video').sort((a, b) => a.start - b.start);
  ok(I.length === 2 && I.filter(c => marked(F, c, 'mute')).length === 1, 'solo dentro de um aninhado cala só as pistas de dentro');
}
// ---------- multicâmera ----------
{
  const P = normProject({ fps: 30, tracks: 3, clips: [v(1, 8, 0, 'a'), v(0, 6, 2, 'b', { track: 1 }), v(2, 4, 1, 'c', { track: 2 })], media: Object.fromEntries([['a', 8], ['b', 8], ['c', 5]].map(([k, d]) => [k, { kind: 'video', name: k, dur: d }])) });
  const plan = planCams(P, P.clips); if (typeof plan === 'string') { ok(false, plan); process.exit(1) }
  ok(plan.cam.angles.length === 3 && eq(plan.cam.angles[1].off, 2) && eq(plan.cam.angles[2].off, -1), 'uma câmera por arquivo, com a diferença de tempo'); ok(plan.parts.length === 2 && plan.parts[0].k === 1 && eq(plan.parts[0].dur, 1) && plan.parts[1].k === 0 && eq(plan.parts[1].start, 1) && eq(plan.parts[1].dur, 8), 'a câmera 1 vale quando gravou, e outra cobre o começo');
  P.cams = { g: plan.cam }; P.clips = plan.parts.map(q => camClip(plan.from[q.k], 'g', q, 0));
  const cut = (c: Clip, at: number) => { const r: Clip = JSON.parse(JSON.stringify(c)), d = at - c.start; r.id = 'x' + Math.random(); r.start = at; r.dur = +(c.dur - d).toFixed(6); r.srcIn = +((c.srcIn || 0) + d).toFixed(6); c.dur = +d.toFixed(6); P.clips.push(r); return r }, at = (t: number) => P.clips.find(c => t >= c.start - 1e-6 && t < c.start + c.dur - 1e-6)!, moment = (t: number) => { const c = at(t), q = camOf(P, c)!; return srcAt(c, t - c.start) - q.cam.angles[q.k].off };
  const main = at(4), r = switchCam(P, main, 2, 3, cut); ok(typeof r !== 'string' && r.media === 'c' && eq(r.start, 3) && eq(r.dur, 3), 'troca no cursor e volta quando a câmera acaba'); ok([.5, 2, 3.5, 5, 7, 8.5].every(t => eq(moment(t), t)), 'o instante gravado é o mesmo em qualquer câmera');
  ok(P.clips.length === 4 && at(7).media === 'a', 'a câmera de antes cobre o resto'); ok(typeof switchCam(P, at(7), 2, 7, cut) === 'string', 'câmera que não gravava é recusada'); ok(camSpan(P, at(7), 2) === null, 'camSpan diz que não há imagem');
  switchCam(P, at(4), 0, null, cut); ok(P.clips.length === 2 && at(4).media === 'a' && eq(at(4).dur, 8), 'voltar à mesma câmera emenda os pedaços'); ok(!joinCams(P, P.clips[0], P.clips[1]), 'câmeras diferentes não se juntam');
  switchCam(P, at(4), 2, 3, cut); switchCam(P, at(4), 0, 4, cut); ok(P.clips.filter(c => c.start >= 4 - 1e-6).length === 1 && at(8).media === 'a', 'o pedaço que só tapava buraco segue a escolha seguinte'); switchCam(P, at(3.5), 0, null, cut); ok(P.clips.length === 2, 'e tudo emenda de novo');
  at(4).p.vol = .5; const z = switchCam(P, at(4), 1, 4, cut) as Clip; ok(z.p.vol === .5 && z.media === 'b', 'o volume fica no pedaço');
  z.media = 'a'; ok(camOf(P, z) === null, 'mídia trocada à mão deixa de ser multicâmera'); ok(normCams({ g: { angles: [{ media: 1 }] } }) === undefined && !!normProject(JSON.parse(JSON.stringify(P))).cams?.g, 'as câmeras são salvas e conferidas');
  ok(typeof planCams(P, [P.clips[0]]) === 'string', 'uma câmera só é recusada'); ok(typeof planCams(P, [v(0, 2, 0, 'a'), v(5, 2, 0, 'b')]) === 'string', 'câmeras sem trecho em comum são recusadas');
}
// ---------- cortes de cena ----------
{
  const pic = (f: (x: number, y: number) => number[]) => { const b = new Uint8Array(SCENE_W * SCENE_H * 3); for (let y = 0; y < SCENE_H; y++) for (let x = 0; x < SCENE_W; x++) b.set(f(x, y), (y * SCENE_W + x) * 3); return b };
  const A = (k: number) => pic((x, y) => [120 + 60 * Math.sin((x + k) / 9), 80 + y, 60]), B = (k: number) => pic((x, y) => [30, 60 + 50 * Math.cos((y + k) / 5), 160 + x]), W = pic(() => [255, 255, 255]), run = (F: Uint8Array[], s = 'medium') => { const S = new SceneScan(); F.forEach(f => S.push(f)); return sceneCuts(S, s, 30) };
  const n = (f: (k: number) => Uint8Array, c: number) => Array.from({ length: c }, (_, k) => f(k)); ok(frameGap(W, W) === 0, 'quadros iguais: zero'); ok(run([...n(A, 40), ...n(B, 40), ...n(A, 40)]).join() === '40,80', 'acha os dois cortes no quadro certo'); ok([1, 2].every(q => run([...n(A, 40), ...n(() => W, q), ...n(k => A(k + 40), 40)]).length === 0), 'clarão não é corte');
  const mix = Array.from({ length: 30 }, (_, k) => { const a = A(40), b = B(0), o = new Uint8Array(a.length); for (let i = 0; i < o.length; i++) o[i] = a[i] + (b[i] - a[i]) * k / 29; return o }); ok(run([...n(A, 40), ...mix, ...n(B, 40)]).length === 0, 'fusão não é corte'); ok(run(n(k => A(k * 3), 90), 'high').length === 0, 'câmera andando não é corte');
}
// ---------- gravações separadas pelo som ----------
const sound = async () => {
  const SR = 4000; let z = 7; const rnd = () => (z = (z * 16807) % 2147483647) / 2147483647 - .5, room = (n: number) => { let a = 0; return Float32Array.from({ length: n * SR }, (_, i) => { if (i % 900 === 0) a = rnd() + .5; return rnd() * a }) }, mic = (r: Float32Array, at: number, d: number) => r.slice(at * SR, (at + d) * SR).map(v => v * .6 + rnd() * .1);
  const A = room(40), B = room(20), F = [mic(A, 2, 14), mic(A, 5, 9), mic(A, 22, 12), mic(A, 24, 13), mic(B, 1, 15), mic(B, 3, 12), A, room(10)], dur = F.map(f => f.length / SR);
  const lag = async (a: number, b: number) => { const m = findAudioLag(F[a], F[b], SR); return sameSound(m) ? m.lagSec : null }, G = await groupBySound(dur, lag); ok(G.length === 3 && G[0].size === 5, 'três gravações, a primeira ligada pelo gravador');
  const T = G.flatMap(g => takes(g, dur, i => i !== 6)); ok(T.map(q => q.cams.join('+') + ':' + q.sound).sort().join(' ') === '0+1:6 2+3:6 4+5:null', 'cada tomada vira uma multicâmera, e quem não tem par fica de fora'); const g = G[0]; ok(Math.abs(g.get(1)! - g.get(0)! - 3) < .01 && Math.abs(g.get(3)! - g.get(0)! - 22) < .01, 'a diferença de tempo sai certa');
};
sound().then(() => { ok(onFrame(1, 30) === 1, 'quadro inteiro'); if (bad) { console.error(`${bad} falha(s)`); process.exit(1) } });
// ---------- ids da página ----------
import { readFileSync } from 'node:fs';
{ const ids = [...readFileSync('static/editor.html', 'utf8').matchAll(/\sid="([^"]+)"/g)].map(m => m[1]), twice = ids.filter((v, i) => ids.indexOf(v) !== i); ok(!twice.length, `nenhum id repetido na página ${twice.join(' ')}`) }
