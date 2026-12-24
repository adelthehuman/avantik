// Animação com menos quadros que o projeto (afps): passos, herança do aninhado, tremor e curvas.
import { strict as A } from 'node:assert';
import { flat, heldT, mk, normProject, onFrame, stepped } from '../src/engine/model';
import { clipShake, shakeOffset, sweepShake } from '../src/engine/count';
import { Node, Reel } from '../src/engine/anim';
import { checkProp } from '../src/mcp/spec';
import { PT } from '../src/i18n/pt';

const F = 30, at = (i: number) => i / F;
/** quadros em que o valor muda */
const jumps = (f: (t: number) => string, n = 60) => { const L: number[] = []; for (let i = 1; i < n; i++) if (f(at(i)) !== f(at(i - 1))) L.push(i); return L };

// passos: cada pose dura dois quadros, em qualquer ponto de uma timeline longa e com tempos arredondados
{
  const c = mk('rect', { start: 0, dur: 4000, afps: 15 });
  for (const i of [0, 1, 2, 3, 59, 60, 61, 1799, 1800, 100001]) { A.equal(Math.round(heldT(c, at(i)) * F), i - i % 2, `quadro ${i}`); A.equal(heldT(c, onFrame(at(i), F)), heldT(c, at(i))) }
  A.equal(heldT(mk('rect', { dur: 9 }), .1234), .1234, 'desligado não muda o tempo');
  A.equal(heldT(mk('rect', { start: 1.1, dur: 2, afps: 15 }), 1.1), 1.1, 'entrada no meio de um passo mostra a primeira pose');
}
// tremor: muda a cada dois quadros, seja qual for a velocidade
for (const skS of [2, 4, 8, 25]) {
  const c = mk('text', { start: 0, dur: 5, afps: 15, skOn: true, skI: 20, skS, skSm: 1 }), P = normProject({ W: 1920, H: 1080, fps: F, tracks: 1, clips: [c] });
  const L = jumps(t => clipShake(P, P.clips[0], t)!.x.toFixed(4)); A.ok(L.length > 25 && L.every(i => i % 2 === 0), `tremor em twos, velocidade ${skS}`);
}
// aninhado: o ritmo vale para dentro, em todos os níveis; o de dentro pode ser menor
{
  const box = mk('rect', { start: 0, dur: 4 }), slow = mk('rect', { start: 0, dur: 4, afps: 5 }), n2: any = mk('nest', { start: 0, dur: 4 }); n2.nest = 'b';
  const n1: any = mk('nest', { start: 1, dur: 4, afps: 15 }); n1.nest = 'a'; const free = mk('rect', { start: 0, dur: 5 });
  const seq = (clips: any[]) => ({ W: 1920, H: 1080, tracks: 1, clips, vt: [], at: [] });
  const P = flat(normProject({ W: 1920, H: 1080, fps: F, tracks: 2, clips: [n1, free], nests: { a: seq([n2, slow]), b: seq([box]) } } as any)), by = (id: string) => P.clips.find(c => c.id.endsWith(id))!;
  A.ok(stepped(by(box.id)) && !stepped(by(free.id)));
  A.equal(Math.round(heldT(by(box.id), at(35)) * F), 34, 'dois níveis abaixo, em twos'); A.equal(heldT(by(free.id), at(35)), at(35));
  A.equal(Math.round(heldT(by(slow.id), at(35)) * F), 30, 'o de dentro continua mais lento');
}
// camada de efeito em 15 sobre um clipe em 30: o tremor em twos, o resto livre; amostras do motion blur não atravessam o passo
{
  const v = mk('rect', { track: 0, start: 0, dur: 5 }), fx = mk('fx', { track: 1, start: 0, dur: 5, afps: 15, skOn: true, skI: 20, skS: 9, skSm: 1 });
  const P = normProject({ W: 1920, H: 1080, fps: F, tracks: 2, clips: [v, fx] }), [V, X] = P.clips;
  A.ok(jumps(t => clipShake(P, V, t)!.x.toFixed(4)).every(i => i % 2 === 0)); A.equal(heldT(V, at(3)), at(3));
  A.deepEqual(sweepShake(P, V, at(4), .3), clipShake(P, V, at(4)));
  X.p.afps = 0; A.equal(clipShake(P, V, at(5))!.x, shakeOffset(X, at(5))!.x);
}
// a trilha recebe o tempo travado, e os passos ao vivo, o de verdade
{
  const n = new Node({ style: {} } as any), R = new Reel(), live: number[] = [], c = mk('rect', { dur: 5, afps: 15 }); R.add(n, 'x', 0, 100, 0, 1, x => x); R.stepLive(0, 1, t => live.push(t));
  const L = jumps(t => { R.seek(heldT(c, t), t); return n.num('x').toFixed(3) }, 30); A.deepEqual(L, L.filter(i => i % 2 === 0)); A.equal(L.length, 14); A.equal(new Set(live).size, 30);
}
// modelo, MCP e tradução
{
  const P = normProject({ W: 10, H: 10, fps: F, tracks: 1, clips: [mk('rect', { afps: '15' }), mk('rect', { afps: -3 })] }); A.deepEqual(P.clips.map(c => c.p.afps), [15, 0]);
  for (const t of ['nest', 'fx', 'text', 'null', 'video']) A.deepEqual(checkProp(t, 'animation_fps', 15), ['afps', 15]);
  A.throws(() => checkProp('audio', 'afps', 15)); for (const k of ['Animation fps', 'Frame rate', 'Same as project']) A.ok(k in PT);
}
console.log('afps: ok');
