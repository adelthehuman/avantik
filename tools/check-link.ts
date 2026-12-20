// Conferência da ligação com a V1, do encaixe sem buracos e das pastas da janela de mídias. Sem Electron.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { mk, normProject, type Clip, type Project } from '../src/engine/model';
import { applyV1Moves, followersIn, followersOf, isV1, packedTargets, relieve, rippleTargets, v1HasMedia } from '../src/editor/link';
import { readWorkspace, writeWorkspace } from '../src/library/store';

let failed = 0;
const ok = (cond: unknown, msg: string) => { if (!cond) { failed++; console.error('FAIL', msg) } };
const eq = (a: unknown, b: unknown, msg: string) => ok(a === b, `${msg} (${JSON.stringify(a)} !== ${JSON.stringify(b)})`);
const near = (a: number, b: number, msg: string) => ok(Math.abs(a - b) < 1e-3, `${msg} (${a} vs ${b})`);
const ids = (L: Clip[]) => L.map(c => c.name).sort().join(',');

function clip(type: string, name: string, start: number, dur: number, track = 0, media: string | null = null): Clip {
  const c = mk(type, { name, start, dur, track, media }, 1920, 1080);
  c.id = name;
  return c;
}
const noLock = () => false;
const starts = (L: Clip[]) => new Map(L.map(c => [c.id, c.start]));
const places = (L: Clip[]) => new Map(L.map(c => [c.id, { start: c.start, dur: c.dur, track: c.track }]));
function proj(clips: Clip[]): Project {
  return normProject({ fps: 30, tracks: 4, atracks: 2, clips, media: { m: { kind: 'video', name: 'm', dur: 20 } } });
}

// ---------- trecho removido por Q e W ----------
const v = clip('video', 'V', 0, 5, 0, 'm');
const at0 = clip('audio', 'A0', 0, 2, 0, 'm');
const at19 = clip('text', 'T19', 1.9, 1, 1);
const at2 = clip('text', 'T2', 2, 1, 1);
const head = followersIn([v, at0, at19, at2], 0, 2);
eq(ids(head), 'A0,T19', 'Q head [0, 2) keeps a follower at 0 and at 1.9');
ok(!head.some(c => c.name === 'T2'), 'a clip that starts at the new in-point stays');
ok(followersIn([v, at0, at19, at2], 0, 2).every(c => !isV1(c)), 'V1 itself is not a follower');

const tailClips = [
  v,
  clip('text', 'Before', 2.9, 1, 1),
  clip('audio', 'At3', 3, 1, 0, 'm'),
  clip('fx', 'At49', 4.9, 1, 2),
  clip('text', 'At5', 5, 1, 1),
];
eq(ids(followersIn(tailClips, 3, 5)), 'At3,At49', 'W tail [3, 5) keeps 3 and 4.9');
ok(!followersIn(tailClips, 3, 5).some(c => c.name === 'At5' || c.name === 'Before'), 'the exclusive end and the kept part stay');
const atEnd = clip('text', 'End', 5, 1, 1);
eq(ids(followersOf([v, at0, atEnd], v)), 'A0', 'a clip that starts exactly at the out-point belongs to the next span');
eq(followersOf([v, at2], { id: v.id, start: 0, dur: 2 }).length, 0, 'followersOf uses the span it is given, not a later start');

// ---------- encaixe ao arrastar ----------
const A = clip('video', 'A', 0, 5, 0, 'm'), B = clip('video', 'B', 5, 5, 0, 'm'), C = clip('video', 'C', 10, 5, 0, 'm');
const row = [A, B, C];
const packAt = (at: number) => packedTargets(row, [B.id], at, 30, starts(row), noLock);
const order = (m: Map<string, number>) => [...m.entries()].sort((a, b) => a[1] - b[1]).map(([id]) => id).join(',');
eq(order(packAt(13)), 'A,C,B', 'drop past the last midpoint puts B after C');
near(packAt(13).get('B')!, 10, 'packed B starts at 10');
eq(order(packAt(12)), 'A,B,C', 'drop before the midpoint keeps B in the middle');
eq(order(packAt(2)), 'B,A,C', 'drop before the first midpoint puts B first');
const gapped = [clip('video', 'A', 0, 5, 0, 'm'), clip('video', 'B', 10, 5, 0, 'm')];
const closed = packedTargets(gapped, [], -1, 30, starts(gapped), noLock);
near(closed.get('B')!, 5, 'closing gaps pulls B back to 5');

const lockedB = packedTargets(row, [], -1, 30, starts(row), c => c.id === 'B');
near(lockedB.get('A')!, 0, 'a locked clip is not in the way of the clip before it');
ok(!lockedB.has('B'), 'a locked V1 clip is not given a new start');
near(lockedB.get('C')!, 10, 'the clip after a locked one jumps past it');

// arrastar um clipe de outra pista (V2) para entre dois clipes da V1 com No gaps
{
  const a1 = clip('video', 'A', 0, 5, 0, 'm'), b1 = clip('video', 'B', 5, 5, 0, 'm');
  const fromV2 = clip('video', 'X', 1, 3, 1, 'm');
  const folA = clip('text', 'TA', 2, 1, 2), folB = clip('text', 'TB', 6, 1, 2);
  const Q = proj([a1, b1, fromV2, folA, folB]);
  const bMap = places(Q.clips);
  const tMap = packedTargets(Q.clips, [fromV2.id], 5, 30, starts(Q.clips), noLock);
  eq(order(tMap), 'A,X,B', 'dragging from V2 into V1 inserts X between A and B');
  near(tMap.get('X')!, 5, 'X lands right after A');
  near(tMap.get('B')!, 8, 'B shifts forward by X duration');
  applyV1Moves(Q, tMap, { link: true, locked: noLock }, bMap);
  eq(Q.clips.find(c => c.id === 'X')!.track, 0, 'X moves onto V1');
  near(Q.clips.find(c => c.id === 'TA')!.start, 2, 'follower under X old V2 span stays put');
  near(Q.clips.find(c => c.id === 'TB')!.start, 9, 'follower of B shifts along with B');
}

// ---------- inserir com espaço ----------
const one = [clip('video', 'B', 5, 5, 0, 'm')];
const rip = rippleTargets(one, 5, 4, new Set(), noLock, 30);
ok(rip instanceof Map, 'an insert into a clip ripples');
near((rip as Map<string, number>).get('B')!, 9, 'insert at the start shifts B by the new duration');
const mid = rippleTargets(one, 7, 4, new Set(), noLock, 30) as Map<string, number>;
near(mid.get('B')!, 11, 'insert into the middle shifts B by the overlap past its start');
eq(rippleTargets(one, 20, 4, new Set(), noLock, 30), 'fit', 'a drop in empty time fits');
eq(rippleTargets(one, 5, 4, new Set(), c => c.id === 'B', 30), 'blocked', 'a locked blocker refuses the ripple');

// ---------- ligação ao mover ----------
const host = clip('video', 'V', 0, 5, 0, 'm');
const talk = clip('audio', 'Talk', 1, 2, 0, 'm');
const cap = clip('text', 'Cap', 5, 2, 1);
const P = proj([host, talk, cap]);
const base = places(P.clips);
const moved = applyV1Moves(P, new Map([[host.id, 4]]), { link: true, locked: noLock }, base);
eq(ids([...moved].map(id => P.clips.find(c => c.id === id)!)), 'Talk', 'only the follower inside the original span moves');
near(P.clips.find(c => c.id === 'Talk')!.start, 5, 'the follower shifts by the same delta');
near(P.clips.find(c => c.id === 'Cap')!.start, 5, 'a clip that starts at the out-point stays');
near(P.clips.find(c => c.id === 'V')!.start, 4, 'the V1 clip lands on the target');
const held = proj([host, talk]);
applyV1Moves(held, new Map([['V', 4]]), { link: false, locked: noLock }, places(held.clips));
near(held.clips.find(c => c.id === 'Talk')!.start, 1, 'with link off the follower stays');

const pile = proj([clip('video', 'V', 0, 5, 0, 'm'), clip('audio', 'Talk', 0, 2, 0, 'm'), clip('audio', 'Song', 0, 2, 0, 'm')]);
relieve(pile, new Set(['Talk']), () => 3, noLock);
eq(pile.clips.find(c => c.id === 'Talk')!.track, 3, 'an overlapping follower takes the track park() returns');
eq(pile.clips.find(c => c.id === 'V')!.track, 0, 'relieve does not move the V1 clip');
ok(v1HasMedia(pile.clips), 'V1 with a media file counts');
ok(!v1HasMedia([clip('text', 'T', 0, 2, 0)]), 'a title alone does not turn packing on');

// ---------- pastas da janela ----------
const bare = normProject({ fps: 30, clips: [] });
ok(bare.bins === undefined, 'a project without folders gains no bins field');
ok(!('bins' in JSON.parse(JSON.stringify(bare))), 'saving omits empty bins');
const messy = normProject({
  fps: 30, clips: [],
  bins: [{ id: 'a', name: 'Alpha', parent: 'b' }, { id: 'b', name: 'Beta', parent: 'a' }, { id: 'a', name: 'dup', parent: null }, { id: '', name: 'nope' }],
  media: { m: { kind: 'video', name: 'Clip', bin: 'gone', added: 'yesterday' }, n: { kind: 'audio', name: 'Song', bin: 'a', added: 10 } },
});
eq(messy.bins?.length, 2, 'duplicate and blank folder ids are dropped');
ok(messy.bins!.every(b => b.parent !== b.id), 'a folder is not its own parent');
const alpha = messy.bins!.find(b => b.id === 'a')!, beta = messy.bins!.find(b => b.id === 'b')!;
ok(!(alpha.parent === 'b' && beta.parent === 'a'), 'a parent cycle is broken');
eq(messy.media.m.bin, undefined, 'a folder id that does not exist is cleared');
eq(messy.media.m.added, undefined, 'a bad added time is cleared');
eq(messy.media.n.bin, 'a', 'a real folder id is kept');
eq(messy.media.n.added, 10, 'a numeric added time is kept');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'avantik-link-'));
writeWorkspace(root, { linkOn: true, packOn: false, poolSort: 'name', selection: 'nope' } as any);
const ws = readWorkspace(root);
eq(ws.linkOn, true, 'workspace keeps Link');
eq(ws.packOn, false, 'workspace keeps No gaps');
eq(ws.poolSort, 'name', 'workspace keeps the media sort');
ok(!('selection' in ws), 'workspace still drops unknown fields');
writeWorkspace(root, { poolSort: 'nope' });
eq(readWorkspace(root).poolSort, undefined, 'an unknown sort is dropped');
fs.rmSync(root, { recursive: true, force: true });

if (failed) { console.error(failed + ' failed'); process.exit(1) }
console.log('link checks passed');
