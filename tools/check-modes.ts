// Liga, sem espaços, aparo, pastas e troca de mídia, pelo mesmo caminho que o Claude usa. Sem Electron.
// O import do editor só acontece depois dos substitutos de window e document: o empacotador deixa o import() para a hora da chamada.
import { isA, isMedia, mk, normProject, onFrame, type Clip, type Project } from '../src/engine/model';
import { applyV1Moves, followersIn, followersOf, isV1, packedTargets, relieve, rippleTargets, v1HasMedia, type Place } from '../src/editor/link';

let failed = 0;
const ok = (cond: unknown, msg: string) => { if (!cond) { failed++; console.error('FAIL', msg) } };
const eq = (a: unknown, b: unknown, msg: string) => ok(a === b, `${msg} (${JSON.stringify(a)} !== ${JSON.stringify(b)})`);
const near = (a: number, b: number, msg: string) => ok(Math.abs(a - b) < 1e-3, `${msg} (${a} vs ${b})`);

const g = globalThis as any;
g.window = g;
g.addEventListener = () => {};
g.removeEventListener = () => {};
const span = { textContent: '' };
const chip: any = { hidden: true, dataset: {}, title: '', onclick: null, querySelector: (s: string) => s === 'span' ? span : null };
g.document = {
  querySelector: (s: string) => s === '#bmcp' ? chip : null,
  createElement: () => ({ className: '', innerHTML: '', querySelector: () => null, querySelectorAll: () => [], append() {}, classList: { add() {}, remove() {}, contains: () => false } }),
  activeElement: null,
};
let classify: (paths: string[]) => any[] = paths => paths.map(p => ({ path: p, name: p.split('/').pop(), kind: 'video' }));
let reply: any = null;
g.api = {
  log: () => Promise.resolve(),
  onMcp(fn: (id: number, tool: string, args: any) => Promise<void>) { handler = fn },
  mcpReply: async (_id: number, r: any) => { reply = r },
  onMcpState() {},
  mcpState: async () => ({ on: false, clients: [], busy: 0 }),
  copy: async () => {},
  report: async () => '',
  mcpSetup: async () => ({ code: '', desktop: '' }),
  mcpSet: async (on: boolean) => ({ on, clients: [], busy: 0 }),
  fileUrl: (p: string) => 'file://' + p,
  classify: async (paths: string[]) => classify(paths),
  readText: async () => '',
  presetList: async () => [],
  cancelExport: async () => {},
};

let handler: ((id: number, tool: string, args: any) => Promise<void>) | null = null;
const { makeMcp } = await import('../src/editor/mcp.ts');

let project: Project;
let linkOn = false, packOn = false;
const P = () => project;
const ft = (v: number) => onFrame(v, P().fps);
const locked = (c: Clip) => !!(isA(c) ? P().at : P().vt)[c.track]?.lock;
function placeMap(): Map<string, Place> { const m = new Map<string, Place>(); for (const c of P().clips) m.set(c.id, { start: c.start, dur: c.dur, track: c.track }); return m }
function startMap() { return new Map(P().clips.map(c => [c.id, c.start])) }
function overlap(tr: number, s: number, d: number, ex: string, au = false) {
  return P().clips.some(o => o.id !== ex && isA(o) === au && o.track === tr && s < o.start + o.dur - 1e-6 && s + d > o.start + 1e-6);
}
function freeTrack(s: number, d: number, ex: string, au = false, from = 0) {
  const n = au ? P().atracks : P().tracks, metas = au ? P().at : P().vt;
  for (let i = from; i < n; i++) if (!metas[i]?.lock && !overlap(i, s, d, ex, au)) return i;
  return au ? P().atracks++ : P().tracks++;
}
function topTrack(c: Clip) {
  const hi = P().clips.filter(o => !isA(o) && o.type !== 'null' && o.start < c.start + c.dur - 1e-6 && o.start + o.dur > c.start + 1e-6).reduce((m, o) => Math.max(m, o.track + 1), 1);
  return freeTrack(c.start, c.dur, c.id, false, hi);
}
function insertTrack(at: number, au = false) {
  for (const o of P().clips) if (isA(o) === au && o.track >= at) o.track++;
  const M = au ? P().at : P().vt; const n = au ? P().atracks : P().tracks; while (M.length < n) M.push({}); M.splice(at, 0, {}); if (au) P().atracks++; else P().tracks++;
}
function newCapTrack() { const M = P().vt; while (M.length < P().tracks) M.push({}); const n = P().vt.filter(m => m?.cap).length; M[P().tracks] = { cap: true, name: n ? `Captions ${n + 1}` : 'Captions' }; return P().tracks++ }
function parkClip(c: Clip): number {
  if (!isA(c) && !!P().vt[c.track]?.cap) return newCapTrack();
  if (isA(c)) { const at = P().atracks; insertTrack(at, true); return at }
  const at = P().tracks; insertTrack(at, false); return at;
}
function v1Open() { return !P().vt[0]?.lock && !P().clips.some(o => !isA(o) && o.track === 0 && !isMedia(o)) }
function closeGaps() {
  if (!packOn || !v1HasMedia(P().clips)) return;
  relieve(P(), applyV1Moves(P(), packedTargets(P().clips, [], -1, P().fps, startMap(), locked), { link: linkOn, locked }, placeMap()), parkClip, locked);
}
function placeOnV1(c: Clip) {
  c.track = 0;
  const base = placeMap(); base.set(c.id, { start: c.start, dur: c.dur, track: 0 });
  const starts = startMap(); starts.set(c.id, c.start);
  if (packOn) {
    const targets = packedTargets([...P().clips, c], [c.id], c.start, P().fps, starts, locked);
    c.start = targets.get(c.id) ?? ft(c.start); targets.delete(c.id);
    relieve(P(), applyV1Moves(P(), targets, { link: linkOn, locked }, base), parkClip, locked); return;
  }
  const r = rippleTargets(P().clips, c.start, c.dur, new Set([c.id]), locked, P().fps);
  if (r === 'blocked') { const ends = P().clips.filter(isV1).map(o => o.start + o.dur); c.start = ft(ends.length ? Math.max(...ends) : c.start); return }
  if (r !== 'fit') relieve(P(), applyV1Moves(P(), r, { link: linkOn, locked }, base), parkClip, locked);
}
function deleteFollowers(a: number, b: number) {
  const gone = new Set(followersIn(P().clips, a, b).filter(c => !locked(c)).map(c => c.id)); if (!gone.size) return;
  for (const ch of P().clips) if (ch.parent && gone.has(ch.parent) && !gone.has(ch.id)) ch.parent = null;
  P().clips = P().clips.filter(c => !gone.has(c.id));
}
function del(ids: string[], ripple: boolean) {
  const L = P().clips.filter(c => ids.includes(c.id) && !locked(c)); if (!L.length) return;
  const gone = new Set(L.map(c => c.id));
  if (linkOn) for (const c of L) if (isV1(c) && c.media) for (const f of followersOf(P().clips, c, gone)) if (!locked(f)) gone.add(f.id);
  for (const ch of P().clips.filter(o => o.parent && gone.has(o.parent) && !gone.has(o.id))) ch.parent = null;
  P().clips = P().clips.filter(o => !gone.has(o.id));
  if (ripple) {
    const v1 = L.filter(isV1);
    if (linkOn && !packOn && v1.length) {
      const base = placeMap(), targets = new Map<string, number>();
      for (const o of P().clips) if (isV1(o) && !locked(o)) { let d = 0; for (const c of v1) if (o.start >= c.start + c.dur - 1e-6) d += c.dur; if (d > 1e-6) targets.set(o.id, ft(o.start - d)) }
      relieve(P(), applyV1Moves(P(), targets, { link: linkOn, locked }, base), parkClip, locked);
    }
    for (const c of L.sort((a, b) => b.start - a.start)) {
      if (isV1(c) && (packOn || linkOn)) continue;
      for (const o of P().clips) if (isA(o) === isA(c) && o.track === c.track && o.start >= c.start + c.dur - 1e-6) o.start = ft(o.start - c.dur);
    }
  }
  closeGaps();
}

function clip(type: string, name: string, start: number, dur: number, track = 0, media: string | null = null): Clip {
  const c = mk(type, { name, start, dur, track, media }, 1920, 1080); c.id = name; return c;
}
function boot(clips: Clip[], extra: Record<string, unknown> = {}) {
  linkOn = false; packOn = false;
  project = normProject({
    W: 1920, H: 1080, fps: 30, bg: '#101014', tracks: 4, atracks: 2, clips,
    media: {
      m: { kind: 'video', name: 'Talk', path: '/tmp/talk.mp4', dur: 20, w: 1920, h: 1080 },
      short: { kind: 'video', name: 'Short', path: '/tmp/short.mp4', dur: 1, w: 320, h: 180 },
      pic: { kind: 'image', name: 'Pic', path: '/tmp/pic.png', w: 400, h: 300 },
      take: { kind: 'video', name: 'Take', path: '/tmp/take.mp4', dur: 30, w: 1280, h: 720 },
      snd: { kind: 'audio', name: 'Room', path: '/tmp/room.wav', dur: 20 },
    },
    ...extra,
  });
}
const named = (n: string) => P().clips.find(c => c.name === n);
const gone = (n: string) => ok(!named(n), `${n} is gone`);
const stay = (n: string, start: number, dur?: number) => { const c = named(n); ok(!!c, `${n} stays`); if (!c) return; near(c.start, start, `${n} starts at ${start}`); if (dur !== undefined) near(c.dur, dur, `${n} lasts ${dur}`) };

makeMcp({
  P, t: () => 0, sel: () => [], file: () => null, projName: () => 'Test', dirty: () => true, last: () => JSON.stringify(P()), busy: () => false,
  apply() {}, restore(s: string) { project = JSON.parse(s) }, flush() {},
  overlap, free: (c: Clip) => isA(c) ? freeTrack(c.start, c.dur, c.id, true) : c.type === 'video' && !P().vt[0]?.lock && !overlap(0, c.start, c.dur, c.id, false) ? 0 : topTrack(c),
  reparent: (c: Clip, pid: string | null) => { c.parent = pid; return true },
  clipOf: async (id: string) => { const m = P().media[id]; return mk(m.kind, { name: m.name, dur: m.kind === 'image' ? 4 : m.dur || 5, media: id, w: m.w || 100, h: m.h || 100 }, P().W, P().H) },
  split: () => [], del, undo() {}, toast() {}, dialog() {}, closeDlg() {},
  whole: () => P(), trail: () => [], span: () => 10, shared: () => 1, nest: () => 'no', unnest: () => ({ ids: [], lost: '' }), detach() {}, openNest() {}, closeNest() {},
  mac: () => false, makeMask: () => 'no', maskRun: () => null, trackMask: () => 'no', trackRun: () => null,
  whisperReady: async () => false, hear: async () => null, rescale() {}, splitAudio: (c: Clip) => c, capTrack: () => 1,
  speedOpts: {} as any, measure: async (f: any) => ({ kind: f.kind, name: f.name, path: f.path, dur: 8, w: 640, h: 360 }), lut: async () => {}, loadMedia() {}, saveTo: async () => true,
  captions: () => [], job: () => null, startExport: async () => { throw new Error('no export') },
  linkOn: () => linkOn, packOn: () => packOn, v1Open, placeOnV1, closeGaps, deleteFollowers, relieve: (ids: Set<string>) => relieve(P(), ids, parkClip, locked),
} as any);

async function call(tool: string, args: any) {
  reply = null;
  try { await handler!(1, tool, args) } catch (e) { return { fault: { code: 'throw', detail: String(e) } } }
  return reply || { fault: { code: 'silent' } };
}
const must = (r: any, msg: string) => { ok(!!r.ok, `${msg}${r.ok ? '' : ` — ${r.refused || JSON.stringify(r.fault)}`}`); return r.ok || '' };
const refuses = async (tool: string, args: any, msg: string) => { const r = await call(tool, args); ok(!!r.refused, `${msg}${r.refused ? '' : ` — ${r.ok || JSON.stringify(r.fault)}`}`); return r.refused || '' };

const video = (name: string, start: number, dur: number, track = 0) => clip('video', name, start, dur, track, 'm');
const text = (name: string, start: number, dur: number, track = 1) => clip('text', name, start, dur, track);

// ---------- Q e W: o trecho tirado, com e sem emendar ----------
boot([video('V', 0, 10), video('B', 12, 4), text('Gone', 1, 1), text('Edge', 4, 1), text('Keep', 6, 1), text('Lock', 2, 1, 2), text('Kid', 8, 1, 3)]);
P().vt[2] = { lock: true }; named('Kid')!.parent = 'Gone';
{
  const r = await call('trim_clips', { trims: [{ id: 'V', start: 4 }] });
  must(r, 'head trim with the modes off');
  stay('V', 4, 6); near(named('V')!.srcIn, 4, 'head trim moves the in-point');
  stay('B', 12, 4); gone('Gone'); stay('Edge', 4, 1); stay('Keep', 6, 1); stay('Lock', 2, 1);
  eq(named('Kid')!.parent, null, 'a child of a deleted follower is unparented');
}
boot([video('V', 0, 10), video('B', 12, 4), text('Gone', 1, 1), text('Edge', 4, 1), text('Keep', 6, 1), text('Lock', 2, 1, 2), text('After', 13, 1)]);
P().vt[2] = { lock: true }; linkOn = true; packOn = true;
{
  const r = await call('trim_clips', { trims: [{ id: 'V', start: 4 }] });
  must(r, 'head trim packs and keeps the offset inside the part that stays');
  stay('V', 0, 6); near(named('V')!.srcIn, 4, 'packed head trim still moves the in-point');
  stay('Edge', 0, 1); stay('Keep', 2, 1); stay('Lock', 2, 1); gone('Gone');
  stay('B', 6, 4); stay('After', 7, 1);
}
boot([video('V', 0, 10), text('Before', 4, 1), text('AtPlay', 6, 2), text('Past', 7, 5), text('AtEnd', 10, 1)]);
{
  const r = await call('trim_clips', { trims: [{ id: 'V', end: 6 }] });
  must(r, 'tail trim deletes who starts in the removed tail');
  stay('V', 0, 6); near(named('V')!.srcIn, 0, 'a tail trim does not move the in-point');
  stay('Before', 4, 1); gone('AtPlay'); gone('Past'); stay('AtEnd', 10, 1);
}
boot([video('V', 0, 10), text('Other', 2, 1, 1)]);
linkOn = true; packOn = true;
{
  const before = JSON.stringify(P());
  const why = await refuses('trim_clips', { trims: [{ id: 'V', start: 4 }, { id: 'Nope', end: 3 }] }, 'a bad trim refuses the whole call');
  ok(why.includes('Nope'), 'the refusal names the missing clip');
  eq(JSON.stringify(P()), before, 'a refused trim changes nothing');
  stay('Other', 2, 1);
}

// ---------- cortar tempo não apaga quem atravessa; No gaps emenda depois ----------
boot([video('A', 0, 4), video('B', 10, 4), text('Cross', 0.5, 3), text('Inside', 1.5, 0.2), text('WithB', 11, 1)]);
{
  const r = await call('cut_ranges', { ranges: [{ start: 1, end: 2 }] });
  must(r, 'cut with the modes off');
  const v1 = P().clips.filter(c => c.type === 'video').sort((a, b) => a.start - b.start);
  eq(v1.length, 3, 'the cut splits the video instead of deleting the tail');
  near(v1[0].start, 0, 'the head of the cut stays at 0'); near(v1[0].dur, 1, 'the head keeps only what was before the cut');
  near(v1[1].start, 1, 'the tail of the cut closes the hole'); near(v1[1].dur, 2, 'the tail keeps what was after the cut');
  near(v1[2].start, 9, 'a later clip shifts by the cut, and no further'); near(v1[2].dur, 4, 'the later clip keeps its length');
  stay('Cross', 0.5, 2); gone('Inside'); stay('WithB', 10, 1);
  const deleted = r.ok.split('Deleted:')[1] || '';
  ok(!deleted.includes('Cross'), 'the crossing clip is not in the deleted list');
  ok(r.ok.includes('Texts that cross a cut'), 'a text that crosses the cut is pointed out');
}
boot([video('A', 0, 4), video('B', 10, 4), text('WithB', 11, 1)]);
linkOn = true; packOn = true;
{
  const r = await call('cut_ranges', { ranges: [{ start: 1, end: 2 }] });
  must(r, 'cut with No gaps packs V1 and Link keeps the follower with its clip');
  const v1 = P().clips.filter(c => c.type === 'video').sort((a, b) => a.start - b.start);
  near(v1[0].start, 0, 'packed head stays at 0'); near(v1[1].start, 1, 'packed tail stays against the head');
  near(v1[2].start, 3, 'No gaps pulls the later clip against the cut'); near(v1[2].dur, 4, 'packing does not change its length');
  stay('WithB', 4, 1);
}
boot([video('A', 0, 8), text('Held', 3, 2, 1)]);
P().vt[1] = { lock: true };
{
  const before = JSON.stringify(P());
  const why = await refuses('cut_ranges', { ranges: [{ start: 1, end: 2 }] }, 'a locked track after the cut refuses');
  ok(why.toLowerCase().includes('locked'), 'the refusal says the track is locked');
  eq(JSON.stringify(P()), before, 'a refused cut changes nothing');
}

// ---------- pôr clipe na V1 empurra, ou emenda quando No gaps está ligado ----------
boot([video('A', 0, 5)]);
{
  const r = await call('add_clips', { clips: [{ type: 'video', media: 'm', start: 0, dur: 4, name: 'New' }] });
  must(r, 'a video with no track ripples V1 even when the toggles are off');
  stay('New', 0, 4); eq(named('New')!.track, 0, 'the new video lands on V1'); stay('A', 4, 5);
}
boot([video('A', 0, 5), video('B', 10, 5)]);
packOn = true;
{
  const r = await call('add_clips', { clips: [{ type: 'video', media: 'm', start: 13, dur: 5, name: 'New' }] });
  must(r, 'No gaps packs a drop after the last midpoint');
  stay('A', 0, 5); stay('B', 5, 5); stay('New', 10, 5); eq(named('New')!.track, 0, 'the packed video stays on V1');
}
boot([video('A', 0, 5)]);
packOn = true;
{
  const r = await call('add_clips', { clips: [{ type: 'video', media: 'm', start: 20, dur: 4, name: 'Only' }] });
  must(r, 'a late drop packs against the last clip');
  stay('A', 0, 5); stay('Only', 5, 4);
}
boot([]);
packOn = true;
{
  const r = await call('add_clips', { clips: [{ type: 'video', media: 'm', start: 20, dur: 4, name: 'First' }] });
  must(r, 'the first media on an empty V1 still packs');
  stay('First', 0, 4);
}
boot([video('A', 0, 5)]);
{
  const r = await call('add_clips', { clips: [{ type: 'video', media: 'm', start: 20, dur: 4, name: 'Later' }] });
  must(r, 'with No gaps off, empty time stays empty');
  stay('Later', 20, 4); stay('A', 0, 5);
}
boot([video('A', 0, 5), text('Title', 0, 2, 1)]);
{
  const r = await call('add_clips', { clips: [{ type: 'video', media: 'm', start: 0, dur: 4, track: 'V1', name: 'New' }] });
  must(r, 'an explicit video on an open V1 ripples that track');
  stay('New', 0, 4); stay('A', 4, 5); stay('Title', 0, 2);
}
boot([video('A', 0, 5)]);
P().vt[0] = { lock: true };
{
  const why = await refuses('add_clips', { clips: [{ type: 'video', media: 'm', start: 0, dur: 4, track: 'V1', name: 'New' }] }, 'an explicit clip on a locked V1 is refused');
  ok(why.toLowerCase().includes('locked'), 'the refusal names the lock');
  eq(P().clips.length, 1, 'the refused clip is not added');
}
boot([video('A', 0, 5), text('Note', 1, 1)]);
linkOn = true;
{
  const r = await call('add_clips', { clips: [{ type: 'video', media: 'm', start: 0, dur: 4, name: 'New' }] });
  must(r, 'a ripple with Link moves a follower of the clip that slides forward');
  stay('New', 0, 4); stay('A', 4, 5); stay('Note', 5, 1);
}
boot([video('A', 0, 5)]);
{
  const r = await call('add_clips', { clips: [{ type: 'text', start: 0, dur: 2, track: 'V1', name: 'Title', props: { text: 'Hi' } }, { type: 'video', media: 'm', start: 0, dur: 4, name: 'New' }] });
  must(r, 'a text put on open V1 ripples, and a later video in the same call sees that V1 is no longer only media');
  stay('Title', 0, 2); eq(named('Title')!.track, 0, 'the text is on V1');
  stay('A', 2, 5);
  ok(named('New')!.track !== 0, 'the video is not pushed onto a V1 that now holds text');
}

// ---------- mover com ligação, e emendar depois ----------
boot([video('A', 0, 5), video('B', 10, 5), text('FA', 1, 1), text('FB', 12, 1), text('Wall', 5, 1)]);
linkOn = true; packOn = true;
{
  const r = await call('update_clips', { updates: [{ id: 'A', start: 20 }] });
  must(r, 'moving one V1 clip with Link and No gaps keeps each follower inside its own clip');
  stay('B', 0, 5); stay('FB', 2, 1); stay('A', 5, 5); stay('FA', 6, 1); stay('Wall', 5, 1);
}
boot([video('A', 0, 5), text('T', 1, 1), text('U', 5, 1)]);
linkOn = true;
{
  const r = await call('update_clips', { updates: [{ id: 'A', start: 4 }] });
  must(r, 'Link moves a follower onto a new track when it would cover another clip');
  stay('A', 4, 5); stay('T', 5, 1); stay('U', 5, 1);
  ok(named('T')!.track !== named('U')!.track, 'the overlapping follower is parked on another track');
}
boot([video('A', 0, 10), text('T', 2, 1)]);
{
  const r = await call('update_clips', { updates: [{ id: 'A', start: 4 }] });
  must(r, 'with Link off, a V1 move leaves the other tracks');
  stay('A', 4, 10); stay('T', 2, 1);
}

// ---------- trocar o arquivo do clipe ----------
boot([video('Talk', 0, 10)]);
named('Talk')!.p.op = .5; named('Talk')!.speed = 2; named('Talk')!.srcIn = 1;
{
  const before = JSON.stringify(P());
  const why = await refuses('update_clips', { updates: [{ id: 'Talk', media: 'short', start: 3 }] }, 'a shorter file refuses the whole update');
  eq(why, '"Short" is shorter than this clip (1.00 s of media, 20.00 s needed), so it was not replaced.', 'the refusal explains the lengths');
  eq(JSON.stringify(P()), before, 'a short file changes nothing, including the start sent with it');
}
boot([video('Talk', 0, 4)]);
named('Talk')!.p.op = .5; named('Talk')!.speed = 2; named('Talk')!.srcIn = 3;
{
  const r = await call('update_clips', { updates: [{ id: 'Talk', media: 'take' }] });
  must(r, 'a long enough file replaces the clip');
  const c = P().clips.find(x => x.id === 'Talk')!;
  eq(c.media, 'take', 'the clip points at the new media');
  eq(c.name, 'Take', 'the clip takes the new file name when it still had the old one');
  near(c.srcIn, 0, 'the in-point goes back to the start of the new file');
  near(c.start, 0, 'replace keeps the start'); near(c.dur, 4, 'replace keeps the length');
  eq(c.speed, 2, 'replace keeps the speed'); eq(c.p.op, .5, 'replace keeps the effects');
}
boot([video('Talk', 0, 4)]);
{
  const r = await call('update_clips', { updates: [{ id: 'Talk', media: 'take', name: 'Kept' }] });
  must(r, 'an explicit name wins over the file name');
  eq(P().clips.find(x => x.id === 'Talk')!.name, 'Kept', 'the requested name stays');
}
boot([clip('image', 'Pic', 0, 4, 0, 'pic')]);
named('Pic')!.srcIn = 2;
{
  const r = await call('update_clips', { updates: [{ id: 'Pic', media: 'pic' }] });
  must(r, 'the same image id is a no-op');
  near(named('Pic')!.srcIn, 2, 'an image that is not replaced keeps its in-point');
}
boot([video('Talk', 0, 4)]);
{
  const why = await refuses('update_clips', { updates: [{ id: 'Talk', media: 'pic', start: 2 }] }, 'a photo cannot replace a video');
  ok(why.includes('image'), 'the refusal names the kind');
  stay('Talk', 0, 4); eq(named('Talk')!.media, 'm', 'the video file stays');
}

// ---------- pastas ----------
boot([]);
{
  const r = await call('set_media_bins', { create: [{ name: 'B-roll', parent: null }, { name: 'Day', parent: 'B-roll' }, { name: '', parent: null }] });
  const text = must(r, 'folders are created in order, and a later one can sit inside an earlier name');
  const broll = P().bins!.find(b => b.name === 'B-roll')!, day = P().bins!.find(b => b.name === 'Day')!, plain = P().bins!.find(b => b.name === 'Folder')!;
  eq(day.parent, broll.id, 'Day sits inside B-roll');
  eq(plain.parent, null, 'an empty name becomes Folder at the top');
  ok(text.includes(broll.id) && text.includes(day.id), 'the answer lists the created ids');
  const moved = await call('set_media_bins', { move: [{ id: 'm', bin: 'Day' }], delete: [broll.id] });
  must(moved, 'deleting a folder lifts what was inside it');
  eq(P().media.m.bin, day.id, 'media moved into Day stays there when B-roll is deleted');
  eq(day.parent, null, 'Day moves up to the top');
  ok(!P().bins!.some(b => b.id === broll.id), 'B-roll is gone');
  const cleared = await call('set_media_bins', { move: [{ id: 'm', bin: null }], delete: P().bins!.map(b => b.id) });
  must(cleared, 'moving to the top and deleting the last folders');
  eq(P().media.m.bin, undefined, 'the file is back at the top');
  ok(P().bins === undefined, 'an empty folder list is left out of the project');
}
boot([]);
{
  const before = JSON.stringify(P());
  const why = await refuses('set_media_bins', { create: [{ name: 'A', parent: null }], move: [{ id: 'missing', bin: null }] }, 'a bad move undoes the folder created in the same call');
  ok(why.includes('missing'), 'the refusal names the media');
  eq(JSON.stringify(P()), before, 'nothing from the failed call remains');
  const none = await refuses('set_media_bins', { create: [{ name: 'A', parent: 'Nope' }] }, 'a missing parent refuses');
  ok(none.includes('Nope'), 'the refusal names the missing folder');
}
boot([]);
{
  classify = () => [{ path: '/tmp/new.mp4', name: 'new.mp4', kind: 'video' }];
  const made = await call('set_media_bins', { create: [{ name: 'B-roll', parent: null }] });
  must(made, 'a folder for the import');
  const id = P().bins![0].id;
  const r = await call('import_media', { paths: ['/tmp/new.mp4'], bin: 'B-roll' });
  const line = must(r, 'import puts a new file in the named folder');
  const mid = Object.keys(P().media).find(k => P().media[k].path === '/tmp/new.mp4')!;
  eq(P().media[mid].bin, id, 'the new file is in B-roll');
  ok(typeof P().media[mid].added === 'number' && P().media[mid].added! > 0, 'the new file remembers when it was added');
  ok(line.includes('folder "B-roll"'), 'the answer names the folder');
  P().media[mid].bin = undefined;
  const again = await call('import_media', { paths: ['/tmp/new.mp4'], bin: 'B-roll' });
  must(again, 'importing a file that is already there');
  eq(P().media[mid].bin, undefined, 'a second import does not move the file');
  const missing = await refuses('import_media', { paths: ['/tmp/other.mp4'], bin: 'Missing' }, 'an unknown folder refuses the import');
  ok(missing.includes('B-roll'), 'the refusal lists the folders that exist');
  ok(!Object.values(P().media).some(m => m.path === '/tmp/other.mp4'), 'the refused import adds no file');
}

// ---------- o que o Claude lê ----------
boot([video('A', 0, 4)]);
linkOn = true; packOn = false;
{
  const r = await call('get_project', {});
  const text = must(r, 'get_project');
  ok(text.includes('Modes: Link on, No gaps off.'), 'get_project says which modes are on');
  const seen = await call('inspect_project', {});
  const info = JSON.parse(must(seen, 'inspect_project'));
  eq(info.modes.link, true, 'inspect_project reports Link'); eq(info.modes.noGaps, false, 'inspect_project reports No gaps');
  const state = await call('project_state', {});
  const sum = JSON.parse(must(state, 'project_state'));
  eq(sum.link, true, 'project_state reports Link'); eq(sum.noGaps, false, 'project_state reports No gaps');
}

// ---------- apagar com ligação, e emendar quando No gaps está ligado ----------
boot([video('A', 0, 5), video('B', 5, 5), text('InA', 1, 1), text('InB', 6, 1), text('Lock', 2, 1, 2)]);
P().vt[2] = { lock: true }; linkOn = true;
{
  const r = await call('delete_clips', { ids: ['A'] });
  must(r, 'deleting a V1 media clip with Link removes its followers and does not close the gap');
  gone('A'); gone('InA'); stay('Lock', 2, 1); stay('B', 5, 5); stay('InB', 6, 1);
}
boot([video('A', 0, 5), video('B', 5, 5), text('InA', 1, 1), text('InB', 6, 1)]);
linkOn = true; packOn = true;
{
  const r = await call('delete_clips', { ids: ['A'], ripple: true });
  must(r, 'No gaps packs after a linked delete');
  gone('A'); gone('InA'); stay('B', 0, 5); stay('InB', 1, 1);
}
boot([video('A', 0, 5), video('B', 5, 5, 1), text('T', 1, 1)]);
{
  const r = await call('delete_clips', { ids: ['A'], ripple: true });
  must(r, 'ripple without Link only moves the same track');
  gone('A'); stay('T', 1, 1); stay('B', 5, 5);
}

if (failed) { console.error(failed + ' failed'); process.exit(1) }
console.log('mode checks passed');
