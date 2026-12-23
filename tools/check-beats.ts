// Conferência dos marcadores, do trecho in/out, das batidas, das legendas importadas e das áreas seguras. Sem Electron.
import { BEAT_RATE, findBeats } from '../src/engine/beats';
import { addMark, beatPlan, beatTimes, clipBeats, cutMarks, ioRange, reachOf, setIo } from '../src/engine/marks';
import { mk, normProject, nextTimelineEvent } from '../src/engine/model';
import { outside, zoneFor, ZONES } from '../src/engine/safe';
import { parseSubs, subClips } from '../src/engine/subs';
import { cutRange } from '../src/editor/cut';

let failed = 0;
const ok = (c: unknown, m: string) => { if (!c) { failed++; console.error('FAIL', m) } };
const same = (a: unknown, b: unknown, m: string) => ok(JSON.stringify(a) === JSON.stringify(b), `${m} (${JSON.stringify(a)} !== ${JSON.stringify(b)})`);

// ---------- marcadores ----------
const v = mk('video', { start: 0, dur: 10, track: 0, media: 'm' }); v.id = 'v';
const P = normProject({ fps: 30, clips: [v], media: { m: { kind: 'video', name: 'm', dur: 20 } }, marks: [{ id: 'z', t: 8, name: 'fim' }, { id: 'a', t: 1, color: 'red' }, { t: 'x' }, { id: 'a', t: 5, color: 'nada' }], io: { a: 2, b: 9 } });
same(P.marks!.map(m => [m.t, m.color]), [[1, 'red'], [5, 'yellow'], [8, 'yellow']], 'marcadores em ordem, os inválidos fora');
ok(new Set(P.marks!.map(m => m.id)).size === 3, 'ids sem repetição');
same(nextTimelineEvent(P, 1.2, 1), 5, '↓ para no marcador');
ok(!addMark(P, 5.004).fresh, 'mesmo quadro: não repete'); ok(addMark(P, 3).fresh, 'marcador novo');
cutRange(P, 4, 6, { synced: () => true, locked: () => false, reparent: () => { } });
same(P.marks!.map(m => m.t), [1, 3, 6], 'o corte leva os marcadores'); same(P.io, { a: 2, b: 7 }, 'e o trecho');
cutMarks(P, 1.5, 7.5); same(P.io, undefined, 'trecho todo cortado some');
same(normProject(JSON.parse(JSON.stringify(P))).marks, P.marks, 'salva e abre igual');
ok(!('marks' in normProject({ clips: [] })), 'sem marcador, o JSON antigo não muda');
setIo(P, 'a', 3); same(ioRange(P, 8), [3, 8], 'só o começo'); setIo(P, 'b', 2); same(P.io, { b: 2 }, 'fim antes do começo troca'); same(ioRange(P, 8), [0, 2], 'só o fim'); setIo(P, 'b', 0); same(P.io, undefined, 'fim no zero limpa');
P.io = { a: 0, b: 8 }; same(ioRange(P, 8), null, 'o vídeo inteiro não é trecho'); P.io = { a: 9, b: 12 }; same(ioRange(P, 8), null, 'fora do vídeo');

// ---------- batidas na timeline ----------
const B = { bpm: 120, t: Array.from({ length: 40 }, (_, i) => i * .5) }, mu = mk('audio', { start: 1, dur: 4, track: 0, media: 'm' }); mu.srcIn = 2;
same(clipBeats(mu, B).slice(0, 3), [0, .5, 1], 'batidas do trecho usado'); mu.speed = 2; same(clipBeats(mu, B)[1], .25, 'seguem a velocidade'); mu.speed = 1;
const Q = normProject({ fps: 30, clips: [mu], media: { m: { kind: 'audio', name: 'm', dur: 20, beats: B } } });
same(beatTimes(Q).slice(0, 3), [1, 1.5, 2], 'batidas na timeline'); Q.at[0] = { mute: true }; same(beatTimes(Q), [], 'pista muda não conta');
const pic = (id: string, start: number, dur: number, type = 'image') => { const c = mk(type, { start, dur, track: 0, media: 'm' }); c.id = id; return c };
const T = Array.from({ length: 20 }, (_, i) => i * .5), three = [pic('a', 0, 3), pic('b', 3, 1), pic('c', 4, .8, 'video')];
same(beatPlan(three, T, 2, 30, c => reachOf(c, c.type === 'video' ? .8 : undefined)).map(q => [q.start, q.dur]), [[0, 1], [1, 1], [2, .5]], 'corta de duas em duas; vídeo curto para na batida que alcança');
same(beatPlan([pic('a', 0, .3, 'video')], T, 1, 30, () => .3)[0], { id: 'a', start: 0, dur: .3, on: false }, 'sem alcançar batida, fica como estava');

// ---------- legendas ----------
const srt = '\uFEFF1\r\n00:00:01,000 --> 00:00:02,500\r\n<i>Olá</i> &amp; tchau\r\nsegunda linha\r\n\r\n2\r\n00:00:02,000 --> 00:00:04,000\r\n{\\an8}Fim\r\n';
same(parseSubs(srt), [{ a: 1, b: 2.5, text: 'Olá & tchau\nsegunda linha' }, { a: 2, b: 4, text: 'Fim' }], 'SRT');
same(parseSubs('WEBVTT\n\nNOTE nada\n\nx\n00:01.5 --> 00:03.000 align:start\n<v Ana>Oi <00:02.000>gente</v>\n\n01:00:00.000 --> 01:00:01.000\nTarde'), [{ a: 1.5, b: 3, text: 'Oi gente' }, { a: 3600, b: 3601, text: 'Tarde' }], 'VTT');
same(parseSubs('1\n00:00:01,000 --> 00:00:02,000\nUm\n2\n00:00:03,000 --> 00:00:04,000\n5 < 6'), [{ a: 1, b: 2, text: 'Um' }, { a: 3, b: 4, text: '5 < 6' }], 'sem linha vazia, e o sinal de menor fica');
same(parseSubs('nada aqui'), [], 'arquivo sem legenda');
const S = subClips(parseSubs(srt), 1080, 1920, 30); same(S.map(c => [c.start, c.dur]), [[1, 1], [2, 2]], 'sem sobreposição na pista');

// ---------- áreas seguras ----------
ok(zoneFor('reels', 1080, 1920) === ZONES.reels && zoneFor('reels', 1920, 1080)!.name === 'Title safe' && !zoneFor('', 1080, 1920), 'zona pelo formato');
ok(outside(ZONES.reels, 1080, 1920, [[540, 1700]]) && !outside(ZONES.reels, 1080, 1920, [[540, 900]]), 'dentro e fora');

// ---------- detecção ----------
let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647 * 2 - 1;
/** bumbo em cada batida, chimbal no contratempo e um acorde contínuo */
function song(bpm: number, sec: number, off: number, noise = .02) {
  const x = new Float32Array(sec * BEAT_RATE), step = 60 / bpm; for (let i = 0; i < x.length; i++) x[i] = rnd() * noise + .06 * Math.sin(i / BEAT_RATE * 2 * Math.PI * 220) + .05 * Math.sin(i / BEAT_RATE * 2 * Math.PI * 330);
  for (let b = 0; off + b * step < sec; b++) { const at = Math.round((off + b * step) * BEAT_RATE), h = at + Math.round(step / 2 * BEAT_RATE); for (let i = 0; i < 2400; i++) { const s = i / BEAT_RATE; if (at + i < x.length) x[at + i] += .7 * Math.exp(-s * 25) * Math.sin(2 * Math.PI * 60 * s + .5); if (i < 500 && h + i < x.length) x[h + i] += .15 * Math.exp(-s * 90) * rnd() } }
  return x;
}
for (const [bpm, off] of [[120, .3], [96, .11], [140, 0.05], [75, .5], [172, .2]] as const) {
  const r = await findBeats(song(bpm, 30, off)); if (!r) { ok(false, `${bpm} BPM: nada achado`); continue }
  ok([1, 2, .5].some(k => Math.abs(r.bpm - bpm * k) < 1.2), `${bpm} BPM: achou ${r.bpm}`);
  const step = 60 / bpm, D = r.t.map(t => { const u = (t - off) / step; return (u - Math.round(u)) * step }), bad = D.filter(d => Math.abs(d) > .025).length, m = D.reduce((s, d) => s + d, 0) / D.length;
  ok(bad <= D.length * .06, `${bpm} BPM: ${bad} de ${D.length} fora do lugar`); ok(Math.abs(m) < .012, `${bpm} BPM: desvio médio ${(m * 1000).toFixed(1)} ms`);
}
ok(!await findBeats(new Float32Array(BEAT_RATE * 10)), 'silêncio não tem batida');
{ const x = new Float32Array(BEAT_RATE * 30); for (let i = 0; i < x.length; i++) x[i] = rnd() * .3; ok(!await findBeats(x), 'ruído não tem batida') }
{ const x = new Float32Array(BEAT_RATE * 30); for (let at = 0; at < x.length;) { const n = Math.round((.08 + Math.abs(rnd()) * .3) * BEAT_RATE); for (let i = 0; i < n && at + i < x.length; i++) x[at + i] = .4 * Math.sin(Math.PI * i / n) * Math.sin(i * (.05 + .05 * Math.abs(rnd()))); at += n + Math.round(Math.abs(rnd()) * .4 * BEAT_RATE) } const r = await findBeats(x); ok(!r, `sílabas soltas não têm batida (${r?.bpm})`) }

console.log(failed ? `${failed} falha(s) em batidas e marcadores` : 'batidas, marcadores e legendas: ok'); process.exit(failed ? 1 : 0);
