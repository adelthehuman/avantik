// Interface do editor: palco, timeline, inspetor, arquivos e exportação.
import { Engine } from '../engine/engine';
import {
  Clip, Project, Key, ANIM, BASE, FX_DEF, GRADE_DEF, LAYER_DEF, TYPES, PRESETS, EASES, SHAPES,
  isA, trackMeta, TrackMeta, mk, normProject, kv, raw, total, byId, isDesc, isMedia, isVisual, topOf, flat, span, NEST_MAX, homAp, homInv, homMul, compose, inv, clamp, f3, r2, uid, parseCSV, align, onFrame, rate, SPEED, srcAt,
} from '../engine/model';
import { Rig, FX_PRESETS } from '../engine/audio';
import { makeSound, eqHTML, compHTML } from './sound';
import { parseCube, Cube } from '../engine/grade';
import { VideoHost, Vid, config } from './player';
import * as fonts from './fonts';
import { maskBox, usesBlur } from '../engine/motion';
import { normPath, parsePath, mapPath, Sub } from '../engine/path';
import { makeShapes, libIcon, LIB } from './shapes';
import { api, showError, tellError, reportBug, errorOpen, watch } from './faults';
import { AvantikError, note } from '../errors';
import { makeMcp } from './mcp';
import { bare, makeNests } from './nest';
import { cutRange, hasSource, isCover, source } from './cut';
import { canSpeed, setSpeed } from './speed';
import { makeClipboard } from './clipboard';

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;
const $$ = (s: string) => [...document.querySelectorAll(s)] as HTMLElement[];
const esc = (s: any) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' } as any)[c]);
const KEY = 'editor-animacao-v1';
const FORMATS: Record<string, [number, number]> = { '16:9 · 1920×1080': [1920, 1080], '9:16 · 1080×1920': [1080, 1920], '1:1 · 1080×1080': [1080, 1080], '4:5 · 1080×1350': [1080, 1350], '4K · 3840×2160': [3840, 2160] };
const ICON = {
  play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 5v14l12-7z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>',
};

let P: Project; watch(() => P && nst.whole());
let sel: string | null = null, t = 0, playing = false, pps = 90, hist: string[] = [], fut: string[] = [], last = '', ks = 1;
let file: string | null = null, dirty = false;
/** vários clipes selecionados. `sel` é o principal (o do painel); o conjunto só vale enquanto o contém */
let multi = new Set<string>();
/** aninhados: P é sempre a timeline aberta, que pode ser a de dentro de um deles. O projeto inteiro é nst.whole() */
const nst = makeNests({ P: () => P, set: p => { P = p }, insertTrack, cutTrack, overlap, freeTrack, topTrack, locked: c => locked(c) });
const isSel = (id: string) => id === sel || (!!sel && multi.has(sel) && multi.has(id));
const picks = () => P.clips.filter(c => isSel(c.id));
const peaks: Record<string, number[]> = {};
const films: Record<string, { im: HTMLImageElement; n: number; step: number }> = {};
const LAB = 136; // largura do cabeçalho das pistas (igual ao --lab do CSS)
const root = $('#root');
/** o que a prévia toca: o próprio arquivo ou um proxy. Não vai para o projeto salvo. */
const ready: Record<string, { url?: string; poster?: string; pct?: number; err?: string; /** o arquivo não está mais lá */ miss?: boolean; vid?: Vid; real?: boolean }> = {};
/** LUTs carregados: do projeto e os de HDR */
const cubes: Record<string, Cube> = {}, asked = new Set<string>();
function needCube(key: string, get: () => Promise<string>, name: string) {
  if (cubes[key]) return cubes[key]; if (asked.has(key)) return null; asked.add(key);
  get().then(s => { cubes[key] = parseCube(s); vhost.repaint() }).catch(e => showError(e, 'IMP-001', name)); return null;
}
const lutOf = (id: string) => { const L = P.luts[id]; return L ? needCube(L.path, () => api.readLUT(L.path), L.name) : null };
const hdrOf = (k: 'hlg' | 'pq') => needCube('hdr:' + k, () => api.hdrLut(k), 'for HDR');
const vhost = new VideoHost({ vid: id => ready[id]?.vid || null, lut: lutOf, hdrLut: hdrOf, read: api.readAt, fail: (id, e) => { note(e, 'MED-006'); const R = ready[id]; if (!R?.vid) return; const was = R.real; R.vid = undefined; R.url = undefined; if (was) proxy(id, true); else { badMedia(id, e, 'MED-005'); renderTL() } } });
/** 'auto': toca o original; 'leve': usa cópias menores, para Macs mais antigos */
let lite = localStorage.getItem('previa') === 'leve';
const rig = new Rig();
const eng = new Engine(root, { editor: true, rig, video: vhost, poster: id => ready[id]?.poster || null, mediaUrl: id => P.media[id]?.path ? ready[id]?.url || null : P.media[id]?.url || null });

const cur = () => byId(P, sel) || null;
const fr = () => 1 / P.fps;
const locked = (c: Clip) => !!trackMeta(P, c).lock;
const lockMsg = (c: Clip) => { if (locked(c)) { toast('That track is locked'); return true } return false };
const vis = (T: number) => P.clips.filter(c => T >= c.start && T < c.start + c.dur && isVisual(c) || (c.type === 'null' && T >= c.start && T < c.start + c.dur)).sort((a, b) => a.track - b.track);

/* ---------- histórico ---------- */
const snap = () => nst.snap();
/** tempo no quadro, sem o arredondamento de f3: ele abriria um quadro preto entre dois clipes */
const ft = (v: number) => onFrame(v, P.fps);
function commit() { nst.prune(); if (nst.seqs().map(q => align(q.clips, P.fps)).includes(true)) eng.build(P); const s = snap(); if (s === last) return; hist.push(last); if (hist.length > 200) hist.shift(); fut = []; last = s; dirty = true; autosave(); updBtns(); updMB(); renderPool() }
function restore(s: string) { nst.load(normProject(JSON.parse(s))); if (sel && !cur()) sel = null; t = Math.min(t, total(P)); eng.build(P); fit(); renderAll(); autosave(); updBtns() }
function undo() { if (!hist.length) return; fut.push(last); last = hist.pop()!; restore(last) }
function redo() { if (!fut.length) return; hist.push(last); last = fut.pop()!; restore(last) }
function updBtns() { ($('#undo') as HTMLButtonElement).disabled = !hist.length; ($('#redo') as HTMLButtonElement).disabled = !fut.length; document.title = (file ? file.split('/').pop() : 'Untitled') + (dirty ? ' •' : '') + ' — Avantik' }
/** botão de motion blur: age na seleção ou, sem seleção, em tudo o que aparece na tela */
const mbAble = (c: Clip) => isVisual(c) && c.type !== 'fx', mbSet = () => { const S = picks().filter(mbAble); return S.length ? S : (nst.seqs().flatMap(q => q.clips)).filter(mbAble) };
function updMB() { const b = $('#bmb'), L = mbSet(), S = picks().filter(mbAble).length, on = !!L.length && L.every(usesBlur); b.setAttribute('aria-pressed', String(on)); (b as HTMLButtonElement).disabled = !L.length; b.title = `Motion blur ${on ? 'on' : 'off'} for ${S ? (S > 1 ? `the ${S} selected clips` : 'the selected clip') : 'the whole project'}: click to turn it ${on ? 'off' : 'on'}` }
function autosave() { try { localStorage.setItem(KEY, JSON.stringify({ file, dirty, at: Date.now(), proj: JSON.parse(last) })) } catch (e) { if (!sessWarn) { sessWarn = true; tellError(e, 'PRJ-007') } } }
let sessWarn = false; // um aviso basta: isto roda a cada mudança

/* ---------- palco ---------- */
function fit() {
  layout();
  const r = $('#wrap').getBoundingClientRect();
  const s = Math.min((r.width - 32) / P.W, (r.height - 32) / P.H);
  const w = Math.max(10, P.W * s), h = Math.max(10, P.H * s), st = $('#stage');
  st.style.width = w + 'px'; st.style.height = h + 'px'; ks = w / P.W;
  root.style.transform = `scale(${ks})`; vhost.view = ks * (devicePixelRatio || 1);
  updOverlay();
}
function draw() { eng.render(t); updOverlay() }
let rq = 0;
const reqDraw = () => { if (!rq) rq = requestAnimationFrame(() => { rq = 0; draw() }) };
function world(c: Clip) { return eng.world(c) }
function toLocal(o: any, px: number, py: number) { if (o.H) return homInv(o.H, px, py) || [1e9, 1e9]; const a = -o.rot * Math.PI / 180, s = o.scale || 1e-3, dx = px - o.x, dy = py - o.y; return [(dx * Math.cos(a) - dy * Math.sin(a)) / s, (dx * Math.sin(a) + dy * Math.cos(a)) / s] }
function toWorld(o: any, lx: number, ly: number) { if (o.H) return homAp(o.H, lx, ly); const a = o.rot * Math.PI / 180; lx *= o.scale; ly *= o.scale; return [o.x + lx * Math.cos(a) - ly * Math.sin(a), o.y + lx * Math.sin(a) + ly * Math.cos(a)] }
function hit(px: number, py: number) {
  for (const c of vis(t).reverse()) {
    const m = trackMeta(P, c); if (m.off || m.lock || (c.type === 'fx' && c.id !== sel && c.p.w >= P.W && c.p.h >= P.H)) continue; // a camada de efeitos de tela cheia não rouba o clique
    const o = world(c); if (!o || (o.op <= .01 && c.type !== 'null')) continue;
    const l = toLocal(o, px, py);
    if (Math.abs(l[0]) <= Math.abs(o.w) / 2 + 4 && Math.abs(l[1]) <= Math.abs(o.h) / 2 + 4) return c;
  }
  return null;
}
/** máscara sendo ajustada no palco (id do clipe) */
let maskEd: string | null = null;
const inMask = (c: Clip | null) => !!c && maskEd === c.id && !!c.p.mask;
/** caixa da máscara no mundo, como se fosse um clipe filho */
function maskWorld(c: Clip): any {
  const o: any = world(c); if (!o) return null; const r = raw(c, t - c.start), B = maskBox(r, o.w, o.h), m = { x: B.x, y: B.y, rot: r.mRot, scale: 1 };
  if (o.H) { const a = r.mRot * Math.PI / 180, C = Math.cos(a), S = Math.sin(a); return { ...o, w: B.w, h: B.h, H: homMul(o.H, [C, -S, B.x, S, C, B.y, 0, 0, 1]) } }
  return { ...compose(o, m), w: B.w, h: B.h };
}
function startMask(e: PointerEvent, c: Clip, mode: string, P0: number[]) {
  e.preventDefault(); if (playing) pause(); const o: any = world(c), r = raw(c, t - c.start), m0 = maskWorld(c); if (!o || !m0) return; const a0 = toLocal(o, P0[0], P0[1]), B = maskBox(r, o.w, o.h), l0 = toLocal(m0, P0[0], P0[1]); let moved = false;
  const pc = (p: string, v: number) => setProp(c, p, Math.round(v * 10) / 10);
  const mv = (ev: PointerEvent) => {
    const q = pt(ev), a = toLocal(o, q[0], q[1]); if (!moved && Math.hypot(q[0] - P0[0], q[1] - P0[1]) * ks < 2) return; moved = true;
    if (mode === 'move') { pc('mX', r.mX + (a[0] - a0[0]) / o.w * 100); pc('mY', r.mY + (a[1] - a0[1]) / o.h * 100) }
    else if (mode === 'rot') { let v = Math.atan2(a[1] - B.y, a[0] - B.x) * 180 / Math.PI + 90; if (ev.shiftKey) v = Math.round(v / 15) * 15; pc('mRot', v > 180 ? v - 360 : v) }
    else { // a partir do centro; ⇧ mantém a proporção
      const l = toLocal(m0, q[0], q[1]); let kx = Math.abs(l[0]) / Math.max(1, Math.abs(l0[0])), ky = Math.abs(l[1]) / Math.max(1, Math.abs(l0[1])); if (ev.shiftKey) kx = ky = Math.max(kx, ky); pc('mW', clamp(r.mW * kx, 1, 1000)); pc('mH', clamp(r.mH * ky, 1, 1000));
    }
    eng.touch(c); updOverlay(); syncInsp();
  };
  const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); if (moved) { commit(); renderTL() } };
  addEventListener('pointermove', mv); addEventListener('pointerup', up);
}
/** troca o formato da máscara; `v` é um tipo ou lib:N para uma forma da biblioteca */
function setMask(c: Clip, v: string) {
  const was = c.p.mask, w = c.type === 'text' ? world(c)?.w || 400 : kv(c, 'w', t - c.start), h = c.type === 'text' ? world(c)?.h || 100 : kv(c, 'h', t - c.start), s = Math.min(w, h) * .9; shapes.stop();
  const sq = () => { for (const k of ['mW', 'mH']) delete c.kf[k]; c.p.mW = f3(s / w * 100); c.p.mH = f3(s / h * 100) };
  if (v === 'draw') return drawOwnMask(c);
  if (v.startsWith('lib:')) { const n = normPath(parsePath(LIB[+v.slice(4)][1])); c.p.mPath = n.path; c.p.mask = 'path'; sq(); const k = n.box.w / n.box.h; if (k > 1) c.p.mH /= k; else c.p.mW *= k }
  else { c.p.mask = v; if (v === 'ellipse' && was !== 'ellipse') sq(); if (v === 'rect' && !was) { c.p.mW = c.p.mH = 80 } }
  maskEd = v ? c.id : null; eng.touch(c); commit(); renderInsp(); updOverlay();
}
function drawOwnMask(c: Clip) {
  const lt = t - c.start; if (lt < 0 || lt >= c.dur) { toast('Put the playhead inside the clip to draw its mask'); renderInsp(); return }
  shapes.startPen(sub => {
    const o: any = world(c); if (!o) return; const loc = (x: number, y: number) => toLocal(o, x, y) as [number, number], n = normPath(mapPath([sub], loc) as Sub[]), b = n.box;
    for (const k of ['mX', 'mY', 'mW', 'mH', 'mRot']) delete c.kf[k];
    Object.assign(c.p, { mask: 'path', mPath: n.path, mX: f3((b.x + b.w / 2) / o.w * 100), mY: f3((b.y + b.h / 2) / o.h * 100), mW: f3(b.w / o.w * 100), mH: f3(b.h / o.h * 100), mRot: 0 });
    maskEd = null; eng.touch(c); commit(); renderInsp(); shapes.editMask(c);
  });
  toast('Draw the mask on the preview: click to add points, drag to curve, click the first point to close');
}
function updOverlay() {
  const b = $('#sel'), c = cur(); shapes.draw();
  // nulos: quadrado tracejado, como no After Effects
  $('#nulls').innerHTML = P.clips.filter(n => n.type === 'null' && t >= n.start && t < n.start + n.dur).map(n => {
    const o = world(n); if (!o) return '';
    const pts = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => toWorld(o, u * o.w / 2, v * o.h / 2).map(q => q * ks).join(',')).join(' ');
    const cx = o.x * ks, cy = o.y * ks;
    return `<polygon points="${pts}" fill="none" stroke="#ff4d2e" stroke-width="1.5" stroke-dasharray="6 4"/><path d="M${cx - 8} ${cy}h16M${cx} ${cy - 8}v16" stroke="#ff4d2e" stroke-width="1.5"/>`;
  }).join('') + (picks().length > 1 ? vis(t).filter(n => isSel(n.id)).map(n => { const o = world(n); return o ? `<polygon points="${[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => toWorld(o, u * o.w / 2, v * o.h / 2).map(q => q * ks).join(',')).join(' ')}" fill="none" stroke="#ff4d2e" stroke-width="1.500"/>` : '' }).join('') : '');
  if (!c || picks().length > 1 || t < c.start || t >= c.start + c.dur || c.type === 'audio' || shapes.active()) { b.hidden = true; return }
  const im = inMask(c); b.classList.toggle('msk', im); b.classList.toggle('round', im && c.p.mask === 'ellipse'); const o: any = im ? maskWorld(c) : world(c); if (!o) { b.hidden = true; return }
  b.hidden = false;
  if (o.H) { // em 3D a moldura acompanha a perspectiva do clipe
    const s = (Math.abs(o.scale) || 1e-3) * ks, A = homMul([ks, 0, 0, 0, ks, 0, 0, 0, 1], homMul(o.H, [1 / s, 0, -o.w / 2, 0, 1 / s, -o.h / 2, 0, 0, 1]));
    b.style.cssText = `left:0;top:0;width:${Math.abs(o.w) * s}px;height:${Math.abs(o.h) * s}px;transform-origin:0 0;transform:matrix3d(${[A[0], A[3], 0, A[6], A[1], A[4], 0, A[7], 0, 0, 1, 0, A[2], A[5], 0, A[8]].map(v => v.toFixed(9)).join()})`;
    return;
  }
  b.style.cssText = `left:${o.x * ks}px;top:${o.y * ks}px;width:${Math.abs(o.w * o.scale * ks)}px;height:${Math.abs(o.h * o.scale * ks)}px;transform:translate(-50%,-50%) rotate(${o.rot}deg)`;
}
function guides(g: string[] | null) { $('#gv').hidden = !(g && g.includes('v')); $('#gh').hidden = !(g && g.includes('h')) }
const pt = (e: PointerEvent) => { const r = $('#ov').getBoundingClientRect(); return [(e.clientX - r.left) / ks, (e.clientY - r.top) / ks] };

/* ---------- keyframes ---------- */
function keyIdx(c: Clip, p: string, lt: number) { const a = c.kf[p]; if (!a) return -1; return a.findIndex(q => Math.abs(q.t - lt) < .5 / P.fps) }
function setProp(c: Clip, p: string, v: any) {
  const a = c.kf[p];
  if (ANIM.includes(p) && a && a.length) { const lt = clamp(t - c.start, 0, c.dur), i = keyIdx(c, p, lt); if (i >= 0) a[i].v = v; else { a.push({ t: lt, v, e: 'smooth' }); a.sort((x, y) => x.t - y.t) } }
  else c.p[p] = v;
}
function toggleKey(c: Clip, p: string) {
  const lt = t - c.start; if (lt < 0 || lt > c.dur) { toast('Put the playhead inside the clip to add keyframes'); return }
  const i = keyIdx(c, p, lt);
  if (i >= 0) { const v = c.kf[p][i].v; c.kf[p].splice(i, 1); if (!c.kf[p].length) { delete c.kf[p]; c.p[p] = v } }
  else { const v = kv(c, p, lt); (c.kf[p] = c.kf[p] || []).push({ t: lt, v, e: 'smooth' }); c.kf[p].sort((x, y) => x.t - y.t) }
  eng.touch(c); commit(); renderTL(); syncInsp(); draw();
}
function reparent(c: Clip, pid: string | null) {
  pid = pid || null;
  if (pid && (pid === c.id || isDesc(P, byId(P, pid), c))) { toast('That link would create a loop'); return false }
  const A = eng.parentWorld(c);
  const np = pid ? byId(P, pid)! : null, B = np ? world(np) : null;
  if (A?.H || B?.H) return reparent3D(c, np);
  const map = (x: number, y: number) => { const w = compose(A, { x, y, rot: 0, scale: 1 }); return inv(B, w.x, w.y) };
  const dr = (A ? A.rot : 0) - (B ? B.rot : 0), ds = (A ? A.scale : 1) / ((B ? B.scale : 1) || 1e-3);
  const kx = c.kf.x, ky = c.kf.y;
  if (kx || ky) {
    const times = [...new Set([...(kx || []), ...(ky || [])].map(q => q.t))].sort((a, b) => a - b);
    const ea = (tt: number) => ((kx || []).find(q => q.t === tt) || (ky || []).find(q => q.t === tt) || {} as Key).e || 'smooth';
    const nx: Key[] = [], ny: Key[] = [];
    for (const tt of times) { const m = map(kv(c, 'x', tt), kv(c, 'y', tt)); nx.push({ t: tt, v: r2(m[0]), e: ea(tt) }); ny.push({ t: tt, v: r2(m[1]), e: ea(tt) }) }
    c.kf.x = nx; c.kf.y = ny;
  }
  const m = map(c.p.x, c.p.y); c.p.x = r2(m[0]); c.p.y = r2(m[1]);
  for (const q of c.kf.rot || []) q.v = r2(q.v + dr); c.p.rot = r2(c.p.rot + dr);
  for (const q of c.kf.scale || []) q.v = Math.round(q.v * ds * 1e4) / 1e4; c.p.scale = Math.round(c.p.scale * ds * 1e4) / 1e4;
  c.parent = pid; return true;
}

/** troca de pai quando algum deles está em 3D: mantém posição, giro e tamanho no espaço */
function reparent3D(c: Clip, np: Clip | null) {
  const op = byId(P, c.parent), D = (np ? eng.face(np) : new DOMMatrix()).inverse().multiply(op ? eng.face(op) : new DOMMatrix());
  const props = ['x', 'y', 'z', 'rot', 'ry', 'rx', 'scale'], turns = Math.abs(D.m12) + Math.abs(D.m13) + Math.abs(D.m23) > 1e-6;
  const conv = (g: (p: string) => number) => {
    const s0 = g('scale') || 1e-4, M = D.translate(g('x'), g('y'), g('z')).rotateAxisAngle(0, 0, 1, g('rot')).rotateAxisAngle(0, 1, 0, g('ry')).rotateAxisAngle(1, 0, 0, g('rx')).scale(s0, s0, s0);
    const s = Math.hypot(M.m11, M.m12, M.m13), k = 180 / Math.PI, o: any = { x: r2(M.m41), y: r2(M.m42), z: r2(M.m43), scale: Math.round(s * 1e4) / 1e4, rot: g('rot'), ry: g('ry'), rx: g('rx') };
    if (turns) { const near = (v: number, w: number) => r2(v + 360 * Math.round((w - v) / 360)); o.ry = near(Math.asin(clamp(-M.m13 / s, -1, 1)) * k, g('ry')); o.rx = near(Math.atan2(M.m23, M.m33) * k, g('rx')); o.rot = near(Math.atan2(M.m12, M.m11) * k, g('rot')) }
    return o;
  };
  const keyed = props.filter(p => c.kf[p]?.length), times = [...new Set(keyed.flatMap(p => c.kf[p].map(q => q.t)))].sort((a, b) => a - b);
  const base = conv(p => c.p[p]), at = times.map(tt => ({ tt, e: keyed.flatMap(p => c.kf[p]).find(q => q.t === tt)!.e, v: conv(p => kv(c, p, tt)) }));
  Object.assign(c.p, base);
  for (const p of props) { if (!at.length) continue; const same = at.every(q => Math.abs(q.v[p] - at[0].v[p]) < 1e-3); if (same && !keyed.includes(p)) { c.p[p] = at[0].v[p]; continue } c.kf[p] = at.map(q => ({ t: q.tt, v: q.v[p], e: q.e })) }
  c.parent = np ? np.id : null; return true;
}

/* ---------- arrastar no palco ---------- */
function startXf(e: PointerEvent, c: Clip, mode: string, P0: number[]) {
  e.preventDefault(); if (playing) pause();
  const lt = t - c.start; if (lt < 0 || lt >= c.dur) return;
  const r = raw(c, lt), PX = eng.parentWorld(c), w0r = world(c); if (!w0r) return;
  const D = !!w0r.H, pl = eng.plane(c), rw: any = D ? w0r : compose(PX, { x: r.x, y: r.y, rot: r.rot, scale: r.scale });
  const w0 = w0r.w, h0 = w0r.h, sx = mode.includes('e') ? 1 : -1, sy = mode.includes('s') ? 1 : -1;
  const keepAR = c.type === 'text' || isMedia(c) || c.type === 'nest';
  /** texto muda a letra, aninhado muda a escala (o conteúdo tem tamanho próprio), o resto muda largura e altura */
  const resize = (nw: number, nh: number) => { if (c.type === 'text') setProp(c, 'size', Math.max(4, Math.round(r.size * nw / w0))); else if (c.type === 'nest') setProp(c, 'scale', Math.max(.01, Math.round(r.scale * nw / w0 * 1e4) / 1e4)); else { setProp(c, 'w', Math.round(nw)); setProp(c, 'h', Math.round(nh)) } }, free = (ev: PointerEvent) => keepAR === ev.shiftKey && c.type !== 'nest';
  let moved = false, lastA = Math.atan2(P0[1] - rw.y, P0[0] - rw.x) * 180 / Math.PI, acc = 0;
  // com vários selecionados, os outros visíveis andam junto (menos os que já seguem um pai selecionado)
  const L = mode === 'move' ? picks() : [], grp = L.length > 1 ? vis(t).filter(o => o !== c && isSel(o.id) && !locked(o) && !L.some(a => a !== o && isDesc(P, o, a))).map(o => { const q = raw(o, t - o.start), p = eng.parentWorld(o); return { o, q, p, w: p?.H ? null : compose(p, { x: q.x, y: q.y, rot: 0, scale: 1 }) } }) : [];
  const put = (X: number, Y: number) => { const q = inv(PX, X, Y); setProp(c, 'x', r2(q[0])); setProp(c, 'y', r2(q[1])) };
  const mv = (ev: PointerEvent) => {
    const Pp = pt(ev); if (!moved && Math.hypot(Pp[0] - P0[0], Pp[1] - P0[1]) * ks < 2) return; moved = true; let gx = Pp[0] - P0[0], gy = Pp[1] - P0[1];
    if (mode === 'move' && pl) { // arrasta no plano do pai, seguindo o mouse em perspectiva
      const a = homInv(pl, P0[0], P0[1]), b = homInv(pl, Pp[0], Pp[1]); if (a && b) { setProp(c, 'x', Math.round(r.x + b[0] - a[0])); setProp(c, 'y', Math.round(r.y + b[1] - a[1])) }
    } else if (D && mode !== 'move' && mode !== 'rot') { // em 3D, redimensiona a partir do centro
      const L = toLocal(rw, Pp[0], Pp[1]); let nw = clamp(2 * sx * L[0], 4, 2e4), nh = clamp(2 * sy * L[1], 4, 2e4);
      if (!free(ev)) { const s = Math.max(nw / w0, nh / h0); nw = w0 * s; nh = h0 * s } resize(nw, nh);
    } else if (mode === 'move') {
      let nx = (D ? r.x : rw.x) + Pp[0] - P0[0], ny = (D ? r.y : rw.y) + Pp[1] - P0[1]; const th = 8 / ks, g: string[] = [];
      if (!ev.altKey) { if (Math.abs(nx - P.W / 2) < th) { nx = P.W / 2; g.push('v') } if (Math.abs(ny - P.H / 2) < th) { ny = P.H / 2; g.push('h') } }
      guides(g); put(Math.round(nx), Math.round(ny)); gx = Math.round(nx) - (D ? r.x : rw.x); gy = Math.round(ny) - (D ? r.y : rw.y);
    } else if (mode === 'rot') {
      const a = Math.atan2(Pp[1] - rw.y, Pp[0] - rw.x) * 180 / Math.PI; let d = a - lastA; if (d > 180) d -= 360; if (d < -180) d += 360; acc += d; lastA = a;
      let v = rw.rot + acc; if (ev.shiftKey) v = Math.round(v / 15) * 15; setProp(c, 'rot', Math.round((v - (PX ? PX.rot : 0)) * 10) / 10);
    } else {
      const F = [-sx * w0 / 2, -sy * h0 / 2], L = toLocal(rw, Pp[0], Pp[1]);
      let nw = Math.max(4, sx * (L[0] - F[0])), nh = Math.max(4, sy * (L[1] - F[1]));
      if (!free(ev)) { const s = Math.max(nw / w0, nh / h0); nw = w0 * s; nh = h0 * s }
      const C = toWorld(rw, F[0] + sx * nw / 2, F[1] + sy * nh / 2); put(C[0], C[1]); resize(nw, nh);
    }
    for (const { o, q, p, w } of grp) { const v = w ? inv(p, w.x + gx, w.y + gy) : [q.x + gx, q.y + gy]; setProp(o, 'x', r2(v[0])); setProp(o, 'y', r2(v[1])); eng.touch(o) }
    eng.touch(c); updOverlay(); syncInsp();
  };
  const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); guides(null); if (moved) { commit(); renderTL() } else if (L.length > 1) select(c.id) };
  addEventListener('pointermove', mv); addEventListener('pointerup', up);
}
$('#ov').addEventListener('pointerdown', e => {
  const Pp = pt(e), h = (e.target as HTMLElement).dataset.h;
  if (shapes.down(e, Pp, pt)) { e.preventDefault(); return }
  const mc = cur(); if (inMask(mc) && t >= mc!.start && t < mc!.start + mc!.dur) { // ajustando a máscara: clicar fora dela encerra
    const o = maskWorld(mc!), l = toLocal(o, Pp[0], Pp[1]); if (h || (Math.abs(l[0]) <= o.w / 2 + 6 && Math.abs(l[1]) <= o.h / 2 + 6)) { if (!lockMsg(mc!)) startMask(e, mc!, h || 'move', Pp); return } maskEd = null; renderInsp(); updOverlay(); return;
  }
  if (h) { const c = cur(); if (c && !lockMsg(c)) startXf(e, c, h, Pp); return }
  let c = hit(Pp[0], Pp[1]);
  if (c && (e.shiftKey || e.metaKey)) return toggleSel(c);
  if (c && isSel(c.id) && picks().length > 1) { const k = c, top = picks().filter(a => a !== k && isDesc(P, k, a)).pop(); if (top && t >= top.start && t < top.start + top.dur) c = top } else select(c ? c.id : null);
  if (c) startXf(e, c, 'move', Pp);
});

$('#ov').addEventListener('pointermove', e => shapes.hover(pt(e)));
$('#ov').addEventListener('dblclick', e => {
  const Pp = pt(e as PointerEvent); if (shapes.dbl(Pp)) return;
  const c = hit(Pp[0], Pp[1]); if (!c) return;
  if (c.type === 'nest') openNest(c); else if (c.type === 'path') shapes.editNodes(c); else if (c.type === 'text') { const a = $('#i_text') as HTMLTextAreaElement; a?.focus(); a?.select() }
});
const shapes = makeShapes({ fail: showError,
  P: () => P, t: () => t, ks: () => ks, world, maskWorld, toLocal, toWorld, toast,
  add: l => addClips(l), touch: c => eng.touch(c), commit, refresh: () => { renderTL(); renderInsp(); updOverlay() }, select,
}, document.querySelector('#nodes') as SVGElement);

/* ---------- operações de clipe ---------- */
function overlap(tr: number, s: number, d: number, ex: string, au = false) { return P.clips.some(o => o.id !== ex && isA(o) === au && o.track === tr && s < o.start + o.dur - 1e-6 && s + d > o.start + 1e-6) }
const metas = (au: boolean) => au ? P.at : P.vt;
const nTracks = (au: boolean) => au ? P.atracks : P.tracks;
/** primeira pista livre a partir de "from"; cria uma nova se não houver */
function freeTrack(s: number, d: number, ex: string, au = false, from = 0) {
  for (let i = from; i < nTracks(au); i++) if (!metas(au)[i]?.lock && !overlap(i, s, d, ex, au)) return i;
  return au ? P.atracks++ : P.tracks++;
}
/** formas, textos e imagens entram na frente do que já está na tela; a V1 fica para os vídeos */
function topTrack(c: Clip) {
  const hi = P.clips.filter(o => !isA(o) && o.type !== 'null' && o.start < c.start + c.dur - 1e-6 && o.start + o.dur > c.start + 1e-6).reduce((m, o) => Math.max(m, o.track + 1), 1);
  return freeTrack(c.start, c.dur, c.id, false, hi);
}
function insertTrack(at: number, au = false) {
  for (const o of P.clips) if (isA(o) === au && o.track >= at) o.track++;
  const M = metas(au); while (M.length < nTracks(au)) M.push({}); M.splice(at, 0, {}); if (au) P.atracks++; else P.tracks++;
}
/** tira uma pista vazia, sem redesenhar */
function cutTrack(i: number, au: boolean) { for (const o of P.clips) if (isA(o) === au && o.track > i) o.track--; metas(au).splice(i, 1); if (au) P.atracks--; else P.tracks-- }
/** leva a pista inteira (clipes, nome, trava) para o vão escolhido */
function moveTrack(au: boolean, from: number, gap: number) {
  const to = gap > from ? gap - 1 : gap; if (to === from) return;
  const M = metas(au); while (M.length < nTracks(au)) M.push({}); M.splice(to, 0, M.splice(from, 1)[0]);
  for (const o of P.clips) if (isA(o) === au) o.track = o.track === from ? to : from < o.track && o.track <= to ? o.track - 1 : to <= o.track && o.track < from ? o.track + 1 : o.track;
  eng.build(P); commit(); renderTL(); renderInsp(); draw();
}
/** vídeos vão para a pista principal (V1), um depois do outro */
function placeVideo(c: Clip) {
  if (P.vt[0]?.lock || P.clips.some(o => !isA(o) && o.track === 0 && !isMedia(o))) insertTrack(0);
  c.track = 0;
  if (overlap(0, c.start, c.dur, c.id)) c.start = ft(Math.max(...P.clips.filter(o => !isA(o) && o.track === 0).map(o => o.start + o.dur)));
}
/** lugar na timeline: numa pista ou, com track nulo, numa pista nova no vão `gap` */
interface At { au: boolean; start: number; track: number | null; gap: number }
function addClips(list: Clip[], to: At | null = null) {
  if (!list.length) return;
  const at = t >= total(P) - 1e-3 && P.clips.length ? 0 : Math.round(t * P.fps) / P.fps;
  for (const c of list) {
    const here = to && to.au === isA(c) ? to : null; c.start = here ? here.start : at;
    if (here) {
      let k = here.track; if (k === null || k >= nTracks(here.au) || metas(here.au)[k]?.lock || overlap(k, c.start, c.dur, c.id, here.au)) { k = Math.min(here.gap, nTracks(here.au)); insertTrack(k, here.au); here.track = k }
      c.track = k; P.clips.push(c); continue;
    }
    if (c.type === 'null' && list.length === 1) { c.start = 0; c.dur = f3(Math.max(total(P), 3)) }
    if (c.type === 'video') placeVideo(c); else if (isA(c)) c.track = freeTrack(c.start, c.dur, c.id, true); else c.track = topTrack(c);
    P.clips.push(c);
  }
  sel = list[0].id; eng.build(P); commit(); renderAll();
  $('.tc.sel')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
const addClip = (c: Clip, to: At | null = null) => addClips([c], to);
/** separa o som de um vídeo num clipe próprio na pista de áudio */
function detachAudio(c: Clip) {
  const b = mk('audio', { name: 'Audio from ' + c.name, media: c.media, start: c.start, dur: c.dur, vol: c.p.vol, fi: c.p.fi, fo: c.p.fo, kf: c.kf.vol ? { vol: clone(c.kf.vol) } : {}, ...Object.fromEntries(FXK.map(k => [k, c.p[k]])) }, P.W, P.H);
  b.srcIn = c.srcIn; if (c.speed) b.speed = c.speed; b.p.vari = c.p.vari; b.track = freeTrack(b.start, b.dur, b.id, true); c.p.mute = true; P.clips.push(b); sel = b.id; eng.build(P); commit(); renderAll();
}
function delTrack(au: boolean, i: number) {
  if (nTracks(au) < 2 || P.clips.some(o => isA(o) === au && o.track === i)) return;
  cutTrack(i, au); eng.build(P); commit(); renderTL();
}
const clone = (o: any) => JSON.parse(JSON.stringify(o));
const shiftKf = (kf: Record<string, Key[]>, d: number) => { for (const a of Object.values(kf)) for (const q of a) q.t = f3(q.t + d); return kf };
/** `all`: todos os clipes embaixo da playhead, selecionados ou não */
function split(at = t, all = false) {
  const in_ = (all ? P.clips : picks()).filter(c => at - c.start > 1e-3 && at - c.start < c.dur - 1e-3), L = in_.filter(c => !locked(c));
  if (!L.length) { toast(in_.length ? 'That track is locked' : all ? 'Put the playhead inside a clip' : 'Select a clip and put the playhead inside it'); return }
  const main = sel, N: Clip[] = [];
  for (const c of L) {
    const lt = at - c.start, b = clone(c); b.id = uid(); b.start = c.start + lt; b.dur = c.dur - lt; b.srcIn = srcAt(c, lt); shiftKf(b.kf, -lt); b.inA = { k: 'none', d: b.inA.d }; b.p.fi = 0;
    c.dur = lt; c.outA = { k: 'none', d: c.outA.d }; c.p.fo = 0; P.clips.push(b); N.push(b); if (c.id === main) sel = b.id;
  }
  if (!N.some(b => b.id === sel)) sel = N[0].id; multi = new Set(N.map(b => b.id)); eng.build(P); commit(); renderAll();
}
/** Q corta do início do clipe até a playhead; W, da playhead até o fim. O vídeo principal fecha o buraco e leva as outras pistas junto, como no Premiere. */
function trimTo(side: 'q' | 'w') {
  const r6 = (v: number) => +v.toFixed(6), T = r6(Math.round(t * P.fps) / P.fps), E = 1e-4, under = P.clips.filter(c => c.start < T - E && c.start + c.dur > T + E), free = under.filter(c => !locked(c));
  const low = (L: Clip[]) => [...L].sort((a, b) => a.track - b.track)[0], chosen = free.filter(c => isSel(c.id));
  const base = low(free.filter(c => c.type === 'video')) || low(free.filter(c => c.type === 'nest')) || low(free.filter(c => c.type === 'audio')), main = chosen.find(c => c.id === sel) || chosen[0] || base || low(free.filter(c => c.type !== 'null' && c.type !== 'fx'));
  if (!main) { toast(under.length ? 'That track is locked' : 'Put the playhead inside a clip'); return }
  const cutIn = (c: Clip, d: number) => { c.start = r6(c.start + d); c.dur = r6(c.dur - d); c.srcIn = r6(srcAt(c, d)); shiftKf(c.kf, -d) };
  if (main !== base && !(hasSource(main) && base && source(main) === source(base))) { // texto, forma, música…: só apara, sem mexer no resto
    for (const c of chosen.length ? chosen : [main]) if (side === 'q') cutIn(c, T - c.start); else c.dur = r6(T - c.start);
    eng.build(P); commit(); renderAll(); return;
  }
  const a = side === 'q' ? main.start : T, b = side === 'q' ? T : r6(main.start + main.dur);
  const uses = new Map<string, number>(); for (const c of P.clips) if (hasSource(c) && source(c)) uses.set(source(c), (uses.get(source(c)) || 0) + 1);
  // fala e vídeo já cortados perdem o mesmo trecho; música e fundos, usados inteiros uma vez só, seguem contínuos e terminam antes
  cutRange(P, a, b, { main, locked, reparent, synced: c => hasSource(c) && (c === main || source(c) === source(main) || (uses.get(source(c)) || 0) > 1) });
  if (sel && !cur()) { sel = null; multi = new Set() }
  eng.build(P); commit(); renderAll(); setTime(r6(a)); follow();
}
// ---------- aninhados ----------
/** troca a timeline aberta, sem virar um passo do desfazer */
function swap(at: number, id: string | null = null) { sel = id; multi = new Set(id ? [id] : []); maskEd = null; last = snap(); eng.build(P); fit(); renderAll(); setTime(clamp(Math.round(at * P.fps) / P.fps, 0, total(P))); autosave(); updBtns() }
const leave = () => { if (playing) pause(); shapes.stop(); commit() };
function openNest(c: Clip) { leave(); const at = t - c.start + (c.srcIn || 0); if (!nst.open(c)) { toast(`Nests can go ${NEST_MAX} levels deep at most`); return } swap(at) }
/** volta n níveis, com a playhead no mesmo instante do vídeo */
function closeNest(n = 1) { n = Math.min(n, nst.depth()); if (!n) return; leave(); let at = t; for (const c of nst.trail().reverse().slice(0, n)) at = clamp(at + c.start - (c.srcIn || 0), c.start, c.start + c.dur - fr()); const L = nst.close(n); swap(at, L[L.length - 1]) }
function nestSel(name = '') {
  const S = picks(); if (!S.length) { toast('Select the clips to nest'); return null } const fx = S.some(c => c.type === 'fx') && P.clips.length > S.length;
  if (playing) pause(); shapes.stop(); const c = nst.nest(S, name); if (typeof c === 'string') { toast(c); return c }
  const n = P.nests[c.nest!].clips.length; sel = c.id; multi = new Set(); eng.build(P); commit(); renderAll();
  toast(n > S.length ? `Nested ${n} clips: the ones linked by a parent went along` : fx ? 'Nested. Effect layers now change only what is inside the nest' : 'Nested. Double-click it to open'); return c;
}
function unnestSel() {
  const L = picks().filter(c => c.type === 'nest'); if (!L.length) { toast('Select a nest first'); return [] } if (L.some(locked)) { toast('That track is locked'); return [] }
  if (playing) pause(); shapes.stop(); const R = L.map(c => nst.unnest(c)), ids = R.flatMap(r => r.ids); eng.build(P); sel = ids[0] || null; multi = new Set(ids); commit(); renderAll();
  toast(['Unnested', ...new Set(R.map(r => r.lost).filter(Boolean))].join('. ')); return ids;
}
/** onde a pessoa está: Project › Nest 1 › Nest 2 */
function crumbs() {
  const T = nst.depth() ? nst.trail() : [], B = $('#crumbs'); B.hidden = !T.length;
  B.innerHTML = ['Project', ...T.map(c => c?.name || 'Nest')].map((n, i, A) => i < A.length - 1 ? `<button data-up="${A.length - 1 - i}">${esc(n)}</button><i aria-hidden="true">›</i>` : `<b aria-current="page">${esc(n)}</b>`).join('') + '<span>Esc goes back</span>';
}
$('#crumbs').onclick = e => { const b = (e.target as HTMLElement).closest('[data-up]') as HTMLElement | null; if (b) closeNest(+b.dataset.up!) };
function dup() {
  const L = picks(); if (!L.length) return; const main = L.findIndex(c => c.id === sel);
  const len = Math.max(...L.map(c => c.start + c.dur)) - Math.min(...L.map(c => c.start)), ids: Record<string, string> = {};
  const N = L.map(c => { const b: Clip = clone(c); b.id = ids[c.id] = uid(); b.start = ft(c.start + len); return b });
  for (const b of N) {
    if (b.parent && ids[b.parent]) b.parent = ids[b.parent];
    if (locked(b) || overlap(b.track, b.start, b.dur, b.id, isA(b))) b.track = freeTrack(b.start, b.dur, b.id, isA(b), isA(b) ? 0 : b.track);
    P.clips.push(b);
  }
  sel = N[main].id; multi = new Set(N.map(b => b.id)); eng.build(P); commit(); renderAll();
}
function del(ripple: boolean) {
  const all = picks(), L = all.filter(c => !locked(c)), gone = new Set(L.map(c => c.id)); if (!L.length) { if (all.length) toast('That track is locked'); return }
  for (const ch of P.clips.filter(o => o.parent && gone.has(o.parent) && !gone.has(o.id))) reparent(ch, null);
  P.clips = P.clips.filter(o => !gone.has(o.id));
  if (ripple) for (const c of L.sort((a, b) => b.start - a.start)) for (const o of P.clips) if (isA(o) === isA(c) && o.track === c.track && o.start >= c.start + c.dur - 1e-6) o.start = ft(o.start - c.dur);
  sel = null; eng.build(P); commit(); renderAll();
}
function select(id: string | null) { selectMany(id ? [id] : []) }
function selectMany(ids: string[], main: string | null = ids[ids.length - 1] || null) {
  sel = main; multi = new Set(ids); if (maskEd !== main) maskEd = null; if (shapes.editingId() && (ids.length !== 1 || shapes.editingId() !== main)) shapes.stop();
  renderInsp(); for (const el of $$('.tc')) el.classList.toggle('sel', isSel(el.dataset.id!)); updOverlay();
}
/** ⇧ ou ⌘ + clique: põe ou tira um clipe da seleção */
function toggleSel(c: Clip) { const L = picks().map(o => o.id); if (L.includes(c.id)) selectMany(L.filter(i => i !== c.id)); else selectMany([...L, c.id]) }

/* ---------- tempo ---------- */
const fmt = (v: number) => { const f = Math.floor(v * P.fps + 1e-6), s = Math.floor(f / P.fps), m = Math.floor(s / 60); return `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}.${String(f % P.fps).padStart(2, '0')}` };
function setTime(v: number) { t = v; updPH(); $('#time').textContent = fmt(t) + ' / ' + fmt(total(P)); if (!playing) eng.syncMedia(t, false); reqDraw(); syncInsp() }
function updPH() { $('#ph').style.left = LAB + t * pps + 'px'; $('#phm').style.left = t * pps + 'px' }
function follow() { const S = $('#tl'), x = LAB + t * pps; if (x > S.scrollLeft + S.clientWidth - 40 || x < S.scrollLeft + LAB) S.scrollLeft = Math.max(0, x - LAB - 40) }
/** A prévia anda de quadro em quadro do projeto: a 24 quadros/s a imagem muda 24 vezes por segundo, como no arquivo exportado. */
function play() {
  if (playing) return; if (t >= total(P) - 1e-3) t = 0; playing = true; $('#play').innerHTML = ICON.pause;
  let lastT = 0, shown = -1;
  const step = (now: number) => {
    if (!playing) return; t += lastT ? (now - lastT) / 1000 : 0; lastT = now; const T = total(P);
    if (t >= T) { if (($('#loop') as HTMLInputElement).checked) t = 0; else { t = T; pause() } }
    // a folga deixa a troca de quadro longe do instante em que a tela atualiza; em cima dele, o ritmo oscilaria (telas de 60 e 120 Hz)
    const q = playing ? Math.min(Math.floor(t * P.fps + .3125), Math.max(0, Math.ceil(T * P.fps - 1e-4) - 1)) : Math.round(t * P.fps);
    if (q !== shown) { shown = q; const ft = q / P.fps; eng.syncMedia(t, playing); eng.render(ft); updOverlay(); $('#ph').style.left = LAB + ft * pps + 'px'; $('#phm').style.left = ft * pps + 'px'; $('#time').textContent = fmt(ft) + ' / ' + fmt(T); follow() }
    sound.draw(); if (playing) requestAnimationFrame(step); else syncInsp();
  };
  requestAnimationFrame(step);
}
function pause() { if (playing) t = clamp(Math.round(t * P.fps) / P.fps, 0, total(P)); playing = false; $('#play').innerHTML = ICON.play; eng.syncMedia(t, false); updPH(); syncInsp(); reqDraw(); sound.draw() }
const stepT = (d: number) => { if (playing) pause(); setTime(clamp(Math.round((t + d) * P.fps) / P.fps, 0, total(P))) };

/* ---------- timeline ---------- */
const badge = (c: Clip) => { const r = c.media ? ready[c.media] : null; return r?.err ? `<em class="pv err">${r.miss ? 'media missing' : 'media error'}</em>` : r && !r.url && r.pct !== undefined ? `<em class="pv" data-pv="${esc(c.media)}" title="You can already edit and export; playback becomes smooth when this finishes">preview ${r.pct}%</em>` : '' };
function clipHTML(c: Clip) {
  const cls = c.type === 'text' ? 'text' : isMedia(c) ? 'media' : c.type === 'audio' ? 'audio' : c.type === 'null' ? 'null' : c.type === 'fx' ? 'fx' : c.type === 'nest' ? 'nest' : '';
  let times = [...new Set(Object.values(c.kf).flat().map(q => f3(q.t)))].filter(x => x >= 0 && x <= c.dur); if (times.length > 14) times = [];
  const wd = (A: any) => Math.min(100, A.d / c.dur * 100);
  const wave = (c.type === 'audio' || c.type === 'video') && c.media && (peaks[c.media]?.length || films[c.media]) ? `<canvas class="wave${c.type === 'video' ? ' film' : ''}" data-wave="${esc(c.id)}"></canvas>` : '';
  return `<div class="tc ${cls}${isSel(c.id) ? ' sel' : ''}" data-id="${esc(c.id)}" style="left:${c.start * pps}px;width:${Math.max(6, c.dur * pps)}px">${wave}${c.inA.k !== 'none' ? `<i class="wedge in" style="width:${wd(c.inA)}%"></i>` : ''}${c.outA.k !== 'none' ? `<i class="wedge out" style="width:${wd(c.outA)}%"></i>` : ''}${rate(c) !== 1 ? `<em class="sp" title="Speed">${f3(rate(c))}x</em>` : ''}<span class="nm">${c.parent ? '↳ ' : ''}${esc(c.name)}</span>${badge(c)}${times.map(x => `<b class="kd" data-kt="${x}" style="left:${x / c.dur * 100}%"></b>`).join('')}<i class="edge l" data-e="l"></i><i class="edge r" data-e="r"></i></div>`;
}
function drawWaves() {
  for (const cv of $$('canvas[data-wave]') as HTMLCanvasElement[]) {
    const c = byId(P, cv.dataset.wave); if (!c || !c.media) continue;
    const w = cv.clientWidth, h = cv.clientHeight; if (!w || !h) continue;
    const dpr = Math.min(devicePixelRatio || 1, 12000 / w); // o canvas tem limite de largura
    cv.width = Math.max(1, w * dpr); cv.height = h * 2; const g = cv.getContext('2d')!; g.scale(dpr, 2);
    const film = c.type === 'video' ? films[c.media] : null, pk = peaks[c.media], in0 = c.srcIn || 0, sx = rate(c) / pps;
    if (film) {
      const sw = film.im.naturalWidth / film.n, sh = film.im.naturalHeight, tw = sw * h / sh;
      for (let x = 0; x < w; x += tw) { const i = clamp(Math.floor((in0 + x * sx) / film.step), 0, film.n - 1); g.drawImage(film.im, i * sw, 0, sw, sh, x, 0, tw + .5, h) }
    }
    if (!pk?.length || c.p.mute) continue;
    const H = film ? h * .42 : h, y0 = h - H; // no vídeo, o som fica na faixa de baixo
    if (film) { g.fillStyle = 'rgba(0,0,0,.5)'; g.fillRect(0, y0, w, H) }
    g.fillStyle = '#fff';
    for (let x = 0; x < w; x++) { const bh = Math.max(1, (pk[Math.floor((in0 + x * sx) * 100)] || 0) * H * .9 * Math.min(1.5, c.p.vol ?? 1)); g.fillRect(x, y0 + (H - Math.min(H, bh)) / 2, 1, Math.min(H, bh)) }
  }
}
const SV = (d: string) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const TI = {
  eye: SV('<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'), eyeOff: SV('<path d="M4 4l16 16M9.5 5.4A9.8 9.8 0 0 1 12 5c6 0 10 7 10 7a17 17 0 0 1-3 3.600M6.200 6.800C3.600 8.600 2 12 2 12s4 7 10 7c1.500 0 2.900-.4 4.100-1"/>'),
  snd: SV('<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M17 8.500a5 5 0 0 1 0 7"/>'), mute: SV('<path d="M4 9v6h4l5 4V5L8 9zM17 9.500l5 5M22 9.500l-5 5"/>'),
  lock: SV('<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'), open: SV('<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 7.500-2"/>'),
};
function trackRow(au: boolean, i: number) {
  const m: TrackMeta = metas(au)[i] || {}, cl = P.clips.filter(c => isA(c) === au && c.track === i), id = (au ? 'A' : 'V') + (i + 1);
  const b = (k: string, on: boolean | undefined, ic: string, l: string) => `<button data-tg="${k}" class="${on ? 'on' : ''}" title="${l}" aria-label="${l} ${id}" aria-pressed="${!!on}">${ic}</button>`;
  const snd = au || cl.some(c => c.type === 'video' || c.type === 'nest');
  return `<div class="row ${au ? 'au' : 'vi'}${m.off || (au && m.mute) ? ' dim' : ''}${m.lock ? ' lk' : ''}" data-tr="${i}" data-au="${au ? 1 : ''}"><div class="lab"><i class="gripd" aria-hidden="true"></i><span class="tn" title="Drag to reorder. Double-click to rename">${esc(m.name || id)}</span>${!cl.length && nTracks(au) > 1 ? `<button data-tg="del" title="Remove empty track" aria-label="Remove track ${id}">×</button>` : ''}${snd ? b('mute', m.mute, m.mute ? TI.mute : TI.snd, m.mute ? 'Unmute track' : 'Mute track') : ''}${au ? '' : b('off', m.off, m.off ? TI.eyeOff : TI.eye, m.off ? 'Show track' : 'Hide track')}${b('lock', m.lock, m.lock ? TI.lock : TI.open, m.lock ? 'Unlock track' : 'Lock track')}</div><div class="lane">${cl.map(clipHTML).join('')}</div></div>`;
}
function renderTL() {
  const view = Math.max(100, $('#tl').clientWidth - LAB), span = Math.max(total(P) + 4, view / pps);
  $('#inner').style.width = LAB + span * pps + 'px';
  const step = pps >= 60 ? 1 : pps >= 28 ? 2 : pps >= 12 ? 5 : pps >= 6 ? 10 : 30; let h = '';
  for (let s = 0; s <= span + 1e-6; s += step / 4) { const major = Math.abs(s / step - Math.round(s / step)) < 1e-6; h += `<div class="tk${major ? ' s' : ''}" style="left:${s * pps}px">${major ? `<span>${s < 60 ? s + 's' : Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0')}</span>` : ''}</div>` }
  $('#tks').innerHTML = h;
  let r = `<div class="row add"><div class="lab"><button data-add-tr="">+ Video track</button></div></div>`;
  for (let i = P.tracks - 1; i >= 0; i--) r += trackRow(false, i);
  for (let i = 0; i < P.atracks; i++) r += trackRow(true, i);
  $('#rows').classList.toggle('compact', P.tracks + P.atracks > 14);
  $('#rows').innerHTML = r + `<div class="row add"><div class="lab"><button data-add-tr="1">+ Audio track</button></div></div>`;
  updPH(); $('#time').textContent = fmt(t) + ' / ' + fmt(total(P));
  drawWaves();
}
function scrub(e: PointerEvent) {
  if (playing) pause(); const R = $('#ticks').getBoundingClientRect();
  const f = (ev: PointerEvent) => setTime(clamp(Math.round((ev.clientX - R.left) / pps * P.fps) / P.fps, 0, total(P)));
  f(e); const up = () => { removeEventListener('pointermove', f); removeEventListener('pointerup', up) };
  addEventListener('pointermove', f); addEventListener('pointerup', up);
}
$('#ticks').addEventListener('pointerdown', e => { e.preventDefault(); scrub(e) });
$('#rows').addEventListener('pointerdown', e => {
  const tg = e.target as HTMLElement;
  const ad = tg.closest('[data-add-tr]') as HTMLElement | null, bt = tg.closest('[data-tg]') as HTMLElement | null;
  if (e.button || (tg as any).isContentEditable || tg.tagName === 'INPUT') return;
  if (ad) { if (ad.dataset.addTr) P.atracks++; else P.tracks++; commit(); renderTL(); return }
  if (bt) {
    const R = bt.closest('.row') as HTMLElement, au = !!R.dataset.au, i = +R.dataset.tr!, k = bt.dataset.tg!;
    if (k === 'del') return delTrack(au, i);
    const m: any = metas(au)[i] || (metas(au)[i] = {}); m[k] = !m[k];
    eng.build(P); eng.syncMedia(t, playing); commit(); renderTL(); updOverlay(); return;
  }
  const cl = tg.closest('.tc') as HTMLElement | null;
  if (!cl) { const R = tg.closest('.row[data-tr] .lab')?.parentElement; if (R) dragTrack(e, !!R.dataset.au, +R.dataset.tr!); else if (tg.closest('.lane')) marquee(e); return }
  e.preventDefault(); const c = byId(P, cl.dataset.id); if (!c) return;
  if (e.shiftKey || e.metaKey) return toggleSel(c);
  if (isSel(c.id) && picks().length > 1 && !tg.dataset.e && !tg.closest('.kd')) sel = c.id; else select(c.id);
  if (playing) pause(); if (locked(c)) return;
  const kd = tg.closest('.kd') as HTMLElement | null; if (kd) return dragKey(e, c, +kd.dataset.kt!);
  dragClip(e, c, tg.dataset.e || 'move');
});
$('#tl').addEventListener('pointerdown', e => { const tg = e.target as HTMLElement, r = $('#tl').getBoundingClientRect(); if (!e.button && (tg.id === 'tl' || tg.id === 'inner') && e.clientX < r.left + $('#tl').clientWidth && e.clientY < r.top + $('#tl').clientHeight) marquee(e) });

/** arrasto dentro da timeline: perto das bordas ela rola sozinha */
function dragLoop(e: PointerEvent, mv: (ev: PointerEvent) => void, up: (ev: PointerEvent) => void) {
  const S = $('#tl'); let l = e;
  const m = (ev: PointerEvent) => { l = ev; mv(ev) };
  const iv = setInterval(() => {
    const r = S.getBoundingClientRect(), x = l.clientX, y = l.clientY, z = 26, x0 = S.scrollLeft, y0 = S.scrollTop;
    if (x < r.left || x > r.right + 40 || y < r.top - 20 || y > r.bottom + 40) return;
    if (Math.abs(y - e.clientY) > 12) S.scrollTop += y < r.top + 26 + z ? -9 : y > r.bottom - z ? 9 : 0;
    if (Math.abs(x - e.clientX) > 12) S.scrollLeft += x < r.left + LAB + z && x > r.left + LAB - 10 ? -12 : x > r.right - z ? 12 : 0;
    if (S.scrollLeft !== x0 || S.scrollTop !== y0) mv(l);
  }, 16);
  const u = (ev: PointerEvent) => { clearInterval(iv); removeEventListener('pointermove', m); removeEventListener('pointerup', u); removeEventListener('pointercancel', u); up(ev) };
  addEventListener('pointermove', m); addEventListener('pointerup', u); addEventListener('pointercancel', u);
}
/** pista ou vão sob o ponteiro. `gap` é sempre o vão mais próximo; `track` só vem no miolo da pista */
function spotAt(y: number, au: boolean, far = false): { track: number | null; gap: number; y: number; row?: DOMRect } | null {
  const R = $$('#rows .row[data-tr]').filter(q => !!q.dataset.au === au).map(q => ({ i: +q.dataset.tr!, b: q.getBoundingClientRect() })), a = R[0], z = R[R.length - 1]; if (!a) return null;
  const over = (i: number) => au ? i : i + 1, under = (i: number) => au ? i + 1 : i;
  if (y < a.b.top) return far || a.b.top - y < (au ? 10 : 34) ? { track: null, gap: over(a.i), y: a.b.top } : null;
  if (y >= z.b.bottom) return far || y - z.b.bottom < (au ? 34 : 10) ? { track: null, gap: under(z.i), y: z.b.bottom } : null;
  const { i, b } = R.find(q => y < q.b.bottom)!, top = y < b.top + b.height / 2, e = Math.min(y - b.top, b.bottom - y);
  return { track: e < Math.min(9, b.height * .25) ? null : i, gap: top ? over(i) : under(i), y: top ? b.top : b.bottom, row: b };
}
/** linha do vão e caixa do lugar onde o clipe vai cair */
function mark(y: number | null, box?: { row: DOMRect; start: number; dur: number } | null) {
  const O = $('#inner').getBoundingClientRect(), g = $('#gapln'), b = $('#dropbox'); g.hidden = y === null; b.hidden = !box;
  if (y !== null) g.style.top = y - O.top + 'px';
  if (box) b.style.cssText = `top:${box.row.top - O.top + 3}px;height:${box.row.height - 6}px;left:${LAB + box.start * pps}px;width:${Math.max(6, box.dur * pps)}px`;
}
function dragTrack(e: PointerEvent, au: boolean, i: number) {
  let gap: number | null = null, moved = false;
  dragLoop(e, ev => {
    if (!moved && Math.abs(ev.clientY - e.clientY) < 5) return; if (!moved) { moved = true; document.body.classList.add('grab'); $(`#rows .row[data-tr="${i}"][data-au="${au ? 1 : ''}"]`)?.classList.add('lift') }
    const s = spotAt(ev.clientY, au, true); gap = s ? s.gap : null; mark(s && gap !== i && gap !== i + 1 ? s.y : null);
  }, () => { mark(null); document.body.classList.remove('grab'); $$('.row.lift').forEach(r => r.classList.remove('lift')); if (moved && gap !== null) moveTrack(au, i, gap) });
}
/** clique no vazio leva o cursor; arrastar seleciona os clipes tocados pelo retângulo */
function marquee(e: PointerEvent) {
  e.preventDefault(); (document.activeElement as HTMLElement)?.blur?.();
  const O = () => $('#inner').getBoundingClientRect(), o = O(), x0 = e.clientX - o.left, y0 = e.clientY - o.top, box = $('#marq'), keep = e.shiftKey || e.metaKey ? picks().map(c => c.id) : [];
  const T = $$('.tc').filter(q => !q.closest('.row.lk')).map(q => { const b = q.getBoundingClientRect(); return { id: q.dataset.id!, l: b.left - o.left, r: b.right - o.left, t: b.top - o.top, b: b.bottom - o.top } });
  let moved = false, was = '';
  dragLoop(e, ev => {
    if (!moved && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 4) return; moved = true;
    const q = O(), x = Math.max(LAB, ev.clientX - q.left), y = Math.max(0, ev.clientY - q.top), l = Math.min(x, x0), r = Math.max(x, x0), a = Math.min(y, y0), b = Math.max(y, y0);
    box.hidden = false; box.style.cssText = `left:${l}px;top:${a}px;width:${r - l}px;height:${b - a}px`;
    const ids = [...new Set([...keep, ...T.filter(c => c.l < r && c.r > l && c.t < b && c.b > a).map(c => c.id)])], k = ids.join(); if (k !== was) { was = k; selectMany(ids) }
  }, () => {
    box.hidden = true; if (moved) { if (!was) select(null); return }
    if (keep.length) return; if (playing) pause(); select(null); setTime(clamp(Math.round((x0 - LAB) / pps * P.fps) / P.fps, 0, total(P)));
  });
}
function dragClip(e: PointerEvent, c: Clip, mode: string) {
  const S = $('#tl'), cx = (ev: PointerEvent) => ev.clientX + S.scrollLeft, au = isA(c);
  const x0 = cx(e), s0 = c.start, d0 = c.dur, tr0 = c.track, src0 = c.srcIn || 0, sp = rate(c), kf0 = JSON.stringify(c.kf), F = fr(), th = 8 / pps;
  const G = (mode === 'move' ? picks().filter(o => !locked(o)) : [c]).map(o => ({ o, s: o.start, tr: o.track })), ids = new Set(G.map(g => g.o.id)), mine = G.filter(g => isA(g.o) === au), many = picks().length > 1;
  const sMin = Math.min(...G.map(g => g.s)), tMin = Math.min(...mine.map(g => g.tr)), tMax = Math.max(...mine.map(g => g.tr));
  const clash = (L = G) => L.some(({ o }) => metas(isA(o))[o.track]?.lock || P.clips.some(q => !ids.has(q.id) && isA(q) === isA(o) && q.track === o.track && o.start < q.start + q.dur - 1e-6 && o.start + o.dur > q.start + 1e-6));
  const snaps = [0, t, ...P.clips.filter(o => !ids.has(o.id)).flatMap(o => [o.start, o.start + o.dur])];
  const sn = (v: number) => { for (const s of snaps) if (Math.abs(v - s) < th) return s; return v };
  const rf = (v: number) => Math.round(v / F) * F;
  const nb = P.clips.filter(o => o.id !== c.id && isA(o) === au && o.track === c.track);
  const lo = Math.max(0, ...nb.filter(o => o.start + o.dur <= s0 + 1e-6).map(o => o.start + o.dur));
  const hi = Math.min(1e9, ...nb.filter(o => o.start >= s0 + d0 - 1e-6).map(o => o.start));
  const md = (c.type === 'video' || c.type === 'audio') && c.media && P.media[c.media]?.dur ? P.media[c.media].dur! : nst.length(c);
  let moved = false, gap: number | null = null;
  const mv = (ev: PointerEvent) => {
    if (!moved && Math.abs(cx(ev) - x0) < 3 && Math.abs(ev.clientY - e.clientY) < 6) return;
    moved = true; const dx = (cx(ev) - x0) / pps; let y: number | null = null;
    if (mode === 'move') {
      const ns = rf(Math.max(0, s0 + dx)), a = sn(ns), b = sn(ns + d0) - d0, dt = Math.max(-sMin, (a !== ns ? a : b !== ns ? b : ns) - s0);
      for (const g of G) { g.o.start = ft(g.s + dt); g.o.track = g.tr }
      const s = Math.abs(ev.clientY - e.clientY) < 6 ? null : spotAt(ev.clientY, au); gap = null;
      if (s) {
        const d = s.track === null ? 0 : clamp(s.track - tr0, -tMin, nTracks(au) - 1 - tMax); for (const g of mine) g.o.track = g.tr + d;
        // entre pistas, ou em cima de uma ocupada: abre uma pista nova ali
        if (s.track === null || (d && clash(mine))) { gap = s.gap; y = s.y; for (const g of mine) g.o.track = g.tr }
      }
    } else if (mode === 'l') {
      const min = Math.max(lo, c.type === 'video' || c.type === 'audio' || c.type === 'nest' ? s0 - src0 / sp : 0);
      const ns = clamp(sn(rf(s0 + dx)), min, s0 + d0 - F), d = ns - s0;
      c.start = ft(ns); c.dur = +(ft(s0 + d0) - c.start).toFixed(6); c.srcIn = +(src0 + d * sp).toFixed(6); c.kf = shiftKf(JSON.parse(kf0), -d);
    } else { const ne = clamp(sn(rf(s0 + d0 + dx)), s0 + F, Math.min(hi, s0 + (md - src0) / sp)); c.dur = +(ft(ne) - s0).toFixed(6) }
    renderTL(); mark(y); if (gap === null && clash()) for (const { o } of G) $(`.tc[data-id="${o.id}"]`)?.classList.add('bad');
    if (G.length <= 8) for (const { o } of G) eng.touch(o); updOverlay(); syncInsp();
  };
  dragLoop(e, mv, () => {
    mark(null); if (!moved) { if (many) select(c.id); return }
    if (mode === 'move') {
      if (clash(gap === null ? G : G.filter(g => isA(g.o) !== au))) { for (const g of G) { g.o.start = g.s; g.o.track = g.tr } toast('There is already a clip there') }
      else if (gap !== null) {
        const at = gap, T = [...new Set(mine.map(g => g.tr))].sort((a, b) => a - b); for (const _ of T) insertTrack(at, au);
        for (const g of mine) g.o.track = at + T.indexOf(g.tr);
        // a pista de onde o clipe saiu some se ficou vazia e não tem nome
        for (const k of T.map(q => q >= at ? q + T.length : q).reverse()) if (!metas(au)[k]?.name && !P.clips.some(o => isA(o) === au && o.track === k)) cutTrack(k, au);
      }
    }
    eng.build(P); commit(); renderTL(); draw();
  });
}
/** mira na timeline para algo que ainda vai entrar (da barra lateral ou do Finder) */
function aim(x: number, y: number, au: boolean, dur: number): At {
  const T = $('#ticks').getBoundingClientRect(), th = 8 / pps; let s = Math.max(0, Math.round((x - T.left) / pps * P.fps) / P.fps);
  for (const q of [0, t, ...P.clips.flatMap(o => [o.start, o.start + o.dur])]) if (Math.abs(q - s) < th) { s = q; break }
  const p = spotAt(y, au, true)!, ok = p.track !== null && !metas(au)[p.track]?.lock && !overlap(p.track, s, dur, '', au);
  mark(ok ? null : p.y, ok ? { row: p.row!, start: s, dur } : null); return { au, start: ft(s), track: ok ? p.track : null, gap: p.gap };
}
const overTL = (e: { clientX: number; clientY: number }) => { const r = $('#tl').getBoundingClientRect(); return e.clientX > r.left && e.clientX < r.right && e.clientY > r.top && e.clientY < r.bottom };
/** arrastar um item da barra lateral: solta na timeline (pista ou vão) ou no palco (posição) */
function dragNew(e: PointerEvent, label: string, dur: number, drop: (to: At | null, at: number[] | null) => void, au = false) {
  if (e.button) return; let moved = false, to: At | null = null; const g = $('#ghost');
  dragLoop(e, ev => {
    if (!moved && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 6) return;
    if (!moved) { moved = true; pop.hidden = popfx.hidden = true; g.textContent = label; g.hidden = false; document.body.classList.add('grab') }
    g.style.left = ev.clientX + 12 + 'px'; g.style.top = ev.clientY + 10 + 'px'; to = null; if (overTL(ev)) to = aim(ev.clientX, ev.clientY, au, dur); else mark(null);
  }, ev => {
    mark(null); g.hidden = true; document.body.classList.remove('grab'); if (!moved) return;
    const no = (q: Event) => { q.stopPropagation(); q.preventDefault() }; addEventListener('click', no, { capture: true, once: true }); setTimeout(() => removeEventListener('click', no, true), 50); // soltar em cima do botão não conta como clique
    if (ev.type === 'pointercancel') return; const r = $('#stage').getBoundingClientRect(), on = ev.clientX > r.left && ev.clientX < r.right && ev.clientY > r.top && ev.clientY < r.bottom;
    if (to || on) drop(to, on ? pt(ev).map(Math.round) : null);
  });
}
// botão + entre os nomes das pistas
$('#tl').addEventListener('pointermove', e => {
  const b = $('#gapadd'), tg = e.target as HTMLElement; if (tg === b || b.contains(tg)) return; const R = tg.closest('.row[data-tr] .lab')?.parentElement, s = R && !e.buttons ? spotAt(e.clientY, !!R.dataset.au) : null;
  b.hidden = !s || s.track !== null; if (b.hidden) return; const O = $('#inner').getBoundingClientRect(); b.style.top = s!.y - O.top + 'px'; b.style.left = LAB + $('#tl').scrollLeft + 'px'; b.dataset.gap = String(s!.gap); b.dataset.au = R!.dataset.au || '';
});
$('#tl').addEventListener('pointerleave', () => { $('#gapadd').hidden = true });
$('#gapadd').onclick = () => { const b = $('#gapadd'); insertTrack(+b.dataset.gap!, !!b.dataset.au); b.hidden = true; eng.build(P); commit(); renderTL() };
function dragKey(e: PointerEvent, c: Clip, kt: number) {
  const refs = Object.values(c.kf).flat().filter(q => Math.abs(q.t - kt) < 1e-3), x0 = e.clientX, F = fr(); let moved = false;
  setTime(c.start + kt);
  const mv = (ev: PointerEvent) => { if (Math.abs(ev.clientX - x0) < 3 && !moved) return; moved = true; const nt = f3(clamp(Math.round((kt + (ev.clientX - x0) / pps) / F) * F, 0, c.dur)); for (const q of refs) q.t = nt; for (const a of Object.values(c.kf)) a.sort((x, y) => x.t - y.t); eng.touch(c); renderTL(); setTime(c.start + nt) };
  const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); if (moved) commit() };
  addEventListener('pointermove', mv); addEventListener('pointerup', up);
}
$('#rows').addEventListener('dblclick', e => {
  const q = byId(P, ((e.target as HTMLElement).closest('.tc') as HTMLElement | null)?.dataset.id); if (q?.type === 'nest') return openNest(q);
  const n = (e.target as HTMLElement).closest('.tn') as HTMLElement | null; if (!n) return;
  const R = n.closest('.row') as HTMLElement, au = !!R.dataset.au, i = +R.dataset.tr!, inp = document.createElement('input');
  inp.value = n.textContent || ''; inp.className = 'ren'; n.replaceWith(inp); inp.focus(); inp.select();
  let done = false; const end = (ok: boolean) => { if (done) return; done = true; if (ok) { const m = metas(au)[i] || (metas(au)[i] = {}); m.name = inp.value.trim() || undefined; commit() } renderTL() };
  inp.onblur = () => end(true); inp.onkeydown = ev => { ev.stopPropagation(); if (ev.key === 'Enter') end(true); if (ev.key === 'Escape') end(false) };
});
$('#tl').addEventListener('wheel', e => { if (!(e.ctrlKey || e.metaKey)) return; e.preventDefault(); zoomTL(pps * (e.deltaY < 0 ? 1.15 : 1 / 1.15)) }, { passive: false });
/** zoom da timeline, em pixels por segundo. A playhead fica no mesmo lugar da tela, se estiver à vista */
function zoomTL(v: number) {
  const S = $('#tl'), x = t * pps - S.scrollLeft, seen = x >= 0 && x <= S.clientWidth - LAB; pps = clamp(v, 2, 400); ($('#zoom') as HTMLInputElement).value = String(pps); renderTL(); if (seen) S.scrollLeft = Math.max(0, t * pps - x);
}
/** a timeline inteira na largura da janela */
const fitTL = () => { zoomTL(($('#tl').clientWidth - LAB) / (total(P) + 4.1)); $('#tl').scrollLeft = 0 };
$('#zoom').addEventListener('input', e => { pps = +(e.target as HTMLInputElement).value; renderTL() });

/* ---------- inspetor ---------- */
const opt = (o: Record<string, string>, v: any) => Object.entries(o).map(([k, l]) => `<option value="${esc(k)}"${k == v ? ' selected' : ''}>${esc(l)}</option>`).join('');
const kb = (p: string, l: string) => `<button class="kb" data-k="${p}" aria-label="${l} keyframe" title="Keyframe"><i></i></button>`;
/** limites dos sliders, na unidade mostrada. O campo ao lado aceita valores além deles. */
const RANGE: Record<string, (c: Clip) => [number, number]> = {
  x: c => c.parent ? [-P.W, P.W] : [0, P.W], y: c => c.parent ? [-P.H, P.H] : [0, P.H], w: () => [1, P.W * 1.5], h: () => [1, P.H * 1.5], size: () => [8, 500], rot: () => [-180, 180], scale: () => [0, 3], op: () => [0, 100],
  rx: () => [-180, 180], ry: () => [-180, 180], z: () => [-2000, 1000], persp: () => [200, 4000], th: () => [0, 200], ls: () => [-20, 60], ang: () => [0, 360], rad: c => [0, Math.max(1, Math.round(Math.min(c.p.w, c.p.h) / 2))], sw: () => [0, 60],
  lutMix: () => [0, 100], gExp: () => [-3, 3], gCon: () => [-100, 100], gHi: () => [-100, 100], gSh: () => [-100, 100], gTemp: () => [-100, 100], gTint: () => [-100, 100], gSat: () => [-100, 100],
  vol: () => [0, 200], fi: c => [0, Math.min(10, c.dur)], fo: c => [0, Math.min(10, c.dur)], cT: () => [-60, 0], cR: () => [1, 20], cA: () => [0, 200], cL: () => [10, 1000], cK: () => [0, 30], cM: () => [0, 24],
  blur: () => [0, 60], bright: () => [0, 200], contrast: () => [0, 200], sat: () => [0, 200], hue: () => [-180, 180], gray: () => [0, 100], shA: () => [0, 100], shX: () => [-100, 100], shY: () => [-100, 100], shB: () => [0, 120], shN: () => [1, 3], lh: () => [50, 300],
  mX: () => [-100, 100], mY: () => [-100, 100], mW: () => [1, 200], mH: () => [1, 200], mRot: () => [-180, 180], mRad: () => [0, 300], mFe: () => [0, 200], mbA: () => [0, 200],
  fTemp: () => [-100, 100], rgb: () => [0, 60], glow: () => [0, 100], vig: () => [0, 100], grain: () => [0, 100],
};
const num = (p: string, l: string, st = 1, mul = 1, anim = true) => { const r = RANGE[p]?.(cur()!); return `<div class="f n${anim ? '' : ' nk'}"><label for="i_${p}" title="Double-click to reset" data-reset="${p}">${l}</label>${r ? `<input type="range" min="${r[0]}" max="${r[1]}" step="${st}" data-p="${p}" data-mul="${mul}" aria-label="${l}">` : ''}<input id="i_${p}" type="number" step="${st}" data-p="${p}" data-mul="${mul}">${anim ? kb(p, l) : ''}</div>` };
const col = (p: string, l: string, anim = true) => `<div class="f${anim ? '' : ' w'}"><label for="i_${p}">${l}</label><input id="i_${p}" type="color" data-p="${p}">${anim ? kb(p, l) : ''}</div>`;
const chk = (p: string, l: string) => `<label class="f w"><span>${l}</span><input type="checkbox" data-p="${p}"></label>`;
const sel_ = (p: string, l: string, o: Record<string, string>, v: any) => `<div class="f w"><label for="i_${p}">${l}</label><select id="i_${p}" data-p="${p}">${opt(o, v)}</select></div>`;
const sec = (title: string, body: string, open = true) => body ? `<details class="sec"${open ? ' open' : ''}><summary>${title}</summary>${body}</details>` : '';
const BLENDS: Record<string, string> = { normal: 'Normal', multiply: 'Multiply', screen: 'Screen', overlay: 'Overlay', darken: 'Darken', lighten: 'Lighten', 'color-dodge': 'Color dodge', 'color-burn': 'Color burn', 'soft-light': 'Soft light', 'hard-light': 'Hard light', difference: 'Difference', exclusion: 'Exclusion', hue: 'Hue', saturation: 'Saturation', color: 'Color', luminosity: 'Luminosity' };
const openSecs = new Set(['Transform', 'Fill', 'Shadow', 'Text', 'In and out animation', 'Audio', 'Media', 'Color and LUT', '3D', 'Equalizer', 'Compressor', 'Layer effects', 'Area', 'Mask', 'Motion blur']);
/** abas do painel: a escolhida vale para os próximos clipes que também a tenham */
let tab = 'ctl';
const TABS: [string, string][] = [['ctl', 'Controls'], ['fx', 'Effects'], ['au', 'Audio']];

const SPEEDS = [.5, 1, 1.25, 1.5, 2];
/** velocidade: os valores mais usados e um campo livre */
const speedHTML = (L: Clip[]) => { const v = L.every(c => rate(c) === rate(L[0])) ? rate(L[0]) : 0; return `<div class="f w"><label for="c_speed">Speed (x)</label><input id="c_speed" type="number" step="0.05" min="${SPEED[0]}" max="${SPEED[1]}" data-speed value="${v ? f3(v) : ''}"></div><div class="acts sm sps" role="group" aria-label="Speed">${SPEEDS.map(s => `<button data-sp="${s}" aria-pressed="${Math.abs(s - v) < 1e-3}">${s}x</button>`).join('')}</div>` };
const speedOpts = { locked, overlap, freeTrack, reparent, length: (c: Clip) => c.type === 'nest' ? nst.length(c) : c.type !== 'image' && c.media && P.media[c.media]?.dur || 1e9 };
/** muda a velocidade dos clipes selecionados. A playhead continua no mesmo instante da fala */
function speedTo(v: number) {
  const L = picks().filter(canSpeed), free = L.filter(c => !locked(c)); if (!free.length) { if (L.length) toast('That track is locked'); renderInsp(); return } v = clamp(v, ...SPEED);
  if (free.every(c => Math.abs(rate(c) - v) < 1e-6)) { renderInsp(); return } if (playing) pause();
  const c = free.find(c => t >= c.start && t <= c.start + c.dur) || free[0], u = t >= c.start && t <= c.start + c.dur ? (t - c.start) / c.dur : -1, after = t > c.start + c.dur ? t - c.start - c.dur : 0;
  const r = setSpeed(P, free.map(c => c.id), v, speedOpts); eng.build(P); commit(); renderAll(); if (u >= 0 || (after && r.moved)) setTime(Math.round((u >= 0 ? c.start + u * c.dur : c.start + c.dur + after) * P.fps) / P.fps); follow();
  toast(`Speed ${f3(v)}x${r.moved ? '. The rest of the timeline moved along' : ''}${r.loose.length ? `. ${r.loose.length} other clip${r.loose.length > 1 ? 's' : ''} from the same file kept the old speed` : ''}`);
}

function renderInsp() {
  const I = $('#insp'), c = cur(); updMB();
  if (!c) { renderProject(); return }
  const many = picks().length; if (many > 1) { I.dataset.at = ''; I.innerHTML = `<h3>${many} clips selected</h3><p class="hint">Drag any of them to move them all, on the timeline or on the preview. ⇧ click adds or removes a clip.</p>${picks().some(canSpeed) ? speedHTML(picks().filter(canSpeed)) : ''}<div class="acts"><button id="idup">Duplicate</button><button id="idel">Delete</button></div>`; return }
  const tx = c.type === 'text', md = isMedia(c), au = c.type === 'audio', nu = c.type === 'null', shp = SHAPES.has(c.type), ne = c.type === 'nest', same = ne ? nst.count(c.nest!) : 0;
  const pres = Object.fromEntries(Object.entries(PRESETS).filter(([k]) => c.type === 'fx' ? ['none', 'fade', 'blurIn', 'wipe', 'pop'].includes(k) : k !== 'type' || tx));
  const parents = [...P.clips].filter(o => o !== c && !isDesc(P, o, c) && o.type !== 'audio' && o.type !== 'fx').sort((a, b) => b.track - a.track);
  const nKids = P.clips.filter(o => o.parent === c.id).length;
  const lay = c.type === 'fx', has = { ctl: !au, fx: !au && !nu, au: au || ne || c.type === 'video' } as Record<string, boolean>, T: Record<string, string> = { ctl: '', fx: '', au: '' };
  const on = has[tab] ? tab : au ? 'au' : 'ctl', head = `<h3>${esc(TYPES[c.type])}</h3><div class="f w"><label for="c_name">Name</label><input id="c_name" data-c="name"></div>`;
  let d3 = '', h = `
  <div class="f w"><label for="c_start">Start (s)</label><input id="c_start" type="number" step="0.1" min="0" data-c="start"></div>
  <div class="f w"><label for="c_dur">Duration (s)</label><input id="c_dur" type="number" step="0.1" min="0.05" data-c="dur"></div>`;
  if (canSpeed(c)) h += speedHTML([c]) + (rate(c) !== 1 ? chk('vari', 'Change pitch') : '');
  if (ne) h += `<div class="acts"><button id="nopen" class="pri">Open nest</button><button id="nun">Unnest</button></div>${same > 1 ? `<p class="hint">${same} clips share this nest: what you change inside shows up in all of them.</p><div class="acts sm"><button id="nown">Make this one independent</button></div>` : ''}`;
  if (!au && !lay) h += `<div class="f w"><label for="c_par">Parent</label><select id="c_par" data-par><option value="">None</option>${parents.map(o => `<option value="${esc(o.id)}"${o.id === c.parent ? ' selected' : ''}>${esc(o.name)} · V${o.track + 1}</option>`).join('')}</select></div>
  ${nKids ? `<p class="hint">Parent of ${nKids} ${nKids > 1 ? 'clips' : 'clip'}: moving, rotating or scaling this one carries ${nKids > 1 ? 'them' : 'it'} along.</p>` : ''}${c.parent ? '<p class="hint">X and Y are relative to the center of the parent.</p>' : ''}`;
  if (au) T.au = h; else T.ctl = h; h = '';
  if (tx) h += sec('Text', `<textarea id="i_text" data-p="text" aria-label="Text"></textarea><p class="hint">Use {{column}} to pull values from the CSV spreadsheet.</p>
    <div class="f w"><label for="i_font">Font</label><button id="i_font" class="fontb" aria-haspopup="listbox"><span>${esc(c.p.font)}</span></button></div>
    <div class="f w"><label for="i_weight">Weight</label><select id="i_weight" data-p="weight">${Object.entries(fonts.weights(c.p.font, c.p.weight)).map(([k, l]) => `<option value="${+k}"${+k === c.p.weight ? ' selected' : ''}>${l}</option>`).join('')}</select></div>
    ${chk('ital', 'Italic')}
    ${sel_('align', 'Alignment', { left: 'Left', center: 'Center', right: 'Right' }, c.p.align)}
    ${num('ls', 'Spacing')}${num('lh', 'Line height %', 1, 100, false)}`, openSecs.has('Text'));
  if (lay) h += sec('Area', `<p class="hint">The effects change everything on the tracks below, inside this area.</p>` + sel_('area', 'Shape', { rect: 'Rectangle', ellipse: 'Ellipse' }, c.p.area) + num('x', 'X') + num('y', 'Y') + num('w', 'Width') + num('h', 'Height') + num('rot', 'Rotation') + (c.p.area === 'ellipse' ? '' : num('rad', 'Corners')) + '<div class="acts sm"><button id="lfull">Cover the whole frame</button></div>', openSecs.has('Area'));
  else if (!au) h += sec('Transform', num('x', 'X') + num('y', 'Y') + (tx ? num('size', 'Size') : ne ? '' : num('w', 'Width') + num('h', 'Height')) + num('rot', 'Rotation') + num('scale', 'Scale', .05) + (nu ? '' : num('op', 'Opacity %', 1, 100)), openSecs.has('Transform'));
  if (shp || tx) h += sec('Fill', `${sel_('ftype', 'Type', { solid: 'Solid color', linear: 'Linear gradient', radial: 'Radial gradient', conic: 'Conic gradient' }, c.p.ftype)}
    ${col('fill', c.p.ftype === 'solid' ? 'Color' : 'Color 1')}${c.p.ftype !== 'solid' ? (c.p.use3 ? col('fill3', 'Middle color') : '') + col('fill2', c.p.use3 ? 'End color' : 'Color 2') + chk('use3', 'Three colors') : ''}${['linear', 'conic'].includes(c.p.ftype) ? num('ang', 'Angle') : ''}
    ${c.type === 'path' ? chk('nofill', 'Outline only') + `<label class="f w"><span>Closed shape</span><input type="checkbox" data-closed${(c.p.path || []).every((q: any) => q.c) ? ' checked' : ''}></label>` : ''}
    ${`<div class="f w"><label for="i_stroke">Outline</label><input id="i_stroke" type="color" data-p="stroke"></div>` + num('sw', 'Thickness', 1, 1, false)}
    ${c.type === 'rect' || c.type === 'line' ? num('rad', 'Corners') : ''}
    ${shp && c.type !== 'line' ? '<div class="acts"><button id="inodes">Edit points</button></div>' : ''}`, openSecs.has('Fill'));
  if (!au && !lay && !nu) h += sec('Shadow', `<label class="f w"><span>On</span><input type="checkbox" id="shon"${c.p.shA > 0 ? ' checked' : ''}></label>` + (c.p.shA > 0 ? num('shA', 'Opacity %', 1, 100, false) + num('shX', 'Offset X', 1, 1, false) + num('shY', 'Offset Y', 1, 1, false) + num('shB', 'Blur', 1, 1, false) + num('shN', 'Density', 1, 1, false) + col('shC', 'Color', false) : ''), openSecs.has('Shadow'));
  if (md) h += sec('Media', sel_('fit', 'Fit', { cover: 'Fill (crops)', contain: 'Fit inside', fill: 'Stretch' }, c.p.fit), openSecs.has('Media'));
  if (!au && !lay && !nu) {
    const K = c.p.mask, lib = K === 'path' ? LIB.findIndex(l => JSON.stringify(normPath(parsePath(l[1])).path) === JSON.stringify(c.p.mPath)) : -1, v = lib >= 0 ? 'lib:' + lib : K;
    h += sec('Motion blur', chk('mb', 'On') + num('mbA', 'Amount %', 5, 100, false) + '<p class="hint">Blurs this clip while it moves, turns or changes size. 100% is a 180° camera shutter.</p>', openSecs.has('Motion blur'));
    h += sec('Mask', `<div class="f w"><label for="mkt">Shape</label><select id="mkt" data-mkt>${opt({ '': 'None', rect: 'Rectangle', ellipse: 'Circle', ...(K === 'path' && lib < 0 ? { path: 'Custom' } : {}), draw: 'Draw my own…' }, v)}<optgroup label="Library">${LIB.map((l, i) => `<option value="lib:${i}"${i === lib ? ' selected' : ''}>${esc(l[0])}</option>`).join('')}</optgroup></select></div>`
      + (K ? `<div class="acts sm" style="margin-top:0"><button id="mked" aria-pressed="${inMask(c)}">Adjust on preview</button>${K === 'path' ? '<button id="mkpt">Edit points</button>' : ''}<button id="mkfit">Cover the clip</button></div>` + num('mX', 'X %') + num('mY', 'Y %') + num('mW', 'Width %') + num('mH', 'Height %') + num('mRot', 'Rotation') + (K === 'rect' ? num('mRad', 'Corners') : '') + num('mFe', 'Feather') + chk('mInv', 'Invert') : '<p class="hint">Shows only the part of the clip inside the shape.</p>'), openSecs.has('Mask'));
  }
  if (!au && !lay) {
    const top = topOf(P, c), child = top !== c;
    d3 = sec('3D', `<div class="acts sm" style="margin-top:0"><button data-d3="tilt">Tilted card</button><button data-d3="spin">360° spin</button><button data-d3="sway">Sway</button><button data-d3="push">Push in</button><button data-d3="zero">Reset</button></div>`
      + num('ry', 'Turn (Y)') + num('rx', 'Tilt (X)') + num('z', 'Depth', 10) + (child ? `<p class="hint">The perspective comes from ${esc(top.name)}, at the top of the parent chain.</p>` : num('persp', 'Distance', 50) + sel_('pvo', 'Vanishing point', { self: 'Object center', comp: 'Frame center' }, c.p.pvo) + '<p class="hint">Camera distance: the smaller it is, the stronger the perspective.</p>')
      + (nu ? '<p class="hint">Parent clips to this null, then turn it or push it in: it works like a camera.</p>' : ne ? '' : num('th', 'Thickness', 1, 1, false) + (c.type === 'image' ? '' : col('thC', 'Side color', false))), openSecs.has('3D'));
  }
  T.ctl += h; h = '';
  if (md) h += sec('Color and LUT', `<div class="f w"><label for="i_lut">LUT</label><select id="i_lut" data-p="lut">${opt({ '': 'None', ...Object.fromEntries(Object.entries(P.luts).map(([k, v]) => [k, v.name])) }, c.p.lut)}</select></div>
    <div class="acts sm" style="margin-top:0"><button id="lutadd">Load .cube…</button></div>` + (c.p.lut ? num('lutMix', 'Intensity %', 1, 100) : '')
    + num('gExp', 'Exposure', .1) + num('gCon', 'Contrast', 1, 100) + num('gHi', 'Highlights', 1, 100) + num('gSh', 'Shadows', 1, 100) + num('gTemp', 'Temperature', 1, 100) + num('gTint', 'Tint', 1, 100) + num('gSat', 'Saturation', 1, 100)
    + `${(P.media[c.media || ''] as any)?.hdr ? '<p class="hint">HDR video: exposure is applied before the conversion and recovers blown highlights.</p>' : ''}<div class="acts sm"><button id="gzero">Reset color</button><button id="gall">Apply to the whole track</button></div>`, openSecs.has('Color and LUT'));
  T.fx = h; h = '';
  if (au || ne || c.type === 'video') h += sec('Audio', `${num('vol', 'Volume %', 1, 100)}${num('fi', 'Fade in (s)', .1, 1, false)}${num('fo', 'Fade out (s)', .1, 1, false)}
    ${au ? '' : `<label class="f w"><span>Muted</span><input type="checkbox" data-p="mute"${c.p.mute ? ' checked' : ''}></label>`}${c.type === 'video' ? '<div class="acts"><button id="idet">Detach audio</button></div>' : ''}${ne ? '<p class="hint">Applies to everything that plays inside the nest.</p>' : ''}`, openSecs.has('Audio'));
  if (au || c.type === 'video') {
    h += sec('Equalizer', `<div class="f w"><label for="fxp">Preset</label><select id="fxp" data-fxp>${opt({ '': 'Choose…', ...Object.fromEntries(Object.entries(FX_PRESETS).map(([k, v]) => [k, v[0]])) }, '')}</select></div>` + chk('eqOn', 'On') + eqHTML, openSecs.has('Equalizer'));
    h += sec('Compressor', chk('cOn', 'On') + compHTML + num('cT', 'Threshold (dB)', 1, 1, false) + num('cR', 'Ratio (x:1)', .5, 1, false) + num('cA', 'Attack (ms)', 1, 1, false) + num('cL', 'Release (ms)', 10, 1, false) + num('cK', 'Knee (dB)', 1, 1, false) + num('cM', 'Gain (dB)', .5, 1, false)
      + '<p class="hint">Turns down whatever goes over the threshold; gain brings everything back up.</p><div class="acts sm"><button id="fxall">Apply EQ and compressor to the whole track</button></div>', openSecs.has('Compressor'));
  }
  T.au += h; h = '';
  if (lay) {
    h = `<div class="f w"><label for="lpre">Preset</label><select id="lpre" data-lpre>${opt({ '': 'Choose…', ...Object.fromEntries(Object.entries(LAYERS).map(([k, v]) => [k, v[0]])) }, '')}</select></div>`
      + sec('Layer effects', num('op', 'Intensity %', 1, 100) + num('blur', 'Blur') + num('glow', 'Glow %', 1, 100) + num('rgb', 'RGB split') + num('vig', 'Vignette %', 1, 100) + num('grain', 'Grain %', 1, 100)
      + num('bright', 'Brightness %', 1, 100) + num('contrast', 'Contrast %', 1, 100) + num('sat', 'Saturation %', 1, 100) + num('fTemp', 'Temperature', 1, 100) + num('hue', 'Hue (°)') + num('gray', 'Grayscale %', 1, 100) + '<div class="acts sm"><button id="lzero">Reset effects</button></div>', openSecs.has('Layer effects'));
  } else if (!au && !nu) {
    h += sec('Effects and filters', num('blur', 'Blur') + num('bright', 'Brightness %', 1, 100) + num('contrast', 'Contrast %', 1, 100) + num('sat', 'Saturation %', 1, 100) + num('hue', 'Hue (°)') + num('gray', 'Grayscale %', 1, 100)
      + sel_('blend', 'Blend mode', BLENDS, c.p.blend), openSecs.has('Effects and filters'));
  }
  T.fx += h; h = '';
  if (!au && !nu) {
    h += sec('In and out animation', `<div class="f w"><label for="a_in">In</label><div class="two"><select id="a_in" data-a="inA">${opt(pres, c.inA.k)}</select><input type="number" step="0.1" min="0.05" data-ad="inA" value="${c.inA.d}" aria-label="In duration"></div></div>
    <div class="f w"><label for="a_out">Out</label><div class="two"><select id="a_out" data-a="outA">${opt(pres, c.outA.k)}</select><input type="number" step="0.1" min="0.05" data-ad="outA" value="${c.outA.d}" aria-label="Out duration"></div></div>`, openSecs.has('In and out animation'));
    h += d3;
    if (!lay) h += sec('Extra CSS', `<textarea class="code" id="i_css" data-p="css" placeholder="e.g. border-radius: 40px; outline: 4px solid white;"></textarea><p class="hint">CSS declarations applied to the element. Anything Chrome can draw works.</p>`, openSecs.has('Extra CSS'));
  }
  T.ctl += nu ? d3 : h;
  const tabs = TABS.filter(([k]) => has[k]);
  I.innerHTML = head + (tabs.length > 1 ? `<div class="tabs" role="tablist">${tabs.map(([k, l]) => `<button role="tab" id="tab_${k}" data-tab="${k}" aria-selected="${k === on}" aria-controls="tabp"${k === on ? '' : ' tabindex="-1"'}>${l}</button>`).join('')}</div>` : '')
    + `<div class="body" id="tabp" role="tabpanel">${T[on]}</div><div id="kfsec"></div><div class="acts"><button id="idup">Duplicate</button><button id="idel">Delete</button></div>`;
  const at = c.id + on; if (I.dataset.at !== at) { I.dataset.at = at; I.scrollTop = 0 }
  const sh = $('#shon') as HTMLInputElement | null; if (sh) sh.onchange = () => { c.p.shA = sh.checked ? .7 : 0; eng.touch(c); commit(); renderInsp(); draw() };
  syncInsp(); sound.draw();
}
const sound = makeSound({ cur, rig, media: c => eng.els.get(c.id)?.media, playing: () => playing, commit, change: c => { eng.syncMedia(t, playing); syncInsp() } });
const FXK = Object.keys(FX_DEF);
/** predefinições das camadas de efeitos: nome e valores */
const LAYERS: Record<string, [string, Record<string, any>, string]> = {
  vazia: ['Blank adjustment', {}, 'none'], desfoque: ['Blur', { blur: 18 }, 'blur(3px)'], pb: ['Black and white', { gray: 1, contrast: 1.15 }, 'grayscale(1) contrast(1.15)'],
  quente: ['Warm', { fTemp: .6, sat: 1.1, contrast: 1.05 }, 'sepia(.45) saturate(1.5)'], frio: ['Cool', { fTemp: -.6, sat: .95, contrast: 1.05 }, 'hue-rotate(28deg) saturate(.75)'],
  antigo: ['Old film', { fTemp: .45, sat: .55, contrast: .92, bright: 1.05, vig: .55, grain: .4 }, 'sepia(.7) contrast(.9)'], cinema: ['Cinematic', { contrast: 1.2, sat: .85, fTemp: .12, vig: .4, grain: .15 }, 'contrast(1.3) saturate(.8)'],
  vinheta: ['Vignette', { vig: .7 }, 'brightness(.75)'], grao: ['Film grain', { grain: .5 }, 'contrast(1.2)'], brilho: ['Glow', { glow: .6 }, 'brightness(1.3) blur(1px)'],
  rgb: ['RGB split', { rgb: 14 }, 'saturate(2.5)'], neon: ['Neon', { sat: 1.7, contrast: 1.2, glow: .7, rgb: 5 }, 'saturate(2.6) contrast(1.2)'],
};
const LAYK = ['blur', 'bright', 'contrast', 'sat', 'hue', 'gray', ...Object.keys(LAYER_DEF).filter(k => k !== 'area')];
function setLayer(c: Clip, k: string) { for (const q of LAYK) { delete c.kf[q]; c.p[q] = BASE[q] } Object.assign(c.p, LAYERS[k][1]) }
function preset3D(c: Clip, k: string) {
  if (k === 'zero') { for (const p of ['rx', 'ry', 'z']) { delete c.kf[p]; c.p[p] = 0 } c.p.th = 0; delete c.kf.persp; c.p.persp = BASE.persp }
  else if (k === 'tilt') { delete c.kf.rx; delete c.kf.ry; c.p.rx = 18; c.p.ry = -28 }
  else { const K = (a: [number, number][], e = 'smooth') => a.map(([u, v]) => ({ t: f3(u * c.dur), v, e })); if (k === 'spin') c.kf.ry = K([[0, 0], [1, 360]], 'linear'); if (k === 'sway') { c.kf.ry = K([[0, -25], [.5, 25], [1, -25]]); c.kf.rx = K([[0, 8], [.5, -8], [1, 8]]) } if (k === 'push') c.kf.z = K([[0, -600], [1, 250]], 'out') }
  eng.build(P); commit(); renderTL(); renderInsp(); draw();
}
function renderProject() {
  const cf = Object.keys(FORMATS).find(f => FORMATS[f][0] === P.W && FORMATS[f][1] === P.H);
  const D = P.data;
  $('#insp').innerHTML = `<h3>Project</h3>
  <div class="f w"><label for="pfmt">Format</label><select id="pfmt">${!cf ? `<option>${P.W}×${P.H}</option>` : ''}${Object.keys(FORMATS).map(f => `<option${f === cf ? ' selected' : ''}>${esc(f)}</option>`).join('')}</select></div>
  <div class="f w"><label for="pfps">Frames/s</label><select id="pfps">${[24, 25, 30, 50, 60].map(n => `<option${n === P.fps ? ' selected' : ''}>${n}</option>`).join('')}</select></div>
  <div class="f w"><label for="plite">Playback</label><select id="plite"><option value="auto">Real time (original)</option><option value="leve"${lite ? ' selected' : ''}>Light copies</option></select></div>
  <div class="f w"><label for="pbg">Background</label><input type="color" id="pbg" value="${esc(P.bg)}"></div>
  ${sec('Data (CSV)', D ? `<p class="hint">${esc(D.name || 'Spreadsheet')}: ${D.rows.length} rows. In text clips, use ${D.cols.slice(0, 3).map(c => '{{' + esc(c) + '}}').join(', ')}.</p>
    <div class="tbl"><table><thead><tr>${D.cols.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${D.rows.slice(0, 200).map((r, i) => `<tr data-row="${i}"${i === D.row ? ' class="on"' : ''}>${D.cols.map((_, j) => `<td>${esc(r[j] ?? '')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
    <p class="hint">Click a row to see it in the preview. Export video can make one video per row.</p><div class="acts"><button id="pcsv">Replace spreadsheet</button><button id="pcsvx">Remove</button></div>`
    : `<p class="hint">Import a spreadsheet and use {{column}} in text clips to make versions in bulk, like data-driven After Effects.</p><div class="acts"><button id="pcsv">Import CSV</button></div>`)}
  ${sec('Fonts', `<p class="hint">Fonts installed on this Mac, plus 12 from Google, are already in the Font field of any text clip. Import .ttf, .otf or .woff files here when they are not installed.</p>
    ${(P.fonts || []).map((f, i) => `<div class="f w"><label>${esc(f.family)}</label><button data-rmfont="${i}">Remove</button></div>`).join('')}
    <div class="acts"><button id="pfont">Import font</button></div>`, false)}
  ${sec('Project CSS', `<textarea class="code" id="pcss" placeholder=".clip { }  /* rules for the whole composition */">${esc(P.css || '')}</textarea>`, false)}
  ${sec('Shortcuts', `<dl class="keys"><dt>Space</dt><dd>Play and pause</dd><dt>S / ⇧C</dt><dd>Split the selected clips, or all clips, at the playhead</dd><dt>Q</dt><dd>Cut from the start of the clip to the playhead</dd><dt>W</dt><dd>Cut from the playhead to the end of the clip</dd><dt>Delete</dt><dd>Delete selected clips</dd><dt>⇧Delete</dt><dd>Ripple delete</dd><dt>⌘C ⌘X ⌘V</dt><dd>Copy, cut and paste clips at the playhead</dd><dt>⇧⌘C / ⇧⌘V</dt><dd>Copy and paste the look of a clip</dd><dt>⌘D</dt><dd>Duplicate</dd><dt>⌥G / ⇧⌥G</dt><dd>Nest the selected clips, and unnest</dd><dt>Esc</dt><dd>Leave the open nest</dd><dt>⌘A</dt><dd>Select all clips</dd><dt>A / ⇧A</dt><dd>Select the clips after, or before, the playhead</dd><dt>Z</dt><dd>Detach the audio of a video</dd><dt>⌥⇧K</dt><dd>Add a keyframe at the playhead</dd><dt>F7 F8 F9</dt><dd>Keyframe easing: in, out, smooth</dd><dt>⇧ click</dt><dd>Add or remove a clip from the selection</dd><dt>⌘Z / ⇧⌘Z</dt><dd>Undo and redo</dd><dt>← →</dt><dd>One frame (⇧: 1 s)</dd><dt>J K L</dt><dd>Back 1 s, pause, play</dd><dt>⌘ + wheel, ⌘+ ⌘−</dt><dd>Timeline zoom</dd><dt>⇧Z</dt><dd>Fit the timeline in the window</dd><dt>⇧⌘F</dt><dd>Preview in full screen</dd><dt>P</dt><dd>Pen</dd><dt>Double-click</dt><dd>Edit the points of a shape</dd><dt>⌥ drag</dt><dd>Move without snapping</dd></dl>`, false)}
  <p class="hint">Drop images, videos, audio, fonts, CSV spreadsheets or projects onto the window.</p>`;
}
function syncInsp() {
  const c = cur(); if (!c) return; const lt = t - c.start, inside = lt >= 0 && lt <= c.dur, A = document.activeElement;
  for (const inp of $$('#insp [data-p]') as HTMLInputElement[]) {
    if (inp === A) continue; const p = inp.dataset.p!; let v = ANIM.includes(p) ? kv(c, p, clamp(lt, 0, c.dur)) : c.p[p];
    if (inp.type === 'checkbox') { inp.checked = !!v; continue }
    if (inp.type === 'number' || inp.type === 'range') { v = v * (+inp.dataset.mul! || 1); v = p === 'scale' || p === 'gExp' ? Math.round(v * 100) / 100 : Math.round(v * 10) / 10 }
    if (inp.value != String(v)) inp.value = v;
  }
  for (const s of $$('#insp input[type=range]') as HTMLInputElement[]) { // a parte acesa vai do zero (ou do começo) até o valor
    const lo = +s.min, hi = +s.max, at = (q: number) => clamp((q - lo) / (hi - lo), 0, 1), z = at(clamp(0, lo, hi)), v = at(+s.value);
    const px = (u: number) => `calc(7px + ${u.toFixed(4)} * (100% - 14px))`; s.style.setProperty('--a', px(Math.min(z, v))); s.style.setProperty('--b', px(Math.max(z, v)));
  }
  for (const inp of $$('#insp [data-c]') as HTMLInputElement[]) if (inp !== A) { const k = inp.dataset.c!; const v = k === 'name' ? c.name : f3((c as any)[k]); if (inp.value != String(v)) inp.value = String(v) }
  for (const b of $$('#insp .kb') as HTMLButtonElement[]) { const p = b.dataset.k!; b.classList.toggle('has', !!c.kf[p]?.length); b.classList.toggle('on', inside && keyIdx(c, p, lt) >= 0); b.disabled = !inside }
  const ks2 = Object.keys(c.kf).filter(p => keyIdx(c, p, lt) >= 0), secEl = $('#kfsec');
  if (!secEl) return;
  if (inside && ks2.length) {
    const e0 = c.kf[ks2[0]][keyIdx(c, ks2[0], lt)].e || 'smooth';
    if (!secEl.dataset.on || secEl.dataset.e !== e0) { secEl.dataset.on = '1'; secEl.dataset.e = e0; secEl.innerHTML = `<h3>Keyframe at the playhead</h3><div class="f w"><label for="k_e">Easing</label><select id="k_e" data-ease>${opt(Object.fromEntries(Object.entries(EASES)), e0)}</select></div><p class="hint">The easing runs from this keyframe to the next one.</p>` }
  } else if (secEl.dataset.on) { secEl.dataset.on = ''; secEl.innerHTML = '' }
}
$('#insp').addEventListener('toggle', e => { const d = e.target as HTMLDetailsElement; const s = d.querySelector('summary')?.textContent || ''; if (d.open) openSecs.add(s); else openSecs.delete(s) }, true);
function reformat(W: number, H: number) {
  const fx = W / P.W, fy = H / P.H;
  for (const c of P.clips) { if (c.parent) continue; c.p.x *= fx; c.p.y *= fy; if (c.type === 'fx') { c.p.w *= fx; c.p.h *= fy; for (const q of c.kf.w || []) q.v *= fx; for (const q of c.kf.h || []) q.v *= fy } for (const q of c.kf.x || []) q.v *= fx; for (const q of c.kf.y || []) q.v *= fy }
  P.W = W; P.H = H; eng.build(P); commit(); fit(); renderAll();
}
$('#insp').addEventListener('input', e => {
  const el = e.target as HTMLInputElement, c = cur();
  if (el.id === 'pbg') { P.bg = el.value; root.style.background = P.bg; return }
  if (el.id === 'pcss') { P.css = el.value; eng.applyFonts(); return }
  if (!c) return;
  if (el.dataset.p) {
    const p = el.dataset.p; const isN = el.type === 'number' || el.type === 'range'; let v: any = isN ? parseFloat(el.value) / (+el.dataset.mul! || 1) : el.type === 'checkbox' ? el.checked : el.value;
    if (isN && !isFinite(v)) return; if (p === 'weight') v = +v;
    const lt = t - c.start; if (ANIM.includes(p) && c.kf[p]?.length && (lt < 0 || lt > c.dur)) { toast('Put the playhead inside the clip to change an animated value'); return }
    setProp(c, p, v);
    if (p in FX_DEF || ['vol', 'fi', 'fo', 'mute', 'vari'].includes(p)) { eng.syncMedia(t, playing); sound.draw() } else eng.touch(c);
    updOverlay(); syncInsp();
  } else if (el.dataset.c === 'name') { c.name = el.value; const n = $(`.tc[data-id="${c.id}"] .nm`); if (n) n.textContent = (c.parent ? '↳ ' : '') + c.name }
});
$('#insp').addEventListener('change', e => {
  const el = e.target as HTMLInputElement, c = cur();
  if (el.id === 'pfmt') { const f = FORMATS[el.value]; if (f) reformat(f[0], f[1]); return }
  if (el.id === 'pfps') { P.fps = +el.value; commit(); renderAll(); return }
  if (el.id === 'plite') { lite = el.value === 'leve'; localStorage.setItem('previa', el.value); for (const [id, m] of Object.entries(P.media)) if (m.kind === 'video') delete ready[id]; for (const id of Object.keys(P.media)) loadMedia(id); eng.build(P); return }
  if (el.id === 'pbg' || el.id === 'pcss') { eng.build(P); commit(); return }
  if (el.hasAttribute('data-speed')) { const v = parseFloat(el.value); if (v > 0) speedTo(v); else renderInsp(); return }
  if (!c) return;
  if (el.hasAttribute('data-closed')) { for (const q of c.p.path) q.c = el.checked; if (!el.checked && !c.p.sw) { c.p.sw = 8; c.p.stroke = c.p.fill } }
  if (el.dataset.p === 'ftype' && el.value !== 'solid' && c.p.fill === c.p.fill2 && !c.kf.fill && !c.kf.fill2) { c.p.fill2 = c.p.fill === '#ff4d2e' ? '#ffd23f' : '#ff4d2e'; eng.touch(c) } // duas cores iguais esconderiam o gradiente
  if (el.dataset.p === 'lut' || el.dataset.p === 'area') renderInsp();
  if (el.hasAttribute('data-lpre')) { if (LAYERS[el.value]) { const was = Object.values(LAYERS).some(l => l[0] === c.name) || c.name === TYPES.fx; setLayer(c, el.value); if (was) c.name = LAYERS[el.value][0]; eng.touch(c); commit(); renderAll() } return }
  if (el.dataset.p === 'ftype' || el.dataset.p === 'use3' || el.hasAttribute('data-closed')) renderInsp();
  if (el.hasAttribute('data-mkt')) return setMask(c, el.value);
  if (el.hasAttribute('data-fxp')) { const f = FX_PRESETS[el.value]; if (f) { Object.assign(c.p, f[1]); eng.syncMedia(t, playing); commit(); renderInsp(); toast('Preset applied: ' + f[0]) } return }
  if (el.hasAttribute('data-par')) { if (reparent(c, el.value)) { eng.build(P); commit(); renderAll() } else renderInsp(); return }
  if (el.dataset.c === 'start' || el.dataset.c === 'dur') {
    const v = parseFloat(el.value); if (!isFinite(v)) { syncInsp(); return }
    if (el.dataset.c === 'start') c.start = ft(Math.max(0, v)); else c.dur = +clamp(v, fr(), c.type === 'nest' ? Math.max(fr(), nst.length(c) - (c.srcIn || 0)) : 1e9).toFixed(6);
    if (overlap(c.track, c.start, c.dur, c.id, isA(c))) c.track = freeTrack(c.start, c.dur, c.id, isA(c));
  }
  if (el.dataset.a) { (c as any)[el.dataset.a].k = el.value; if (el.value === 'type' || el.value === 'blurIn') eng.build(P) }
  if (el.dataset.ad) { const v = parseFloat(el.value); if (isFinite(v)) (c as any)[el.dataset.ad].d = f3(clamp(v, .05, c.dur)) }
  if (el.hasAttribute('data-ease')) { const lt = t - c.start; for (const p of Object.keys(c.kf)) { const i = keyIdx(c, p, lt); if (i >= 0) c.kf[p][i].e = el.value } }
  eng.touch(c); commit(); renderTL(); draw(); syncInsp();
});
$('#insp').addEventListener('click', e => {
  const tg = e.target as HTMLElement, c = cur();
  if (tg.dataset.sp) return speedTo(+tg.dataset.sp);
  if (tg.id === 'pcsv') return importCSV();
  if (tg.id === 'pcsvx') { P.data = null; eng.build(P); commit(); renderInsp(); return }
  if (tg.id === 'pfont') return importFont();
  if (tg.dataset.rmfont) { P.fonts.splice(+tg.dataset.rmfont, 1); eng.build(P); commit(); renderInsp(); return }
  const tr = tg.closest('tr[data-row]') as HTMLElement | null;
  if (tr && P.data) { P.data.row = +tr.dataset.row!; eng.build(P); commit(); renderInsp(); return }
  const tb = tg.closest('[data-tab]') as HTMLElement | null; if (tb) { tab = tb.dataset.tab!; renderInsp(); $('#tab_' + tab)?.focus(); return }
  const fb = tg.closest('.fontb') as HTMLElement | null;
  if (fb && c) { fonts.open(fb, c.p.font, [...P.fonts.map(f => f.family), ...P.clips.filter(o => o.type === 'text').map(o => o.p.font)], f => { const W = Object.keys(fonts.weights(f, c.p.weight)).map(Number), ok = fonts.system.get(f)?.w || W; c.p.font = f; if (!ok.includes(c.p.weight)) c.p.weight = ok.reduce((a, b) => Math.abs(b - c.p.weight) < Math.abs(a - c.p.weight) ? b : a); eng.applyFonts(); eng.touch(c); commit(); renderInsp(); updOverlay(); document.fonts.ready.then(() => updOverlay()) }); return }
  if (!c) return; const k = tg.closest('.kb') as HTMLElement | null;
  if (tg.id === 'mked') { shapes.stop(); maskEd = inMask(c) ? null : c.id; renderInsp(); updOverlay(); return }
  if (tg.id === 'mkpt') { maskEd = null; if (t < c.start || t >= c.start + c.dur) return toast('Put the playhead inside the clip to edit its mask'); shapes.editMask(c); return }
  if (tg.id === 'mkfit') { for (const q of ['mX', 'mY', 'mW', 'mH', 'mRot']) delete c.kf[q]; Object.assign(c.p, { mX: 0, mY: 0, mW: 100, mH: 100, mRot: 0 }); eng.touch(c); commit(); renderTL(); renderInsp(); updOverlay(); return }
  if (tg.id === 'lfull') { for (const q of ['x', 'y', 'w', 'h', 'rot', 'scale']) delete c.kf[q]; Object.assign(c.p, { x: P.W / 2, y: P.H / 2, w: P.W, h: P.H, rot: 0, scale: 1, rad: 0, area: 'rect' }); eng.touch(c); commit(); renderAll(); return }
  if (tg.id === 'lzero') { setLayer(c, 'vazia'); eng.touch(c); commit(); renderTL(); renderInsp(); return }
  if (tg.id === 'lutadd') { api.openLUT().then((l: string[]) => addLUTs(l, c)); return }
  if (tg.id === 'gzero') { for (const q of Object.keys(GRADE_DEF)) { delete c.kf[q]; c.p[q] = (GRADE_DEF as any)[q] } eng.touch(c); commit(); renderTL(); renderInsp(); return }
  if (tg.id === 'gall') { const L = P.clips.filter(o => o !== c && !isA(o) && o.track === c.track && isMedia(o)); for (const o of L) for (const q of Object.keys(GRADE_DEF)) { delete o.kf[q]; o.p[q] = kv(c, q, clamp(t - c.start, 0, c.dur)) } eng.build(P); commit(); renderTL(); toast(L.length ? `Color applied to ${L.length} more ${L.length > 1 ? 'clips' : 'clip'} on this track` : 'There are no other videos or photos on this track'); return }
  if (tg.id === 'nopen') return openNest(c); if (tg.id === 'nun') return void (lockMsg(c) || unnestSel()); if (tg.id === 'nown') { if (lockMsg(c)) return; nst.detach(c); eng.build(P); commit(); renderAll(); toast('This nest now has its own content'); return }
  if (tg.dataset.d3) return preset3D(c, tg.dataset.d3);
  if (tg.id === 'fxall') { const L = P.clips.filter(o => o !== c && isA(o) === isA(c) && o.track === c.track && (isA(o) || o.type === 'video')); for (const o of L) for (const q of FXK) o.p[q] = c.p[q]; eng.syncMedia(t, playing); commit(); toast(L.length ? `Applied to ${L.length} more ${L.length > 1 ? 'clips' : 'clip'} on this track` : 'There are no other clips with sound on this track'); return }
  if (k) toggleKey(c, k.dataset.k!); else if (tg.id === 'inodes') shapes.editNodes(c); else if (tg.id === 'idet') detachAudio(c); else if (tg.id === 'idup') dup(); else if (tg.id === 'idel') del(false);
});

// dois cliques no nome de um controle: volta ao valor padrão
$('#insp').addEventListener('dblclick', e => { const l = (e.target as HTMLElement).closest('[data-reset]') as HTMLElement | null, c = cur(); if (!l || !c) return; const p = l.dataset.reset!, B = mk(c.type, {}, P.W, P.H).p; setProp(c, p, B[p]); if (p in FX_DEF || ['vol', 'fi', 'fo'].includes(p)) { eng.syncMedia(t, playing); sound.draw() } else eng.touch(c); commit(); syncInsp(); updOverlay(); renderTL() });
$('#insp').addEventListener('keydown', e => { const b = (e.target as HTMLElement).closest('[role=tab]'); if (!b || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return; e.preventDefault(); e.stopPropagation(); const L = $$('#insp [role=tab]'), n = L[(L.indexOf(b as HTMLElement) + (e.key === 'ArrowRight' ? 1 : -1) + L.length) % L.length]; n.click() });

/* ---------- mídia, fontes, CSV ---------- */
/** marca a mídia com defeito na janela de mídias e na timeline, e explica o que houve */
function badMedia(id: string, x: unknown, code: 'MED-003' | 'MED-005' | 'MED-008') { const e = AvantikError.from(x, code), R = ready[id]; e.about = P.media[id]?.name; if (R) { R.err = e.title; R.miss = e.code === 'MED-001' } showError(e) }
/** prepara tudo em segundo plano: proxy da prévia, forma de onda e miniaturas */
function loadMedia(id: string) {
  const m = P.media[id]; if (!m?.path || ready[id]) return;
  const R: (typeof ready)[string] = ready[id] = {}, refresh = () => { if (P.media[id]) { eng.build(P); renderTL(); updOverlay(); renderPool() } };
  if (m.kind === 'image') { api.image(m.path).then((f: string) => { R.url = pics[id] = api.fileUrl(f) }).catch((e: unknown) => badMedia(id, e, 'MED-008')).then(refresh); return }
  // enquanto o proxy não fica pronto, mostra o primeiro quadro
  if (m.kind === 'video') api.poster(m.path).then((p: string | null) => { if (p) { pics[id] = p; renderPool() } if (p && !R.url && !R.vid) { R.poster = p; refresh() } }).catch(mild('MED-007'));
  if (m.kind === 'video') realtime(id).catch(e => { note(e, 'MED-006'); return false }).then(ok => { if (!ok) return proxy(id) }); else api.prepare(m.path).then((f: string) => { R.url = api.fileUrl(f) }).catch((e: unknown) => badMedia(id, e, 'MED-005')).then(refresh);
  api.peaks(m.path).then((pk: number[]) => { peaks[id] = pk; renderTL() }).catch(mild('AUD-002'));
  if (m.kind === 'video') api.thumbs(m.path).then((f: any) => { if (!f) return; const im = new Image(); im.onload = () => { films[id] = { im, n: f.n, step: f.step }; renderTL() }; im.src = f.url }).catch(mild('MED-007'));
}
/** só registra: o clipe continua funcionando */
const mild = (code: 'MED-007' | 'AUD-002') => (e: unknown) => { note(e, code) };
const rebuilt = (id: string) => { if (P.media[id]) { eng.build(P); renderTL(); updOverlay(); renderPool() } };
/** abre o arquivo para tocar direto na placa de vídeo. false: precisa de uma cópia */
async function playTrack(id: string, file: string, hdrOff = false) {
  const R = ready[id], v = await api.track(file) as Vid | null; if (!v || !R) return false; if (hdrOff) v.hdr = '';
  try { if (!(await VideoDecoder.isConfigSupported(config(v))).supported) return false } catch (e) { note(e, 'MED-006'); return false }
  R.vid = v; R.pct = undefined; return true;
}
async function realtime(id: string) {
  const m = P.media[id], R = ready[id]; await api.info(m.path); if (lite) return false;
  if (!await playTrack(id, m.path!)) return false;
  R.real = true; R.poster = undefined; rebuilt(id); snd(id, m.path!); return true;
}
function snd(id: string, file: string) { api.sound(file).then((f: string | null) => { if (f && ready[id]?.vid) { ready[id].url = api.fileUrl(f); rebuilt(id) } }).catch((e: unknown) => { const x = AvantikError.from(e, 'AUD-001'); x.about = P.media[id]?.name; tellError(x) }) }
/** cópia leve em segundo plano, para formatos que a placa não decodifica */
async function proxy(id: string, force = false) {
  const m = P.media[id], R = ready[id]; if (!m?.path || !R) return; R.real = false;
  try {
    const f: string = await api.prepare(m.path, { force, keepHdr: true });
    if (!f.endsWith('.webm') && await playTrack(id, f)) snd(id, f); else R.url = api.fileUrl(f);
  } catch (e) { badMedia(id, e, 'MED-005'); return rebuilt(id) }
  R.pct = undefined; R.poster = undefined; rebuilt(id);
}
async function addLUTs(paths: string[], c = cur()) {
  let last = ''; for (const p of paths) {
    const name = p.split('/').pop()!.replace(/\.cube$/i, ''); try { cubes[p] = parseCube(await api.readLUT(p)) } catch (e) { showError(e, 'IMP-001', name); continue }
    last = Object.keys(P.luts).find(k => P.luts[k].path === p) || uid(); P.luts[last] = { name, path: p };
  }
  if (!last) return; if (c && isMedia(c)) { c.p.lut = last; eng.touch(c); vhost.repaint() } else toast('LUT added. Pick it under Effects > Color and LUT on a video or photo'); commit(); renderInsp();
}
async function importSVG() { const r = await api.openSVG(); if (r) shapes.importSVG(r.text, r.name) }
/** põe um arquivo na janela de mídias (ou acha o que já está lá) */
async function register(f: { path: string; name: string; kind: string }): Promise<string | null> { try { return await register_(f) } catch (e) { showError(e, 'MED-003', f.name); return null } }
async function register_(f: { path: string; name: string; kind: string }): Promise<string> {
  const old = Object.keys(P.media).find(k => P.media[k].path === f.path); if (old) return old;
  const m = await measure(f), id = uid(); P.media[id] = m; loadMedia(id); return id;
}
/** lê tamanho e duração, sem mexer no projeto */
async function measure(f: { path: string; name: string; kind: string }): Promise<any> {
  const m: any = { kind: f.kind, name: f.name, path: f.path };
  if (f.kind === 'image') {
    [m.w, m.h] = await sizeOf(api.fileUrl(await api.image(f.path)));
  } else {
    const i = await api.info(f.path);
    m.w = i.w || 1280; m.h = i.h || 720; m.dur = i.dur || 5; if (i.hdr) m.hdr = i.hdr;
  }
  return m;
}
const sizeOf = async (url: string): Promise<[number, number]> => { const im = new Image(); await new Promise<unknown>((k, no) => { im.onload = k; im.onerror = () => no(new AvantikError('MED-003', 'the image did not decode')); im.src = url }); return [im.naturalWidth || 800, im.naturalHeight || 600] };
/** clipe novo a partir de um item da janela de mídias */
async function clipOf(id: string): Promise<Clip> {
  const m: any = P.media[id]; if (!m.w && m.kind !== 'audio') { if (m.kind === 'image') [m.w, m.h] = await sizeOf(ready[id]?.url || m.url || ''); else { const i = await api.info(m.path); m.w = i.w || 1280; m.h = i.h || 720; m.dur ||= i.dur } }
  if (m.kind === 'audio' && !m.dur && m.path) m.dur = (await api.info(m.path)).dur; const nw = m.w || 1, nh = m.h || 1;
  const s = m.kind === 'video' ? Math.min(P.W / nw, P.H / nh) : Math.min(1, .6 * P.W / nw, .6 * P.H / nh);
  return mk(m.kind, { name: m.name, w: Math.round(nw * s), h: Math.round(nh * s), dur: f3(m.kind === 'image' ? 4 : m.dur || 5), media: id }, P.W, P.H);
}
async function useMedia(id: string, to: At | null = null, at: number[] | null = null) { let c: Clip; try { c = await clipOf(id) } catch (e) { const x = AvantikError.from(e, 'MED-003'); x.about = P.media[id]?.name; showError(x); return } if (at) { c.p.x = at[0]; c.p.y = at[1] } addClip(c, to) }

/* ---------- janela de mídias ---------- */
const pics: Record<string, string> = {}; let poolOn = localStorage.getItem('pool') !== '0', poolK = 'all', poolQ = '', poolSig = '';
function showPool(on = !poolOn) { poolOn = on; localStorage.setItem('pool', on ? '1' : '0'); document.body.classList.toggle('poolon', on); $('#bmedia').setAttribute('aria-pressed', String(on)); if (P) { poolSig = ''; renderPool(); layout() } }
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const ICA = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.800" stroke-linecap="round"><path d="M3 12h2M7 8v8M11 5v14M15 9v6M19 7v10"/></svg>';
function renderPool() {
  if (!poolOn || !P) return; const use: Record<string, number> = {}; for (const c of nst.seqs().flatMap(q => q.clips)) if (c.media) use[c.media] = (use[c.media] || 0) + 1;
  const all = Object.entries(P.media), L = all.filter(([, m]) => (poolK === 'all' || m.kind === poolK) && m.name.toLowerCase().includes(poolQ.toLowerCase()));
  const sig = JSON.stringify([poolK, poolQ, all.length, L.map(([id, m]) => [id, m.name, use[id], pics[id], ready[id]?.err, ready[id]?.miss, m.dur])]); if (sig === poolSig) return; poolSig = sig;
  $('#poolk').innerHTML = [['all', 'All'], ['video', 'Video'], ['image', 'Photo'], ['audio', 'Audio']].map(([k, l]) => `<button data-pk="${k}" aria-pressed="${k === poolK}">${l}</button>`).join('');
  $('#poolx').hidden = !all.some(([id]) => !use[id]);
  $('#pooll').innerHTML = L.map(([id, m]) => { const pic = pics[id] || (m.kind === 'image' ? m.url : ''), e = ready[id]?.err; return `<div class="mi" role="button" tabindex="0" data-mid="${esc(id)}" title="${esc(m.name)}${e ? ' — ' + esc(e) : ''}"><span class="th">${pic ? `<img src="${esc(pic)}" alt="" draggable="false">` : m.kind === 'audio' ? ICA : ''}${m.dur && m.kind !== 'image' ? `<em>${mmss(m.dur)}</em>` : ''}${use[id] ? `<b title="Used in ${use[id]} ${use[id] > 1 ? 'clips' : 'clip'}">${use[id]}</b>` : ''}${e ? `<u>${ready[id].miss ? 'missing' : 'error'}</u>` : ''}<button data-add-m title="Add at the playhead" aria-label="Add ${esc(m.name)} at the playhead">+</button><button data-rm-m title="Remove from the project" aria-label="Remove ${esc(m.name)} from the project">×</button></span><span class="mn">${esc(m.name)}</span></div>` }).join('')
    || `<p class="hint">${all.length ? 'Nothing matches this filter.' : 'Import videos, photos and sounds, or drop them here. Then drag them to the timeline or the preview.'}</p>`;
}
function rmMedia(ids: string[]) {
  const out = (c: Clip) => !!c.media && ids.includes(c.media), C = nst.seqs().flatMap(q => q.clips.filter(out)), go = () => { closeDlg(); for (const q of nst.seqs()) { const gone = new Set(q.clips.filter(out).map(c => c.id)); if (!gone.size) continue; q.clips = q.clips.filter(c => !gone.has(c.id)); for (const c of q.clips) if (c.parent && gone.has(c.parent)) c.parent = null } for (const id of ids) delete P.media[id]; if (sel && !cur()) select(null); eng.build(P); commit(); renderAll() };
  if (!C.length) return go();
  dialog('Remove media', [`<p>${esc(P.media[ids[0]].name)} is used in ${C.length} ${C.length > 1 ? 'clips' : 'clip'} on the timeline. Removing it also deletes ${C.length > 1 ? 'those clips' : 'that clip'}. The file on disk stays where it is.</p>`], [['Cancel', closeDlg], ['Remove', go, true]]);
}
/** importar para a janela, sem mexer na timeline */
async function importPool(list: { path: string; name: string; kind: string }[]) {
  showPool(true); let n = 0; const rest: typeof list = []; for (const f of list) if (['image', 'video', 'audio'].includes(f.kind)) { if (await register(f)) n++ } else rest.push(f);
  if (rest.length) await addMediaFiles(rest); if (n) { commit(); renderPool(); toast(`${n} ${n > 1 ? 'files' : 'file'} in the media window`) }
}
$('#pool').addEventListener('click', async e => {
  const g = e.target as HTMLElement, it = g.closest('[data-mid]') as HTMLElement | null, k = g.closest('[data-pk]') as HTMLElement | null;
  if (k) { poolK = k.dataset.pk!; return renderPool() } if (g.id === 'pooli') return importPool(await api.importMedia()); if (g.id === 'poolc') return showPool(false);
  if (g.id === 'poolx') { const u = new Set(nst.seqs().flatMap(q => q.clips.map(c => c.media))); return rmMedia(Object.keys(P.media).filter(id => !u.has(id))) }
  if (it && g.closest('[data-add-m]')) return useMedia(it.dataset.mid!); if (it && g.closest('[data-rm-m]')) return rmMedia([it.dataset.mid!]);
});
$('#pool').addEventListener('dblclick', e => { const g = e.target as HTMLElement, it = g.closest('[data-mid]') as HTMLElement | null; if (it && !g.closest('button')) useMedia(it.dataset.mid!) });
$('#pool').addEventListener('keydown', e => { const g = e.target as HTMLElement; if (g.dataset.mid && (e.key === 'Enter' || e.key === 'Delete' || e.key === 'Backspace')) { e.preventDefault(); e.stopPropagation(); if (e.key === 'Enter') useMedia(g.dataset.mid); else rmMedia([g.dataset.mid]) } });
$('#poolq').addEventListener('input', e => { poolQ = (e.target as HTMLInputElement).value; renderPool() });
$('#pooll').addEventListener('pointerdown', e => { const g = e.target as HTMLElement, it = g.closest('[data-mid]') as HTMLElement | null; if (!it || g.closest('button')) return; const id = it.dataset.mid!, m = P.media[id]; dragNew(e, m.name, m.kind === 'image' ? 4 : m.dur || 5, (to, at) => useMedia(id, to, at), m.kind === 'audio') });
const overPool = (e: { clientX: number; clientY: number }) => { if (!poolOn) return false; const r = $('#pool').getBoundingClientRect(); return e.clientX >= r.left && e.clientX < r.right && e.clientY >= r.top && e.clientY < r.bottom };

async function addMediaFiles(list: { path: string; name: string; kind: string }[], to: At | null = null) {
  for (const f of list as (typeof list[0] & { fault_?: any })[]) {
    if (f.fault_) { showError(AvantikError.of(f.fault_)); continue }
    if (f.kind === 'project') { await openPath(f.path); continue }
    if (f.kind === 'csv') { try { setCSV(await api.readText(f.path), f.name) } catch (e) { showError(e, 'IMP-007', f.name) } continue }
    if (f.kind === 'font') { P.fonts.push({ family: f.name.replace(/\.(ttf|otf|woff2?)$/i, '').replace(/[-_]+/g, ' '), path: f.path, url: api.fileUrl(f.path) }); eng.build(P); commit(); toast('Font imported: ' + P.fonts[P.fonts.length - 1].family); continue }
    if (f.kind === 'lut') { await addLUTs([f.path]); continue }
    if (!f.kind) { showError('not a known media file', 'MED-002', f.name); continue }
    const id = await register(f); if (!id) continue; const c = await clipOf(id); // register já leu o tamanho e a duração
    const here = to && to.au === isA(c) ? to : null; addClip(c, here); if (here) { here.start = ft(c.start + c.dur); here.track = c.track } // os próximos entram em seguida
  }
}
async function importCSV() { const r = await api.openCSV(); if (r) setCSV(r.text, r.name) }
function setCSV(text: string, name: string) {
  const rows = parseCSV(text); if (!rows.length) { showError('no rows', 'IMP-005', name); return }
  P.data = { cols: rows[0].map(s => s.trim()), rows: rows.slice(1), row: 0, name };
  eng.build(P); commit(); sel = null; renderInsp(); toast(`Spreadsheet with ${P.data.rows.length} rows and ${P.data.cols.length} columns`);
}
async function importFont() {
  const list = await api.importFont();
  for (const f of list) P.fonts.push({ family: f.family, path: f.path, url: api.fileUrl(f.path) });
  if (list.length) { eng.build(P); commit(); renderInsp(); toast('Font imported: ' + list[0].family + '. It shows at the top of the font list') }
}
/** chamado pelo processo principal, que tem permissão para listar as fontes */
(window as any).__fonts = () => fonts.load().then(() => { if (cur()?.type === 'text') renderInsp(); return fonts.system.size });
$('#bmedia').onclick = () => showPool();
const dragAu = (e: DragEvent) => { const L = [...(e.dataTransfer?.items || [])].filter(i => i.kind === 'file'); return !!L.length && L.every(i => i.type.startsWith('audio/')) };
addEventListener('dragover', e => { e.preventDefault(); const on = overTL(e), op = overPool(e); $('#pool').classList.toggle('over', op); $('#drop').hidden = on || op; if (on) aim(e.clientX, e.clientY, dragAu(e), 3); else mark(null) });
addEventListener('dragleave', e => { if (!e.relatedTarget) { $('#drop').hidden = true; mark(null) } });
addEventListener('drop', async e => {
  e.preventDefault(); $('#drop').hidden = true; $('#pool').classList.remove('over'); const op = overPool(e), to = overTL(e) ? aim(e.clientX, e.clientY, dragAu(e), 1 / P.fps) : null; mark(null);
  const paths = [...(e.dataTransfer?.files || [])].map(f => api.pathOf(f)).filter(Boolean);
  if (paths.length) { const L = await api.classify(paths); if (op) importPool(L); else addMediaFiles(L, to) }
});

/* ---------- diálogos ---------- */
function dialog(title: string, body: (Node | string)[], btns: [string, () => void, boolean?][]) {
  $('#dlgT').textContent = title; const B = $('#dlgB'); B.innerHTML = '';
  for (const b of body) { if (typeof b === 'string') B.insertAdjacentHTML('beforeend', b); else B.append(b) }
  const A = $('#dlgA'); A.innerHTML = '';
  for (const [l, fn, pri] of btns) { const b = document.createElement('button'); b.textContent = l; if (pri) b.className = 'pri'; b.onclick = fn; A.append(b) }
  $('#dlg').classList.add('on');
}
let onCloseDlg: (() => void) | null = null;
const closeDlg = () => { $('#dlg').classList.remove('on'); onCloseDlg?.() };
let toastT: any;
function toast(s: string) { const T = $('#toast'); T.textContent = s; T.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => T.classList.remove('on'), 2800) }

/* ---------- arquivos ---------- */
async function save(as = false) {
  try { return await saveTo(as ? null : file) } catch (e) { showError(e, 'PRJ-004'); return false }
}
/** grava o projeto inteiro, mesmo com um aninhado aberto. Sem caminho, pergunta onde */
async function saveTo(to: string | null) {
  const was = file, f: string | null = await api.saveProject(to, JSON.stringify(nst.whole(), null, 1));
  if (f) { drop(was); if (f !== was) drop(f); api.current(f); diskSnap = ''; file = f; dirty = false; updBtns(); autosave(); api.addRecent(f); toast('Project saved') }
  return !!f;
}
/** apaga a cópia de segurança. Se não der, sobra um arquivo, e a abertura compara as datas */
const drop = (f: string | null) => api.dropAutosave(f).catch((e: unknown) => note(e, 'PRJ-005'));
/** guarda uma cópia do que vai ser descartado. Se não der, avisa, mas não impede */
const backup = (s: string) => api.backup(s).catch((e: unknown) => { tellError(e, 'PRJ-005') });
/** cópia em disco a cada minuto, se algo mudou. O arquivo do projeto nunca é tocado */
let diskSnap = '', diskWarn = false;
async function autosaveDisk() {
  if (!dirty || !P?.clips.length || last === diskSnap) return; const f = file, s = last;
  let bad: unknown = null; try { await api.autosave(f, JSON.stringify(JSON.parse(s), null, 1)) } catch (e) { bad = e }
  if (!dirty || file !== f) { drop(f); return } // salvou ou trocou de projeto enquanto gravava
  if (!bad) { diskSnap = s; diskWarn = false } else if (!diskWarn) { diskWarn = true; tellError(bad, 'PRJ-005') }
}
setInterval(autosaveDisk, 60_000);
/** põe na tela um estado não salvo do projeto atual */
async function loadUnsaved(text: string) {
  const J = JSON.parse(text); await relink(J, file); nst.load(normProject(J)); fresh(); dirty = true; autosave(); updBtns(); for (const id of Object.keys(P.media)) loadMedia(id);
}
/** há um estado mais novo que o arquivo salvo? Oferece de volta. mem: a sessão guardada pelo app, com mudanças não salvas */
async function offerRecovery(crashed: boolean, mem: { text: string; at: number } | null = null) {
  let A: any = null, best = mem; try { A = await api.readAutosave(file) } catch (e) { showError(e, 'PRJ-006') }
  if (A && A.at > A.saved && (!mem || A.at > mem.at)) { try { if (bare(JSON.stringify(normProject(JSON.parse(A.text)))) !== bare(last) || dirty) best = A; else drop(file) } catch (e) { showError(e, 'PRJ-006') } }
  if (!best) return; const b = best, name = file ? file.split('/').pop()! : 'your untitled project', when = new Date(b.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
  await new Promise<void>(res => {
    const end = async (keep: boolean) => {
      onCloseDlg = null; closeDlg();
      if (keep) { await loadUnsaved(b.text); toast('Changes recovered. Save the project to keep them') }
      else { await backup(b.text); await drop(file); const r = file ? await api.readProject(file).catch((e: unknown) => { showError(e, 'PRJ-003'); return null }) : null; if (r) await openText(r.text, r.path); else newProject() }
      res();
    };
    onCloseDlg = () => end(true); // fechar sem escolher não perde nada
    dialog('Recover unsaved changes?', [`<p>${crashed ? 'Avantik closed unexpectedly. ' : ''}There are changes to ${esc(name)} from ${esc(when)} that were not saved.</p>`], [[file ? 'Open last saved version' : 'Start empty', () => end(false)], ['Recover', () => end(true), true]]);
  });
}
/** antes de fechar o projeto atual: pergunta se há mudanças não salvas. false = o usuário desistiu */
function canClose() {
  if (!dirty || !P?.clips.length) return Promise.resolve(true);
  return new Promise<boolean>(res => {
    const end = (v: boolean) => { onCloseDlg = null; closeDlg(); res(v) }; onCloseDlg = () => { onCloseDlg = null; res(false) };
    dialog('Save changes first?', [`<p>${esc(file ? file.split('/').pop()! : 'This project')} has changes that were not saved.</p>`], [
      ['Cancel', () => end(false)], ["Don't save", async () => { await backup(JSON.stringify(nst.whole())); await drop(file); end(true) }], ['Save', async () => { if (await save()) end(true) }, true]]);
  });
}
async function open() { let r: any; try { r = await api.openProject() } catch (e) { showError(e, 'PRJ-003'); return } if (r && await canClose()) await openText(r.text, r.path) }
async function openPath(p: string) {
  const name = p.split('/').pop(); let r: any; try { r = await api.readProject(p) } catch (e) { showError(e, 'PRJ-003', name); return } if (!r) { showError('the file does not exist', 'PRJ-001', name); return }
  if (await canClose()) await openText(r.text, r.path);
}
/** arquivos que mudaram de pasta junto com o projeto */
async function relink(J: any, path: string | null) {
  const Q = J.proj || J, L = [...Object.values<any>(Q.media || {}), ...Object.values<any>(Q.luts || {}), ...(Q.fonts || [])].filter(m => m?.path), N = await api.relink(path, L.map(m => m.path));
  for (const m of L) if (N[m.path]) { m.path = N[m.path]; if (m.url) m.url = api.fileUrl(m.path) }
}
async function openText(text: string, path: string | null, crashed = false) {
  try { const J = JSON.parse(text); if (!Array.isArray((J?.proj || J)?.clips)) throw new Error('no clips list'); await relink(J, path); nst.load(normProject(J)) } catch (e) { showError(e, 'PRJ-002', path?.split('/').pop()); if (!P) newProject(); return }
  if (path?.endsWith('.autosave.json')) path = null; // aberto à mão: ao salvar, pede um nome
  file = path; fresh(); if (path) api.addRecent(path);
  for (const id of Object.keys(P.media)) loadMedia(id);
  if (path) await offerRecovery(crashed);
}
function fresh() { api.current(file); diskSnap = ''; sel = null; t = 0; hist = []; fut = []; last = snap(); dirty = false; eng.build(P); updBtns(); autosave(); fit(); renderAll(); setTime(0) }
function newProject() { const W = P && nst.whole(); nst.load(normProject({ W: W?.W || 1920, H: W?.H || 1080, fps: 30, bg: '#101014', tracks: 3, clips: [] })); file = null; fresh() }

/* ---------- exportar ---------- */
/** legendas em texto (.txt, uma por linha) ou com os tempos (.srt) */
function exportCaptions() {
  const L = captions(); if (!L.length) { toast('This project has no text clips to export'); return }
  const S = document.createElement('select'); S.id = 'capt';
  S.innerHTML = L.map((q, i) => `<option value="${i}">${esc(q.name)} · ${q.n} ${q.n > 1 ? 'captions' : 'caption'}</option>`).join('');
  const box = document.createElement('div'), pre = document.createElement('pre'); box.className = 'f w'; box.innerHTML = '<label for="capt">Track</label>'; box.append(S); pre.className = 'capp';
  const txt = () => L[+S.value].txt, srt = () => L[+S.value].srt;
  const go = async (ext: string, text: string) => { const f = await api.saveText((file ? file.replace(/(\.anim)?\.json$/, '') : 'captions') + '.' + ext, text).catch((e: unknown) => { showError(e, 'EXP-009') }); if (f) { closeDlg(); toast('Saved ' + f.split('/').pop()) } };
  const show = () => { pre.textContent = srt() }; S.onchange = show; show();
  dialog('Export captions', [box, pre], [['Cancel', closeDlg], ['Save .txt', () => go('txt', txt())], ['Save .srt', () => go('srt', srt()), true]]);
}
/** os textos do projeto inteiro, pista por pista (também as de dentro dos aninhados), com os tempos do vídeo final. A pista com mais textos vem primeiro */
function captions(): { name: string; n: number; txt: string; srt: string }[] {
  const R = nst.whole(), by = new Map<string, { name: string; L: { a: number; b: number; s: string[] }[] }>();
  for (const c of flat(R).clips) {
    const [a, b] = span(c), s = c.type === 'text' ? String(c.p.text).split('\n').map(q => q.trim()).filter(Boolean) : []; if (!s.length || isCover(c) || b - a < 1e-6) continue;
    const k = (c.up?.id || '') + ':' + c.track, g = by.get(k) || { name: (c.up ? c.up.name + ' › ' : '') + (trackMeta(R, c).name || 'V' + (c.track + 1)), L: [] }; g.L.push({ a, b, s }); by.set(k, g);
  }
  const tc = (s: number) => { const m = Math.round(s * 1000), p = (v: number, n = 2) => String(v).padStart(n, '0'); return `${p(Math.floor(m / 36e5))}:${p(Math.floor(m / 6e4) % 60)}:${p(Math.floor(m / 1000) % 60)},${p(m % 1000, 3)}` };
  return [...by.values()].map(g => {
    const A = g.L.sort((x, y) => x.a - y.a); return { name: g.name, n: A.length, txt: A.map(c => c.s.join(' ')).join('\n') + '\n', srt: A.map((c, i) => `${i + 1}\n${tc(c.a)} --> ${tc(Math.min(c.b, A[i + 1] && A[i + 1].a > c.a ? A[i + 1].a : 1e9))}\n${c.s.join('\n')}\n`).join('\n') };
  }).reverse().sort((x, y) => y.n - x.n);
}
const RES: [number, string][] = [[480, '480p'], [720, '720p (HD)'], [1080, '1080p (Full HD)'], [1440, '1440p (2K)'], [2160, '2160p (4K)']];
const CODECS: Record<string, [string, string]> = {
  h264: ['MP4 · H.264: opens anywhere', 'mp4'], hevc: ['MP4 · H.265: smaller file', 'mp4'],
  prores: ['MOV · ProRes 422: for further editing', 'mov'], prores4444: ['MOV · ProRes 4444: transparent background', 'mov'],
};
const QUAL: Record<string, string> = { baixa: 'Low (small file)', media: 'Medium', alta: 'High (recommended)', maxima: 'Maximum (large file)' };
const mb = (b: number) => b > 1e9 ? (b / 1e9).toFixed(2) + ' GB' : b > 1e6 ? (b / 1e6).toFixed(1) + ' MB' : Math.ceil(b / 1e3) + ' KB';
const secs = (s: number) => s >= 60 ? Math.floor(s / 60) + ' min ' + Math.round(s % 60) + ' s' : Math.ceil(s) + ' s';
export interface ExpOpts { size: number; fps: number; quality: string; codec: string; hw: boolean }
/** exportação em andamento ou a última. O Claude acompanha por aqui */
export interface Job { f: number; n: number; t0: number; state: 'running' | 'done' | 'canceled' | 'failed'; out: string; info?: string; e?: AvantikError; warn: string[]; end: Promise<void> }
let job: Job | null = null;
/** exporta o projeto inteiro mostrando o andamento. `rows`: um vídeo por linha da planilha, na pasta `out` */
function runExport(o: ExpOpts, out: string, rows: (number | undefined)[] = [undefined]) {
  const R = nst.whole(), D = R.data, ext = CODECS[o.codec][1], json = JSON.stringify(R), J: Job = job = { f: 0, n: 0, t0: performance.now(), state: 'running', out, warn: [], end: Promise.resolve() };
  const pg = document.createElement('div'); pg.className = 'pg'; const bar = document.createElement('i'); pg.append(bar);
  const info = document.createElement('p'); info.textContent = 'Preparing…'; const name = document.createElement('p'); name.className = 'hint'; name.textContent = out.split('/').pop()!;
  dialog('Rendering…', [name, info, pg], [['Cancel', () => api.cancelExport()]]);
  const go = async () => {
    let last: any = null, bytes = 0; const left = new Set<string>();
    for (let k = 0; k < rows.length; k++) {
      const row = rows[k], to = row === undefined ? out : `${out}/${String(k + 1).padStart(3, '0')}-${(D!.rows[row][0] || 'row').replace(/[^\p{L}\p{N}\-]+/gu, '_').slice(0, 40)}.${ext}`;
      api.onProgress((f: number, n: number) => {
        const u = (k + f / n) / rows.length, el = (performance.now() - J.t0) / 1000; J.f = f; J.n = n; bar.style.width = u * 100 + '%';
        info.textContent = `${rows.length > 1 ? `Video ${k + 1} of ${rows.length}. ` : ''}Frame ${f} of ${n}${el > 2 && u < 1 ? `, about ${secs(el / u * (1 - u))} left` : ''}`;
      });
      const r: any = await api.exportVideo(json, to, { ...o, size: o.size || undefined, fps: o.fps || undefined, row }); for (const n of r.warn || []) left.add(n);
      if (r.canceled) { J.state = 'canceled'; return } last = r; bytes += r.bytes;
    }
    J.out = last.out; J.warn = [...left]; J.info = `${last.W}×${last.H}, ${last.fps} frames/s, ${mb(bytes)}, in ${secs((performance.now() - J.t0) / 1000)}.`; J.state = 'done';
  };
  J.end = go().catch(e => { J.state = 'failed'; J.e = AvantikError.from(e, 'EXP-002') }).then(() => { if (info.isConnected) closeDlg() }); return J; // quem fechou o aviso no meio pode estar em outra janela
}
async function exportVideo() {
  if (job?.state === 'running') return toast('An export is already running');
  if (playing) pause(); shapes.stop(); const soft = await api.softEncode(); // sem x264 e x265 no Mac, só o chip codifica
  const R = nst.whole(), D = R.data, short = Math.min(R.W, R.H), o = expOpts(soft);
  const res: [number, string][] = [[0, `Same as project (${R.W}×${R.H})`], ...RES.filter(x => x[0] !== short)];
  const fld = (id: string, l: string, inner: string) => `<div class="f w"><label for="${id}">${l}</label>${inner}</div>`;
  const body = `${fld('x_res', 'Resolution', `<select id="x_res">${res.map(([n, l]) => `<option value="${n}"${n === o.size ? ' selected' : ''}>${l}</option>`).join('')}</select>`)}
  ${fld('x_fps', 'Frames/s', `<select id="x_fps"><option value="0">Same as project (${R.fps})</option>${[24, 25, 30, 50, 60].filter(n => n !== R.fps).map(n => `<option${n === o.fps ? ' selected' : ''}>${n}</option>`).join('')}</select>`)}
  ${fld('x_codec', 'Format', `<select id="x_codec">${opt(Object.fromEntries(Object.entries(CODECS).map(([k, v]) => [k, v[0]])), o.codec)}</select>`)}
  ${fld('x_q', 'Quality', `<select id="x_q">${opt(QUAL, o.quality)}</select>`)}
  <label class="opt" id="x_hwl"><input type="checkbox" id="x_hw"${o.hw ? ' checked' : ''}> Encode with the Mac's chip (much faster; turn off for the finest quality)</label>
  ${D ? `<label class="opt"><input type="checkbox" id="xrows"> One video for each spreadsheet row (${D.rows.length})</label>` : ''}${nst.depth() ? '<p class="hint">The whole project is exported, not only the open nest.</p>' : ''}<p id="x_info"></p>`;
  const V = (id: string) => ($('#' + id) as HTMLSelectElement).value;
  const upd = () => {
    Object.assign(o, { size: +V('x_res'), fps: +V('x_fps'), quality: V('x_q'), codec: V('x_codec'), hw: ($('#x_hw') as HTMLInputElement).checked });
    const pro = o.codec.startsWith('prores'), k = o.size ? o.size / short : 1, ev = (v: number) => Math.round(v * k / 2) * 2, vids = flat(R).clips.some(isMedia);
    $('#x_hwl').hidden = pro || !soft; ($('#x_q') as HTMLSelectElement).disabled = o.codec === 'prores4444';
    $('#x_info').textContent = `${ev(R.W)}×${ev(R.H)}, ${o.fps || R.fps} frames/s, ${secs(total(R))}.` + (k > 1 ? ' Shapes and text are redrawn at this resolution and stay sharp.' + (vids ? ' Videos and images are scaled up.' : '') : '');
  };
  dialog('Export video', [body], [['Cancel', closeDlg], ['Export', async () => {
    upd(); localStorage.setItem('export2', JSON.stringify(o));
    const perRow = !!($('#xrows') as HTMLInputElement | null)?.checked, out = await api.chooseOut(CODECS[o.codec][1], perRow); if (!out) return;
    const rows = perRow ? D!.rows.map((_, i) => i) : undefined, J = runExport(o, out, rows); await J.end;
    if (J.state === 'failed') return showError(J.e, 'EXP-002'); if (J.state === 'canceled') return toast('Export canceled');
    dialog('Video ready', [`<p>${esc(rows && rows.length > 1 ? `${rows.length} videos in ${out}` : J.out)}</p><p>${J.info}</p>`], [['Show in Finder', () => { api.reveal(J.out); closeDlg() }], ['Close', closeDlg, true]]);
    for (const n of J.warn) showError('the image did not decode', 'EXP-010', n);
  }, true]]);
  for (const id of ['x_res', 'x_fps', 'x_codec', 'x_q', 'x_hw']) $('#' + id).onchange = upd; upd();
}
/** as últimas escolhas de exportação */
function expOpts(soft: boolean): ExpOpts {
  let o: ExpOpts = { size: 0, fps: 0, quality: 'alta', codec: 'h264', hw: true }; try { o = { ...o, ...JSON.parse(localStorage.getItem('export2') || '{}') } } catch (e) { note(e, 'APP-004') }
  if (!CODECS[o.codec]) o.codec = 'h264'; if (!QUAL[o.quality]) o.quality = 'alta'; if (!soft) o.hw = true; return o;
}

/* ---------- ligações gerais ---------- */
function renderAll() { crumbs(); renderTL(); renderInsp(); renderPool(); draw(); $('#pinfo').textContent = `${P.W}×${P.H} · ${P.fps} fps` }
const popfx = $('#popfx');
popfx.innerHTML = `<h4>Effect layer</h4><p class="hint">Changes everything on the tracks below it. Click to add on top, or drag onto the timeline.</p><div class="fxs">${Object.entries(LAYERS).map(([k, [n, , f]]) => `<button data-lay="${k}"><i style="filter:${f}"></i>${esc(n)}</button>`).join('')}</div>`;
$('#bfx').onclick = () => { popfx.hidden = !popfx.hidden; popfx.style.top = Math.min($('#bfx').getBoundingClientRect().top, innerHeight - popfx.offsetHeight - 12) + 'px' };
popfx.onclick = e => { const b = (e.target as HTMLElement).closest('[data-lay]') as HTMLElement | null; if (!b) return; popfx.hidden = true; addLayer(b.dataset.lay!) };
const addLayer = (k: string, to: At | null = null) => { const c = mk('fx', { name: LAYERS[k][0], dur: 4 }, P.W, P.H); setLayer(c, k); tab = 'fx'; addClip(c, to) };
popfx.onpointerdown = e => { const b = (e.target as HTMLElement).closest('[data-lay]') as HTMLElement | null; if (b) dragNew(e, b.textContent!, 4, to => addLayer(b.dataset.lay!, to)) };
addEventListener('pointerdown', e => { if (!popfx.hidden && !(e.target as HTMLElement).closest('#popfx,#bfx')) popfx.hidden = true }, true);

/* ---------- prévia em cima ou na lateral ---------- */
/** 'auto': vai para a lateral quando o projeto é vertical */
let lay = localStorage.getItem('layout') || 'auto', pvw = +(localStorage.getItem('layoutw') || 0);
function layout() {
  const side = lay === 'side' || (lay === 'auto' && P.H > P.W), B = document.body, b = $('#blay'); B.classList.toggle('side', side); b.setAttribute('aria-pressed', String(side));
  b.title = side ? 'Move the preview above the timeline' : 'Move the preview to the side, at full window height'; b.setAttribute('aria-label', b.title);
  if (side) { const h = innerHeight - $('#top').offsetHeight - 32, w = pvw || Math.round(h * P.W / P.H) + 32; B.style.setProperty('--pvw', clamp(w, 220, Math.max(240, innerWidth - (poolOn ? 800 : 560))) + 'px') }
}
$('#blay').onclick = () => { lay = document.body.classList.contains('side') ? 'top' : 'side'; localStorage.setItem('layout', lay); layout(); fit(); renderTL() };
$('#grip').onpointerdown = e => { e.preventDefault(); const mv = (ev: PointerEvent) => { pvw = Math.round(innerWidth - ev.clientX); layout() }, up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); localStorage.setItem('layoutw', String(pvw)) }; addEventListener('pointermove', mv); addEventListener('pointerup', up) };
$('#grip').ondblclick = () => { pvw = 0; localStorage.removeItem('layoutw'); layout() };
addEventListener('resize', () => { if (P) layout() });
const pop = $('#pop');
const BASIC: [string, string][] = [['rect', '<rect x="4" y="18" width="92" height="64" rx="12" fill="currentColor"/>'], ['ellipse', '<circle cx="50" cy="50" r="44" fill="currentColor"/>'], ['tri', '<path d="M50 8 96 88H4z" fill="currentColor"/>'], ['star', '<path d="m50 4 14 32 35 3-27 23 8 35-30-19-30 19 8-35L1 39l35-3z" fill="currentColor"/>'], ['line', '<rect x="2" y="44" width="96" height="12" rx="6" fill="currentColor"/>']];
pop.innerHTML = `<h4>Shapes</h4><p class="hint">Click to add, or drag onto the timeline or the preview.</p><div class="lib">${BASIC.map(([k, d]) => `<button data-add="${k}" title="${TYPES[k]}" aria-label="${TYPES[k]}"><svg viewBox="-4 -4 108 108">${d}</svg></button>`).join('')}${LIB.map(([n, d], i) => `<button data-lib="${i}" title="${esc(n)}" aria-label="${esc(n)}">${libIcon(d)}</button>`).join('')}</div><div class="acts"><button id="ppen">Draw (P)</button><button id="psvg">Import SVG…</button></div>`;
$('#bshapes').onclick = e => { e.stopPropagation(); pop.hidden = !pop.hidden; pop.style.top = Math.min($('#bshapes').getBoundingClientRect().top, innerHeight - pop.offsetHeight - 12) + 'px' };
/** clipe novo de um botão de forma, texto ou nulo */
const fresh_ = (b: HTMLElement) => b.dataset.lib ? shapes.libClip(+b.dataset.lib) : mk(b.dataset.add!, {}, P.W, P.H);
pop.onclick = e => { const b = (e.target as HTMLElement).closest('button'); if (!b) return; pop.hidden = true; if (b.id === 'ppen') shapes.startPen(); else if (b.id === 'psvg') importSVG(); else addClip(fresh_(b)) };
for (const b of $$('#tools [data-add]')) b.onclick = () => addClip(fresh_(b));
for (const box of [pop, $('#tools')]) box.addEventListener('pointerdown', e => {
  const b = (e.target as HTMLElement).closest('[data-add],[data-lib],#bmedia') as HTMLElement | null; if (!b) return;
  if (b.id === 'bmedia') return dragNew(e, 'Media', 3, async to => addMediaFiles(await api.importMedia(), to)); // solta no lugar e depois escolhe o arquivo
  dragNew(e, b.title && !b.querySelector('span') ? b.title : b.textContent!.trim(), 3, (to, at) => { const c = fresh_(b); if (at) { c.p.x = at[0]; c.p.y = at[1] } addClip(c, to) });
});
addEventListener('pointerdown', e => { if (!pop.hidden && !(e.target as HTMLElement).closest('#pop,#bshapes')) pop.hidden = true }, true);
$('#play').onclick = () => playing ? pause() : play();
$('#bstart').onclick = () => { if (playing) pause(); setTime(0); follow() };
$('#bprev').onclick = () => stepT(-fr()); $('#bnext').onclick = () => stepT(fr());
$('#bmb').onclick = () => { const L = mbSet(), on = !L.every(usesBlur); for (const c of L) c.p.mb = on; eng.build(P); commit(); renderInsp(); draw(); toast(`Motion blur ${on ? 'on' : 'off'}: ${picks().filter(mbAble).length ? L.length + (L.length > 1 ? ' clips' : ' clip') : 'whole project'}`) };
$('#bsplit').onclick = () => split(); $('#bdup').onclick = dup; $('#bnest').onclick = () => { nestSel() }; $('#bdel').onclick = () => del(false); $('#bripple').onclick = () => del(true);
$('#undo').onclick = undo; $('#redo').onclick = redo;
// projetos recentes
const rec = $('#recents'), brec = $('#brec'), showRec = (on: boolean) => { rec.hidden = !on; brec.setAttribute('aria-expanded', String(on)) };
const ago = (at: number) => { const d = new Date(at), n = new Date(), days = Math.round((new Date(n.toDateString()).getTime() - new Date(d.toDateString()).getTime()) / 864e5); return days < 1 ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : days < 2 ? 'Yesterday' : d.toLocaleDateString() };
brec.onclick = async () => {
  if (!rec.hidden) return showRec(false);
  const L = await api.recents();
  rec.innerHTML = '<h4>Recent projects</h4>' + (L.length ? L.map((r: any) => `<button role="menuitem" data-rec="${esc(r.path)}" class="${r.path === file ? 'on' : ''}${r.ok ? '' : ' gone'}"${r.path === file || !r.ok ? ' disabled' : ''} title="${esc(r.path)}"><b>${esc(r.name)}</b><i>${r.path === file ? 'Open now' : r.ok ? ago(r.at) : 'Not found'}</i><small><bdi>${esc(r.dir)}</bdi></small></button>`).join('') : '<p>Projects you open or save will show up here.</p>');
  const b = $('#bopen').getBoundingClientRect(); showRec(true); rec.style.top = b.bottom + 6 + 'px'; rec.style.left = Math.max(8, Math.min(b.left, innerWidth - rec.offsetWidth - 8)) + 'px'; rec.querySelector<HTMLElement>('button:not(:disabled)')?.focus();
};
rec.onclick = e => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-rec]'); if (b) { showRec(false); openPath(b.dataset.rec!) } };
rec.onkeydown = e => {
  e.stopPropagation(); const L = [...rec.querySelectorAll<HTMLElement>('button:not(:disabled)')], i = L.indexOf(document.activeElement as HTMLElement);
  if (e.key === 'Escape') { showRec(false); brec.focus() } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); L[(i + (e.key === 'ArrowDown' ? 1 : -1) + L.length) % L.length]?.focus() }
};
addEventListener('pointerdown', e => { if (!rec.hidden && !(e.target as HTMLElement).closest('#recents,#brec')) showRec(false) }, true);
$('#bopen').onclick = open; $('#bsave').onclick = () => save(); $('#bcap').onclick = exportCaptions; $('#bvid').onclick = exportVideo;
/** digitando num campo? Num slider, só as setas são dele */
const inField = (k = '') => { const a = document.activeElement as HTMLInputElement | null; return !!a?.closest?.('input,textarea,select') && (a.type !== 'range' || /^(Arrow|Home|End|Page)/.test(k)) };
const openPending = async () => { let r: any; try { r = await api.pending() } catch (e) { showError(e, 'PRJ-003'); return false } if (!r) return false; if (await canClose()) await openText(r.text, r.path); return true };
api.onOpenPending(openPending);
api.onPrepare((path: string, p: number) => { for (const [id, m] of Object.entries(P.media)) if (m.path === path && ready[id] && !ready[id].url) { const first = ready[id].pct === undefined; ready[id].pct = p; if (first) renderTL(); else for (const e of $$(`[data-pv="${id}"]`)) e.textContent = `preview ${p}%` } });
api.onMenu(async (cmd: string) => {
  if (cmd === 'undo') return inField() ? document.execCommand('undo') : undo();
  if (cmd === 'redo') return inField() ? document.execCommand('redo') : redo();
  if (cmd === 'new') { if (await canClose()) newProject(); return }
  if (cmd === 'open') return open();
  if (cmd === 'save') return save();
  if (cmd === 'saveAs') return save(true);
  if (cmd === 'import') return importPool(await api.importMedia());
  if (cmd === 'report') return reportBug();
  if (cmd === 'mcp') return mcp.manage().catch(e => showError(e, 'MCP-001'));
  if (cmd === 'svg') return importSVG();
  if (cmd === 'csv') return importCSV();
  if (cmd === 'font') return importFont();
  if (cmd === 'exportVideo') return exportVideo();
  if (cmd === 'exportCaptions') return exportCaptions();
  if (cmd === 'dup') return dup();
  if ((cmd === 'copyAttrs' || cmd === 'pasteAttrs') && !inField()) return cmd === 'copyAttrs' ? board.copyAttrs() : board.pasteAttrs();
  if ((cmd === 'nest' || cmd === 'unnest') && !inField()) return void (cmd === 'nest' ? nestSel() : unnestSel());
  if (cmd === 'selectAll') return inField() ? document.execCommand('selectAll') : selectMany(P.clips.filter(c => !locked(c)).map(c => c.id));
  if (cmd === 'demo') { if (await canClose()) { let s: string; try { s = await api.example('relogio-laptop-controle.json') } catch (e) { showError(e, 'PRJ-008'); return } await openText(s, null); toast('Example loaded') } }
});
/** seleciona o que começa na playhead ou depois dela; com `left`, o que termina antes */
function selectSide(left: boolean) {
  const E = .5 / P.fps, L = P.clips.filter(c => !locked(c) && (left ? c.start + c.dur <= t + E : c.start >= t - E)); selectMany(L.map(c => c.id));
  toast(L.length ? `${L.length} clip${L.length > 1 ? 's' : ''} selected` : `No clips ${left ? 'before' : 'after'} the playhead`);
}
/** clipes selecionados e destravados que estão na playhead */
const under = () => picks().filter(c => !locked(c) && t >= c.start - 1e-6 && t <= c.start + c.dur + 1e-6);
/** keyframe na playhead em tudo o que já tem animação; sem nenhuma, em posição, escala, rotação e opacidade (no som, volume) */
function keyHere() {
  const L = under().filter(c => c.type !== 'fx' || Object.keys(c.kf).length); if (!L.length) { toast('Select a clip and put the playhead inside it'); return }
  for (const c of L) {
    const lt = clamp(t - c.start, 0, c.dur), on = Object.keys(c.kf).filter(p => c.kf[p].length);
    for (const p of on.length ? on : isA(c) ? ['vol'] : ['x', 'y', 'scale', 'rot', 'op']) if (keyIdx(c, p, lt) < 0) { const v = kv(c, p, lt); (c.kf[p] = c.kf[p] || []).push({ t: lt, v, e: 'smooth' }); c.kf[p].sort((x, y) => x.t - y.t) }
    eng.touch(c);
  }
  commit(); renderTL(); renderInsp(); draw();
}
/** curva dos keyframes que estão na playhead */
function easeHere(k: string) {
  let n = 0; for (const c of under()) { const lt = t - c.start; for (const p in c.kf) { const i = keyIdx(c, p, lt); if (i >= 0) { c.kf[p][i].e = k; n++ } } eng.touch(c) }
  if (!n) { toast('Put the playhead on a keyframe of the selected clip'); return } commit(); renderTL(); renderInsp(); draw(); toast(`${EASES[k]} from this keyframe to the next one`);
}
function fullPreview() { (document.fullscreenElement ? document.exitFullscreen() : $('#wrap').requestFullscreen()).catch(e => note(e, 'APP-001')) }
const board = makeClipboard({
  P: () => P, t: () => t, picks, cur, locked, del: () => del(false), overlap, freeTrack, nTracks, lockedTrack: (i, au) => !!metas(au)[i]?.lock, open: () => nst.depth() ? nst.trail().map(c => c.nest!) : [], loadMedia, toast,
  done: ids => { eng.build(P); sel = ids[ids.length - 1] || null; multi = new Set(ids); commit(); renderAll() }, idle: () => !inField() && !errorOpen() && !$('#dlg').classList.contains('on') && !getSelection()?.toString(),
});
addEventListener('keydown', e => {
  if (errorOpen()) return;
  if ($('#dlg').classList.contains('on')) { if (e.key === 'Escape') closeDlg(); return }
  if (inField(e.key)) return;
  const m = e.metaKey || e.ctrlKey, K = e.key, k2 = K.toLowerCase();
  if (m) {
    if (e.altKey) return;
    if (K === '+' || K === '=' || K === '-' || K === '_') { e.preventDefault(); zoomTL(pps * (K === '-' || K === '_' ? 1 / 1.3 : 1.3)) }
    else if (e.shiftKey && k2 === 'f') { e.preventDefault(); fullPreview() }
    return;
  }
  if (shapes.key(K)) { e.preventDefault(); return }
  if (K === ' ') { e.preventDefault(); playing ? pause() : play() }
  else if (e.altKey && e.shiftKey && e.code === 'KeyK') { e.preventDefault(); keyHere() }
  else if (k2 === 's') split();
  else if (e.shiftKey && k2 === 'c') split(t, true);
  else if (k2 === 'a' && !e.altKey) selectSide(e.shiftKey);
  else if (e.shiftKey && k2 === 'z') fitTL();
  else if (k2 === 'z' && !e.altKey) { const c = cur(); if (c?.type !== 'video') toast('Select a video to detach its audio'); else if (!lockMsg(c)) { if (c.p.mute) toast('The sound of this video is already off'); else detachAudio(c) } }
  else if (K === 'F7' || K === 'F8' || K === 'F9') { e.preventDefault(); easeHere(K === 'F7' ? 'in' : K === 'F8' ? 'out' : 'smooth') }
  else if ((k2 === 'q' || k2 === 'w') && !e.repeat) trimTo(k2);
  else if (k2 === 'p') shapes.startPen();
  else if (K === 'Delete' || K === 'Backspace') { e.preventDefault(); del(e.shiftKey) }
  else if (K === 'ArrowLeft' || K === 'ArrowRight') { e.preventDefault(); stepT((K === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 1 : fr())) }
  else if (K === 'Home') setTime(0); else if (K === 'End') setTime(total(P));
  else if (k2 === 'k') pause(); else if (k2 === 'l') play(); else if (k2 === 'j') stepT(-1);
  else if (K === 'Escape') { if (maskEd) { maskEd = null; renderInsp(); updOverlay() } else if (sel) select(null); else closeNest() }
});
new ResizeObserver(() => { if (P) fit() }).observe($('#wrap'));
new ResizeObserver(() => { if (P) renderTL() }).observe($('#tl'));

const mcp = makeMcp({
  P: () => P, t: () => t, sel: () => picks().map(c => c.id), file: () => file, dirty: () => dirty, last: () => last, busy: () => $('#dlg').classList.contains('on'),
  flush: () => { if (playing) pause(); shapes.stop(); commit() },
  apply: ids => { eng.build(P); commit(); selectMany(ids.filter(id => byId(P, id))); renderAll() },
  restore: s => { if (snap() !== s) { const was = picks().map(c => c.id); nst.load(normProject(JSON.parse(s))); eng.build(P); selectMany(was.filter(id => byId(P, id))); renderAll() } },
  overlap, free: c => isA(c) ? freeTrack(c.start, c.dur, c.id, true) : c.type === 'video' && !P.vt[0]?.lock && !overlap(0, c.start, c.dur, c.id) ? 0 : topTrack(c),
  reparent, clipOf, split: (ids, at) => { selectMany(ids); split(at); return picks().map(c => c.id) }, del: (ids, ripple) => { selectMany(ids); del(ripple) }, undo, toast, dialog, closeDlg,
  whole: nst.whole, trail: () => nst.depth() ? nst.trail() : [], span: nst.length, shared: c => nst.count(c.nest!), nest: nst.nest, unnest: nst.unnest, detach: nst.detach, openNest, closeNest,
  speedOpts, measure, lut: async p => { cubes[p] = parseCube(await api.readLUT(p)) }, loadMedia, saveTo, captions,
  job: () => job, startExport: async (o, out) => { const { hw } = expOpts(await api.softEncode()); return runExport({ size: 0, fps: 0, quality: 'alta', codec: 'h264', ...o, hw }, out) },
});
showPool(poolOn);
// início: último projeto aberto (autosave) ou o exemplo
(async () => {
  let s: any = null; try { s = JSON.parse(localStorage.getItem(KEY) || 'null') } catch (e) { note(e, 'PRJ-007') } const down = await api.crashed();
  // numa queda, a sessão guardada pode estar atrasada: se o arquivo salvo é mais novo, vale o arquivo
  const disk = down && (s?.file || down.file) ? await api.readProject(down.file || s.file).catch((e: unknown) => { showError(e, 'PRJ-003'); return null }) : null;
  if (disk && (!s?.proj || s.file !== disk.path || disk.at >= (s.at || 0))) await openText(disk.text, disk.path, true);
  else if (s?.proj) { file = s.file ? await api.findProject(s.file) : null; await relink(s.proj, file); nst.load(normProject(s.proj)); fresh(); if (s.dirty) { dirty = true; autosave(); updBtns() } for (const id of Object.keys(P.media)) loadMedia(id); if (down || !s.dirty) await offerRecovery(!!down, down && s.dirty ? { text: last, at: s.at || 0 } : null); }
  else await openText(await api.example('relogio-laptop-controle.json'), null).catch(e => { showError(e, 'PRJ-008'); if (!P) newProject() });
  await openPending();
  $('#play').innerHTML = ICON.play;
  document.fonts.ready.then(() => draw());
})().catch(e => { showError(e); if (!P) newProject() }); // sem projeto aberto a janela ficaria morta
(window as any).__player = vhost; (window as any).__autosave = autosaveDisk; // para os testes automáticos
