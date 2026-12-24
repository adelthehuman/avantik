// Conferência do contador e do tremor. Não abre o Electron nem grava projeto.
import fs from 'node:fs';
import path from 'node:path';
import { easeFn, kv, mk, normProject, type Clip, type Project, type TrackMeta } from '../src/engine/model';
import { aimCounter, canShake, clipShake, countText, countValue, formatCount, hasLayerShake, layerShake, shakeOffset, shakePhase, sweepShake, thouMark, type CountFmt } from '../src/engine/count';
import { clockOn, parseClock } from '../src/engine/clock';
import { barsPixels, tone } from '../src/main/bars';
import { filmParams, grainTile } from '../src/engine/film';
import { halationParams } from '../src/engine/halation';
import { INSTRUCTIONS, Refuse, TOOLS, checkArgs, checkProp } from '../src/mcp/spec';

let failed = 0;
const ok = (cond: unknown, msg: string) => { if (!cond) { failed++; console.error('FAIL', msg) } };
const eq = (a: unknown, b: unknown, msg: string) => ok(a === b, `${msg} (${JSON.stringify(a)} !== ${JSON.stringify(b)})`);
const near = (a: number, b: number, msg: string, tol = 1e-3) => ok(Math.abs(a - b) < tol, `${msg} (${a} vs ${b})`);

const fmt = (o: Partial<CountFmt> = {}): CountFmt => ({ dec: 0, dot: '.', thou: '', pre: '', suf: '', pad: 0, ...o });
const text = (p: Record<string, unknown> = {}, dur = 2) => {
  const c = mk('text', { dur, name: 'N' }, 1920, 1080);
  Object.assign(c.p, { num: true, n0: 0, n1: 100, nAt: 0, nDur: dur, nWay: 'up', nDec: 0, nDot: '.', nThou: '', nPre: '', nSuf: '', nPad: 0, nEase: 'linear' }, p);
  return c;
};

// ---------- formato ----------
eq(formatCount(125.45, fmt({ dec: 2 })), '125.45', 'two decimals');
eq(formatCount(125.45, fmt({ dec: 1 })), '125.5', 'one decimal rounds first');
eq(formatCount(125.45, fmt({ dec: 0 })), '125', 'zero decimals');
eq(formatCount(125.6, fmt({ dec: 0 })), '126', 'zero decimals rounds up');
eq(formatCount(1.23456, fmt({ dec: 4 })), '1.2346', 'four decimals');
eq(formatCount(0.1 + 0.2, fmt({ dec: 1 })), '0.3', '0.1 + 0.2 at one decimal');
eq(formatCount(-0.001, fmt({ dec: 0 })), '0', 'tiny negative rounds to 0, not -0');
eq(formatCount(-0.04, fmt({ dec: 1 })), '0.0', 'negative that rounds to zero keeps no sign');
eq(formatCount(-125.4, fmt({ dec: 1 })), '-125.4', 'negative decimal');
eq(formatCount(125.45, fmt({ dec: 2, dot: ',' })), '125,45', 'comma decimal');
eq(formatCount(1234.56, fmt({ dec: 2, thou: ',' })), '1,234.56', 'thousands comma');
eq(formatCount(1234.56, fmt({ dec: 2, dot: ',', thou: '.' })), '1.234,56', 'thousands dot and comma decimal');
eq(formatCount(1234.5, fmt({ dec: 1, dot: '.', thou: '.' })), '1234.5', 'thousands equal to the decimal mark is dropped');
eq(formatCount(1250, fmt({ dec: 2, dot: ',', thou: '.', pre: 'R$ ' })), 'R$ 1.250,00', 'prefix is kept, including the space');
eq(formatCount(125, fmt({ pre: '+', suf: '%' })), '+125%', 'plus prefix');
eq(formatCount(-125, fmt({ pre: '+', suf: '%' })), '-125%', 'a prefix of exactly + is dropped when negative');
eq(formatCount(42, fmt({ pad: 5 })), '00042', 'leading zeros');
eq(formatCount(42, fmt({ pad: 5, thou: ',' })), '00,042', 'leading zeros are grouped');
eq(formatCount(15.5, fmt({ dec: 1, suf: ' km' })), '15.5 km', 'suffix keeps its space');
eq(formatCount(-15, fmt({ pre: 'R$ ' })), 'R$ -15', 'the sign sits after the prefix');
eq(formatCount(1e13, fmt()), '1000000000000', 'magnitude is clamped');
eq(formatCount(-1e13, fmt()), '-1000000000000', 'negative magnitude is clamped');

// ---------- valor no tempo ----------
const up = text();
eq(countValue(up, 0), 0, 'count starts at the start value');
eq(countValue(up, 1), 50, 'linear midpoint');
eq(countValue(up, 0.5), 25, 'linear at 25%');
eq(countValue(up, 2), 100, 'count ends at the end value');
eq(countValue(up, -4), 0, 'negative local time is the start');
eq(countValue(up, 9), 100, 'after the window the end value holds');
const down = text({ n0: 100, n1: 0, nWay: 'down' });
eq(countValue(down, 1), 50, 'descending midpoint');
eq(countValue(down, 2), 0, 'descending end');
eq(countText(down, 2), '0', 'descending text');
const neg = text({ n0: -20, n1: 20, nDec: 1 });
eq(countValue(neg, 0), -20, 'negative start');
near(countValue(neg, 1), 0, 'crossing zero', 1e-9);
eq(countText(neg, 0), '-20.0', 'negative text');
const held = text({ nEase: 'hold' });
eq(countValue(held, 1.9), 0, 'hold stays on the start value until the end');
eq(countValue(held, 2), 100, 'hold jumps at the end');
const smooth = text({ nEase: 'smooth' });
eq(countValue(smooth, 1), 50, 'smooth midpoint of 0 to 100 is 50');
const early = text({ nAt: 1, nDur: 1 });
eq(countValue(early, 0.5), 0, 'before the window the start value holds');
eq(countValue(early, 1.5), 50, 'the window is measured from nAt');
const instant = text({ nDur: 0, nAt: 1 });
eq(countValue(instant, 0.9), 0, 'duration 0 stays on the start before the time');
eq(countValue(instant, 1), 100, 'duration 0 switches at the start time');
eq(countValue(up, 15 / 30), 25, 'half a second is 25% of a two-second count');
eq(countValue(up, 15 / 30), countValue(up, 12 / 24), 'the same second matches at 30 fps and 24 fps');
eq(countValue(up, 30 / 60), countValue(up, 15 / 30), 'the same second matches at 60 fps');
const aimed = aimCounter(0, 100, 'down');
eq(aimed.from, 100, 'down swaps a rising pair');
eq(aimed.to, 0, 'down swaps the end');
eq(aimed.direction, 'down', 'down is kept');
const risen = aimCounter(100, 0, 'up');
eq(risen.from, 0, 'up swaps a falling pair');
eq(risen.direction, 'up', 'up is kept');
const flat = aimCounter(5, 5, 'down');
eq(flat.from, 5, 'equal values are not swapped');
eq(flat.direction, 'down', 'equal values keep the asked direction');
eq(aimCounter(5, 5).direction, 'up', 'equal values without a direction stay up');

// ---------- projeto ----------
const saved = text({ nDec: 2, nDot: ',', nThou: '.', nPre: 'R$ ', nSuf: ' km', nPad: 3, nEase: 'bezier', nBz: [0.2, 0.8, 0.4, 1], nWay: 'up', n0: 0, n1: 50 });
saved.p.skOn = true; saved.p.skI = 12; saved.p.skS = 3; saved.p.skSeed = 9; saved.p.skSm = 0.4; saved.kf.skI = [{ t: 0, v: 0, e: 'linear' }, { t: 1, v: 12 }];
const round = normProject({ W: 1920, H: 1080, fps: 30, clips: [JSON.parse(JSON.stringify(saved))] });
const back = round.clips[0];
eq(back.p.num, true, 'a saved counter stays on');
eq(back.p.n0, 0, 'saved start');
eq(back.p.n1, 50, 'saved end');
eq(back.p.nDec, 2, 'saved decimals');
eq(back.p.nDot, ',', 'saved decimal mark');
eq(back.p.nThou, '.', 'saved thousands mark');
eq(back.p.nPre, 'R$ ', 'saved prefix');
eq(back.p.nSuf, ' km', 'saved suffix');
eq(back.p.nPad, 3, 'saved pad');
eq(back.p.nEase, 'bezier', 'saved easing');
eq(back.p.nBz?.[0], 0.2, 'saved bezier handles');
eq(back.p.skOn, true, 'saved shake stays on');
eq(back.p.skSeed, 9, 'saved seed');
eq(back.kf.skI?.length, 2, 'saved shake keyframes');
const again = normProject(JSON.parse(JSON.stringify(round)));
eq(again.clips[0].p.nPre, 'R$ ', 'a second open keeps the counter');
eq(countText(again.clips[0], 0), countText(saved, 0), 'the formatted number survives the round trip');

const old = normProject({ W: 100, H: 100, fps: 24, clips: [{ id: 'old', type: 'text', name: 'Hi', track: 0, start: 0, dur: 2, p: { text: 'Hello', x: 10 }, kf: {} }] });
eq(old.clips[0].p.text, 'Hello', 'an old text is unchanged');
eq(old.clips[0].p.x, 10, 'an old position is unchanged');
eq(old.clips[0].p.num, false, 'an old text is not a counter');
eq(old.clips[0].p.skOn, false, 'an old text has no shake');
const messy = normProject({ W: 100, H: 100, fps: 30, clips: [{ id: 'm', type: 'text', name: 'M', track: 0, start: 0, dur: 1, p: { num: true, n0: 100, n1: 0, nWay: 'up', nDot: ',', nThou: ',', nPre: 'x'.repeat(40) }, kf: {} }] });
eq(messy.clips[0].p.nWay, 'down', 'direction follows the numbers');
eq(messy.clips[0].p.nThou, '', 'a thousands mark equal to the decimal mark is cleared');
eq(messy.clips[0].p.nPre.length, 32, 'prefix is cut to 32');
const same = normProject({ W: 100, H: 100, fps: 30, clips: [{ id: 's', type: 'rect', name: 'S', track: 0, start: 0, dur: 1, p: { n0: 5, n1: 5, nWay: 'down' }, kf: {} }] });
eq(same.clips[0].p.nWay, 'down', 'equal values keep the stored direction');

const root = '/Users/adelarpereiramartins/editor-de-animacao/projects';
for (const name of ['empty.json', 'relogio-laptop-controle/relogio-laptop-controle.json']) {
  const file = path.join(root, name);
  if (!fs.existsSync(file)) continue;
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  const body = raw.proj || raw;
  const opened = normProject(raw);
  const src = new Map<string, any>((body.clips || []).map((c: any) => [c.id, c]));
  ok(opened.clips.length === (body.clips || []).length, `${name} keeps its clip count`);
  for (const c of opened.clips) {
    const s = src.get(c.id);
    if (!s) continue;
    if (s.p && !('num' in s.p)) eq(c.p.num, false, `${name} ${c.id} counter stays off`);
    if (s.p && !('skOn' in s.p)) eq(c.p.skOn, false, `${name} ${c.id} shake stays off`);
    if (typeof s.p?.text === 'string') eq(c.p.text, s.p.text, `${name} ${c.id} text stays`);
  }
}

// ---------- tremor ----------
const box = () => {
  const c = mk('rect', { dur: 4, name: 'Box' }, 1920, 1080);
  c.p.x = 40; c.p.y = 70; c.p.rot = 15;
  c.p.skOn = true; c.p.skI = 30; c.p.skS = 8; c.p.skX = 1; c.p.skY = 1; c.p.skR = 0; c.p.skSeed = 1; c.p.skSm = 0;
  return c;
};
const still = box(); still.p.skOn = false;
eq(shakeOffset(still, 1), null, 'shake off returns nothing');
const quiet = box(); quiet.p.skI = 0;
const q0 = shakeOffset(quiet, 1)!;
eq(q0.x, 0, 'intensity 0 has no horizontal offset');
eq(q0.y, 0, 'intensity 0 has no vertical offset');
const spin = box(); spin.p.skI = 0; spin.p.skR = 12;
const sp = shakeOffset(spin, 0.3)!;
eq(sp.x, 0, 'rotation shake does not move x');
eq(sp.y, 0, 'rotation shake does not move y');
ok(Math.abs(sp.r) > 1e-6 && Math.abs(sp.r) <= 12, 'rotation shake stays inside its amount');
const frozen = box(); frozen.p.skS = 0;
const f0 = shakeOffset(frozen, 0)!, f1 = shakeOffset(frozen, 10)!;
eq(f0.x, f1.x, 'speed 0 holds x');
eq(f0.y, f1.y, 'speed 0 holds y');
eq(f0.r, f1.r, 'speed 0 holds rotation');
const live = box();
const times = [0, 0.25, 1, 1.5, 3.2];
const first = new Map(times.map(t => [t, shakeOffset(live, t)!]));
for (const t of [...times].reverse()) { const a = first.get(t)!, b = shakeOffset(live, t)!; eq(a.x, b.x, `scrub x ${t}`); eq(a.y, b.y, `scrub y ${t}`); eq(a.r, b.r, `scrub r ${t}`) }
eq(shakeOffset(live, 1.5)!.x, first.get(1.5)!.x, 'a jump back to a frame repeats x');
const other = box(); other.p.skSeed = 7;
ok(shakeOffset(live, 0)!.x !== shakeOffset(other, 0)!.x || shakeOffset(live, 0)!.y !== shakeOffset(other, 0)!.y, 'another seed is another pattern');
const flatX = box(); flatX.p.skX = 0; flatX.p.skY = 1;
eq(shakeOffset(flatX, 0.4)!.x, 0, 'horizontal share 0 removes x');
ok(Math.abs(shakeOffset(flatX, 0.4)!.y) > 0, 'vertical share still moves');
for (let i = 0; i <= 20; i++) {
  const o = shakeOffset(live, i / 5)!;
  ok(Math.abs(o.x) <= 30 + 1e-9 && Math.abs(o.y) <= 30 + 1e-9, `offset stays inside the intensity at ${i / 5}`);
}
eq(kv(live, 'x', 1), 40, 'shake does not write x');
eq(kv(live, 'y', 1), 70, 'shake does not write y');
eq(kv(live, 'rot', 1), 15, 'shake does not write rotation');
const child = box(); child.p.x = 10; child.parent = 'parent';
const add = shakeOffset(child, 0.8)!;
eq(kv(child, 'x', 0.8) + add.x, 10 + add.x, 'the offset adds to the stored position');
eq(child.p.x, 10, 'the child position stays stored');

const stepped = box(); stepped.p.skS = 1; stepped.p.skI = 100; stepped.p.skY = 0; stepped.p.skSm = 0;
const s1 = shakeOffset(stepped, 1)!, s199 = shakeOffset(stepped, 1.99)!, s2 = shakeOffset(stepped, 2)!;
eq(s1.x, s199.x, 'hard shake is constant inside a step');
ok(Math.abs(s1.x - s2.x) > 1e-6, 'the next step is a different offset');

const ramp = box();
ramp.kf.skI = [{ t: 0, v: 0, e: 'linear' }, { t: 1, v: 30, e: 'linear' }];
const at0 = shakeOffset(ramp, 0)!;
eq(at0.x, 0, 'keyframed intensity starts at rest on x');
eq(at0.y, 0, 'keyframed intensity starts at rest on y');

const coast = box();
coast.kf.skS = [{ t: 0, v: 8, e: 'linear' }, { t: 1, v: 0 }];
const coastAt = shakePhase(coast, 1);
near(shakePhase(coast, 5), coastAt, 'once speed is 0 the phase stops', 1e-9);

function trap(e: string, u: number, n = 256) {
  const f = easeFn({ t: 0, v: 0, e });
  if (!(u > 0)) return 0;
  const x = u >= 1 ? 1 : u, h = x / n; let s = f(0) + f(x);
  for (let i = 1; i < n; i++) s += 2 * f(i * h);
  return s * h / 2;
}
function phased(v0: number, v1: number, e: string, u: number) {
  const c = mk('rect', { dur: 3, name: 'S' }, 100, 100);
  c.kf.skS = [{ t: 0, v: v0, e }, { t: 1, v: v1 }];
  return shakePhase(c, u);
}
const closed: Record<string, (u: number) => number> = {
  linear: u => u * u / 2,
  smooth: u => u <= .5 ? u ** 4 : (u - .5) + (1 - u) ** 4,
  in: u => u ** 4 / 4,
  out: u => u + (1 - u) ** 4 / 4 - .25,
  hold: () => 0,
  back: u => { const F = (z: number) => z + .675 * (z - 1) ** 4 + (1.7 / 3) * (z - 1) ** 3; return F(u) - F(0) },
};
for (const e of ['linear', 'smooth', 'in', 'out', 'hold', 'back']) {
  for (const u of [0.25, 0.5, 0.75, 1]) near(phased(0, 1, e, u), closed[e](u), `${e} integral at ${u}`, 1e-9);
  for (const u of [0.25, 0.5, 0.75]) near(phased(0, 1, e, u), trap(e, u), `${e} matches a fine trap at ${u}`);
  if (e !== 'hold') near(phased(0, 1, e, 1), trap(e, 1), `${e} matches a fine trap at 1`);
}
near(phased(0, 10, 'linear', 1), 5, 'linear 0 to 10 over 1s');
near(phased(0, 10, 'in', 1), 2.5, 'ease in integrates to a quarter');
near(phased(0, 10, 'out', 1), 7.5, 'ease out integrates to three quarters');
near(phased(0, 10, 'hold', 1), 0, 'hold does not move the phase');
const late = mk('rect', { dur: 3, name: 'Late' }, 100, 100);
late.kf.skS = [{ t: 0, v: 0, e: 'linear' }, { t: 1, v: 0, e: 'linear' }, { t: 2, v: 10 }];
near(shakePhase(late, 1), 0, 'speed stays 0 until its key');
near(shakePhase(late, 1.5), 1.25, 'then a linear rise integrates');
for (const e of ['bounce', 'elastic', 'bezier']) {
  const c = mk('rect', { dur: 2, name: e }, 100, 100);
  c.kf.skS = [{ t: 0, v: 0, e, ...(e === 'bezier' ? { bz: [0.2, 1.2, 0.8, -0.4] as [number, number, number, number] } : {}) }, { t: 1, v: 10 }];
  eq(shakePhase(c, 0.4), shakePhase(c, 0.4), `${e} phase is stable`);
  eq(shakePhase(c, 1), shakePhase(c, 1), `${e} phase at the end is stable`);
}
const audio = mk('audio', { dur: 2, name: 'A' }, 1920, 1080);
audio.p.skOn = true; audio.p.skI = 20;
eq(shakeOffset(audio, 0), null, 'audio cannot shake');
ok(!canShake('nest') && canShake('fx') && !canShake('null') && !canShake('audio') && canShake('video') && canShake('star'), 'shake applies to an effect layer, picture, text and shapes');

// ---------- camada de efeito ----------
function stage(clips: Clip[], vt: TrackMeta[] = []): Project {
  return { atracks: 0, vt, at: [], W: 1920, H: 1080, fps: 30, bg: '#000', tracks: 4, clips, media: {}, fonts: [], css: '', data: null, luts: {}, nests: {} };
}
function shakeLayer(track = 2, p: Record<string, unknown> = {}) {
  const c = mk('fx', { dur: 4, track, name: 'Shake' }, 1920, 1080);
  c.p.skOn = true; c.p.skI = 24; c.p.skSeed = 7;
  Object.assign(c.p, p);
  return c;
}
const at = (type: string, track: number) => mk(type, { dur: 4, track, name: type }, 1920, 1080);
type Off = { x: number; y: number; r: number } | null;
const sameOff = (a: Off, b: Off, msg: string) => ok(!!a === !!b && (!a || !b || (Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9 && Math.abs(a.r - b.r) < 1e-9)), `${msg} (${JSON.stringify(a)} vs ${JSON.stringify(b)})`);

const fx = shakeLayer();
const below = at('rect', 0);
let P = stage([below, fx]);
sameOff(layerShake(P, below, 1), shakeOffset(fx, 1), 'a layer shakes the clip on the track below');
sameOff(layerShake(P, below, 1), layerShake(P, below, 1), 'the same time is stable');
eq(layerShake(P, fx, 1), null, 'the layer does not shake itself');
eq(clipShake(P, fx, 1), null, 'the layer stays put');
ok(hasLayerShake(P, below), 'the clip knows a layer can reach it');

const above = at('rect', 3);
eq(layerShake(stage([above, fx]), above, 1), null, 'a higher track is not shaken');
eq(hasLayerShake(stage([above, fx]), above), false, 'nothing above that clip shakes it');
const alongside = at('rect', 2);
eq(layerShake(stage([alongside, fx]), alongside, 1), null, 'the layer does not shake its own track');

const parent = at('rect', 0), kid = at('rect', 0);
kid.parent = parent.id;
P = stage([parent, kid, fx]);
eq(layerShake(P, kid, 1), null, 'a parented clip is not shaken on its own');
sameOff(layerShake(P, parent, 1), shakeOffset(fx, 1), 'the parent takes the layer offset');
eq(hasLayerShake(P, kid), false, 'a child is not sampled on its own');

const nest = at('nest', 3), inner = at('rect', 0);
inner.up = nest;
eq(layerShake(stage([inner, fx]), inner, 1), null, 'an outer layer does not reach inside a nest');
const innerFx = shakeLayer(2);
innerFx.up = nest;
sameOff(layerShake(stage([inner, innerFx]), inner, 1), shakeOffset(innerFx, 1), 'a layer inside the nest shakes what is inside');

const small = shakeLayer(2, { w: 100, h: 100 });
const far = at('rect', 0); far.p.x = 100; far.p.y = 100;
eq(layerShake(stage([far, small]), far, 1), null, 'a center outside the area is left alone');
const wide = shakeLayer(2, { w: 400, h: 100, rot: 0 });
const side = at('rect', 0); side.p.x = 960; side.p.y = 540 + 80;
eq(layerShake(stage([side, wide]), side, 1), null, 'a point above a flat layer is outside it');
const turned = shakeLayer(2, { w: 400, h: 100, rot: 90 });
sameOff(layerShake(stage([side, turned]), side, 1), shakeOffset(turned, 1), 'rotation brings that point inside the layer');
const oval = shakeLayer(2, { w: 200, h: 200, area: 'ellipse' });
const corner = at('rect', 0); corner.p.x = 960 + 100; corner.p.y = 540 + 100;
eq(layerShake(stage([corner, oval]), corner, 1), null, 'a corner of the box is outside the ellipse');
const mid = at('rect', 0); mid.p.x = 960 + 70; mid.p.y = 540;
sameOff(layerShake(stage([mid, oval]), mid, 1), shakeOffset(oval, 1), 'a point inside the ellipse shakes');

// ---------- máscara da camada: o tremor só alcança o que ela mostra ----------
const spot = (x: number, y = 540) => { const c = at('rect', 0); c.p.x = x; c.p.y = y; return c }, hits = (fx: ReturnType<typeof mk>, c: ReturnType<typeof mk>, t = 1) => layerShake(stage([c, fx]), c, t) !== null;
const mRound = shakeLayer(2, { mask: 'ellipse', mW: 50, mH: 50 });
ok(hits(mRound, spot(960 + 470)) && !hits(mRound, spot(960 + 490)), 'an ellipse mask ends at its edge');
ok(!hits(mRound, spot(960 + 400, 540 + 220)), 'the corner of the mask box is outside the ellipse');
const outer = shakeLayer(2, { mask: 'ellipse', mW: 50, mH: 50, mInv: true });
ok(!hits(outer, spot(960)) && hits(outer, spot(960 + 490)), 'an inverted mask works outside');
const mBox = shakeLayer(2, { mask: 'rect', mW: 50, mH: 10, mX: 25 });
ok(hits(mBox, spot(960 + 900)) && !hits(mBox, spot(960 - 10)), 'the mask position counts');
const upright = shakeLayer(2, { mask: 'rect', mW: 50, mH: 10, mRot: 90 });
ok(hits(upright, spot(960, 540 + 450)) && !hits(upright, spot(960 + 450)), 'the mask rotation counts');
const soft = shakeLayer(2, { mask: 'rect', mW: 50, mH: 50, mRad: 270 });
ok(hits(soft, spot(960 + 475)) && !hits(soft, spot(960 + 470, 540 + 260)), 'rounded corners count');
const tri = shakeLayer(2, { mask: 'path', mW: 100, mH: 100, mPath: [{ c: true, p: [[.5, 0, .5, 0, .5, 0], [1, 1, 1, 1, 1, 1], [0, 1, 0, 1, 0, 1]] }] });
ok(hits(tri, spot(960)) && !hits(tri, spot(60, 60)) && hits(tri, spot(60, 1070)), 'a drawn mask counts');
const slide = shakeLayer(2, { mask: 'rect', mW: 20, mH: 100 }); slide.kf.mX = [{ t: 0, v: -40, e: 'linear' }, { t: 2, v: 40, e: 'linear' }];
ok(hits(slide, spot(192), .01) && !hits(slide, spot(192), 1.9) && hits(slide, spot(1728), 1.9), 'the mask keyframes count');

const hiddenFx = shakeLayer(2), shown = at('rect', 0);
P = stage([shown, hiddenFx], [{}, {}, { off: true }]);
eq(layerShake(P, shown, 1), null, 'a hidden layer does not shake');
ok(hasLayerShake(P, shown), 'the step stays installed while the track is hidden');

const lateFx = shakeLayer(2); lateFx.start = 2; lateFx.dur = 1;
const waiting = at('rect', 0);
P = stage([waiting, lateFx]);
eq(layerShake(P, waiting, 0), null, 'before the layer there is no shake');
eq(layerShake(P, waiting, 3), null, 'at the layer end there is no shake');
sameOff(layerShake(P, waiting, 2.5), shakeOffset(lateFx, 0.5), 'inside the layer the offset matches');

const a = shakeLayer(2, { skSeed: 3 }), b = shakeLayer(3, { skSeed: 9, skI: 11 }), both = at('rect', 0);
P = stage([both, a, b]);
const sa = shakeOffset(a, 1)!, sb = shakeOffset(b, 1)!;
sameOff(layerShake(P, both, 1), { x: sa.x + sb.x, y: sa.y + sb.y, r: sa.r + sb.r }, 'two layers add');

const ownFx = shakeLayer(2, { skSeed: 4 }), own = at('rect', 0);
own.p.skOn = true; own.p.skI = 10; own.p.skSeed = 5;
P = stage([own, ownFx]);
const so = shakeOffset(own, 1)!, sl = shakeOffset(ownFx, 1)!;
sameOff(clipShake(P, own, 1), { x: so.x + sl.x, y: so.y + sl.y, r: so.r + sl.r }, 'the clip shake and the layer shake add');

const au = at('audio', 0);
eq(layerShake(stage([au, fx]), au, 1), null, 'audio is not shaken');
const nu = at('null', 0);
sameOff(layerShake(stage([nu, fx]), nu, 1), shakeOffset(fx, 1), 'a null below the layer is shaken');

// ---------- MCP ----------
const counter = TOOLS.find(t => t.name === 'set_counter')!, shake = TOOLS.find(t => t.name === 'set_shake')!;
ok(counter && shake, 'the new tools are registered');
ok(TOOLS.some(t => t.name === 'set_keyframes') && TOOLS.some(t => t.name === 'batch_edit'), 'the old edit tools stay');
ok(INSTRUCTIONS.includes('set_counter') && INSTRUCTIONS.includes('set_shake'), 'the instructions mention both tools');
const takes = (tool: { inputSchema: any }, v: unknown) => { try { checkArgs(tool.inputSchema, v); return true } catch (e) { return e instanceof Refuse ? false : (() => { throw e })() } };
ok(takes(counter, { from: 0, to: 100, at: 0, duration: 2, direction: 'up', decimals: 2, decimal: ',', thousands: 'dot', prefix: 'R$ ', suffix: ' km', pad: 5, ease: 'smooth', font: 'Anton', size: 80, fill: '#ffffff', text: '0' }), 'a full counter call is accepted');
ok(takes(counter, {}), 'a counter can be created from the defaults');
ok(!takes(counter, { nope: 1 }), 'an unknown counter field is refused');
ok(!takes(counter, { direction: 'sideways' }), 'a bad direction is refused');
ok(takes(shake, { ids: ['a'], intensity: 18, speed: 8, horizontal: 1, vertical: 0.5, rotation: 4, seed: 3, smooth: 0.25, keyframes: [{ prop: 'skI', keys: [{ t: 0, v: 0 }, { t: 1, v: 30, ease: 'linear' }] }] }), 'a shake call with a curve is accepted');
ok(takes(shake, { ids: ['a'], keyframes: [{ prop: 'skS', keys: [] }] }), 'an empty shake curve is accepted');
ok(!takes(shake, { ids: ['a'], keyframes: [{ prop: 'x', keys: [{ t: 0, v: 1 }] }] }), 'a shake curve cannot target x');
ok(!takes(shake, { intensity: 10 }), 'shake needs ids');
const mask = TOOLS.find(t => t.name === 'set_mask')!;
ok(!!mask && INSTRUCTIONS.includes('set_mask'), 'set_mask is registered and mentioned');
ok(takes(mask, { ids: ['a'], shape: 'ellipse', x: 10, y: -5, width: 30, height: 40, rotation: 12, corners: 0, feather: 60, invert: true, keyframes: [{ prop: 'mX', keys: [{ t: 0, v: 0 }, { t: 1, v: 30, ease: 'bezier', bezier: [.2, 0, .1, 1] }] }, { prop: 'mFe', keys: [] }] }), 'a full mask call is accepted');
ok(!takes(mask, { ids: ['a'], keyframes: [{ prop: 'x', keys: [{ t: 0, v: 1 }] }] }), 'a mask curve cannot target x');
ok(!takes(mask, { ids: ['a'], shape: 'path' }), 'a drawn mask goes in path');
const prop = (type: string, p: string, v: unknown) => { try { checkProp(type, p, v); return true } catch (e) { return e instanceof Refuse ? false : (() => { throw e })() } };
ok(prop('rect', 'skOn', true), 'a rectangle can shake');
ok(prop('fx', 'skOn', true), 'an effect layer can shake');
ok(prop('fx', 'mask', 'ellipse') && prop('fx', 'mFe', 40) && !prop('audio', 'mask', 'rect'), 'an effect layer can have a mask');
ok(!prop('audio', 'skOn', true), 'audio cannot take shake');
ok(!prop('text', 'nWay', 'sideways'), 'direction is up or down');
ok(prop('text', 'nPre', 'R$ '), 'a short prefix is accepted');
ok(!prop('text', 'nPre', 'x'.repeat(33)), 'a prefix longer than 32 is refused');
eq(thouMark('comma'), ',', 'the comma name is the mark');
eq(thouMark('none'), '', 'none clears the thousands mark');

// ---------- cronômetro, barras e tom ----------
{
  const T = (p: Record<string, unknown>) => text({ nMode: 'timer', nDur: 0, ...p }), at = (c: Clip, t: number) => countText(c, t), F = T({}), B = T({ nBase: 10, nBack: true });
  for (const [t, s] of [[0, '0:00'], [.99, '0:00'], [.9999999, '0:01'], [59.9, '0:59'], [60, '1:00'], [3600, '1:00:00']] as [number, string][]) eq(at(F, t), s, `forwards at ${t}`);
  for (const [t, s] of [[0, '0:10'], [.5, '0:10'], [1, '0:09'], [9.97, '0:01'], [10, '0:00'], [12, '0:00']] as [number, string][]) eq(at(B, t), s, `backwards at ${t}`);
  eq(at(T({ nBase: 90, nMs: true }), 1.25), '1:31.250', 'from a set time, with milliseconds'); eq(at(T({ nBase: 2, nBack: true, nMs: true, nDot: ',' }), .75), '0:01,250', 'backwards with a comma');
  eq(at(T({ nBase: 1, nBack: true, nStop: false }), 3), '-0:02', 'past zero'); eq(at(T({ nFmt: 'hms' }), 75), '00:01:15', 'HH:MM:SS'); eq(at(T({ nFmt: 'ms' }), 3675), '61:15', 'MM:SS past an hour'); eq(at(T({ nFmt: 's', nPre: 'T+' }), 75), 'T+75', 'seconds only'); eq(at(T({ nAt: 2 }), 3), '0:01', 'waits first');
  for (const fps of [23.976, 24, 25, 29.97, 30, 59.94, 60]) for (let i = 0; i < 40 * fps; i++) { const t = +(i / fps).toFixed(6), want = Math.floor(i / fps + 1e-5); if (at(T({ nFmt: 's' }), t) !== String(want)) { ok(false, `real seconds at ${fps} fps, frame ${i}`); break } }
  for (const p of [{ nBase: 5, nMs: true }, { nBase: 30, nBack: true, nMs: true }, { nBase: 30, nBack: true, nAt: 3 }]) { const a = T(p), b = T(p); clockOn(b, 4.2); for (const t of [0, .4, 7]) eq(at(b, t), at(a, t + 4.2), `split keeps counting ${JSON.stringify(p)}`) }
  for (const [s, v] of [['1:30', 90], ['90', 90], ['1:02:03.5', 3723.5], ['0:10,250', 10.25], ['', null], ['a', null], ['1:-2', null], ['1:2:3:4', null]] as [string, number | null][]) eq(parseClock(s), v, `reads "${s}"`);
  const w = 1920, h = 1080, px = barsPixels('hd', w, h), dot = (x: number, y: number) => [...px.subarray((y * w + x) * 3, (y * w + x) * 3 + 3)].join();
  eq(dot(10, 10), '102,102,102', 'bars: 40% gray'); eq(dot(300, 10), '191,191,191', 'bars: 75% white'); eq(dot(1600, 10), '0,0,191', 'bars: 75% blue'); eq(dot(5, 660), '0,255,255', 'bars: cyan'); eq(dot(1915, 750), '255,0,0', 'bars: red'); eq(dot(700, 1000), '255,255,255', 'bars: white window');
  for (const k of ['hd', 'sd', 'ebu', 'full'] as const) for (const [a, b] of [[1920, 1080], [1080, 1920], [719, 577]]) { const q = barsPixels(k, a, b); ok(q.length === a * b * 3 && [...q.subarray(-3)].join() === (k === 'hd' ? '38,38,38' : '0,0,0'), `bars ${k} fill ${a}x${b}`) }
  const v = tone(-20, 1); let peak = 0, up = 0, was = 0; for (let i = 0; i < 48000; i++) { const s = v.readInt16LE(44 + i * 4); peak = Math.max(peak, Math.abs(s)); if (was < 0 && s >= 0) up++; was = s } eq(up, 999, '1 kHz'); near(20 * Math.log10(peak / 32767), -20, 'tone level', .01);
}

{
  const q = halationParams(1, 24, .7, .35), T = q.table.split(' ').map(Number), [r, g, b] = [0, 5, 10].map(i => +q.wideC.split(' ')[i]);
  ok(T.length === 33 && T[0] === 0 && T[16] === 0 && T[32] === 1 && T.every((v, i) => !i || v >= T[i - 1]), 'halation only starts in the highlights'); ok(r > g && g > b, 'the halo is red'); ok(halationParams(0, 24, .7, .35).wideC.startsWith('0 0 0 0 0 0'), 'no halation at 0'); ok(!/NaN/.test(JSON.stringify(halationParams(NaN, NaN, NaN, NaN))), 'bad values fall back');
}

{ // grão de filme
  const o = (gauge: string, x = {}) => ({ gauge, amount: .5, size: 1, color: .3, fps: 24, weave: 0, ...x }), Z = (g: string, side = 1080, x = {}) => filmParams(o(g, x), .5, side / 1080, side), rad = (q: ReturnType<typeof Z>) => q.tile * q.at[0].w / q.at[0].n;
  near(rad(Z('16')) / rad(Z('35')), 2, '16 mm grain is twice the 35 mm one', .15); near(rad(Z('8')) / rad(Z('35')), 4.3, '8 mm grain', .35); near(rad(Z('8', 2160)) / rad(Z('8')), 2, 'the grain follows the project size', .05);
  for (const g of ['35', '16', '8']) for (const side of [120, 400, 1080, 2160]) for (const size of [.25, 1, 3]) for (let i = 0; i < 60; i++) { const q = filmParams(o(g, { size }), i / 24, 1, side); if (q.at[0].n > 24 && q.at.some(a => a.x + a.w > side + 1 || a.y + a.w > side + 1)) { ok(false, `the ${g} mm texture fits a ${side} px layer`); break } }
  eq(JSON.stringify(filmParams(o('8', { fps: 18 }), .06, 1, 1080)), JSON.stringify(filmParams(o('8', { fps: 18 }), .1, 1, 1080)), 'the grain holds for a whole frame'); ok(JSON.stringify(filmParams(o('8'), 0, 1, 1080).at) !== JSON.stringify(filmParams(o('8'), .05, 1, 1080).at), 'and changes on the next');
  for (const fps of [24, 25, 29.97, 30, 59.94, 60, 120]) { const F = Array.from({ length: 300 }, (_, i) => filmParams(o('8', { fps }), Math.round(i / fps * 1e4) / 1e4, 1, 1080).f); ok(F.every((f, i) => f === i), `new grain on every frame at ${fps} fps`) }
  { const A = (size: number) => filmParams(o('16', { size, top: 3 }), 0, 1, 1080); ok(A(.5).tile === A(3).tile && A(.5).at[0].n === A(3).at[0].n, 'an animated size keeps one texture'); near(A(3).at[0].w / A(1).at[0].w, 3, 'and scales it', .02) }
  const T = grainTile(96, .8, 7), ch = [0, 1, 2].map(k => { let s = 0, q = 0; for (let i = k; i < T.length; i += 4) { s += T[i]; q += T[i] * T[i] } const m = s / 9216; return [m, Math.sqrt(q / 9216 - m * m)] }); ok(ch.every(([m, d]) => Math.abs(m - 127.5) < 1.5 && Math.abs(d - 40) < 1.5), 'the texture is centered and even'); eq(Buffer.compare(Buffer.from(T), Buffer.from(grainTile(96, .8, 7))), 0, 'the same grain every time');
}

{ // motion blur do tremor: caminho contínuo entre os quadros, mesmo com o tremor aos saltos
  const V = mk('video', { track: 0, start: 1, dur: 2 }), F = mk('fx', { track: 1, start: 1, dur: 2, w: 1920, h: 1080 }); Object.assign(F.p, { skOn: true, skI: 80, skS: 24, skY: 2, skX: 0, skSm: .4, skMb: true });
  const P = stage([V, F]), d = 1 / P.fps, y = (n: number, f: number) => sweepShake(P, V, 1 + n * d, f)!.y; let moved = 0;
  for (let n = 1; n < 50; n++) {
    near(y(n, 0), clipShake(P, V, 1 + n * d)!.y, `shake blur is centered on the frame ${n}`, 1e-9);
    near(y(n, 1), y(n + 1, 0), `shake blur heads to the next frame ${n}`, 1e-6); near(y(n, -1), y(n - 1, 0), `shake blur comes from the previous frame ${n}`, 1e-6);
    near(y(n, .125), (y(n, 0) + y(n, .25)) / 2, `shake blur has no steps ${n}`, 1e-9); if (Math.abs(y(n, .25) - y(n, 0)) > 1) moved++;
  }
  ok(moved > 40, `nearly every frame of a fast shake blurs (${moved})`); eq(y(0, -1), y(0, 0), 'the blur does not cross the start of the shake');
}

if (failed) { console.error(failed + ' failed'); process.exit(1) }
console.log('count checks passed');
