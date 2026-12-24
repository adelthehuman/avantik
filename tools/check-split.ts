// Confere o Split view: divisões, linhas, enquadramento e o que cada célula mostra ao longo do tempo.
import { Clip, cropPlace, flat, kv, lookAt, mk, normProject, span, srcAt, total } from '../src/engine/model';
import { bestLayout, cellAt, cellBox, crossings, dividersAt, freeCells, LAYOUT_KEYS, layoutOf, limits, moveDivider, newSplit, normSplit, setLayout, spare, toCell, toggleKey } from '../src/engine/split';
let bad = 0; const ok = (v: boolean, s: string) => { if (!v) { bad++; console.error('  FALHOU: ' + s) } }, near = (a: number, b: number, e = 1e-6) => Math.abs(a - b) < e;

for (const k of LAYOUT_KEYS) {
  const L = layoutOf(k)!, S = { ...newSplit(k), gap: 0 }; ok(!!L && L.n >= 2 && L.n <= 9, k);
  const area = (d: number[]) => L.cells.reduce((s, _, i) => { const b = cellBox(S, d, i, 1000, 1000); return s + b.w * b.h }, 0); ok(near(area(S.d), 1e6, 1), `${k}: as células cobrem o quadro`);
  // arrasta cada linha até os limites: nunca abre buraco nem inverte uma célula
  L.div.forEach((_, i) => { for (const v of [-1, 2, .47]) { moveDivider(S, 0, i, v, 30); ok(near(area(S.d), 1e6, 1) && L.cells.every((_, j) => { const b = cellBox(S, S.d, j, 1000, 1000); return b.w >= 59 && b.h >= 59 }), `${k}: linha ${i} em ${v}`) } });
  L.cells.forEach((_, j) => { const b = cellBox(S, S.d, j, 1000, 1000); ok(cellAt(S, S.d, b.x, b.y, 1000, 1000) === j, `${k}: acha a célula ${j}`) });
}
ok(['', 'c9', 'g5x5', 'x2', 'b0-2', 'g4x4', undefined as any].every(k => !layoutOf(k)), 'divisões que não existem');
ok(crossings(layoutOf('g2x2')!, [.5, .5]).length === 1 && crossings(layoutOf('g3x3')!, newSplit('g3x3').d).length === 4 && !crossings(layoutOf('c3')!, newSplit('c3').d).length, 'cruzamentos');
ok(bestLayout(2, 1920, 1080) === 'c2' && bestLayout(2, 1080, 1920) === 'r2' && layoutOf(bestLayout(7, 10, 10))!.n === 7, 'melhor divisão pela orientação');
{ const L = layoutOf('c3')!, [lo, hi] = limits(L, [.3, .6], 0); ok(near(lo, .06) && near(hi, .54), 'limites pela linha vizinha') }

// enquadramento: sem mexer é igual ao de sempre; o ponto escolhido fica no centro até a borda da imagem; nunca abre buraco
{ const full: any = [0, 0, 1, 1], a = cropPlace('cover', 500, 900, 1920, 1080, full), b = cropPlace('cover', 500, 900, 1920, 1080, full, [.5, .5, 1]); ok(near(a.x, b.x) && near(a.y, b.y) && near(a.w, b.w), 'padrão igual');
  const c = cropPlace('cover', 500, 900, 1920, 1080, full, [.4, .5, 1]); ok(near(c.x + .4 * c.w, 250), 'ponto no centro'); for (const [x, y, z] of [[0, 0, 1], [1, 1, 3], [.2, .9, 8]] as any) { const q = cropPlace('cover', 500, 900, 1920, 1080, full, [x, y, z]); ok(q.x <= 1e-6 && q.y <= 1e-6 && q.x + q.w >= 500 - 1e-6 && q.y + q.h >= 900 - 1e-6, 'cobre a célula') } }

const FR = [...Array(150).keys()].map(i => 1 + i / 30);
const M = { a: { kind: 'video', name: 'a', dur: 10, w: 1920, h: 1080 }, b: { kind: 'video', name: 'b', dur: 2, w: 1920, h: 1080 }, f: { kind: 'image', name: 'f', w: 800, h: 600 } } as any;
const proj = (f?: (Q: any, c: Clip) => void) => { const c = mk('nest', { start: 1, dur: 5 }, 1000, 600); c.nest = 'q'; const cell = (id: string, m: string, i: number) => { const o = toCell(mk(M[m].kind, { media: m, rot: 20 }, 1000, 600), i); o.id = id; return o }, Q: any = { W: 1000, H: 600, split: { ...newSplit('c3'), gap: 10 }, clips: [cell('A', 'a', 0), cell('B', 'b', 1), cell('F', 'f', 2)] }; f?.(Q, c); return normProject(JSON.parse(JSON.stringify({ W: 1000, H: 600, fps: 30, clips: [c], media: M, nests: { q: Q } }))) };
const at = (P: any, id: string, t: number) => { const F = flat(P).clips.filter(c => c.id.split('-')[1] === id && t >= span(c)[0] - 1e-6 && t < span(c)[1] - 1e-6); if (F.length > 1) ok(false, `${id} aparece ${F.length} vezes em ${t}`); return F[0] };
{
  const P = proj(), F = flat(P).clips; ok(F.length === 1 + 1 + 1 + 2 + 1, 'fundo, a, b com quadro parado, foto: ' + F.map(c => c.id)); ok(F[2].p.rot === 0, 'giro não entra na célula');
  ok(near(total(flat(P)), 6), 'duração é a do clipe'); for (const t of FR) for (const id of ['A', 'B', 'F']) ok(!!at(P, id, t), `${id} sem buraco em ${t}`);
  const h = at(P, 'B', 5)!; ok(h.p.freeze && near(h.p.freezeT, 2 - 1 / 30, .001), 'segura o último quadro'); ok(near(srcAt(at(P, 'A', 3)!, 3 - at(P, 'A', 3)!.start), 2), 'toca do começo');
}
{ const P = proj(Q => { Q.clips[1].cell.end = 'loop'; Q.clips[1].srcIn = .5 }), c = at(P, 'B', 1 + 3.2)!; ok(!c.p.freeze && near(srcAt(c, 4.2 - c.start), .5 + .2, 1e-4), 'repete do começo escolhido'); for (const t of FR) ok(!!at(P, 'B', t), 'repetição sem buraco ' + t) }
{ const P = proj(Q => { Q.clips[1].cell.end = 'empty' }); ok(!!at(P, 'B', 2.9) && !at(P, 'B', 3.1), 'fica vazia') }
{ const P = proj(Q => { Q.clips[0].start = 2 }); ok(at(P, 'A', 2)!.p.freeze && at(P, 'A', 2)!.p.freezeT === 0 && near(srcAt(at(P, 'A', 4)!, 4 - at(P, 'A', 4)!.start), 1), 'atraso segura o primeiro quadro'); const E = proj(Q => { Q.clips[0].start = 2; Q.clips[0].cell.pre = 'empty' }); ok(!at(E, 'A', 2) && !!at(E, 'A', 3.1), 'atraso vazio') }
{ const P = proj((_, c) => { c.srcIn = 1.5; c.start = 2.5; c.dur = 3.5 }); ok(near(srcAt(at(P, 'A', 3)!, 3 - at(P, 'A', 3)!.start), 2) && near(srcAt(at(P, 'B', 2.6)!, 2.6 - at(P, 'B', 2.6)!.start), 1.6), 'aparar o começo adianta todas juntas') }
{ // linhas animadas: o clipe da célula segue exatamente a linha, com a mesma curva
  const P = proj(Q => { Q.split.kf = [{ t: 1, v: [1 / 3, 2 / 3], e: 'smooth' }, { t: 3, v: [.6, .8], e: 'smooth' }]; Q.clips[1].kf = { pnZ: [{ t: 0, v: 1, e: 'linear' }, { t: 4, v: 3, e: 'linear' }] } }), S = P.nests.q.split!;
  for (const t of [0, 1.3, 2, 2.7, 4]) for (const [id, i] of [['A', 0], ['B', 1], ['F', 2]] as const) { const c = at(P, id, 1 + t)!, b = cellBox(S, dividersAt(S, t), i, 1000, 600); for (const k of ['x', 'y', 'w', 'h'] as const) ok(near(kv(c, k, 1 + t - c.start), b[k], .02), `${id}.${k} em ${t}`) }
  ok(near(lookAt(at(P, 'B', 4.5)!, 4.5 - at(P, 'B', 4.5)!.start)![2], 2.75), 'zoom animado continua no quadro parado');
}
{ const S = newSplit('c2'); toggleKey(S, 1, 30); moveDivider(S, 2, 0, .7, 30); ok(S.kf!.length === 2 && near(dividersAt(S, 1)[0], .5) && near(dividersAt(S, 2)[0], .7), 'keyframes das linhas'); toggleKey(S, 2, 30); toggleKey(S, 1, 30); ok(!S.kf && near(S.d[0], .5), 'sem keyframes volta a ficar parada') }
{ const P = proj(Q => setLayout(Q.split, 'c2')), Q = P.nests.q; ok(spare(Q).length === 1 && !flat(P).clips.some(c => c.id.includes('-F')) && Q.clips.length === 3, 'clipe sem célula fica guardado e não aparece'); setLayout(Q.split!, 'g2x2'); ok(freeCells(Q).join() === '3', 'volta com mais células') }
ok(normSplit({ k: 'zz' }) === null && normSplit(null) === null && normSplit({ k: 'c3', d: [.9, .1] })!.d.join() === newSplit('c3').d.join() && normSplit({ k: 'c2', d: ['x'], gap: 1e9, bg: 'red' })!.gap === 400, 'arquivo estragado é consertado');
{ const P = proj(), R = normProject(JSON.parse(JSON.stringify(P))); ok(JSON.stringify(flat(P)) === JSON.stringify(flat(R)), 'salvar e abrir não muda nada') }
if (bad) { console.error(`split: ${bad} falhas`); process.exit(1) } console.log('split: ok');
