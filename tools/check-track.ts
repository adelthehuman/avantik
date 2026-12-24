// Confere o rastreamento: escolha do rosto, buracos, cortes, e a conta que leva a caixa do arquivo até a máscara.
import { Clip, dropEmptyTracks, flipClip, kv, mk, normProject } from '../src/engine/model';
import { Box, Path, boxOn, follow, followKeys, keysFor, screenBox, spotIn, unseed, maskBoxIn, startAt, steady, thin, toClip, under } from '../src/engine/track';
import { TOOLS, INSTRUCTIONS, Refuse, checkArgs } from '../src/mcp/spec';
let failed = 0; const ok = (v: unknown, s: string) => { if (!v) { failed++; console.error('falhou: ' + s) } }, near = (a: number, b: number, s: string, e = .2) => ok(Math.abs(a - b) <= e, `${s}: ${a} ≠ ${b}`);
const B = (x: number, y: number, w = .1, h = .1): Box => ({ x, y, w, h });

// ---------- rosto ----------
const two = Array.from({ length: 20 }, (_, i) => [B(.2 + i * .01, .5), B(.8 - i * .01, .5, .2, .2)]);
near(follow(two, 0, null)[0]!.x, .8, 'sem máscara, o maior rosto', 1e-9); near(follow(two, 0, { x: .25, y: .5 })[19]!.x, .39, 'com máscara, o mais perto, até o fim', 1e-9);
near(follow(two, 19, { x: .4, y: .5 })[0]!.x, .2, 'também para trás', 1e-9);
ok(follow([[], [], [B(.5, .5)]], 0, null)[2], 'começa no primeiro quadro com rosto'); ok(follow([[], []], 0, null).every(b => !b), 'sem rosto');
const gap = follow([[B(.5, .5)], [], [B(.9, .9), B(.52, .5)]], 0, null); ok(!gap[1] && gap[2]!.x === .52, 'volta para o mesmo rosto depois de um buraco');
const cut: Box[][] = Array.from({ length: 40 }, (_, i) => i < 20 ? [B(.2, .2)] : [B(.8, .7, .3, .3)]), C = follow(cut, 0, null);
ok(C.every(b => b) && C[20]!.x === .8, 'num corte seco, passa para o único rosto já no primeiro quadro');
const S = steady(C)!; near(S[19].x, .2, 'a suavização não atravessa o corte', 1e-9); near(S[20].x, .8, 'nem do outro lado', 1e-9); near(S[20].w, .3, 'nem no tamanho', 1e-9);
// ---------- suavização ----------
const hole: Path = [B(0, .5), null, B(.02, .5)], H = steady(hole)!; near(H[1].x, .01, 'um buraco vira uma linha reta', 1e-9); ok(steady([null, null]) === null, 'nada visto');
const ramp = steady(Array.from({ length: 30 }, (_, i) => B(i * .01, .5)))!; ok(ramp.every((b, i) => Math.abs(b.x - i * .01) < 1e-9), 'movimento constante não atrasa nem encolhe');
const shaky = steady(Array.from({ length: 60 }, (_, i) => B(.5 + (i % 2 ? .004 : -.004), .5)))!; ok(Math.abs(shaky[30].x - .5) < .001, 'a tremida some');
ok(thin(Array.from({ length: 50 }, (_, i) => ({ t: i, v: i * 2 })), .1).length === 2 && thin(Array.from({ length: 50 }, (_, i) => ({ t: i, v: 3 })), .1).length === 1, 'reta em dois pontos, parado em um');

// ---------- um clipe segue outro ----------
{
  const Q = normProject({ W: 1000, H: 1000, fps: 10 }); Q.media = { m: { w: 1000, h: 1000, kind: 'video', name: 'm', path: '/m', dur: 60 } } as any;
  const o = mk('video', { start: 0, dur: 4, track: 0, media: 'm', w: 1000, h: 1000, x: 500, y: 500 }, 1000, 1000), tx = mk('text', { start: 1, dur: 2, track: 1, x: 300, y: 200, scale: .5 }, 1000, 1000); Q.clips = [o, tx];
  const see = { fps: 10, i0: 0, boxes: Array.from({ length: 40 }, (_, i) => B(.2 + i * .01, .5, .1 + i * .005, .1 + i * .005)) };
  const K = followKeys(Q, o, tx, see, { at: 2, resize: false }); Object.assign(tx.kf, K);
  near(kv(tx, 'x', 1), 300, 'no instante de partida o clipe não pula', .8); near(kv(tx, 'x', 0), 200, 'antes', .8); near(kv(tx, 'x', 1.9), 390, 'depois', .8); near(kv(tx, 'y', 1.5), 200, 'y parado', .8); ok(!K.scale, 'sem resize não mexe na escala');
  tx.kf = {}; const Z = followKeys(Q, o, tx, see, { at: 1, resize: true }); Object.assign(tx.kf, Z); near(kv(tx, 'scale', 0), .5, 'escala de partida', .005); near(kv(tx, 'scale', 1.9), .5 * .245 / .15, 'escala acompanha o tamanho', .006); near(kv(tx, 'y', 1.9), 500 - 300 * .245 / .15, 'a distância cresce junto', 1.5);
  // com pai girado, o lugar na tela é o mesmo
  tx.kf = {}; const nul = mk('null', { start: 0, dur: 4, track: 2, x: 400, y: 100, rot: 90, scale: 2 }, 1000, 1000); Q.clips.push(nul); tx.parent = nul.id; tx.p.x = 50; tx.p.y = 50;
  Object.assign(tx.kf, followKeys(Q, o, tx, see, { at: 1, resize: false })); near(kv(tx, 'x', 0), 50, 'pai: partida', .8); near(kv(tx, 'y', 1.9), 50 - 190 / 2 / 1, 'pai girado 90° e escala 2: andar em x na tela é andar para trás em y', .8);
  const sb = screenBox(Q, o, { x: 250, y: 500, width: 100, height: 200 }, 1)!; near(sb.x, .25, 'caixa da tela no arquivo', 1e-9); near(sb.h, .2, 'altura', 1e-9); ok(screenBox(Q, o, { x: -300, y: 0, width: 10, height: 10 }, 1) === null, 'fora do quadro'); tx.parent = null; near(spotIn(Q, o, tx, 1).x, .05, 'ponto do clipe no arquivo', .05);
}
{ const L = [B(.9, .5), B(.2, .5), B(.3, .5), B(.9, .9), B(.5, .5)]; near(unseed(L, 0)[0]!.x, .1, 'a caixa desenhada sai do começo', 1e-9); near(unseed(L, 3)[3]!.x, .4, 'e do meio', 1e-9); ok(unseed([B(.1, .1)], 0)[0]!.x === .1, 'sozinha, fica') }
// ---------- clipe espelhado ----------
{
  const Q = normProject({ W: 1000, H: 1000, fps: 10 }); Q.media = { m: { w: 1000, h: 1000, kind: 'video', name: 'm', path: '/m', dur: 60 } } as any;
  const v = mk('video', { start: 0, dur: 4, track: 0, media: 'm', w: 1000, h: 1000, x: 500, y: 500 }, 1000, 1000); Q.clips = [v]; flipClip(v, 'flipX');
  near(toClip(Q, v, v, B(.2, .3), 1).x, 300, 'o que está à esquerda no arquivo aparece à direita', 1e-6); near(toClip(Q, v, v, B(.2, .3), 1).y, -200, 'a altura fica', 1e-6);
  near(screenBox(Q, v, { x: 800, y: 300, width: 100, height: 100 }, 1)!.x, .2, 'e de volta para o arquivo', 1e-9); flipClip(v, 'flipY'); near(screenBox(Q, v, { x: 800, y: 300, width: 100, height: 100 }, 1)!.y, .7, 'de cabeça para baixo', 1e-9);
  Object.assign(v.p, { mask: 'rect', mX: 10, mY: 5, mRot: 20, crL: .1, crR: 0 }); v.kf = { mX: [{ t: 0, v: 4 }, { t: 1, v: -8 }] } as any; const was = JSON.stringify([v.p, v.kf]); flipClip(v, 'flipX');
  ok(!v.p.flipX && v.p.flipY && v.p.mX === -10 && v.p.mY === 5 && v.p.mRot === -20 && v.p.crR === .1 && v.p.crL === 0 && v.kf.mX[1].v === 8, 'recorte e máscara viram junto'); flipClip(v, 'flipX'); ok(JSON.stringify([v.p, v.kf]) === was, 'duas vezes volta ao começo');
}
// ---------- pistas vazias ----------
{
  const Q = normProject({ tracks: 5, atracks: 3 }), a = mk('rect', { track: 1 }), b = mk('rect', { track: 4, tmTrack: 1, tmMode: 'alpha' }), s = mk('audio', { track: 2 }); Q.clips = [a, b, s]; Q.vt = [{}, {}, { keep: true }, {}, { name: 'x' }]; Q.atracks = 5; s.track = 4;
  ok(dropEmptyTracks(Q) && Q.tracks === 4 && b.track === 3 && Q.vt[3].name === 'x' && Q.vt[2].keep, 'sai a vazia, fica a criada de propósito e o nome acompanha'); ok(Q.atracks === 4 && s.track === 3, 'as três de áudio ficam, a quarta vazia sai');
  a.track = 2; ok(!dropEmptyTracks(Q) && !Q.vt[2].keep && b.p.tmTrack === 1, 'a pista usada como máscara fica, e receber um clipe tira a marca'); b.p.tmMode = ''; b.p.tmTrack = 2; ok(!dropEmptyTracks(Q) && a.track === 2 && b.track === 3, 'V2 vazia é fixa e fica'); Q.vt.splice(3, 0, {}); Q.tracks = 5; b.track = 4; a.track = 4; b.p.tmTrack = 4; ok(dropEmptyTracks(Q) && a.track === 3 && b.p.tmTrack === 3, 'a máscara acompanha a pista');
  Q.clips = []; ok(dropEmptyTracks(Q) && Q.tracks === 3 && Q.atracks === 3, 'sem clipes, sobram as fixas');
  const cap = normProject({ tracks: 2, atracks: 1, vt: [{}, { cap: true, name: 'CC' }], clips: [mk('text', { track: 1 }), mk('rect', { track: 0 })], nests: { n: { W: 9, H: 9, tracks: 1, clips: [] } } }); ok(cap.tracks === 4 && cap.vt[3].cap === true && cap.clips[0].track === 3 && cap.clips[1].track === 0 && cap.nests.n.tracks === 3 && cap.nests.n.atracks === 3, 'a legenda fica por cima das três de vídeo, e os aninhados também têm as fixas');
}

// ---------- geometria ----------
const P = normProject({}); P.W = 1280; P.H = 720; P.fps = 30; P.media = { m: { w: 1920, h: 1080, kind: 'video', name: 'm', path: '/m', dur: 60 } } as any;
const v = mk('video', { start: 1, dur: 4, track: 0, media: 'm', w: 1280, h: 720, x: 700, y: 300, rot: 20, scale: .8 }, 1280, 720), fx = mk('fx', { start: 0, dur: 6, track: 2, x: 500, y: 400, w: 1000, h: 600, rot: -10, scale: 1.1 }, 1280, 720); P.clips = [v, fx];
v.srcIn = 10; v.speed = 2; v.p.crL = .1; v.kf.scale = [{ t: 0, v: .8, e: 'smooth' }, { t: 4, v: 1.4, e: 'smooth' }];
ok(under(P, fx, 2) === v && under(P, fx, 5.5) === null && under(P, v, 2) === v, 'o vídeo de baixo');
Object.assign(fx.p, { mask: 'ellipse', mX: 8, mY: -5, mW: 20, mH: 20 });
const m = maskBoxIn(P, v, fx, 2), back = toClip(P, v, fx, m, 2); near(back.x, 80, 'ida e volta em x', .01); near(back.y, -30, 'ida e volta em y', .01);
const on = boxOn(P, fx, { x: 500, y: 400, width: 110, height: 66 }, 2); near(on.mX, 0, 'caixa da tela no centro', .01); near(on.mW, 10, 'largura da caixa', .01); near(on.mH, 10, 'altura da caixa', .01);
// objeto parado no arquivo: a máscara volta exatamente para onde estava no instante de partida, e anda com o zoom do vídeo
const from = startAt(P, v, fx, 2)!, fps = 60, still = { fps, i0: 600, boxes: Array.from({ length: 480 }, () => from.box) }, K = keysFor(P, v, fx, still, { mode: 'object', pad: 1, resize: true, from });
const at = (k: string, t: number) => kv({ ...fx, kf: K } as Clip, k, t); near(at('mX', 2), 8, 'mX na partida'); near(at('mY', 2), -5, 'mY na partida'); near(at('mW', 2), 20, 'mW na partida', .3); near(at('mH', 2), 20, 'mH na partida', .3);
ok(at('mW', 4.9) > 25, 'o zoom do vídeo aumenta a máscara'); ok(K.mX[0].t === 1 && K.mX[K.mX.length - 1].t < 5, 'só no trecho em que o vídeo aparece');
// velocidade: 2x percorre o arquivo em metade do tempo
const go = { fps, i0: 600, boxes: Array.from({ length: 480 }, (_, i) => ({ ...from.box, x: .2 + i / 480 * .5 })) }; delete v.kf.scale; v.p.rot = 0; v.p.scale = 1; v.p.crL = 0; fx.p.rot = 0; fx.p.scale = 1; Object.assign(fx.p, { x: 700, y: 300, w: 1280, h: 720 });
const Q = keysFor(P, v, fx, go, { mode: 'object', pad: 1, resize: true, from: { ...from, ox: 0, oy: 0 } }); near(kv({ ...fx, kf: Q } as Clip, 'mX', 3), (.2 + .25 - .5) * 100, 'posição com velocidade 2x');
fx.kf.mX = [{ t: .2, v: 1, e: 'smooth' }, { t: 2, v: 99, e: 'smooth' }, { t: 5.5, v: 2, e: 'smooth' }]; const R = keysFor(P, v, fx, go, { mode: 'object', pad: 1, resize: true, from }); ok(R.mX[0].v === 1 && R.mX[R.mX.length - 1].v === 2 && !R.mX.some(k => k.v === 99), 'os keyframes de fora do trecho ficam, os de dentro são trocados');
Object.assign(fx.p, { mX: 400 }); delete fx.kf.mX; ok(startAt(P, v, fx, 2) === null, 'máscara fora do quadro');

// ---------- MCP ----------
const T = TOOLS.find(t => t.name === 'track_mask')!, takes = (a: unknown) => { try { checkArgs(T.inputSchema, a); return true } catch (e) { if (e instanceof Refuse) return false; throw e } };
ok(T && INSTRUCTIONS.includes('track_mask'), 'track_mask existe e está nas instruções');
ok(takes({ id: 'a' }) && takes({ id: 'a', target: 'object', at: 1, box: { x: 1, y: 2, width: 3, height: 4 }, video: 'b', resize: false, wait: 5 }), 'pedidos válidos'); ok(!takes({}) && !takes({ id: 'a', target: 'dog' }) && !takes({ id: 'a', box: { x: 1 } }), 'pedidos inválidos');
if (failed) { console.error(failed + ' failed'); process.exit(1) }
console.log('track checks passed');
