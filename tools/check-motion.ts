// Conferência local das curvas, presets, favoritos e pedidos MCP. Não usa Electron nem a pasta do usuário.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { bezEase, easeFn, kv, mk, normProject, setEase, type Clip, type Project } from '../src/engine/model';
import { adoptPreset, packNest } from '../src/library/place';
import { addFavorite, clearFavorites, deletePreset, listFavorites, listPresets, readPreset, savePreset, writeWorkspace, readWorkspace } from '../src/library/store';
import { applyBatch, applyEffects, planCurve } from '../src/mcp/curves';
import { INSTRUCTIONS, Refuse, TOOLS, checkArgs } from '../src/mcp/spec';

let failed = 0;
const ok = (cond: unknown, msg: string) => { if (!cond) { failed++; console.error('FAIL', msg) } };
const eq = (a: unknown, b: unknown, msg: string) => ok(a === b, `${msg} (${JSON.stringify(a)} !== ${JSON.stringify(b)})`);
const near = (a: number, b: number, msg: string, tol = 1e-3) => ok(Math.abs(a - b) < tol, `${msg} (${a} vs ${b})`);

function fresh(): Project {
  return normProject({ W: 1920, H: 1080, fps: 30, bg: '#101014', tracks: 3, clips: [] });
}
function no(s: string): never { throw new Error(s) }
function ctx(clips: Clip[], locked: string[] = []) {
  const by = new Map(clips.map(c => [c.id, c]));
  return {
    clip: (id: string) => by.get(id) || no(`missing ${id}`),
    open: (c: Clip) => { if (locked.includes(c.id)) no(`Track V1 is locked by the person ("${c.name}").`); return c },
    fps: 30, no, lutOk: () => false,
  };
}

// ---------- Bézier ----------
const lin = bezEase([1 / 3, 1 / 3, 2 / 3, 2 / 3]);
for (const x of [0, .25, .5, .75, 1]) near(lin(x), x, `linear bezier at ${x}`, .02);
ok(bezEase([.55, 0, 1, 1])(.5) < .5, 'ease-in bezier at 0.5 is below the line');
const flatEase = easeFn({ t: 0, v: 1, e: 'bezier' });
near(flatEase(.5), easeFn({ t: 0, v: 1, e: 'smooth' })(.5), 'bezier without handles falls back to smooth');

const curve = mk('rect', { dur: 2, name: 'Box' }, 1920, 1080);
curve.kf.x = [{ t: 0, v: 0, e: 'bezier', bz: [.1, 1.4, .2, 1.6] }, { t: 2, v: 100, e: 'smooth' }];
curve.kf.op = [{ t: 0, v: 0, e: 'bezier', bz: [.9, 0, 1, .2] }, { t: 2, v: 1, e: 'smooth' }];
curve.kf.rot = [{ t: 0, v: 0, e: 'smooth' }, { t: 2, v: 90, e: 'smooth' }];
const customX = kv(curve, 'x', 1), customOp = kv(curve, 'op', 1);
curve.kf.x[0].e = 'smooth'; delete curve.kf.x[0].bz;
curve.kf.op[0].e = 'smooth'; delete curve.kf.op[0].bz;
ok(Math.abs(customX - kv(curve, 'x', 1)) > 5, 'custom x curve differs from smooth');
ok(Math.abs(customOp - kv(curve, 'op', 1)) > .05, 'custom opacity curve differs from smooth');
near(kv(curve, 'rot', 1), 45, 'smooth rotation stays the preset');
curve.kf.x = [{ t: 0, v: 40, e: 'bezier', bz: [0, 2, 1, -1] }, { t: 1, v: 40 }];
eq(kv(curve, 'x', .5), 40, 'equal key values stay flat');

const loaded = normProject({
  W: 100, H: 100, fps: 30, clips: [{
    id: 'a', type: 'rect', name: 'A', track: 0, start: 0, dur: 2, p: {}, kf: {
      x: [
        { t: 0, v: 1, e: 'bezier', bz: [.2, -.5, .8, 1.2] },
        { t: 1, v: 2, e: 'bezier', bz: [1, 2, 3] },
        { t: 1.5, v: 3, e: 'nope' },
        { t: 1.8, v: 4, e: 'bezier', bz: [1.4, 0, .2, 9] },
      ],
      fill: [{ t: 0, v: '#000000', e: 'bezier', bz: [.2, 0, .8, 1] }, { t: 1, v: '#ffffff', e: 'smooth' }],
    },
  }],
});
const ks = loaded.clips[0].kf.x;
eq(ks[0].e, 'bezier', 'valid bezier is kept');
eq(ks[0].bz?.[1], -.5, 'bezier y is stored');
eq(ks[1].e, 'smooth', 'bezier without four numbers falls back to smooth');
ok(!ks[1].bz, 'invalid bezier handles are dropped');
ok(!ks[2].e, 'unknown easing is dropped');
eq(ks[3].e, 'bezier', 'out-of-range handles are clamped, not dropped');
eq(ks[3].bz?.[0], 1, 'bezier x is clamped to 1');
eq(ks[3].bz?.[3], 2.5, 'bezier y is clamped to 2.5');
const round = normProject(JSON.parse(JSON.stringify(loaded)));
eq(round.clips[0].kf.x[0].bz?.[2], .8, 'bezier survives a project JSON round trip');
eq(round.clips[0].kf.fill[0].e, 'bezier', 'color curves keep bezier too');
near(kv(round.clips[0], 'fill', .5) === '#000000' ? 0 : 1, 1, 'color still eases');
const held = round.clips[0].kf.x[0];
setEase(held, 'smooth');
ok(!held.bz && held.e === 'smooth', 'setEase clears custom handles');

// ---------- curvas MCP ----------
const box = mk('rect', { dur: 2, name: 'Box' }, 1920, 1080);
const other = mk('rect', { dur: 2, name: 'Other' }, 1920, 1080);
box.kf.x = [{ t: 0, v: 10, e: 'smooth' }, { t: 1, v: 30, e: 'smooth' }];
const before = JSON.stringify(box);
let threw = false;
try { planCurve(box, 'x', [{ t: 9, v: 1 }], 'replace', 30, no) } catch (e: any) { threw = /outside clip/.test(e.message) }
ok(threw && JSON.stringify(box) === before, 'a key outside the clip is refused and changes nothing');
try { planCurve(box, 'x', [{ t: 0, v: 1, ease: 'smooth', bezier: [.2, 0, .4, 1] }], 'replace', 30, no); ok(false, 'bezier on a non-bezier ease should fail') }
catch (e: any) { ok(/only apply when the easing is "bezier"/.test(e.message), 'bezier field with another ease is named') }
try { planCurve(box, 'x', [{ t: 0, v: 1, ease: 'bezier', bezier: [2, 0, .4, 1] }], 'replace', 30, no); ok(false, 'x out of range should fail') }
catch (e: any) { ok(/x handles must be between 0 and 1/.test(e.message), 'bezier x range is refused') }
ok(JSON.stringify(box) === before, 'refused plans leave the old curve');

const planned = planCurve(box, 'op', [{ t: 0, v: 1, ease: 'bezier', bezier: [.2, 0, .4, 1] }, { t: 1, v: 0, ease: 'out' }], 'replace', 30, no);
eq(planned?.[0].bz?.[0], .2, 'planCurve keeps handles');
ok(JSON.stringify(box.kf.op || null) === 'null' || !box.kf.op, 'planCurve does not write');

threw = false;
try { applyBatch([{ id: box.id, props: { scale: 2, op: .4, rot: 15 } }, { id: other.id, keyframes: [{ prop: 'x', keys: [{ t: 9, v: 1 }] }] }], ctx([box, other])) }
catch (e: any) { threw = /outside clip/.test(e.message) }
ok(threw && box.p.scale !== 2 && box.p.op !== .4, 'batch with one bad curve applies nothing');

const ids = applyBatch([
  { id: box.id, props: { scale: 1.5, op: .5, rot: 20 }, keyframes: [{ prop: 'x', keys: [{ t: 0, v: 0, ease: 'bezier', bezier: [.4, 0, .2, 1] }, { t: 1, v: 200 }] }, { prop: 'y', keys: [{ t: 0, v: 0 }, { t: 1, v: 80, ease: 'in' }] }] },
  { id: other.id, props: { op: .25 } },
], ctx([box, other]));
eq(ids.length, 2, 'batch returns both clips');
eq(box.p.scale, 1.5, 'batch sets scale');
eq(box.p.rot, 20, 'batch sets rotation');
eq(box.kf.x[0].e, 'bezier', 'batch writes the curve');
near(kv(box, 'x', .5), 200 * bezEase([.4, 0, .2, 1])(.5), 'preview reads the batch curve');
eq(other.p.op, .25, 'batch sets the second clip');
applyBatch([{ id: box.id, keyframes: [{ prop: 'y', keys: [] }] }], ctx([box, other]));
ok(!box.kf.y, 'empty keys clear the curve');
eq(box.p.y, 0, 'clearing keeps the value at the start');

other.kf.op = [{ t: 0, v: 1, e: 'smooth' }];
const opBefore = other.p.op, scaleBefore = box.p.scale;
threw = false;
try { applyEffects([box.id, other.id], { op: .1, blur: .2 }, ctx([box, other])) }
catch (e: any) { threw = /has keyframes/.test(e.message) }
ok(threw && other.p.op === opBefore && box.p.scale === scaleBefore && box.p.blur !== .2, 'effects stop before any clip changes');
applyEffects([box.id], { blur: .3, bright: 1.2 }, ctx([box]));
eq(box.p.blur, .3, 'effects set blur');
eq(box.p.bright, 1.2, 'effects set brightness');
threw = false;
try { applyBatch([{ id: box.id, props: { op: 0 } }], ctx([box], [box.id])) } catch (e: any) { threw = /locked/.test(e.message) }
ok(threw && box.p.op === .5, 'a locked clip rejects the whole batch');

const schema = (name: string) => TOOLS.find(t => t.name === name)!.inputSchema;
const accepts = (name: string, v: any) => { checkArgs(schema(name), v); return true };
const refuses = (name: string, v: any) => { try { checkArgs(schema(name), v); return false } catch (e) { return e instanceof Refuse } };
ok(accepts('add_clips', { clips: [{ type: 'rect', start: 0 }] }), 'add_clips still accepts a clip without keyframes');
ok(accepts('animate', { clips: [{ id: 'a', curves: [{ prop: 'x', keys: [{ t: 0, v: 1, ease: 'bezier', bezier: [.4, 0, .2, 1] }] }, { prop: 'op', keys: [] }] }] }), 'animate accepts bezier and an empty curve');
ok(refuses('animate', { clips: [{ id: 'a', curves: [{ prop: 'x', keys: [{ t: 0, v: 1, bezier: [0, 0, 1] }] }] }] }), 'a short bezier tuple is refused');
ok(accepts('batch_edit', { edits: [{ id: 'a', props: { scale: 1, op: .5, x: 10, rot: 0 } }, { id: 'b', keyframes: [{ prop: 'y', keys: [{ t: 0, v: 1 }, { t: 1, v: 2, ease: 'out' }] }] }] }), 'batch_edit accepts several clips');
ok(refuses('batch_edit', { edits: [] }), 'an empty batch is refused');
ok(accepts('apply_effects', { ids: ['a', 'b'], effects: { blur: 4, op: .8 } }), 'apply_effects accepts one set of effects');
ok(accepts('apply_preset', { name: 'Card' }), 'apply_preset accepts a name');
ok(accepts('inspect_project', { props: ['x', 'op'], keys: true, limit: 20 }), 'inspect_project accepts a field list');
ok(accepts('project_state', {}), 'project_state accepts an empty request');
ok(TOOLS.some(t => t.name === 'list_presets') && TOOLS.some(t => t.name === 'set_keyframes'), 'old and new tools are both listed');
ok(accepts('update_clips', { updates: [{ id: 'a', media: 'm1', start: 1 }] }), 'update_clips can replace media');
ok(accepts('import_media', { paths: ['/tmp/a.mp4'], bin: 'B-roll' }), 'import_media accepts a folder');
ok(accepts('set_media_bins', { create: [{ name: 'B-roll', parent: null }], rename: [{ id: 'f', name: 'Cuts' }], delete: ['f'], move: [{ id: 'm', bin: null }] }), 'set_media_bins accepts create, rename, delete and move');
ok(refuses('set_media_bins', { nope: 1 }), 'set_media_bins refuses an unknown field');
ok(INSTRUCTIONS.includes('set_media_bins') && INSTRUCTIONS.includes('No gaps') && INSTRUCTIONS.includes('trim_clips'), 'instructions mention folders, No gaps and trim');

// ---------- presets e favoritos ----------
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'avantik-motion-'));
const srcDir = path.join(root, 'sources'); fs.mkdirSync(srcDir);
const photo = path.join(srcDir, 'photo.png'), tone = path.join(srcDir, 'tone.wav');
fs.writeFileSync(photo, 'png-bytes-shared'); fs.writeFileSync(tone, 'wav-bytes-shared');
const innerNull = mk('null', { dur: 2, name: 'Null' }, 1920, 1080); innerNull.id = 'null1';
const innerBox = mk('rect', { dur: 2, name: 'Box' }, 1920, 1080); innerBox.parent = 'null1';
innerBox.kf.x = [{ t: 0, v: 0, e: 'bezier', bz: [.2, 0, .4, 1] }, { t: 1, v: 80, e: 'smooth' }];
const innerText = mk('text', { dur: 2, name: 'Title', text: 'Hello' }, 1920, 1080); innerText.p.font = 'Inter';
const innerImg = mk('image', { dur: 2, name: 'Photo', media: 'img1' }, 1920, 1080);
const innerAud = mk('audio', { dur: 1, name: 'Tone', media: 'au1' }, 1920, 1080);
const seq = { W: 1920, H: 1080, tracks: 2, atracks: 1, vt: [], at: [], clips: [innerNull, innerBox, innerText, innerImg, innerAud] };
const nest = mk('nest', { dur: 2, name: 'Card' }, 1920, 1080); nest.nest = 'seq1';
const whole = normProject({
  W: 1920, H: 1080, fps: 30, clips: [nest], nests: { seq1: seq },
  media: { img1: { kind: 'image', name: 'photo.png', path: photo, w: 8, h: 8 }, au1: { kind: 'audio', name: 'tone.wav', path: tone, dur: 1 } },
  fonts: [{ family: 'Inter' }],
});
const packed = packNest(whole, whole, nest.id);
ok(typeof packed !== 'string', `pack nest: ${packed}`);
if (typeof packed !== 'string') {
  const a = await savePreset(root, { ...packed, name: 'Card', description: 'A card', category: 'UI' });
  const b = await savePreset(root, { ...packed, name: 'Card again', category: 'UI' });
  const mediaDir = path.join(root, 'preset-media');
  const files = fs.readdirSync(mediaDir).filter(n => n !== 'manifest.json');
  eq(files.length, 2, 'two presets share the two media files');
  fs.rmSync(photo); fs.rmSync(tone);
  const da = readPreset(root, a.id), db = readPreset(root, b.id);
  ok(fs.existsSync(da.media.img1.path) && da.media.img1.path === db.media.img1.path, 'presets still read after the originals are deleted');
  eq(da.seq.clips.find(c => c.name === 'Box')?.kf.x[0].bz?.[0], .2, 'preset keeps the bezier handles');
  eq(da.fonts[0].family, 'Inter', 'a font without a file stays a family name');
  const one = fresh(), two = fresh();
  const i1 = adoptPreset(one, da), i2 = adoptPreset(two, da), i3 = adoptPreset(one, da);
  ok(i1.clip.nest !== i3.clip.nest, 'two inserts get independent nests');
  eq(i1.mediaIds.length, 2, 'the first insert adds the media');
  eq(i3.mediaIds.length, 0, 'the second insert reuses the same stored paths');
  const kids = one.nests[i1.clip.nest].clips;
  const child = kids.find(c => c.name === 'Box')!, parent = kids.find(c => c.name === 'Null')!;
  eq(child.parent, parent.id, 'parent links are remapped');
  ok(two.nests[i2.clip.nest].clips.some(c => c.type === 'audio'), 'the copy in another project keeps the audio');
  const gone = deletePreset(root, a.id);
  eq(gone.removed.length, 0, 'deleting one preset keeps media the other still uses');
  ok(readPreset(root, b.id).media.au1.path.endsWith(path.basename(db.media.au1.path)), 'the remaining preset still opens');
  const last = deletePreset(root, b.id);
  eq(last.removed.length, 2, 'the last preset releases its media');
  ok(!fs.existsSync(db.media.img1.path), 'unused preset media is removed');
}

const original = path.join(srcDir, 'clip.mov'); fs.writeFileSync(original, 'same-bytes');
const fav1 = await addFavorite(root, { path: original, name: 'clip.mov', kind: 'video', dur: 3 });
const fav2 = await addFavorite(root, { path: original, name: 'clip.mov', kind: 'video', dur: 3 });
eq(fav1.id, fav2.id, 'the same file is not copied twice');
eq(listFavorites(root).length, 1, 'favorites list has one item');
clearFavorites(root);
ok(fs.existsSync(original), 'clearing favorites leaves the original file');
eq(listFavorites(root).length, 0, 'favorites list is empty after clearing');
ok(!fs.existsSync(path.join(root, 'favorite-media', fav1.file)), 'the stored copy is deleted');
let missing = false;
try { await addFavorite(root, { path: path.join(srcDir, 'gone.mov'), name: 'gone.mov', kind: 'video' }) } catch { missing = true }
ok(missing, 'a missing favorite is refused');
let bad = false;
try { await addFavorite(root, { path: original, name: 'notes.txt', kind: 'font' }) } catch { bad = true }
ok(bad, 'unsupported favorite media is refused');
ok(fs.existsSync(original), 'a refused favorite does not delete the original');

writeWorkspace(root, { pps: 120, trackH: 'compact', poolOn: true, graphOn: true, libTab: 'presets', openSecs: ['Transform'], tab: 'fx', lay: 'side', pvw: 480, selection: 'nope' } as any);
const ws = readWorkspace(root);
eq(ws.pps, 120, 'workspace keeps the timeline zoom');
eq(ws.libTab, 'presets', 'workspace keeps the library tab');
ok(!('selection' in ws), 'workspace does not keep the selection');
eq(listPresets(root).length, 0, 'preset list is empty after both were deleted');

const example = '/Users/adelarpereiramartins/editor-de-animacao/projects/relogio-laptop-controle/relogio-laptop-controle.json';
if (fs.existsSync(example)) {
  const raw = JSON.parse(fs.readFileSync(example, 'utf8'));
  const p = normProject(raw), again = normProject(JSON.parse(JSON.stringify(p)));
  eq(p.clips.length, again.clips.length, 'the example project keeps its clip count');
  ok(p.clips.every(c => Object.values(c.kf).flat().every(k => k.e !== 'bezier')), 'an old project has no bezier unless it stored one');
}

fs.rmSync(root, { recursive: true, force: true });
if (failed) { console.error(failed + ' failed'); process.exit(1) }
console.log('motion checks passed');
