// Confere a troca de tamanho do quadro: na mesma proporção tudo cresce junto, e voltar ao tamanho de antes devolve o projeto.
import { BASE, flat, mk, normProject } from '../src/engine/model';
import { evalExpr } from '../src/engine/proc';
import { PX_PROPS, resizeFrame, scaleExpr, sizeFactor } from '../src/engine/resize';
import { rulesFor } from '../src/mcp/spec';
let bad = 0; const ok = (v: boolean, s: string) => { if (!v) { bad++; console.error('  FALHOU: ' + s) } }, near = (a: number, b: number, e = 1e-3) => Math.abs(a - b) < e, clone = (o: any) => JSON.parse(JSON.stringify(o));

ok(sizeFactor(1920, 1080, 3840, 2160) === 2 && sizeFactor(3840, 2160, 1920, 1080) === .5, 'mesma proporção');
ok(sizeFactor(1920, 1080, 1080, 1920) === 1 && sizeFactor(1920, 1080, 1920, 804) === 1 && sizeFactor(1920, 1080, 1440, 1080) === 1, 'trocar só a proporção não mexe em tamanho');
ok(near(sizeFactor(1920, 1080, 1366, 768), .7114), 'arredondamento do lado par'); ok(sizeFactor(1920, 1080, 2160, 3840) === 2, 'proporção e tamanho');

// toda propriedade que o MCP descreve em pixels cresce com o quadro
const seen = new Set<string>(); for (const t of ['text', 'rect', 'video', 'fx', 'nest']) for (const [k, r] of Object.entries(rulesFor(t))) if (Array.isArray(r) && typeof r[0] === 'string' && typeof r[1] === 'number' && /\bpx\b|pixels/.test(r[0]) && !/at 1080p/.test(r[0])) seen.add(k);
ok(seen.size > 25, 'achou as propriedades em pixels'); for (const k of seen) ok(PX_PROPS.includes(k), `${k} se mede em pixels e não está em PX_PROPS`); for (const k of PX_PROPS) ok(k in BASE, `${k} existe`);

const make = () => {
  const t = mk('text', { size: 90, x: 500, y: 300, ls: 4, shB: 30, kf: { x: [{ t: 0, v: 100 }, { t: 1, v: 700 }], op: [{ t: 0, v: 0 }] } }); t.id = 't'; t.proc = [{ id: 'a', kind: 'float', speed: 1, amp: 24, phase: 0 }, { id: 'b', kind: 'spin', speed: 1, amp: 1, phase: 0 }]; t.expr = { x: 'val + 50', rot: 't*9' };
  const z = mk('null', { x: 960, y: 540, scale: 1.5 }); z.id = 'z'; const k = mk('rect', { x: 120, y: -40, w: 200, h: 90, parent: 'z' }); k.id = 'k';
  const f = mk('fx', { w: 1920, h: 1080, htS: 60, dispS: 300, scanS: 5, halS: 150 }); f.id = 'f'; const n = mk('nest', { x: 600, y: 600, scale: .5, blur: 4 }); n.id = 'n'; n.nest = 'A'; const n2 = mk('nest', {}); n2.id = 'n2'; n2.nest = 'A';
  const i = mk('rect', { x: 50, y: 60, w: 70 }); i.id = 'i'; const b = mk('nest', { x: 400, y: 300 }); b.id = 'b'; b.nest = 'B'; const seq = (W: number, H: number, clips: any[]) => ({ W, H, tracks: 1, atracks: 1, vt: [], at: [], clips });
  return normProject({ W: 1920, H: 1080, clips: [t, z, k, f, n, n2], nests: { A: seq(1920, 1080, [i, b]), B: seq(800, 600, [mk('ellipse', { x: 200 })]) } });
};
{ const P = make(), A = clone(P); resizeFrame(P, 3840, 2160); const c = (id: string) => P.clips.find(c => c.id === id)!;
  ok(P.W === 3840 && P.H === 2160, 'quadro'); ok(c('t').p.size === 180 && c('t').p.x === 1000 && c('t').p.ls === 8 && c('t').p.shB === 60 && c('t').kf.x[1].v === 1400 && c('t').kf.op[0].v === 0, 'texto');
  ok(c('t').proc![0].amp === 48 && c('t').proc![1].amp === 1 && c('t').expr!.rot === 't*9', 'movimento'); ok(c('z').p.scale === 1.5 && c('k').p.x === 240 && c('k').p.w === 400, 'filho de um pai');
  ok(c('f').p.w === 3840 && c('f').p.h === 2160 && c('f').p.scanS === 10 && c('f').p.u === 2, 'camada'); ok(c('n').p.x === 1200 && c('n').p.scale === .5 && c('n').p.blur === 8, 'aninhado');
  ok(P.nests.A.W === 3840 && P.nests.A.clips[0].p.x === 100 && P.nests.B.W === 1600 && P.nests.B.clips[0].p.x === 400, 'dentro dos aninhados, uma vez só');
  const Q = normProject(clone(P)); ok(JSON.stringify(Q.clips.find(c => c.id === 'f')!.p) === JSON.stringify(c('f').p), 'os limites ao abrir não cortam valores: htS, dispS e halS');
  resizeFrame(P, 1920, 1080); flat(P); flat(A); ok(JSON.stringify(P) === JSON.stringify(A), 'ida e volta'); }
{ const P = make(), s = P.clips[0].p.size; resizeFrame(P, 1080, 1920); ok(P.clips[0].p.size === s && near(P.clips[0].p.x, 500 * 1080 / 1920) && P.nests.A.W === 1920 && P.clips[0].p.u === 1, 'outra proporção: só as posições'); }
{ // com o aninhado A aberto: por fora nada muda
  const R = make(), A = R.nests.A, V = { ...R, ...A } as any; resizeFrame(V, 3840, 2160, { id: 'A', others: [R, R.nests.B] }); const n = R.clips.find(c => c.id === 'n')!, b = V.clips.find((c: any) => c.id === 'b');
  ok(n.p.scale === .25 && n.p.x === 600 && n.p.blur === 8, 'quem mostra o aninhado compensa'); ok(V.clips[0].p.w === 140 && b.p.scale === 2 && b.p.x === 800 && R.nests.B.W === 800, 'o aninhado de dentro cresce pela escala'); }

// expressões: o mesmo lugar na tela
const env = (k: number) => ({ t: .37, T: 2, dur: 3, fps: 30, val: 400 * k, p: .1, w: 300 * k, h: 200 * k }) as any;
for (const e of ['val + 100*sin(t*2)', 'val', 'w/2 + wiggle(2, 30)', '(w + 3)*2', '(t)*50 + (val)*3', 'max(val, h)']) { let s = e; for (const [k, tot] of [[2, 2], [1.5, 3], [1 / 3, 1]]) { s = scaleExpr(s, k, true); ok(near(evalExpr(s, env(tot)), evalExpr(e, env(1)) * tot, 1e-2), `${e} ×${tot}: ${s}`) } ok(s.length < e.length + 40, 'a expressão não cresce a cada mudança: ' + s) }
ok(near(evalExpr(scaleExpr('w/10', 2, false), env(2)), 30), 'expressão que não é em pixels');
if (bad) { console.error(bad + ' falha(s)'); process.exit(1) } console.log('ok   troca de tamanho do quadro');
