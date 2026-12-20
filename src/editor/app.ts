// Interface do editor: palco, timeline, inspetor, arquivos e exportação.
import { Engine } from '../engine/engine';
import {
  Clip, Project, Key, ANIM, BASE, FX_DEF, GRADE_DEF, WHEELS_DEF, WHEEL_KEYS, PIN_DEF, PIN_KEYS, TM_MODES, TPATH_MODES, TPATH_DEF, REP_DEF, CHROMA_DEF, LAYER_DEF, TEXT_ANIM_DEF, TYPES, PRESETS, EASES, SHAPES,
  isA, trackMeta, TrackMeta, mk, normProject, kv, raw, total, byId, isDesc, isMedia, isVisual, topOf, flat, span, NEST_MAX, homAp, homInv, homMul, compose, inv, clamp, f3, r2, uid, parseCSV, align, onFrame, rate, SPEED, srcAt, srcSpan, hasRamp, rampIntegral, rampRange, sliceRamp, TRANS,
  COLOR, setEase, cleanName, CutQ, capsUp, transHold,
} from '../engine/model';
import { pinCorners } from '../engine/pin';
import { checkExpr, EXPR_PROPS, PROC_KINDS, type ProcAxis, type ProcItem, type ProcKind } from '../engine/proc';
import { Rig, FX_PRESETS, COMP_PRESETS, NORM_PRESETS, CH_MODES, normalizeGain, applyNormalize, type Loudness } from '../engine/audio';
import { makeSound, eqHTML, compHTML } from './sound';
import { openSettings, applySize, uiLang } from './settings';
import { setLanguage, tr } from './i18n';
import { PT } from '../i18n/pt';
import { makeCaptions } from './captions';
import { makeSfxPanel } from './sfx';
import { parseCube, Cube } from '../engine/grade';
import { VideoHost, Vid, config } from './player';
import { Reel } from './reel';
import * as fonts from './fonts';
import { maskBox, usesBlur } from '../engine/motion';
import { Box, follow as followFace, keysFor, maskBoxIn, Plan, Seen, shared, startAt, steady, tilted, TRACKED, under as videoUnder } from '../engine/track';
import { aimCounter, canShake, countText, shakeOffset } from '../engine/count';
import { captionClipName, groupCaptionWords, mapClipWords, TEXT_COMBOS, TEXT_LOOPS, TEXT_ONLY_PRESETS, WORD_ANIMS, type TimedWord } from '../engine/textanim';
import { normPath, parsePath, mapPath, Sub } from '../engine/path';
import { makeShapes, libIcon, LIB } from './shapes';
import { api, showError, tellError, reportBug, errorOpen, watch } from './faults';
import { AvantikError, note } from '../errors';
import { makeMcp } from './mcp';
import { bare, makeNests } from './nest';
import { isCover } from './cut';
import { applyV1Moves, followersIn, followersOf, isV1, packedTargets, relieve, rippleTargets, v1HasMedia, type Place } from './link';
import { canSpeed, setRamp, setSpeed } from './speed';
import { makeRamp, rampHTML } from './ramp';
import { makeClipboard } from './clipboard';
import { makeGraph } from './graph';
import { makeAssets } from './assets';
import { resolveLayout, toggleLayout, matchAspect, type LayoutPref } from './layout';
import { makeWheels, wheelsHTML } from './wheels';
import { makeScopes, type ScopePref } from './scopes';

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
let sel: string | null = null, t = 0, playing = false, playRate = 1, pps = 90, hist: string[] = [], fut: string[] = [], last = '', ks = 1;
let file: string | null = null, dirty = false, projName = 'Untitled';
/** invalida trabalhos assíncronos quando outro projeto toma o lugar do atual */
let projectEpoch = 0;
/** vários clipes selecionados. `sel` é o principal (o do painel); o conjunto só vale enquanto o contém */
let multi = new Set<string>();
/** aninhados: P é sempre a timeline aberta, que pode ser a de dentro de um deles. O projeto inteiro é nst.whole() */
const nst = makeNests({ P: () => P, set: p => { P = p }, insertTrack, cutTrack, overlap, freeTrack, topTrack, locked: c => locked(c) });
const isSel = (id: string) => id === sel || (!!sel && multi.has(sel) && multi.has(id));
const picks = () => P.clips.filter(c => isSel(c.id));
const peaks: Record<string, number[]> = {};
const films: Record<string, { im: HTMLImageElement; n: number; step: number }> = {};
const LAB = 136; // largura do cabeçalho das pistas (igual ao --lab do CSS)
/** altura das pistas: vazio é o automático (compacta quando há muitas). Não entra no projeto nem no desfazer. */
let trackH = localStorage.getItem('trackH') || '';
if (trackH !== 'compact' && trackH !== 'normal' && trackH !== 'expanded') trackH = '';
{ const n = +(localStorage.getItem('pps') || ''); if (n >= 2 && n <= 400) pps = n }
/** preferências da janela. Não entram no projeto, no desfazer nem na sessão. */
let prefsOn = false, wantGraph: boolean | null = null, wantTab = '', wantScopes: Partial<ScopePref> | null = null, prefT: any;
/** modos de edição. Desligados, o projeto e a conexão com o Claude ficam como estavam. */
let linkOn = localStorage.getItem('link') === '1', packOn = localStorage.getItem('pack') === '1';
const POOL_SORTS = ['added', 'newest', 'name', 'namez', 'type', 'dur'] as const;
type PoolSort = (typeof POOL_SORTS)[number];
const poolSortOf = (v: string | null): PoolSort => (POOL_SORTS as readonly string[]).includes(v || '') ? v as PoolSort : 'added';
let poolSort = poolSortOf(localStorage.getItem('poolSort'));
let poolList = localStorage.getItem('poolList') === '1';
let poolFolder: string | null = null, poolSel: string | null = null;
function savePrefs() {
  localStorage.setItem('pool', poolOn ? '1' : '0');
  localStorage.setItem('link', linkOn ? '1' : '0');
  localStorage.setItem('pack', packOn ? '1' : '0');
  localStorage.setItem('poolSort', poolSort);
  localStorage.setItem('poolList', poolList ? '1' : '0');
  localStorage.setItem('panels', JSON.stringify(panels));
  if (trackH) localStorage.setItem('trackH', trackH); else localStorage.removeItem('trackH');
  localStorage.setItem('layout', lay);
  if (pvw) localStorage.setItem('layoutw', String(Math.round(pvw))); else localStorage.removeItem('layoutw');
  localStorage.setItem('pps', String(Math.round(pps)));
  if (!prefsOn) return;
  const w = { trackH, pps: Math.round(pps), poolOn, graphOn: graph.isOpen(), libTab: lib.tab(), openSecs: [...openSecs], tab, lay, pvw: pvw || 0, linkOn, packOn, poolSort, poolList, panels, scopes: scopes.state() };
  clearTimeout(prefT); prefT = setTimeout(() => { api.workspaceSet(w).catch((e: unknown) => note(e, 'APP-004')) }, 450);
}
/** ferramenta da timeline. A continua sendo a ação de selecionar para a frente, não uma ferramenta. */
let tool: 'select' | 'blade' = 'select';
function setTool(next: 'select' | 'blade') {
  tool = next; document.body.classList.toggle('tool-blade', next === 'blade');
  $('#bselect')?.setAttribute('aria-pressed', String(next === 'select'));
  $('#bblade')?.setAttribute('aria-pressed', String(next === 'blade'));
}
function applyTrackH() {
  const mode = trackH || (P.tracks + P.atracks > 14 ? 'compact' : 'normal');
  $('#rows').classList.toggle('compact', mode === 'compact');
  $('#rows').classList.toggle('expanded', mode === 'expanded');
  const s = $('#trackh') as HTMLSelectElement | null; if (s && s.value !== (trackH || 'auto')) s.value = trackH || 'auto';
}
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
/** geração das cópias de prévia. Um Clear Cache no meio do caminho não pode marcar a mídia nova como erro */
let mediaEpoch = 0, clearing = false;
const vidFail = (id: string, e: unknown) => { if (clearing) return; note(e, 'MED-006'); const R = ready[id]; if (!R?.vid) return; const epoch = mediaEpoch, was = R.real; R.vid = undefined; R.url = undefined; if (was) proxy(id, true, epoch); else { badMedia(id, e, 'MED-005', epoch); renderTL() } };
const vhost = new VideoHost({ vid: id => ready[id]?.vid || null, lut: lutOf, hdrLut: hdrOf, read: api.readAt, fail: vidFail, flow: c => flowOf(c), matte: (c, srcT, playing) => wantMatte(c, srcT, playing) });
/** 'auto': toca o original; 'leve': usa cópias menores, para Macs mais antigos */
let lite = localStorage.getItem('previa') === 'leve';
const rig = new Rig();
/** barra da mix da prévia. A escala vai de −48 a +6 dB; 0 dB fica na marca. */
function paintVu() {
  const el = $('#vu'); if (!el) return;
  const L = rig.mix(), db = L.peak > 0 ? 20 * Math.log10(L.peak) : -Infinity;
  const pos = (v: number) => !(v > 0) ? 0 : Math.max(0, Math.min(1, (20 * Math.log10(v) + 48) / 54));
  const fill = el.querySelector('.fill') as HTMLElement, tick = el.querySelector('.hold') as HTMLElement, out = el.querySelector('output') as HTMLOutputElement;
  fill.style.width = (pos(L.peak) * 100).toFixed(2) + '%';
  fill.style.background = db >= 0 ? 'var(--bad)' : db >= -9 ? '#e6b325' : 'var(--ok)';
  tick.style.left = (pos(L.hold) * 100).toFixed(2) + '%'; tick.style.opacity = L.hold > 0.00002 ? '1' : '0';
  const text = !(db > -60) ? '−∞' : (db > 0 ? '+' : '') + db.toFixed(1).replace('-', '−');
  out.textContent = text; out.style.color = db >= 0 ? 'var(--bad)' : db >= -9 ? '#e6b325' : 'var(--mut)';
  el.classList.toggle('hot', L.clip);
  el.setAttribute('aria-valuenow', db > -60 && isFinite(db) ? db.toFixed(1) : '-48');
  el.setAttribute('aria-valuetext', text);
}
setInterval(paintVu, 50);
const eng = new Engine(root, { editor: true, rig, video: vhost, voiceUrl, poster: id => ready[id]?.poster || null, mediaUrl: id => P.media[id]?.path ? ready[id]?.url || null : P.media[id]?.url || null });

/** máscaras de pessoa já pedidas. A chave é o arquivo e a qualidade; o quadro vem pelo tempo da mídia */
type MaskPx = { w: number; h: number; px: Uint8Array; i: number };
type MaskInfo = { fps: number; segs: { t0: number; n: number }[] };
const matteInfoCache = new Map<string, MaskInfo | null>(), matteFrames = new Map<string, MaskPx>(), matteFlying = new Set<string>();
const mattePair = (file: string, q: string) => file + '\0' + q;
function dropMatte(file?: string) {
  for (const k of [...matteInfoCache.keys()]) if (!file || k.startsWith(file + '\0')) matteInfoCache.delete(k);
  for (const k of [...matteFrames.keys()]) if (!file || k.startsWith(file + '\0')) matteFrames.delete(k);
}
function takeMatte(hk: string, i: number) { const k = hk + '\0' + i, hit = matteFrames.get(k); if (!hit) return; matteFrames.delete(k); matteFrames.set(k, hit); return hit }
/** índice do quadro dentro de algum trecho já gerado, ou -1 se esse instante ainda não tem máscara */
function matteAt(info: MaskInfo, srcT: number) {
  for (const s of info.segs) { const i = Math.floor((srcT - s.t0) * info.fps + 1e-4); if (i >= 0 && i < s.n) return Math.floor(s.t0 * info.fps + 1e-4) + i }
  return -1;
}
function fetchMatte(file: string, q: string, i: number) {
  const hk = mattePair(file, q), k = hk + '\0' + i; if (matteFrames.has(k) || matteFlying.has(k)) return;
  const info = matteInfoCache.get(hk); if (!info || matteAt(info, i / info.fps) < 0) return; matteFlying.add(k);
  const epoch = projectEpoch;
  api.matteFrame(file, q, i / info.fps).then((r: { w: number; h: number; data: Uint8Array } | null) => {
    if (epoch !== projectEpoch) return; matteFlying.delete(k);
    matteFrames.set(k, r?.data ? { w: r.w, h: r.h, px: r.data, i } : { w: 0, h: 0, px: new Uint8Array(), i });
    while (matteFrames.size > 32) matteFrames.delete(matteFrames.keys().next().value!);
    vhost.repaint(); // um quadro vazio também: a prévia estava esperando e tem de mostrar o quadro inteiro
  }).catch(() => { if (epoch !== projectEpoch) return; matteFlying.delete(k); matteFrames.set(k, { w: 0, h: 0, px: new Uint8Array(), i }); vhost.repaint() });
}
function wantMatte(c: Clip, srcT: number, playing: boolean): MaskPx | null | undefined {
  if ((c.type !== 'video' && c.type !== 'image') || !c.p.cut) return null;
  const q = c.p.cutQ; if (q !== 'fast' && q !== 'balanced' && q !== 'accurate') return null;
  const file = c.media ? P.media[c.media]?.path : ''; if (!file) return null;
  const at = c.type === 'image' ? 0 : srcT; // a foto tem um quadro só, guardado em t=0
  const hk = mattePair(file, q);
  if (!matteInfoCache.has(hk)) {
    if (!matteFlying.has(hk)) {
      matteFlying.add(hk); const epoch = projectEpoch;
      api.matteInfo(file, q).then((info: MaskInfo | null) => { if (epoch !== projectEpoch) return; matteFlying.delete(hk); const ok = info?.segs?.length ? info : null; matteInfoCache.set(hk, ok); vhost.repaint(); if (ok) fillMattes() }).catch(() => { if (epoch !== projectEpoch) return; matteFlying.delete(hk); matteInfoCache.set(hk, null); vhost.repaint() });
    }
    return undefined;
  }
  const info = matteInfoCache.get(hk); if (!info) return null;
  const i = matteAt(info, at); if (i < 0) return null;
  const hit = takeMatte(hk, i); if (hit) return hit.w ? hit : null;
  if (playing && c.type === 'video') { fetchMatte(file, q, i + 1); fetchMatte(file, q, i + 2) }
  fetchMatte(file, q, i); return undefined;
}
/** vídeos em 2× fps gerados pelo fluxo óptico (Apple Vision), indexados por arquivo + trecho */
const flowCache = new Map<string, { vid: Vid; t0: number; path: string }>(), flowAsked = new Set<string>();
let flowRun: { id: string; file: string; pct: number } | null = null;
function flowKey(c: Clip): string | null {
  const file = c.media ? P.media[c.media]?.path : ''; if (!file) return null;
  const s = Math.max(0, Math.floor(Math.max(0, c.srcIn || 0) * 2) / 2);
  const dur = P.media[c.media!]?.dur || 0, end = srcAt(c, c.dur);
  const e = Math.min(Math.max(s + .25, dur || end + .25), Math.ceil((Math.max(s + .25, end) + .25) * 2) / 2);
  return `${file}|${s.toFixed(2)}|${e.toFixed(2)}`;
}
function flowOf(c: Clip): { vid: Vid; t0: number } | null {
  if (c.type !== 'video' || !c.p.optFlow || !api.hasLocalAi()) return null;
  const k = flowKey(c); if (!k) return null;
  const hit = flowCache.get(k); if (hit) return { vid: hit.vid, t0: hit.t0 };
  if (!flowAsked.has(k)) {
    flowAsked.add(k);
    const file = P.media[c.media!]!.path!, epoch = projectEpoch;
    api.flowReady(file, c.srcIn || 0, srcAt(c, c.dur)).then(async (res: { path: string; t0: number } | null) => {
      if (!res || epoch !== projectEpoch) return;
      const vid = await api.track(res.path) as Vid | null;
      if (!vid || epoch !== projectEpoch) return;
      flowCache.set(k, { vid, t0: res.t0, path: res.path });
      vhost.repaint(); if (cur()?.id === c.id) renderInsp();
    }).catch(() => { /* fluxo ainda não gerado */ });
  }
  return null;
}
async function startFlow(c: Clip) {
  if (lockMsg(c) || c.type !== 'video' || !c.media) return;
  const m = P.media[c.media]; if (!m?.path) { toast('This clip has no video file'); return }
  const id = c.id, file = m.path, epoch = projectEpoch;
  if (flowRun) { api.flowCancel(); flowRun = null }
  flowRun = { id, file, pct: 0 }; renderInsp();
  try {
    const res: { path: string; t0: number; t1: number; fps: number } | null = await api.flowBuild(file, c.srcIn || 0, srcAt(c, c.dur));
    if (epoch !== projectEpoch) return;
    if (!res) { const live = byId(P, id); if (live) { live.p.optFlow = false; commit() } return }
    const vid = await api.track(res.path) as Vid | null;
    if (epoch !== projectEpoch) return;
    const live = byId(P, id), k = live ? flowKey(live) : null;
    if (vid && k) flowCache.set(k, { vid, t0: res.t0, path: res.path });
    vhost.repaint(); draw(); toast('Optical flow ready');
  } catch (e) {
    if (epoch === projectEpoch) {
      const live = byId(P, id); if (live) { live.p.optFlow = false; commit() }
      showError(e, 'MED-012', m.name);
    }
  } finally {
    if (flowRun?.id === id) flowRun = null;
    if (epoch === projectEpoch && cur()?.id === id) renderInsp();
  }
}

let revBusy: string | null = null, upBusy: string | null = null;
/** insere um quadro congelado de 2 s na agulha (ou estende o último quadro do clipe) sem perder qualidade */
function freezeClip(c: Clip, extend: boolean) {
  if (lockMsg(c) || c.type !== 'video') return;
  if (playing) pause();
  const dur = 2, F = fr();
  const shiftAfter = (track: number, from: number, delta: number, skipId?: string) => {
    for (const o of P.clips) if (!isA(o) && o.track === track && o.id !== skipId && o.start >= from - 1e-5) o.start = ft(o.start + delta);
  };
  if (extend && c.p.freeze) {
    const end0 = c.start + c.dur;
    c.dur = +(c.dur + dur).toFixed(6);
    shiftAfter(c.track, end0, dur, c.id);
    eng.build(P); commit(); renderAll(); toast('Extended frozen frame by 2s'); return;
  }
  const inside = !extend && t > c.start + F && t < c.start + c.dur - F;
  const lt = inside ? t - c.start : Math.max(0, c.dur - 0.5 * F);
  const atT = srcAt(c, lt);
  let insertAt = c.start + c.dur;
  if (inside) {
    const cutAt = ft(t), d1 = +(cutAt - c.start).toFixed(6), d2 = +(c.start + c.dur - cutAt).toFixed(6);
    const right: Clip = clone(c); right.id = uid(); right.start = ft(cutAt + dur); right.dur = d2;
    if (hasRamp(c)) {
      right.srcIn = +(srcAt(c, d1)).toFixed(6);
      right.ramp = sliceRamp(c.ramp!, d1, c.dur);
      c.ramp = sliceRamp(c.ramp!, 0, d1);
    } else right.srcIn = +((c.srcIn || 0) + d1 * rate(c)).toFixed(6);
    c.dur = d1;
    shiftAfter(c.track, cutAt + d2 - 1e-5, dur, c.id);
    P.clips.push(right);
    insertAt = cutAt;
  } else {
    shiftAfter(c.track, insertAt, dur, c.id);
  }
  const frz: Clip = clone(c);
  frz.id = uid(); frz.name = c.name.replace(/ \(freeze\)$/, '') + ' (freeze)';
  frz.start = ft(insertAt); frz.dur = dur; delete frz.ramp; delete frz.speed; delete frz.trans; frz.kf = {};
  frz.p.freeze = true; frz.p.freezeT = +atT.toFixed(6); frz.p.mute = true; frz.p.optFlow = false;
  P.clips.push(frz); sel = frz.id; multi = new Set([frz.id]);
  eng.build(P); commit(); renderAll(); setTime(frz.start);
  toast(extend ? 'Extended last frame by 2s (drag edge to adjust)' : 'Inserted 2s freeze frame (drag edge to adjust)');
}

/** gera uma cópia invertida (vídeo + áudio ou só áudio) em cache e aplica ao clipe preservando ajustes e keyframes */
async function reverseClip(c: Clip) {
  if (lockMsg(c) || !c.media || !P.media[c.media]?.path) return;
  if (revBusy) return;
  if (playing) pause();
  const id = c.id, m = P.media[c.media], epoch = projectEpoch;
  const s0 = c.srcIn || 0, spanDur = Math.max(0.05, srcSpan(c));
  revBusy = id; renderInsp(); toast('Reversing clip…');
  try {
    const r: { path: string; name: string; kind: 'video' | 'audio'; w?: number; h?: number; dur?: number } = await api.reverseMedia(m.path!, s0, spanDur, c.type === 'audio');
    if (epoch !== projectEpoch) return;
    const live = byId(P, id); if (!live) return;
    const mid = uid();
    P.media[mid] = { kind: r.kind, name: r.name, path: r.path, w: r.w, h: r.h, dur: r.dur, added: Date.now() };
    loadMedia(mid);
    live.media = mid; live.srcIn = 0; live.p.freeze = false; live.p.optFlow = false;
    if (!live.name.endsWith(' (rev)')) live.name += ' (rev)';
    eng.build(P); commit(); renderAll(); toast('Clip reversed');
  } catch (e) { if (epoch === projectEpoch) showError(e, 'MED-003', m.name) }
  finally { if (revBusy === id) revBusy = null; if (epoch === projectEpoch && cur()?.id === id) renderInsp() }
}

/** amplia imagem ou vídeo (2× ou 4×) localmente com Lanczos + nitidez adaptativa e atualiza o clipe */
async function upscaleClip(c: Clip, factor: 2 | 4) {
  if (lockMsg(c) || !c.media || !P.media[c.media]?.path || !isMedia(c)) return;
  if (upBusy) return;
  if (playing) pause();
  const id = c.id, m = P.media[c.media], epoch = projectEpoch;
  upBusy = id; renderInsp(); toast(`Upscaling ${factor}×…`);
  try {
    const r: { path: string; name: string; kind: 'image' | 'video'; w?: number; h?: number; dur?: number } = await api.upscaleMedia(m.path!, c.type === 'image' ? 'image' : 'video', factor);
    if (epoch !== projectEpoch) return;
    const live = byId(P, id); if (!live) return;
    const mid = uid();
    P.media[mid] = { kind: r.kind, name: r.name, path: r.path, w: r.w, h: r.h, dur: r.dur, added: Date.now() };
    loadMedia(mid);
    live.media = mid;
    eng.build(P); commit(); renderAll(); toast(`Upscaled ${factor}× (${r.w}×${r.h})`);
  } catch (e) { if (epoch === projectEpoch) showError(e, 'MED-003', m.name) }
  finally { if (upBusy === id) upBusy = null; if (epoch === projectEpoch && cur()?.id === id) renderInsp() }
}

const cur = () => byId(P, sel) || null;
const fr = () => 1 / P.fps;
const locked = (c: Clip) => !!trackMeta(P, c).lock;
const lockMsg = (c: Clip) => { if (locked(c)) { toast('That track is locked'); return true } return false };
const vis = (T: number) => P.clips.filter(c => T >= c.start && T < c.start + c.dur && isVisual(c) || (c.type === 'null' && T >= c.start && T < c.start + c.dur)).sort((a, b) => a.track - b.track);

/* ---------- histórico ---------- */
const snap = () => nst.snap();
/** tempo no quadro, sem o arredondamento de f3: ele abriria um quadro preto entre dois clipes */
const ft = (v: number) => onFrame(v, P.fps);
function commit() { nst.prune(); if ([...nst.seqs().map(q => align(q.clips, P.fps)), ...nst.seqs().map(q => capsUp(q as any))].includes(true)) eng.build(P); const s = snap(); if (s === last) return; hist.push(last); trimHist(); fut = []; last = s; dirty = true; autosave(); updBtns(); updMB(); if (poolOn) renderPool(); fillMattes() }
function restore(s: string) { nst.load(normProject(JSON.parse(s))); if (sel && !cur()) sel = null; t = Math.min(t, total(P)); eng.build(P); fit(); renderAll(); autosave(); updBtns() }
/** o desfazer guarda o projeto inteiro a cada passo: até 200 passos, e menos quando o projeto é grande, sem passar de HIST_CHARS letras (sempre os 20 últimos) */
const HIST_CHARS = 48e6;
function trimHist() { let n = 0; for (const h of hist) n += h.length; while (hist.length > 20 && (hist.length > 200 || n > HIST_CHARS)) n -= hist.shift()!.length }
function undo() { if (!hist.length) return; fut.push(last); last = hist.pop()!; restore(last) }
function redo() { if (!fut.length) return; hist.push(last); trimHist(); last = fut.pop()!; restore(last) }
/** nome do arquivo, sem a pasta e sem .json/.avntk */
function stemOf(p: string) { return (p.split(/[\\/]/).pop() || '').replace(/((\.anim)?\.json|\.avntk)$/i, '') || 'Untitled' }
function updBtns() {
  ($('#undo') as HTMLButtonElement).disabled = !hist.length; ($('#redo') as HTMLButtonElement).disabled = !fut.length;
  document.title = projName + (dirty ? ' •' : '') + ' — Avantik';
  const b = $('#bname'); if (b) b.textContent = projName;
}
/** o campo Name do projeto, se estiver na tela e ninguém estiver digitando nele */
function restoreName() {
  updBtns(); const el = document.getElementById('pname') as HTMLInputElement | null; if (!el || document.activeElement === el) return;
  const show = projName === 'Untitled' ? '' : projName; if (el.value !== show) el.value = show;
}
/** botão de motion blur: age na seleção ou, sem seleção, em tudo o que aparece na tela */
const mbAble = (c: Clip) => isVisual(c) && c.type !== 'fx', mbSet = () => { const S = picks().filter(mbAble); return S.length ? S : (nst.seqs().flatMap(q => q.clips)).filter(mbAble) };
function updMB() { const b = $('#bmb'), L = mbSet(), S = picks().filter(mbAble).length, on = !!L.length && L.every(usesBlur); b.setAttribute('aria-pressed', String(on)); (b as HTMLButtonElement).disabled = !L.length; b.title = `Motion blur ${on ? 'on' : 'off'} for ${S ? (S > 1 ? `the ${S} selected clips` : 'the selected clip') : 'the whole project'}: click to turn it ${on ? 'off' : 'on'}` }
/** a sessão (para voltar depois de uma queda) é gravada no máximo a cada 0,8 s, e na hora ao fechar a janela.
 *  O projeto entra como o texto que o histórico já tem, sem ler e escrever de novo */
let sessT = 0, sessWarn = false; // um aviso basta: isto roda a cada mudança
function autosave() { if (!sessT) sessT = window.setTimeout(saveSession, 800) }
function saveSession() {
  if (sessT) { clearTimeout(sessT); sessT = 0 } if (!last) return;
  try { localStorage.setItem(KEY, `{"file":${JSON.stringify(file)},"name":${JSON.stringify(projName)},"dirty":${dirty},"at":${Date.now()},"proj":${last}}`) } catch (e) { if (!sessWarn) { sessWarn = true; tellError(e, 'PRJ-007') } }
}
addEventListener('pagehide', saveSession); addEventListener('beforeunload', saveSession);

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
function draw() { eng.render(t); updOverlay(); scopes?.bump() }
let rq = 0, rqInsp = false;
const reqDraw = (withInsp = false) => {
  if (withInsp) rqInsp = true;
  if (!rq) rq = requestAnimationFrame(() => { rq = 0; const wi = rqInsp; rqInsp = false; draw(); if (wi) { syncInsp(); graph.sync(); ramp.draw() } });
};
function world(c: Clip) { return eng.world(c) }
function toLocal(o: any, px: number, py: number) { if (o.H) return homInv(o.H, px, py) || [1e9, 1e9]; const a = -o.rot * Math.PI / 180, s = o.scale || 1e-3, dx = px - o.x, dy = py - o.y; return [(dx * Math.cos(a) - dy * Math.sin(a)) / s, (dx * Math.sin(a) + dy * Math.cos(a)) / s] }
function toWorld(o: any, lx: number, ly: number) { if (o.H) return homAp(o.H, lx, ly); const a = o.rot * Math.PI / 180; lx *= o.scale; ly *= o.scale; return [o.x + lx * Math.cos(a) - ly * Math.sin(a), o.y + lx * Math.sin(a) + ly * Math.cos(a)] }
/** clipes sob o ponto, da frente para trás. A camada de efeitos de tela cheia não entra */
function hitsAt(px: number, py: number) {
  const L: Clip[] = [];
  for (const c of vis(t).reverse()) {
    const m = trackMeta(P, c); if (m.off || m.lock || (c.type === 'fx' && c.id !== sel && c.p.w >= P.W && c.p.h >= P.H)) continue;
    const o = world(c); if (!o || (o.op <= .01 && c.type !== 'null')) continue;
    const l = toLocal(o, px, py);
    if (Math.abs(l[0]) <= Math.abs(o.w) / 2 + 4 && Math.abs(l[1]) <= Math.abs(o.h) / 2 + 4) L.push(c);
  }
  return L;
}
const hit = (px: number, py: number) => hitsAt(px, py)[0] || null;
/** máscara sendo ajustada no palco (id do clipe) */
let maskEd: string | null = null;
/** recorte sendo ajustado no palco (id do clipe de mídia) */
let cropEd: string | null = null;
/** corner pin sendo ajustado no palco (id do clipe visual) */
let pinEd: string | null = null;
const inMask = (c: Clip | null) => !!c && maskEd === c.id && !!c.p.mask;
const inCrop = (c: Clip | null) => !!c && cropEd === c.id && isMedia(c);
const inPin = (c: Clip | null) => !!c && pinEd === c.id && c.type !== 'audio' && c.type !== 'null' && c.type !== 'fx';
const PIN_TAGS = ['TL', 'TR', 'BR', 'BL'] as const;
/** retorna os 4 cantos do corner pin de c em coordenadas do mundo [TL, TR, BR, BL] */
function pinWorldPts(c: Clip): [number, number][] | null {
  const o: any = world(c); if (!o) return null;
  const r = raw(c, clamp(t - c.start, 0, c.dur));
  return pinCorners(o.w, o.h, r).map(([lx, ly]) => toWorld(o, lx - o.w / 2, ly - o.h / 2) as [number, number]);
}
function startPin(e: PointerEvent, c: Clip, idx: number, P0: number[]) {
  e.preventDefault(); if (playing) pause();
  const o: any = world(c); if (!o) return;
  const tag = PIN_TAGS[idx], kx = 'cp' + tag + 'x', ky = 'cp' + tag + 'y';
  const r0 = raw(c, clamp(t - c.start, 0, c.dur)), x0 = +r0[kx] || 0, y0 = +r0[ky] || 0;
  const a0 = toLocal(o, P0[0], P0[1]); let moved = false;
  const mv = (ev: PointerEvent) => {
    const q = pt(ev); if (!moved && Math.hypot(q[0] - P0[0], q[1] - P0[1]) * ks < 2) return; moved = true;
    const a = toLocal(o, q[0], q[1]);
    setProp(c, kx, Math.round(clamp(x0 + (a[0] - a0[0]) / Math.max(1, o.w) * 100, -200, 200) * 10) / 10);
    setProp(c, ky, Math.round(clamp(y0 + (a[1] - a0[1]) / Math.max(1, o.h) * 100, -200, 200) * 10) / 10);
    eng.touch(c); updOverlay(); syncInsp();
  };
  const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); if (moved) { commit(); renderTL() } };
  addEventListener('pointermove', mv); addEventListener('pointerup', up);
}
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
/** arrasta as bordas do recorte. A caixa do clipe não muda: o que muda é a fração cortada de cada lado */
function startCrop(e: PointerEvent, c: Clip, mode: string, P0: number[]) {
  e.preventDefault(); if (playing) pause(); const o: any = world(c); if (!o) return;
  const L0 = +c.p.crL || 0, T0 = +c.p.crT || 0, R0 = +c.p.crR || 0, B0 = +c.p.crB || 0, cw = Math.max(.05, 1 - L0 - R0), ch = Math.max(.05, 1 - T0 - B0); let moved = false;
  const mv = (ev: PointerEvent) => {
    const q = pt(ev); if (!moved && Math.hypot(q[0] - P0[0], q[1] - P0[1]) * ks < 2) return; moved = true;
    const a0 = toLocal(o, P0[0], P0[1]), a = toLocal(o, q[0], q[1]), f = (a[0] - a0[0]) / (Math.abs(o.w) || 1), g = (a[1] - a0[1]) / (Math.abs(o.h) || 1);
    let L = L0, T = T0, R = R0, B = B0;
    if (mode === 'e') R = r2(1 - clamp((1 - R0) + f * cw, L0 + .05, 1));
    else if (mode === 'w') L = r2(clamp(L0 + f * cw, 0, 1 - R0 - .05));
    else if (mode === 'n') T = r2(clamp(T0 + g * ch, 0, 1 - B0 - .05));
    else if (mode === 's') B = r2(1 - clamp((1 - B0) + g * ch, T0 + .05, 1));
    else { L = r2(clamp(L0 - f * cw, 0, 1 - cw)); R = r2(1 - cw - L); T = r2(clamp(T0 - g * ch, 0, 1 - ch)); B = r2(1 - ch - T) }
    c.p.crL = L; c.p.crT = T; c.p.crR = R; c.p.crB = B; eng.touch(c); updOverlay(); syncInsp();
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
  maskEd = v ? c.id : null; if (maskEd) { cropEd = null; pinEd = null } eng.touch(c); commit(); renderInsp(); updOverlay();
}
function drawOwnTextPath(c: Clip) {
  maskEd = null; cropEd = null; pinEd = null;
  const lt = t - c.start; if (lt < 0 || lt >= c.dur) { toast('Put the playhead inside the clip to draw a text path'); renderInsp(); return }
  shapes.startPen(sub => {
    const o: any = world(c); if (!o) return;
    const loc = (x: number, y: number) => toLocal(o, x, y) as [number, number];
    const n = normPath(mapPath([sub], loc) as Sub[]), b = n.box;
    const pw = Math.max(80, Math.round(b.w)), ph = Math.max(80, Math.round(b.h));
    // desloca a posição do clipe para o centro da curva desenhada
    const wc = toWorld(o, b.x + b.w / 2, b.y + b.h / 2);
    const px = eng.parentWorld(c), np = inv(px, wc[0], wc[1]);
    setProp(c, 'x', r2(np[0])); setProp(c, 'y', r2(np[1]));
    Object.assign(c.p, { tPath: 'custom', tPathData: n.path, tPathW: pw, tPathH: ph });
    openSecs.add('Text path'); eng.touch(c); commit(); renderInsp(); shapes.editTextPath(c);
  }, true);
  toast('Draw the text path on the preview: click to add points, drag to curve, press Enter to finish');
}
function drawOwnMask(c: Clip) {
  cropEd = null; const lt = t - c.start; if (lt < 0 || lt >= c.dur) { toast('Put the playhead inside the clip to draw its mask'); renderInsp(); return }
  shapes.startPen(sub => {
    const o: any = world(c); if (!o) return; const loc = (x: number, y: number) => toLocal(o, x, y) as [number, number], n = normPath(mapPath([sub], loc) as Sub[]), b = n.box;
    for (const k of ['mX', 'mY', 'mW', 'mH', 'mRot']) delete c.kf[k];
    Object.assign(c.p, { mask: 'path', mPath: n.path, mX: f3((b.x + b.w / 2) / o.w * 100), mY: f3((b.y + b.h / 2) / o.h * 100), mW: f3(b.w / o.w * 100), mH: f3(b.h / o.h * 100), mRot: 0 });
    maskEd = null; eng.touch(c); commit(); renderInsp(); shapes.editMask(c);
  });
  toast('Draw the mask on the preview: click to add points, drag to curve, click the first point to close');
}
let lastNulls = '';
function updOverlay() {
  const b = $('#sel'), c = cur(); shapes.draw();
  // nulos: quadrado tracejado, como no After Effects (só reescreve o SVG quando mudou)
  const nh = P.clips.filter(n => n.type === 'null' && t >= n.start && t < n.start + n.dur).map(n => {
    const o = world(n); if (!o) return '';
    const pts = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => toWorld(o, u * o.w / 2, v * o.h / 2).map(q => q * ks).join(',')).join(' ');
    const cx = o.x * ks, cy = o.y * ks;
    return `<polygon points="${pts}" fill="none" stroke="var(--acc)" stroke-width="1.5" stroke-dasharray="6 4"/><path d="M${cx - 8} ${cy}h16M${cx} ${cy - 8}v16" stroke="var(--acc)" stroke-width="1.5"/>`;
  }).join('') + (picks().length > 1 ? vis(t).filter(n => isSel(n.id)).map(n => { const o = world(n); return o ? `<polygon points="${[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => toWorld(o, u * o.w / 2, v * o.h / 2).map(q => q * ks).join(',')).join(' ')}" fill="none" stroke="var(--acc)" stroke-width="1.500"/>` : '' }).join('') : '');
  const ip = inPin(c) && t >= c.start && t < c.start + c.dur;
  const pinPts = ip ? pinWorldPts(c!) : null;
  const pinSvg = pinPts ? `<polygon points="${pinPts.map(([x, y]) => `${(x * ks).toFixed(1)},${(y * ks).toFixed(1)}`).join(' ')}" fill="none" stroke="#ffffff" stroke-opacity="0.7" stroke-width="3" stroke-dasharray="6 4"/><polygon points="${pinPts.map(([x, y]) => `${(x * ks).toFixed(1)},${(y * ks).toFixed(1)}`).join(' ')}" fill="none" stroke="var(--acc)" stroke-width="1.8" stroke-dasharray="6 4"/>`
    + pinPts.map(([x, y], i) => `<circle cx="${(x * ks).toFixed(1)}" cy="${(y * ks).toFixed(1)}" r="9" fill="rgba(16,16,20,.88)" stroke="#ffffff" stroke-width="2"/><circle cx="${(x * ks).toFixed(1)}" cy="${(y * ks).toFixed(1)}" r="5" fill="var(--acc)"/><text x="${(x * ks + 13).toFixed(1)}" y="${(y * ks + 4).toFixed(1)}" fill="#ffffff" stroke="rgba(0,0,0,.85)" stroke-width="3" paint-order="stroke" font-size="11" font-weight="700" font-family="system-ui,sans-serif">${PIN_TAGS[i]}</text>`).join('') : '';
  const nhAll = nh + pinSvg;
  if (nhAll !== lastNulls) { lastNulls = nhAll; $('#nulls').innerHTML = nhAll }
  if (!c || picks().length > 1 || t < c.start || t >= c.start + c.dur || c.type === 'audio' || shapes.active() || ip) { b.hidden = true; return }
  const im = inMask(c), ic = inCrop(c); b.classList.toggle('msk', im); b.classList.toggle('crop', ic); b.classList.toggle('round', im && c.p.mask === 'ellipse'); const o: any = im ? maskWorld(c) : world(c); if (!o) { b.hidden = true; return }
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
  eng.touch(c); commit(); renderTL(); syncInsp(); draw(); graph.sync();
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
    const srcAtT = (tt: number) => (kx || []).find(q => q.t === tt) || (ky || []).find(q => q.t === tt);
    const easeOf = (k: Key | undefined) => { const e = k?.e || 'smooth'; return e === 'bezier' && k?.bz ? { e, bz: [k.bz[0], k.bz[1], k.bz[2], k.bz[3]] as [number, number, number, number] } : { e } };
    const nx: Key[] = [], ny: Key[] = [];
    for (const tt of times) { const m = map(kv(c, 'x', tt), kv(c, 'y', tt)); nx.push({ t: tt, v: r2(m[0]), ...easeOf(srcAtT(tt)) }); ny.push({ t: tt, v: r2(m[1]), ...easeOf(srcAtT(tt)) }) }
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
  const base = conv(p => c.p[p]), at = times.map(tt => { const src = keyed.flatMap(p => c.kf[p]).find(q => q.t === tt)!; const bz = src.e === 'bezier' && src.bz ? [src.bz[0], src.bz[1], src.bz[2], src.bz[3]] as [number, number, number, number] : undefined; return { tt, e: src.e, bz, v: conv(p => kv(c, p, tt)) } });
  Object.assign(c.p, base);
  for (const p of props) { if (!at.length) continue; const same = at.every(q => Math.abs(q.v[p] - at[0].v[p]) < 1e-3); if (same && !keyed.includes(p)) { c.p[p] = at[0].v[p]; continue } c.kf[p] = at.map(q => ({ t: q.tt, v: q.v[p], e: q.e, ...(q.bz ? { bz: [q.bz[0], q.bz[1], q.bz[2], q.bz[3]] as [number, number, number, number] } : {}) })) }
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
  const cc = cur(); if (inCrop(cc) && t >= cc!.start && t < cc!.start + cc!.dur) { // recorte: borda corta, o miolo desloca a janela, e o lado de fora encerra
    const o = world(cc!); if (!o) return; const l = toLocal(o, Pp[0], Pp[1]), edge = h === 'n' || h === 'e' || h === 's' || h === 'w';
    if (edge || (Math.abs(l[0]) <= Math.abs(o.w) / 2 + 6 && Math.abs(l[1]) <= Math.abs(o.h) / 2 + 6)) { if (!lockMsg(cc!)) startCrop(e, cc!, edge ? h! : 'move', Pp); return }
    cropEd = null; renderInsp(); updOverlay(); return;
  }
  const pc = cur(); if (inPin(pc) && t >= pc!.start && t < pc!.start + pc!.dur) { // corner pin: arrasta os 4 cantos quando Show pins está ligado
    const pts = pinWorldPts(pc!);
    if (pts) {
      let best = -1, bd = 20;
      for (let i = 0; i < 4; i++) { const d = Math.hypot(pts[i][0] - Pp[0], pts[i][1] - Pp[1]) * ks; if (d < bd) { bd = d; best = i } }
      if (best >= 0) { if (!lockMsg(pc!)) startPin(e, pc!, best, Pp); return }
    }
  }
  if (h) { const c = cur(); if (c && !lockMsg(c)) startXf(e, c, h, Pp); return }
  const hits = hitsAt(Pp[0], Pp[1]); let c = hits[0] || null;
  if (c && (e.shiftKey || e.metaKey || (api.isWin() && e.ctrlKey))) return toggleSel(c);
  // clipe já selecionado, mesmo embaixo de outro: o clique para mover não troca a seleção
  const kept = hits.find(q => isSel(q.id));
  if (kept) { c = kept; if (picks().length > 1) { const top = picks().filter(a => a !== c && isDesc(P, c, a)).pop(); if (top && t >= top.start && t < top.start + top.dur) c = top } }
  else select(c ? c.id : null);
  if (c) startXf(e, c, 'move', Pp);
});

$('#ov').addEventListener('pointermove', e => {
  const Pp = pt(e);
  shapes.hover(Pp);
  const pc = cur();
  if (inPin(pc) && t >= pc!.start && t < pc!.start + pc!.dur) {
    const pts = pinWorldPts(pc!);
    const near = !!pts?.some(([x, y]) => Math.hypot(x - Pp[0], y - Pp[1]) * ks < 20);
    $('#ov').style.cursor = near ? 'grab' : '';
  } else if ($('#ov').style.cursor === 'grab') $('#ov').style.cursor = '';
});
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
/** cria uma pista de legenda, acima de todas. Devolve o índice (a ordem final vem de capsUp no commit) */
function newCapTrack(): number { const M = metas(false); while (M.length < P.tracks) M.push({}); const n = P.vt.filter(m => m?.cap).length; M[P.tracks] = { cap: true, name: n ? `Captions ${n + 1}` : 'Captions' }; return P.tracks++ }
/** a pista de legenda onde cabem todos estes clipes sem sobrepor; sem nenhuma livre, cria uma. Só muda o projeto */
function capTrack(L: Clip[]): number {
  for (let i = P.tracks - 1; i >= 0; i--) { const m = P.vt[i]; if (!m?.cap || m.lock) continue; if (L.every(c => !overlap(i, c.start, c.dur, c.id))) return i }
  return newCapTrack();
}
/** as outras legendas da pista do clipe: textos que não são contador */
const capMates = (c: Clip) => P.clips.filter(o => o !== c && o.type === 'text' && !o.p.num && o.track === c.track && !isA(o));
/** leva posição e escala deste texto para as outras legendas da pista. Quem tem animação nessas propriedades mantém a animação, deslocada */
function matchCaptions(c: Clip) {
  if (lockMsg(c)) return; const L = capMates(c).filter(o => (o.parent || null) === (c.parent || null)), skipped = capMates(c).length - L.length; if (!L.length) { toast('There are no other captions on this track'); return }
  const lt = clamp(t - c.start, 0, c.dur);
  for (const k of ['x', 'y', 'scale']) {
    const v = c.kf[k]?.length ? kv(c, k, lt) : c.p[k];
    for (const o of L) {
      const ks = o.kf[k]; if (!ks?.length) { o.p[k] = v; continue }
      const ref = kv(o, k, o.dur / 2);
      if (k === 'scale') { const f = ref ? v / ref : 1; for (const q of ks) q.v *= f } else for (const q of ks) q.v += v - ref;
    }
  }
  eng.build(P); commit(); renderTL(); draw(); toast(`Position and scale applied to ${L.length} captions` + (skipped ? ` (${skipped} with another parent left as they were)` : ''));
}
/** maiúsculas em todas as legendas da pista. O texto guardado não muda: desligar volta ao que era */
function upperCaptions(track: number, on: boolean) {
  const L = P.clips.filter(o => o.type === 'text' && !o.p.num && o.track === track && !isA(o)); if (!L.length) return;
  if (metas(false)[track]?.lock) { toast('That track is locked'); return }
  for (const o of L) { o.p.upper = on; eng.touch(o) } commit(); renderInsp(); draw(); caps.render(true); toast(on ? 'Captions in uppercase' : 'Captions as typed');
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
/** a V1 aceita encaixe: não está travada e não tem clipe que não seja mídia */
function v1Open() { return !P.vt[0]?.lock && !P.clips.some(o => !isA(o) && o.track === 0 && !isMedia(o)) }
function placeMap(): Map<string, Place> { const m = new Map<string, Place>(); for (const c of P.clips) m.set(c.id, { start: c.start, dur: c.dur, track: c.track }); return m }
function startMap() { const m = new Map<string, number>(); for (const c of P.clips) m.set(c.id, c.start); return m }
const linkOpts = () => ({ link: linkOn, locked });
/** seguidor que não cabe fica numa pista nova do mesmo tipo: áudio, legenda ou vídeo */
function parkClip(c: Clip): number {
  if (!isA(c) && !!metas(false)[c.track]?.cap) return newCapTrack();
  if (isA(c)) { const at = P.atracks; insertTrack(at, true); return at }
  const at = P.tracks; insertTrack(at, false); return at;
}
/** com No gaps e mídia na V1, emenda essa pista a partir do zero. A ligação leva os seguidores. */
function closeGaps() {
  if (!packOn || !v1HasMedia(P.clips)) return;
  relieve(P, applyV1Moves(P, packedTargets(P.clips, [], -1, P.fps, startMap(), locked), linkOpts(), placeMap()), parkClip, locked);
}
/** põe o clipe na V1. Com No gaps, o instante escolhe a vaga e a pista emenda. Sem isso, quem está na frente abre espaço. */
function placeOnV1(c: Clip) {
  c.track = 0;
  const base = placeMap(); base.set(c.id, { start: c.start, dur: c.dur, track: 0 });
  const starts = startMap(); starts.set(c.id, c.start);
  if (packOn) {
    const targets = packedTargets([...P.clips, c], [c.id], c.start, P.fps, starts, locked);
    c.start = targets.get(c.id) ?? ft(c.start); targets.delete(c.id);
    relieve(P, applyV1Moves(P, targets, linkOpts(), base), parkClip, locked); return;
  }
  const r = rippleTargets(P.clips, c.start, c.dur, new Set([c.id]), locked, P.fps);
  if (r === 'blocked') { const ends = P.clips.filter(isV1).map(o => o.start + o.dur); c.start = ft(ends.length ? Math.max(...ends) : c.start); return }
  if (r !== 'fit') relieve(P, applyV1Moves(P, r, linkOpts(), base), parkClip, locked);
}
function landV1(c: Clip) { if (!v1Open()) { insertTrack(0); c.track = 0; return } placeOnV1(c) }
/** vídeos vão para a pista principal (V1) */
function placeVideo(c: Clip) { landV1(c) }
/** lugar na timeline: numa pista ou, com track nulo, numa pista nova no vão `gap` */
interface At { au: boolean; start: number; track: number | null; gap: number }
function addClips(list: Clip[], to: At | null = null) {
  if (!list.length) return; showPreview(null);
  let resized = false;
  if (!nst.depth() && !P.clips.length) {
    const first = list.find(c => isMedia(c) && c.media && P.media[c.media]?.w && P.media[c.media]?.h);
    const m = first?.media ? P.media[first.media] : null;
    if (m?.w && m?.h) {
      const [W, H] = matchAspect(m.w, m.h, P.W, P.H);
      if (W !== P.W || H !== P.H) {
        P.W = W; P.H = H; resized = true;
        for (const c of list) {
          if (!isMedia(c) || !c.media) continue;
          const mm = P.media[c.media]; if (!mm?.w || !mm?.h) continue;
          const s = c === first || c.type === 'video' ? Math.min(W / mm.w, H / mm.h) : Math.min(1, .6 * W / mm.w, .6 * H / mm.h);
          c.p.x = W / 2; c.p.y = H / 2; c.p.w = Math.round(mm.w * s); c.p.h = Math.round(mm.h * s);
        }
      }
    }
  }
  const at = t >= total(P) - 1e-3 && P.clips.length ? 0 : Math.round(t * P.fps) / P.fps;
  for (const c of list) {
    const here = to && to.au === isA(c) ? to : null; c.start = here ? here.start : at;
    if (here) {
      if (!here.au && here.track === 0 && !isA(c)) { landV1(c); P.clips.push(c); continue }
      let k = here.track; if (k === null || k >= nTracks(here.au) || metas(here.au)[k]?.lock || overlap(k, c.start, c.dur, c.id, here.au)) { k = Math.min(here.gap, nTracks(here.au)); insertTrack(k, here.au); here.track = k }
      c.track = k; P.clips.push(c); continue;
    }
    if (c.type === 'null' && list.length === 1) { c.start = 0; c.dur = f3(Math.max(total(P), 3)) }
    if (c.type === 'video') placeVideo(c); else if (isA(c)) c.track = freeTrack(c.start, c.dur, c.id, true); else c.track = topTrack(c);
    P.clips.push(c);
  }
  sel = list[0].id; eng.build(P); commit(); if (resized) fit(); renderAll();
  if (resized) toast(`Format set to ${P.W}×${P.H}`);
  $('.tc.sel')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
const addClip = (c: Clip, to: At | null = null) => addClips([c], to);
/** separa o som de um vídeo num clipe próprio na pista de áudio */
function detachAudio(c: Clip) { sel = splitAudio(c).id; eng.build(P); commit(); renderAll() }
/** devolve o som para um vídeo que já teve o áudio separado, sem apagar o clipe de áudio */
function restoreAudio(c: Clip) { c.p.mute = false; eng.build(P); eng.syncMedia(t, playing); commit(); renderAll(); toast('Audio restored on this video') }
/** tira o som do vídeo para um clipe de áudio logo abaixo, com volume, efeitos e voz. Só muda o projeto */
function splitAudio(c: Clip): Clip {
  const b = mk('audio', { name: 'Audio from ' + c.name, media: c.media, start: c.start, dur: c.dur, vol: c.p.vol, fi: c.p.fi, fo: c.p.fo, voice: c.p.voice, kf: c.kf.vol ? { vol: clone(c.kf.vol) } : {}, ...Object.fromEntries(FXK.map(k => [k, c.p[k]])) }, P.W, P.H);
  b.srcIn = c.srcIn; if (c.speed) b.speed = c.speed; if (hasRamp(c)) b.ramp = clone(c.ramp); b.p.vari = c.p.vari; b.track = freeTrack(b.start, b.dur, b.id, true); c.p.mute = true; P.clips.push(b); return b;
}
function delTrack(au: boolean, i: number) {
  if (nTracks(au) < 2 || P.clips.some(o => isA(o) === au && o.track === i)) return;
  cutTrack(i, au); eng.build(P); commit(); renderTL();
}
/** cópia da pista logo abaixo dela, com clipes novos. A trava não vai junto. */
function dupTrack(au: boolean, i: number) {
  const M = metas(au); while (M.length < nTracks(au)) M.push({});
  const src: TrackMeta = { ...(M[i] || {}) }; delete src.lock; if (src.name) src.name += ' copy';
  // na imagem o índice menor fica mais embaixo na tela; no áudio, o maior
  const at = au ? i + 1 : i;
  insertTrack(at, au); M[at] = src;
  const ids: Record<string, string> = {};
  const from = au ? i : i + 1;
  const N = P.clips.filter(c => isA(c) === au && c.track === from).map(c => { const b: Clip = clone(c); b.id = ids[c.id] = uid(); b.track = at; return b });
  for (const b of N) if (b.parent && ids[b.parent]) b.parent = ids[b.parent];
  P.clips.push(...N); eng.build(P); commit(); renderAll();
}
const clone = (o: any) => JSON.parse(JSON.stringify(o));
const shiftKf = (kf: Record<string, Key[]>, d: number) => { for (const a of Object.values(kf)) for (const q of a) q.t = f3(q.t + d); return kf };
/** divide um clipe no instante `at` da timeline: ele fica com o começo e o clipe novo, já no projeto, com o resto */
function cutOne(c: Clip, at: number) {
  const lt = at - c.start, oldDur = c.dur, b: Clip = clone(c); b.id = uid(); b.start = c.start + lt; b.dur = c.dur - lt; b.srcIn = srcAt(c, lt); shiftKf(b.kf, -lt); b.inA = { k: 'none', d: b.inA.d }; b.p.fi = 0; delete b.trans;
  if (hasRamp(c)) { const orig = c.ramp!; c.ramp = sliceRamp(orig, 0, lt); b.ramp = sliceRamp(orig, lt, oldDur) }
  if (c.words) { const mid = (w: [string, number, number]) => (w[1] + w[2]) / 2; c.words = c.words.filter(w => mid(w) < lt); b.words = b.words!.filter(w => mid(w) >= lt).map(([s, a, e]) => [s, a - lt, e - lt]) }
  c.dur = lt; c.outA = { k: 'none', d: c.outA.d }; c.p.fo = 0; P.clips.push(b); return b;
}
/** divide os selecionados, ou os clipes de `from`, selecionados ou não */
function split(at = t, from?: Clip[]) {
  const in_ = (from || picks()).filter(c => at - c.start > 1e-3 && at - c.start < c.dur - 1e-3), L = in_.filter(c => !locked(c));
  if (!L.length) { toast(in_.length ? 'That track is locked' : at !== t ? 'Click inside a clip' : from ? 'Put the playhead inside a clip' : 'Select a clip and put the playhead inside it'); return }
  const main = sel, N: Clip[] = [];
  for (const c of L) { const b = cutOne(c, at); N.push(b); if (c.id === main) sel = b.id }
  if (!N.some(b => b.id === sel)) sel = N[0].id; multi = new Set(N.map(b => b.id)); eng.build(P); commit(); renderAll();
}
/** apaga os clipes de outras pistas que começam em [a, b). Pista travada fica. Os filhos de quem sai são reencaixados. */
function deleteFollowers(a: number, b: number) {
  const gone = new Set(followersIn(P.clips, a, b).filter(c => !locked(c)).map(c => c.id)); if (!gone.size) return;
  for (const ch of P.clips) if (ch.parent && gone.has(ch.parent) && !gone.has(ch.id)) reparent(ch, null);
  P.clips = P.clips.filter(c => !gone.has(c.id));
  if (sel && gone.has(sel)) sel = null; for (const id of gone) multi.delete(id);
}
/** Q apara o começo e W apara o fim, e o buraco fica (só o No gaps fecha). Na V1, o Q ainda apaga os clipes que começam no trecho tirado; o W não mexe em nenhum outro clipe. */
function trimTo(side: 'q' | 'w') {
  const r6 = (v: number) => +v.toFixed(6), T = r6(Math.round(t * P.fps) / P.fps), E = 1e-4, under = P.clips.filter(c => c.start < T - E && c.start + c.dur > T + E), free = under.filter(c => !locked(c));
  const low = (L: Clip[]) => [...L].sort((a, b) => a.track - b.track)[0], chosen = free.filter(c => isSel(c.id));
  const main = low(free.filter(c => c.type === 'video')) || low(free.filter(c => c.type === 'nest')) || low(free.filter(c => c.type === 'audio')) || low(free.filter(c => c.type !== 'null' && c.type !== 'fx'));
  const L = chosen.length ? chosen : main ? [main] : [];
  if (!L.length) { toast(under.length ? 'That track is locked' : 'Put the playhead inside a clip'); return }
  if (side === 'q') for (const [a, b] of L.filter(isV1).map(c => [c.start, T])) deleteFollowers(a, b);
  for (const c of L) {
    if (!P.clips.includes(c)) continue;
    const oldDur = c.dur;
    if (side === 'w') { c.dur = r6(T - c.start); if (hasRamp(c)) c.ramp = sliceRamp(c.ramp!, 0, c.dur); continue }
    const d = r6(T - c.start); c.start = T; c.dur = r6(c.dur - d); c.srcIn = r6(srcAt(c, d)); if (hasRamp(c)) c.ramp = sliceRamp(c.ramp!, d, oldDur); shiftKf(c.kf, -d);
  }
  closeGaps(); eng.build(P); commit(); renderAll();
}
// ---------- aninhados ----------
/** troca a timeline aberta, sem virar um passo do desfazer */
function swap(at: number, id: string | null = null) { sel = id; multi = new Set(id ? [id] : []); maskEd = null; cropEd = null; pinEd = null; last = snap(); eng.build(P); fit(); renderAll(); setTime(clamp(Math.round(at * P.fps) / P.fps, 0, total(P))); autosave(); updBtns() }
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
function dup(mode: 'forward' | 'layer' = 'forward') {
  const L = picks(); if (!L.length) return; const main = L.findIndex(c => c.id === sel);
  const len = Math.max(...L.map(c => c.start + c.dur)) - Math.min(...L.map(c => c.start)), ids: Record<string, string> = {};
  const N = L.map(c => { const b: Clip = clone(c); b.id = ids[c.id] = uid(); if (mode === 'forward') b.start = ft(c.start + len); return b });
  for (const b of N) if (b.parent && ids[b.parent]) b.parent = ids[b.parent];
  const v1Orig = mode === 'forward' && packOn && !P.vt[0]?.lock ? L.filter(isV1).sort((a, b) => a.start - b.start) : [];
  const v1Done = new Set<string>();
  if (v1Orig.length) {
    const v1Clones = v1Orig.map(c => N.find(b => b.id === ids[c.id])!);
    const insertAt = ft(Math.max(...v1Orig.map(c => c.start + c.dur)));
    const v1Dur = v1Clones.reduce((s, c) => s + c.dur, 0);
    const base = placeMap(), rip = rippleTargets(P.clips, insertAt, v1Dur, new Set(), locked, P.fps);
    if (rip !== 'blocked') {
      if (rip !== 'fit') relieve(P, applyV1Moves(P, rip, linkOpts(), base), parkClip, locked);
      let at = insertAt;
      for (const b of v1Clones) { b.track = 0; b.start = ft(at); at += b.dur; v1Done.add(b.id); P.clips.push(b) }
    }
  }
  // na duplicação para outra camada, ordena por pista para preservar a ordem vertical quando há vários clipes
  const order = (mode === 'layer' ? [...N].sort((a, b) => a.track - b.track) : N).filter(b => !v1Done.has(b.id));
  for (const b of order) {
    if (mode === 'layer') b.track = freeTrack(b.start, b.dur, b.id, isA(b), b.track + 1);
    else if (locked(b) || overlap(b.track, b.start, b.dur, b.id, isA(b))) b.track = freeTrack(b.start, b.dur, b.id, isA(b), isA(b) ? 0 : b.track);
    P.clips.push(b);
  }
  if (v1Done.size) closeGaps();
  sel = N[main].id; multi = new Set(N.map(b => b.id)); eng.build(P); commit(); renderAll();
}
function del(ripple: boolean) {
  const all = picks(), L = all.filter(c => !locked(c)); if (!L.length) { if (all.length) toast('That track is locked'); return }
  const gone = new Set(L.map(c => c.id));
  if (linkOn) for (const c of L) if (isV1(c) && c.media) for (const f of followersOf(P.clips, c, gone)) if (!locked(f)) gone.add(f.id);
  for (const ch of P.clips.filter(o => o.parent && gone.has(o.parent) && !gone.has(o.id))) reparent(ch, null);
  P.clips = P.clips.filter(o => !gone.has(o.id));
  if (ripple) {
    const v1 = L.filter(isV1);
    if (linkOn && !packOn && v1.length) {
      const base = placeMap(), targets = new Map<string, number>();
      for (const o of P.clips) if (isV1(o) && !locked(o)) { let d = 0; for (const c of v1) if (o.start >= c.start + c.dur - 1e-6) d += c.dur; if (d > 1e-6) targets.set(o.id, ft(o.start - d)) }
      relieve(P, applyV1Moves(P, targets, linkOpts(), base), parkClip, locked);
    }
    for (const c of L.sort((a, b) => b.start - a.start)) {
      if (isV1(c) && (packOn || linkOn)) continue;
      for (const o of P.clips) if (isA(o) === isA(c) && o.track === c.track && o.start >= c.start + c.dur - 1e-6) o.start = ft(o.start - c.dur);
    }
  }
  closeGaps();
  sel = null; multi = new Set(); eng.build(P); commit(); renderAll();
}
function select(id: string | null) { selectMany(id ? [id] : []) }
function selectMany(ids: string[], main: string | null = ids[ids.length - 1] || null) {
  sel = main; multi = new Set(ids); if (maskEd !== main) maskEd = null; if (cropEd !== main) cropEd = null; if (pinEd !== main) pinEd = null; if (shapes.editingId() && (ids.length !== 1 || shapes.editingId() !== main)) shapes.stop();
  renderInsp(); for (const el of $$('.tc')) el.classList.toggle('sel', isSel(el.dataset.id!)); updOverlay(); graph.sync(); caps.sync();
}
/** ⇧ ou ⌘ + clique: põe ou tira um clipe da seleção */
function toggleSel(c: Clip) { const L = picks().map(o => o.id); if (L.includes(c.id)) selectMany(L.filter(i => i !== c.id)); else selectMany([...L, c.id]) }

/* ---------- tempo ---------- */
const fmt = (v: number) => { const f = Math.floor(v * P.fps + 1e-6), s = Math.floor(f / P.fps), m = Math.floor(s / 60); return `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}.${String(f % P.fps).padStart(2, '0')}` };
const timeText = (v: number) => fmt(v) + ' / ' + fmt(total(P)) + (playRate !== 1 ? ` · ${playRate}×` : '');
function setTime(v: number) { t = v; updPH(); $('#time').textContent = timeText(t); if (!playing) eng.syncMedia(t, false); reqDraw(true) }
function updPH() { $('#ph').style.left = LAB + t * pps + 'px'; $('#phm').style.left = t * pps + 'px'; caps.sync() }
function follow() { const S = $('#tl'), x = LAB + t * pps; if (x > S.scrollLeft + S.clientWidth - 40 || x < S.scrollLeft + LAB) S.scrollLeft = Math.max(0, x - LAB - 40) }
/** prévia automática de trecho ao escolher animação ou transição: toca e volta ao ponto em que o cursor estava */
let segPreview: { end: number; back: number } | null = null;
function stopSegPreview(restore = true) {
  const sp = segPreview;
  if (!sp) return;
  segPreview = null;
  if (playing) pause();
  if (restore) { setTime(clamp(sp.back, 0, total(P))); follow() }
}
function previewSpan(from: number, to: number) {
  const T = total(P); if (!(T > 0)) return;
  const back = segPreview ? segPreview.back : t;
  const a = clamp(from, 0, Math.max(0, T - fr()));
  const b = clamp(to, a + fr(), T);
  if (b - a < fr() * .5) return;
  segPreview = null;
  if (playing) pause();
  segPreview = { end: b, back };
  t = a;
  play();
}
function previewTrans(c: Clip) {
  if (!c.trans) return;
  const h = transHold(P, c);
  if (h.pre > 1e-4) previewSpan(c.start - h.pre - .15, c.start + h.pre + .15);
  else previewSpan(c.start, Math.min(c.start + c.dur, c.start + c.trans.d));
}
function previewAnim(c: Clip, which: 'inA' | 'outA') {
  const A = c[which]; if (!A || A.k === 'none') return;
  if (which === 'inA') previewSpan(c.start, Math.min(c.start + c.dur, c.start + A.d + .2));
  else previewSpan(Math.max(c.start, c.start + c.dur - A.d - .2), c.start + c.dur);
}
/** A prévia anda de quadro em quadro do projeto: a 24 quadros/s a imagem muda 24 vezes por segundo, como no arquivo exportado. L durante a reprodução dobra o relógio e o som. */
function play() {
  if (playing) return; showPreview(null); if (t >= total(P) - 1e-3) t = 0; playRate = 1; eng.playAt = 1; vhost.clock = 1; playing = true; $('#play').innerHTML = ICON.pause;
  let lastT = 0, shown = -1;
  const step = (now: number) => {
    if (!playing) return; t += lastT ? (now - lastT) / 1000 * playRate : 0; lastT = now; const T = total(P);
    if (segPreview && (t >= segPreview.end || t >= T)) { stopSegPreview(true); return }
    if (t >= T) { if (($('#loop') as HTMLInputElement).checked) t = 0; else { t = T; pause() } }
    // a folga deixa a troca de quadro longe do instante em que a tela atualiza; em cima dele, o ritmo oscilaria (telas de 60 e 120 Hz)
    const q = playing ? Math.min(Math.floor(t * P.fps + .3125), Math.max(0, Math.ceil(T * P.fps - 1e-4) - 1)) : Math.round(t * P.fps);
    if (q !== shown) { shown = q; const ft = q / P.fps; eng.syncMedia(t, playing); eng.render(ft); updOverlay(); $('#ph').style.left = LAB + ft * pps + 'px'; $('#phm').style.left = ft * pps + 'px'; $('#time').textContent = timeText(ft); follow(); graph.pulse(); ramp.draw(); caps.sync() }
    sound.draw(); if (playing) requestAnimationFrame(step); else syncInsp();
  };
  requestAnimationFrame(step);
}
function pause() { segPreview = null; if (playing) t = clamp(Math.round(t * P.fps) / P.fps, 0, total(P)); playing = false; playRate = 1; eng.playAt = 1; vhost.clock = 1; $('#play').innerHTML = ICON.play; eng.syncMedia(t, false); updPH(); $('#time').textContent = timeText(t); syncInsp(); reqDraw(); sound.draw(); ramp.draw(); graph.sync() }
const stepT = (d: number) => { if (playing) pause(); setTime(clamp(Math.round((t + d) * P.fps) / P.fps, 0, total(P))) };

/* ---------- timeline ---------- */
const badge = (c: Clip) => { const r = c.media ? ready[c.media] : null; return r?.err ? `<em class="pv err">${r.miss ? 'media missing' : 'media error'}</em>` : r && !r.url && r.pct !== undefined ? `<em class="pv" data-pv="${esc(c.media)}" title="You can already edit and export; playback becomes smooth when this finishes">preview ${r.pct}%</em>` : '' };
function clipHTML(c: Clip) {
  const cls = c.type === 'text' ? 'text' : isMedia(c) ? 'media' : c.type === 'audio' ? 'audio' : c.type === 'null' ? 'null' : c.type === 'fx' ? 'fx' : c.type === 'nest' ? 'nest' : '';
  let times = [...new Set(Object.values(c.kf).flat().map(q => f3(q.t)))].filter(x => x >= 0 && x <= c.dur); if (times.length > 14) times = [];
  const wd = (A: any) => Math.min(100, A.d / c.dur * 100);
  const view = c.type === 'video' ? (trackMeta(P, c).view || '') : 'wave';
  const filmOn = c.type === 'video' && view !== 'wave', waveOn = c.type !== 'video' || view !== 'film';
  const drawn = c.media && ((filmOn && films[c.media]) || (waveOn && peaks[c.media]?.length));
  const wave = drawn ? `<canvas class="wave${filmOn && films[c.media!] ? ' film' : ''}" data-wave="${esc(c.id)}"></canvas>` : '';
  const spBadge = c.p.freeze ? `<em class="sp" title="Frozen frame">❄</em>` : hasRamp(c) ? `<em class="sp ramp" title="Speed ramp">${rampRange(c.ramp!).map(f3).join('–')}x</em>` : rate(c) !== 1 ? `<em class="sp" title="Speed">${f3(rate(c))}x</em>` : '';
  return `<div class="tc ${cls}${c.p.freeze ? ' frozen' : ''}${isSel(c.id) ? ' sel' : ''}" data-id="${esc(c.id)}" style="left:${c.start * pps}px;width:${Math.max(6, c.dur * pps)}px">${c.trans ? '<i class="trn"></i>' : ''}${wave}${c.inA.k !== 'none' ? `<i class="wedge in" style="width:${wd(c.inA)}%"></i>` : ''}${c.outA.k !== 'none' ? `<i class="wedge out" style="width:${wd(c.outA)}%"></i>` : ''}${spBadge}<span class="nm">${c.parent ? '↳ ' : ''}${esc(c.name)}</span>${badge(c)}${times.map(x => `<b class="kd" data-kt="${x}" style="left:${x / c.dur * 100}%"></b>`).join('')}<i class="edge l" data-e="l"></i><i class="edge r" data-e="r"></i></div>`;
}
/** cache em memória das ondas/miniaturas desenhadas (sobrevive ao innerHTML do renderTL) */
const waveCache = new Map<string, HTMLCanvasElement>();
let waveScrollRq = 0;
function drawWaves() {
  const tl = $('#tl'), vL = tl.scrollLeft - 320, vR = tl.scrollLeft + tl.clientWidth + 320;
  const by = new Map(P.clips.map(c => [c.id, c]));
  for (const cv of $$('canvas[data-wave]') as HTMLCanvasElement[]) {
    const c = by.get(cv.dataset.wave || ''); if (!c || !c.media) continue;
    const x0 = c.start * pps, x1 = x0 + Math.max(6, c.dur * pps);
    if (x1 < vL || x0 > vR) continue; // fora da área visível da timeline: desenha só quando rolar até aqui
    const w = cv.clientWidth, h = cv.clientHeight; if (!w || !h) continue;
    const dpr = Math.min(devicePixelRatio || 1, 12000 / w); // o canvas tem limite de largura
    const view = c.type === 'video' ? (trackMeta(P, c).view || 'both') : 'wave';
    const film = view !== 'wave' && c.type === 'video' ? films[c.media] : null, pk = view === 'film' ? null : peaks[c.media];
    const rSig = hasRamp(c) ? JSON.stringify(c.ramp) : '';
    const sig = [c.media, w, h, dpr, c.srcIn || 0, rate(c), rSig, pps, view, c.p.vol ?? 1, c.p.mute ? 1 : 0, film?.n || 0, pk?.length || 0].join(':');
    if (cv.dataset.sig === sig) continue;
    cv.dataset.sig = sig;
    const cw = Math.max(1, Math.round(w * dpr)), ch = Math.max(1, h * 2);
    cv.width = cw; cv.height = ch;
    const g = cv.getContext('2d')!;
    const hit = waveCache.get(sig);
    if (hit && hit.width === cw && hit.height === ch) {
      g.drawImage(hit, 0, 0); continue;
    }
    const off = document.createElement('canvas'); off.width = cw; off.height = ch;
    const og = off.getContext('2d')!; og.scale(dpr, 2);
    if (film) {
      const sw = film.im.naturalWidth / film.n, sh = film.im.naturalHeight, tw = sw * h / sh;
      for (let x = 0; x < w; x += tw) { const i = clamp(Math.floor(srcAt(c, x / pps) / film.step), 0, film.n - 1); og.drawImage(film.im, i * sw, 0, sw, sh, x, 0, tw + .5, h) }
    }
    if (pk?.length && !c.p.mute) {
      const H = film ? h * .42 : h, y0 = h - H; // no vídeo, o som fica na faixa de baixo
      if (film) { og.fillStyle = 'rgba(0,0,0,.5)'; og.fillRect(0, y0, w, H) }
      og.fillStyle = '#fff';
      og.beginPath();
      const vol = Math.min(1.5, c.p.vol ?? 1);
      for (let x = 0; x < w; x++) {
        const bh = Math.min(H, Math.max(1, (pk[Math.floor(srcAt(c, x / pps) * 100)] || 0) * H * .9 * vol));
        og.rect(x, y0 + (H - bh) * .5, 1, bh);
      }
      og.fill();
    }
    g.drawImage(off, 0, 0);
    if (waveCache.size >= 120) { const first = waveCache.keys().next().value; if (first !== undefined) waveCache.delete(first) }
    waveCache.set(sig, off);
  }
}
$('#tl').addEventListener('scroll', () => { if (!waveScrollRq) waveScrollRq = requestAnimationFrame(() => { waveScrollRq = 0; if (P) drawWaves() }) }, { passive: true });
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
  const viewL = m.view === 'film' ? 'Thumbs' : m.view === 'wave' ? 'Wave' : 'Both';
  const viewT = m.view === 'film' ? 'Thumbnails. Click for waveform' : m.view === 'wave' ? 'Waveform. Click for both' : 'Thumbnails and waveform. Click for thumbnails';
  const viewB = au ? '' : `<button data-view title="${viewT}" aria-label="Display of ${id}: ${viewL}">${viewL}</button>`;
  const xfs = au ? cl.slice().sort((a, b) => a.start - b.start).flatMap((a, idx, arr) => {
    const b = arr[idx + 1]; if (!b) return [];
    const ov = Math.min(a.start + a.dur, b.start + b.dur) - b.start;
    return ov > 1e-4 ? [`<div class="axf" style="left:${b.start * pps}px;width:${Math.max(4, ov * pps)}px" title="Audio crossfade (${f3(ov)}s)"></div>`] : [];
  }).join('') : '';
  return `<div class="row ${au ? 'au' : 'vi'}${m.off || (au && m.mute) ? ' dim' : ''}${m.lock ? ' lk' : ''}${m.cap ? ' capt' : ''}" data-tr="${i}" data-au="${au ? 1 : ''}"><div class="lab"><i class="gripd" aria-hidden="true"></i>${m.cap ? '<b class="ccb" title="Caption track: always in front of the other tracks">CC</b>' : ''}<span class="tn" title="Drag to reorder. Double-click to rename">${esc(m.name || id)}</span>${viewB}${!cl.length && nTracks(au) > 1 ? `<button data-tg="del" title="Remove empty track" aria-label="Remove track ${id}">×</button>` : ''}${snd ? b('mute', m.mute, m.mute ? TI.mute : TI.snd, m.mute ? 'Unmute track' : 'Mute track') : ''}${au ? '' : b('off', m.off, m.off ? TI.eyeOff : TI.eye, m.off ? 'Show track' : 'Hide track')}${b('lock', m.lock, m.lock ? TI.lock : TI.open, m.lock ? 'Unlock track' : 'Lock track')}</div><div class="lane">${cl.map(clipHTML).join('')}${xfs}</div></div>`;
}
function renderTL() {
  const view = Math.max(100, $('#tl').clientWidth - LAB), span = Math.max(total(P) + 4, view / pps);
  $('#inner').style.width = LAB + span * pps + 'px';
  const step = pps >= 60 ? 1 : pps >= 28 ? 2 : pps >= 12 ? 5 : pps >= 6 ? 10 : 30; let h = '';
  for (let s = 0; s <= span + 1e-6; s += step / 4) { const major = Math.abs(s / step - Math.round(s / step)) < 1e-6; h += `<div class="tk${major ? ' s' : ''}" style="left:${s * pps}px">${major ? `<span>${s < 60 ? s + 's' : Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0')}</span>` : ''}</div>` }
  $('#tks').innerHTML = h;
  let r = `<div class="row add"><div class="lab"><button data-add-tr="">+ Video track</button><button data-add-tr="cap" title="Captions on this track stay in front of everything">+ Caption track</button></div></div>`;
  for (let i = P.tracks - 1; i >= 0; i--) r += trackRow(false, i);
  for (let i = 0; i < P.atracks; i++) r += trackRow(true, i);
  applyTrackH();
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
  if (ad) { if (ad.dataset.addTr === 'cap') newCapTrack(); else if (ad.dataset.addTr) P.atracks++; else P.tracks++; commit(); renderTL(); return }
  const vw = tg.closest('[data-view]') as HTMLElement | null;
  if (vw) {
    const R = vw.closest('.row') as HTMLElement, i = +R.dataset.tr!, m: TrackMeta = metas(!!R.dataset.au)[i] || (metas(!!R.dataset.au)[i] = {});
    m.view = m.view === 'film' ? 'wave' : m.view === 'wave' ? undefined : 'film'; if (!m.view) delete m.view;
    commit(); renderTL(); return;
  }
  if (bt) {
    const R = bt.closest('.row') as HTMLElement, au = !!R.dataset.au, i = +R.dataset.tr!, k = bt.dataset.tg!;
    if (k === 'del') return delTrack(au, i);
    const m: any = metas(au)[i] || (metas(au)[i] = {}); m[k] = !m[k];
    eng.build(P); eng.syncMedia(t, playing); commit(); renderTL(); updOverlay(); return;
  }
  if (tool === 'blade' && !tg.closest('button,select,.lab')) {
    if (e.shiftKey) {
      if (!tg.closest('.lane')) return;
      e.preventDefault(); if (playing) pause(); split(timeAt(e.clientX), P.clips); return;
    }
    const hit = tg.closest('.tc') as HTMLElement | null; if (!hit) return;
    e.preventDefault(); if (playing) pause(); const c = byId(P, hit.dataset.id); if (c) split(timeAt(e.clientX), [c]); return;
  }
  const cl = tg.closest('.tc') as HTMLElement | null;
  if (!cl) { const R = tg.closest('.row[data-tr] .lab')?.parentElement; if (R) dragTrack(e, !!R.dataset.au, +R.dataset.tr!); else if (tg.closest('.lane')) marquee(e); return }
  e.preventDefault(); const c = byId(P, cl.dataset.id); if (!c) return;
  if (e.shiftKey || e.metaKey || (api.isWin() && e.ctrlKey)) return toggleSel(c);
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
  const O = () => $('#inner').getBoundingClientRect(), o = O(), x0 = e.clientX - o.left, y0 = e.clientY - o.top, box = $('#marq'), keep = e.shiftKey || e.metaKey || (api.isWin() && e.ctrlKey) ? picks().map(c => c.id) : [];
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
  const x0 = cx(e), s0 = c.start, d0 = c.dur, tr0 = c.track, src0 = c.srcIn || 0, sp = rate(c), kf0 = JSON.stringify(c.kf), ramp0: Key[] | null = hasRamp(c) ? clone(c.ramp) : null, F = fr(), th = 8 / pps;
  const G = (mode === 'move' ? picks().filter(o => !locked(o)) : [c]).map(o => ({ o, s: o.start, tr: o.track })), ids = new Set(G.map(g => g.o.id)), mine = G.filter(g => isA(g.o) === au), many = picks().length > 1;
  const sMin = Math.min(...G.map(g => g.s)), tMin = Math.min(...mine.map(g => g.tr)), tMax = Math.max(...mine.map(g => g.tr));
  const baseAll = placeMap(), baseStarts = startMap();
  const restoreAll = () => { for (const [id, b] of baseAll) { const o = byId(P, id); if (o) { o.start = b.start; o.track = b.track } } };
  const clash = (L = G) => L.some(({ o }) => {
    if (metas(isA(o))[o.track]?.lock) return true;
    const oEnd = o.start + o.dur;
    let hits = 0;
    for (const q of P.clips) {
      if (ids.has(q.id) || isA(q) !== isA(o) || q.track !== o.track) continue;
      const qEnd = q.start + q.dur;
      if (o.start < qEnd - 1e-6 && oEnd > q.start + 1e-6) {
        if (!isA(o)) return true;
        // em pistas de áudio permite sobreposição parcial (gera crossfade automático), mas bloqueia engolir inteiro ou 3+ camadas
        const contains = (o.start <= q.start + 1e-5 && oEnd >= qEnd - 1e-5) || (q.start <= o.start + 1e-5 && qEnd >= oEnd - 1e-5);
        if (contains || ++hits > 2) return true;
      }
    }
    return false;
  });
  const snaps = [0, t, ...P.clips.filter(o => !ids.has(o.id)).flatMap(o => [o.start, o.start + o.dur])];
  const sn = (v: number) => { for (const s of snaps) if (Math.abs(v - s) < th) return s; return v };
  const rf = (v: number) => Math.round(v / F) * F;
  const nb = P.clips.filter(o => o.id !== c.id && isA(o) === au && o.track === c.track);
  const prevNb = nb.filter(o => o.start < s0 - 1e-5).sort((a, b) => (b.start + b.dur) - (a.start + a.dur))[0];
  const nextNb = nb.filter(o => o.start + o.dur > s0 + d0 + 1e-5).sort((a, b) => a.start - b.start)[0];
  const lo = au ? (prevNb ? prevNb.start + F : 0) : Math.max(0, ...nb.filter(o => o.start + o.dur <= s0 + 1e-6).map(o => o.start + o.dur));
  const hi = au ? (nextNb ? nextNb.start + nextNb.dur - F : 1e9) : Math.min(1e9, ...nb.filter(o => o.start >= s0 + d0 - 1e-6).map(o => o.start));
  const md = c.p.freeze ? 1e9 : (c.type === 'video' || c.type === 'audio') && c.media && P.media[c.media]?.dur ? P.media[c.media].dur! : nst.length(c);
  let moved = false, gap: number | null = null, packed = false, lastFollowers = new Set<string>();
  /** seguidores do trecho original andam o mesmo tanto. Quem já está na seleção anda com ela. */
  const linkedShift = (delta: number) => {
    const out = new Set<string>(); if (!linkOn || Math.abs(delta) < 1e-6) return out;
    for (const g of G) if (isV1(g.o)) for (const f of followersIn(P.clips, g.s, g.s + g.o.dur)) {
      if (locked(f) || ids.has(f.id) || out.has(f.id)) continue;
      const fb = baseAll.get(f.id); if (!fb) continue; f.start = ft(fb.start + delta); f.track = fb.track; out.add(f.id);
    }
    return out;
  };
  const mv = (ev: PointerEvent) => {
    if (!moved && Math.abs(cx(ev) - x0) < 3 && Math.abs(ev.clientY - e.clientY) < 6) return;
    moved = true; const dx = (cx(ev) - x0) / pps; let y: number | null = null;
    if (mode === 'move') {
      restoreAll();
      const ns = rf(Math.max(0, s0 + dx)), a = sn(ns), b = sn(ns + d0) - d0, dt = Math.max(-sMin, (a !== ns ? a : b !== ns ? b : ns) - s0);
      const spot = Math.abs(ev.clientY - e.clientY) < 6 ? null : spotAt(ev.clientY, au);
      const onV1 = packOn && !au && !P.vt[0]?.lock && (isV1(c) ? !spot || spot.track === 0 : spot?.track === 0);
      packed = false; gap = null;
      if (onV1) { // a vaga é o meio dos outros clipes; a pista emenda, inclusive ao trazer clipe de outra pista
        packed = true; const R = $('#ticks').getBoundingClientRect(), at = sn(rf(Math.max(0, (ev.clientX - R.left) / pps)));
        const movingV1 = (isV1(c) ? G.filter(g => isV1(g.o)) : G.filter(g => !isA(g.o) && g.tr === tr0)).sort((p, q) => p.s - q.s).map(g => g.o.id);
        const targets = packedTargets(P.clips, movingV1, at, P.fps, baseStarts, locked);
        lastFollowers = applyV1Moves(P, targets, linkOpts(), baseAll);
        const prim = (targets.get(c.id) ?? s0) - s0;
        for (const g of G) if (!targets.has(g.o.id) && !lastFollowers.has(g.o.id)) { g.o.start = ft(g.s + prim); g.o.track = g.tr; lastFollowers.add(g.o.id) }
      } else {
        for (const g of G) { g.o.start = ft(g.s + dt); g.o.track = g.tr }
        if (spot) {
          const d = spot.track === null ? 0 : clamp(spot.track - tr0, -tMin, nTracks(au) - 1 - tMax); for (const g of mine) g.o.track = g.tr + d;
          if (spot.track === null || (d && clash(mine))) { gap = spot.gap; y = spot.y; for (const g of mine) g.o.track = g.tr }
        }
        lastFollowers = linkedShift(dt);
      }
    } else if (mode === 'l') {
      const sp0 = ramp0 ? +ramp0[0].v : sp;
      const min = Math.max(lo, c.type === 'video' || c.type === 'audio' || c.type === 'nest' ? s0 - src0 / sp0 : 0);
      const ns = clamp(sn(rf(s0 + dx)), min, s0 + d0 - F), d = ns - s0;
      c.start = ft(ns); c.dur = +(ft(s0 + d0) - c.start).toFixed(6);
      if (ramp0) {
        c.srcIn = +(src0 + rampIntegral(ramp0, d)).toFixed(6);
        c.ramp = sliceRamp(ramp0, d, d0);
      } else c.srcIn = +(src0 + d * sp).toFixed(6);
      c.kf = shiftKf(JSON.parse(kf0), -d);
    } else {
      let maxEnd = s0 + (md - src0) / sp;
      if (ramp0) {
        const used0 = rampIntegral(ramp0, d0), vEnd = +ramp0[ramp0.length - 1].v;
        maxEnd = used0 <= md - src0 ? s0 + d0 + (md - src0 - used0) / vEnd : s0 + d0;
      }
      const ne = clamp(sn(rf(s0 + d0 + dx)), s0 + F, Math.min(hi, maxEnd));
      c.dur = +(ft(ne) - s0).toFixed(6);
      if (ramp0) c.ramp = sliceRamp(ramp0, 0, c.dur);
    }
    renderTL(); mark(y); if (!packed && gap === null && clash()) for (const { o } of G) $(`.tc[data-id="${o.id}"]`)?.classList.add('bad');
    if (G.length <= 8) for (const { o } of G) eng.touch(o); updOverlay(); syncInsp();
  };
  dragLoop(e, mv, () => {
    mark(null); if (!moved) { if (many) select(c.id); return }
    let packDrop = false;
    if (mode === 'move') {
      if (packed) { relieve(P, lastFollowers, parkClip, locked); packDrop = true }
      else if (clash(gap === null ? G : G.filter(g => isA(g.o) !== au))) { restoreAll(); toast('There is already a clip there') }
      else if (gap !== null) {
        const at = gap, T = [...new Set(mine.map(g => g.tr))].sort((a, b) => a - b); for (const _ of T) insertTrack(at, au);
        for (const g of mine) g.o.track = at + T.indexOf(g.tr);
        for (const k of T.map(q => q >= at ? q + T.length : q).reverse()) if (!metas(au)[k]?.name && !P.clips.some(o => isA(o) === au && o.track === k)) cutTrack(k, au);
        relieve(P, lastFollowers, parkClip, locked);
        if (packOn && !isA(c) && baseAll.get(c.id)?.track === 0 && c.track !== 0) packDrop = true;
      } else {
        relieve(P, lastFollowers, parkClip, locked);
        if (packOn && !isA(c) && baseAll.get(c.id)?.track === 0 && c.track !== 0) packDrop = true;
      }
    }
    if ((mode === 'l' || mode === 'r') && isV1(c)) packDrop = true;
    if (packDrop) closeGaps();
    eng.build(P); commit(); renderTL(); draw();
  });
}
/** mira na timeline para algo que ainda vai entrar (da barra lateral ou do Finder) */
/** tempo da timeline sob o x, com o mesmo ímã do arrasto. Não desenha a caixa de soltar. */
function timeAt(x: number) {
  const T = $('#ticks').getBoundingClientRect(), th = 8 / pps;
  let s = Math.max(0, Math.round((x - T.left) / pps * P.fps) / P.fps);
  for (const q of [0, t, ...P.clips.flatMap(o => [o.start, o.start + o.dur])]) if (Math.abs(q - s) < th) { s = q; break }
  return ft(s);
}
function aim(x: number, y: number, au: boolean, dur: number): At {
  const T = $('#ticks').getBoundingClientRect(), th = 8 / pps; let s = Math.max(0, Math.round((x - T.left) / pps * P.fps) / P.fps);
  for (const q of [0, t, ...P.clips.flatMap(o => [o.start, o.start + o.dur])]) if (Math.abs(q - s) < th) { s = q; break }
  const p = spotAt(y, au, true)!, ok = p.track !== null && !metas(au)[p.track]?.lock && !overlap(p.track, s, dur, '', au);
  // na V1 o clipe entra no meio e empurra os de diante, em vez de abrir uma pista
  if (!au && p.track === 0 && !metas(false)[0]?.lock && !ok) { mark(null, p.row ? { row: p.row, start: s, dur } : null); return { au, start: ft(s), track: 0, gap: p.gap } }
  mark(ok ? null : p.y, ok ? { row: p.row!, start: s, dur } : null); return { au, start: ft(s), track: ok ? p.track : null, gap: p.gap };
}
const overTL = (e: { clientX: number; clientY: number }) => { const r = $('#tl').getBoundingClientRect(); return e.clientX > r.left && e.clientX < r.right && e.clientY > r.top && e.clientY < r.bottom };
/** arrastar um item da barra lateral: solta na timeline (pista ou vão) ou no palco (posição) */
function dragNew(e: PointerEvent, label: string, dur: number, drop: (to: At | null, at: number[] | null, ev?: PointerEvent) => void, au = false, bins = false, lift?: () => void) {
  if (e.button) return; let moved = false, to: At | null = null; const g = $('#ghost');
  dragLoop(e, ev => {
    if (!moved && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 6) return;
    if (!moved) { moved = true; lift?.(); pop.hidden = popfx.hidden = true; g.textContent = label; g.hidden = false; document.body.classList.add('grab') }
    g.style.left = ev.clientX + 12 + 'px'; g.style.top = ev.clientY + 10 + 'px'; to = null; if (overTL(ev)) to = aim(ev.clientX, ev.clientY, au, dur); else mark(null);
  }, ev => {
    mark(null); g.hidden = true; document.body.classList.remove('grab'); if (!moved) return;
    const no = (q: Event) => { q.stopPropagation(); q.preventDefault() }; addEventListener('click', no, { capture: true, once: true }); setTimeout(() => removeEventListener('click', no, true), 50); // soltar em cima do botão não conta como clique
    if (ev.type === 'pointercancel') return; const r = $('#stage').getBoundingClientRect(), on = ev.clientX > r.left && ev.clientX < r.right && ev.clientY > r.top && ev.clientY < r.bottom;
    const bin = bins && (document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null)?.closest('[data-bin]');
    if (bin) drop(null, null, ev); else if (to || on) drop(to, on ? pt(ev).map(Math.round) : null, ev);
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
  const S = $('#tl'), x = t * pps - S.scrollLeft, seen = x >= 0 && x <= S.clientWidth - LAB; pps = clamp(v, 2, 400); ($('#zoom') as HTMLInputElement).value = String(pps); renderTL(); if (seen) S.scrollLeft = Math.max(0, t * pps - x); savePrefs();
}
/** a timeline inteira na largura da janela */
const fitTL = () => { zoomTL(($('#tl').clientWidth - LAB) / (total(P) + 4.1)); $('#tl').scrollLeft = 0 };
$('#zoom').addEventListener('input', e => { pps = +(e.target as HTMLInputElement).value; renderTL(); savePrefs() });
$('#trackh').addEventListener('change', e => {
  const v = (e.target as HTMLSelectElement).value;
  trackH = v === 'compact' || v === 'normal' || v === 'expanded' ? v : '';
  savePrefs(); if (P) renderTL();
});
$('#bselect').onclick = () => { shapes.stop(); setTool('select') };
$('#bblade').onclick = () => { shapes.stop(); setTool('blade') };

/* ---------- inspetor ---------- */
const opt = (o: Record<string, string>, v: any) => Object.entries(o).map(([k, l]) => `<option value="${esc(k)}"${k == v ? ' selected' : ''}>${esc(l)}</option>`).join('');
const kb = (p: string, l: string) => `<button class="kb" data-k="${p}" aria-label="${l} keyframe" title="Keyframe"><i></i></button>`;
/** limites dos sliders, na unidade mostrada. O campo ao lado aceita valores além deles. */
const RANGE: Record<string, (c: Clip) => [number, number]> = {
  x: c => c.parent ? [-P.W, P.W] : [0, P.W], y: c => c.parent ? [-P.H, P.H] : [0, P.H], w: () => [1, P.W * 1.5], h: () => [1, P.H * 1.5], size: () => [8, 500], rot: () => [-180, 180], scale: () => [0, 3], op: () => [0, 100],
  rx: () => [-180, 180], ry: () => [-180, 180], z: () => [-2000, 1000], persp: () => [200, 4000], th: () => [0, 200], thBev: () => [0, 30], ls: () => [-20, 60], ang: () => [0, 360], rad: c => [0, Math.max(1, Math.round(Math.min(c.p.w, c.p.h) / 2))], sw: () => [0, 60],
  lutMix: () => [0, 100], gExp: () => [-3, 3], gCon: () => [-100, 100], gHi: () => [-100, 100], gSh: () => [-100, 100], gTemp: () => [-100, 100], gTint: () => [-100, 100], gSat: () => [-100, 100],
  ckSim: () => [0, 100], ckSm: () => [0, 100], ckSp: () => [0, 100],
  vol: () => [0, 200], fi: c => [0, Math.min(10, c.dur)], fo: c => [0, Math.min(10, c.dur)], cT: () => [-60, 0], cR: () => [1, 20], cA: () => [0, 200], cL: () => [10, 1000], cK: () => [0, 30], cM: () => [0, 24],
  rvMix: () => [0, 100], rvRoom: () => [0, 100], rvDecay: () => [.05, 8], rvDamp: () => [0, 100], dsDrive: () => [0, 100], dsTone: () => [0, 100], dsMix: () => [0, 100],
  blur: () => [0, 60], bright: () => [0, 200], contrast: () => [0, 200], sat: () => [0, 200], hue: () => [-180, 180], gray: () => [0, 100], sepia: () => [0, 100], invert: () => [0, 100], shA: () => [0, 100], shX: () => [-100, 100], shY: () => [-100, 100], shB: () => [0, 120], shN: () => [1, 3], lh: () => [50, 300],
  mX: () => [-100, 100], mY: () => [-100, 100], mW: () => [1, 200], mH: () => [1, 200], mRot: () => [-180, 180], mRad: () => [0, 300], mFe: () => [0, 200], mbA: () => [0, 200],
  n0: () => [-1000, 1000], n1: () => [-1000, 1000], nAt: c => [0, Math.max(.1, +c.dur || 1)], nDur: c => [0, Math.max(.1, +c.dur || 1)], nDec: () => [0, 6], nPad: () => [0, 8],
  skI: () => [0, 80], skS: () => [0, 24], skX: () => [0, 200], skY: () => [0, 200], skR: () => [0, 45], skSeed: () => [1, 999], skSm: () => [0, 100],
  crL: () => [0, 90], crT: () => [0, 90], crR: () => [0, 90], crB: () => [0, 90],
  fTemp: () => [-100, 100], rgb: () => [0, 60], glow: () => [0, 100], vig: () => [0, 100], grain: () => [0, 100], sharp: () => [0, 200], post: () => [0, 100], scan: () => [0, 100], bars: () => [0, 100], ht: () => [0, 100], htS: () => [4, 64], htCol: () => [0, 100], flk: () => [0, 100], flkS: () => [0, 60],
  disp: () => [0, 120], dispS: () => [24, 300], dispSp: () => [0, 6], rip: () => [0, 80], ripS: () => [24, 200], ripSp: () => [0, 10], bulge: () => [-100, 100], swirl: () => [-100, 100], gDisp: () => [0, 140], gDispS: () => [1, 30],
  cpTLx: () => [-100, 100], cpTLy: () => [-100, 100], cpTRx: () => [-100, 100], cpTRy: () => [-100, 100], cpBLx: () => [-100, 100], cpBLy: () => [-100, 100], cpBRx: () => [-100, 100], cpBRy: () => [-100, 100],
  tPathOff: () => [-100, 100], tPathBend: () => [-100, 100], tPathW: () => [80, 2400], tPathH: () => [80, 1600],
  repN: () => [1, 30], repX: () => [-500, 500], repY: () => [-500, 500], repRot: () => [-180, 180], repSc: () => [20, 200], repOp: () => [0, 100],
  txLoopS: () => [.2, 5], txLoopA: () => [0, 200], wdS: () => [20, 200],
};
const num = (p: string, l: string, st = 1, mul = 1, anim = true) => { const r = RANGE[p]?.(cur()!); return `<div class="f n${anim ? '' : ' nk'}"><label for="i_${p}" title="Double-click to reset" data-reset="${p}">${l}</label>${r ? `<input type="range" min="${r[0]}" max="${r[1]}" step="${st}" data-p="${p}" data-mul="${mul}" aria-label="${l}">` : ''}<input id="i_${p}" type="number" step="${st}" data-p="${p}" data-mul="${mul}">${anim ? kb(p, l) : ''}</div>` };
const col = (p: string, l: string, anim = true) => `<div class="f${anim ? '' : ' w'}"><label for="i_${p}">${l}</label><input id="i_${p}" type="color" data-p="${p}">${anim ? kb(p, l) : ''}</div>`;
const chk = (p: string, l: string) => `<label class="f w"><span>${l}</span><input type="checkbox" data-p="${p}"></label>`;
const sel_ = (p: string, l: string, o: Record<string, string>, v: any) => `<div class="f w"><label for="i_${p}">${l}</label><select id="i_${p}" data-p="${p}">${opt(o, v)}</select></div>`;
const sec = (title: string, body: string, open = true) => body ? `<details class="sec" data-sec="${esc(title)}"${open ? ' open' : ''}><summary>${title}</summary>${body}</details>` : '';
const BLENDS: Record<string, string> = { normal: 'Normal', multiply: 'Multiply', screen: 'Screen', overlay: 'Overlay', darken: 'Darken', lighten: 'Lighten', 'color-dodge': 'Color dodge', 'color-burn': 'Color burn', 'soft-light': 'Soft light', 'hard-light': 'Hard light', difference: 'Difference', exclusion: 'Exclusion', hue: 'Hue', saturation: 'Saturation', color: 'Color', luminosity: 'Luminosity' };
const openSecs = new Set(['Transform', 'Fill', 'Shadow', 'Text', 'Text animation', 'In and out animation', 'Audio', 'Media', 'Person', 'Color wheels', 'Color and LUT', 'Chroma key', '3D', 'Equalizer', 'Compressor', 'Reverb', 'Distortion', 'Layer effects', 'Area', 'Mask', 'Motion blur', 'Transition', 'Data (CSV)']);
/** abas do painel: a escolhida vale para os próximos clipes que também a tenham */
let tab = 'ctl';
const TABS: [string, string][] = [['ctl', 'Controls'], ['col', 'Color'], ['fx', 'Effects'], ['au', 'Audio']];

const SPEEDS = [.5, 1, 1.25, 1.5, 2];
/** velocidade: os valores mais usados e um campo livre */
const speedHTML = (L: Clip[]) => { const v = L.every(c => !hasRamp(c) && rate(c) === rate(L[0])) ? rate(L[0]) : 0; return `<div class="f w"><label for="c_speed">Speed (x)</label><input id="c_speed" type="number" step="0.05" min="${SPEED[0]}" max="${SPEED[1]}" data-speed value="${v ? f3(v) : ''}"></div><div class="acts sm sps" role="group" aria-label="Speed">${SPEEDS.map(s => `<button data-sp="${s}" aria-pressed="${Math.abs(s - v) < 1e-3}">${s}x</button>`).join('')}</div>` };
const speedOpts = { locked, overlap, freeTrack, reparent, length: (c: Clip) => c.type === 'nest' ? nst.length(c) : c.type !== 'image' && c.media && P.media[c.media]?.dur || 1e9 };
/** muda a velocidade dos clipes selecionados. A playhead continua no mesmo instante da fala */
function speedTo(v: number) {
  const L = picks().filter(canSpeed), free = L.filter(c => !locked(c)); if (!free.length) { if (L.length) toast('That track is locked'); renderInsp(); return } v = clamp(v, ...SPEED);
  if (free.every(c => !hasRamp(c) && Math.abs(rate(c) - v) < 1e-6)) { renderInsp(); return } if (playing) pause();
  const c = free.find(c => t >= c.start && t <= c.start + c.dur) || free[0], u = t >= c.start && t <= c.start + c.dur ? (t - c.start) / c.dur : -1, after = t > c.start + c.dur ? t - c.start - c.dur : 0;
  const r = setSpeed(P, free.map(c => c.id), v, speedOpts);
  if (v >= 1) for (const q of r.done) if (q.p.optFlow) q.p.optFlow = false;
  eng.build(P); commit(); renderAll(); if (u >= 0 || (after && r.moved)) setTime(Math.round((u >= 0 ? c.start + u * c.dur : c.start + c.dur + after) * P.fps) / P.fps); follow();
  toast(`Speed ${f3(v)}x${r.moved ? '. The rest of the timeline moved along' : ''}${r.loose.length ? `. ${r.loose.length} other clip${r.loose.length > 1 ? 's' : ''} from the same file kept the old speed` : ''}`);
}
/** aplica ou atualiza a rampa de velocidade de um clipe preservando o trecho da mídia original */
function rampTo(c: Clip, normCurve: Key[] | null) {
  if (lockMsg(c)) { renderInsp(); return }
  if (playing) pause();
  const u = t >= c.start && t <= c.start + c.dur ? (t - c.start) / Math.max(1e-6, c.dur) : -1, after = t > c.start + c.dur ? t - c.start - c.dur : 0;
  if (normCurve) openSecs.add('Speed ramp');
  const r = setRamp(P, [c.id], normCurve, speedOpts);
  eng.build(P); commit(); renderAll();
  if (u >= 0 || (after && r.moved)) setTime(Math.round((u >= 0 ? c.start + u * c.dur : c.start + c.dur + after) * P.fps) / P.fps);
  follow(); graph.sync(); ramp.draw();
}

const txtIn = (p: string, l: string) => `<div class="f w"><label for="i_${p}">${l}</label><input id="i_${p}" data-p="${p}" maxlength="32" spellcheck="false" autocomplete="off"></div>`;
function counterBody(c: Clip) {
  const hint = '<p class="hint">The number replaces the text while this is on. Font, size, color and alignment stay. Times are seconds from the start of this clip.</p>';
  if (!c.p.num) return chk('num', 'On') + hint;
  return chk('num', 'On') + num('n0', 'Start', .01, 1, false) + num('n1', 'End', .01, 1, false)
    + sel_('nWay', 'Direction', { up: 'Ascending', down: 'Descending' }, c.p.nWay)
    + num('nAt', 'Start time (s)', .01, 1, false) + num('nDur', 'Duration (s)', .01, 1, false)
    + num('nDec', 'Decimals', 1, 1, false)
    + sel_('nDot', 'Decimal mark', { '.': 'Dot (125.45)', ',': 'Comma (125,45)' }, c.p.nDot)
    + sel_('nThou', 'Thousands', { '': 'None', ',': 'Comma', '.': 'Dot', ' ': 'Space' }, c.p.nThou)
    + txtIn('nPre', 'Prefix') + txtIn('nSuf', 'Suffix') + num('nPad', 'Leading zeros', 1, 1, false)
    + sel_('nEase', 'Easing', EASES, c.p.nEase)
    + '<p class="hint" id="cntnow"></p>' + hint;
}
function shakeBody(c: Clip) {
  const hint = c.type === 'fx'
    ? '<p class="hint">Shakes the elements on the tracks below, inside this area. This layer stays put. The same frame always lands on the same offset. Shake at 0 removes the position offset. Shake speed at 0 holds one offset.</p>'
    : '<p class="hint">The same frame always lands on the same offset. Shake at 0 leaves the clip on its position. Shake speed at 0 holds one offset. The offset adds to position and rotation, and it follows parents and 3D.</p>';
  if (!c.p.skOn) return chk('skOn', 'Enable shake') + hint;
  return chk('skOn', 'Enable shake') + num('skI', 'Shake') + num('skS', 'Shake speed', .1) + num('skX', 'Horizontal %', 1, 100) + num('skY', 'Vertical %', 1, 100) + num('skR', 'Rotation', .1)
    + num('skSeed', 'Seed', 1, 1, false) + num('skSm', 'Smoothing %', 1, 100, false) + chk('skMb', 'Motion blur') + '<p class="hint" id="sknow"></p>' + hint;
}
let exprPick = 'x';
function procBody(c: Clip) {
  const list = c.proc || [];
  const kindOpts = opt({ '': '+ Add behavior…', ...Object.fromEntries(Object.entries(PROC_KINDS).map(([k, v]) => [k, v.label])) }, '');
  const cards = list.map((it, idx) => {
    const m = PROC_KINDS[it.kind];
    return `<div class="proc-card" data-pi="${idx}">
      <div class="proc-hd"><label><input type="checkbox" data-pf="on" data-pi="${idx}"${it.on !== false ? ' checked' : ''}> <b>${esc(m.label)}</b></label><button type="button" class="ib" data-pdel="${idx}" title="Remove">×</button></div>
      <div class="f n nk"><label>Speed</label><input type="range" min="-5" max="5" step="0.05" value="${it.speed}" data-pf="speed" data-pi="${idx}"><input type="number" step="0.05" value="${it.speed}" data-pf="speed" data-pi="${idx}"></div>
      <div class="f n nk"><label>${esc(m.ampLabel)}</label><input type="range" min="${it.kind === 'spin' ? -1 : 0}" max="${m.ampMax}" step="${it.kind === 'spin' ? 2 : 1}" value="${it.amp}" data-pf="amp" data-pi="${idx}"><input type="number" step="1" value="${it.amp}" data-pf="amp" data-pi="${idx}"></div>
      <div class="f n nk"><label>Phase</label><input type="range" min="0" max="1" step="0.02" value="${it.phase}" data-pf="phase" data-pi="${idx}"><input type="number" step="0.02" value="${it.phase}" data-pf="phase" data-pi="${idx}"></div>
      ${m.hasAxis ? `<div class="f w"><label>Axis</label><select data-pf="axis" data-pi="${idx}">${opt({ x: 'Horizontal (X)', y: 'Vertical (Y)', both: 'Both (X & Y)' }, it.axis || 'y')}</select></div>` : ''}
    </div>`;
  }).join('');
  const exMap = c.expr || {};
  const propOpts = Object.entries(EXPR_PROPS).map(([k, l]) => `<option value="${k}"${k === exprPick ? ' selected' : ''}>${esc(l)}${exMap[k] ? ' •' : ''}</option>`).join('');
  const curEx = exMap[exprPick] || '';
  const err = checkExpr(curEx);
  const activeCount = Object.keys(exMap).length;
  return `<div class="f w"><label for="procadd">Behaviors</label><select id="procadd">${kindOpts}</select></div>${cards}`
    + `<div class="expr-box"><div class="f w"><label for="exprp">Expression${activeCount ? ` (${activeCount})` : ''}</label><select id="exprp">${propOpts}</select></div>`
    + `<input id="expri" class="code" type="text" value="${esc(curEx)}" placeholder="e.g. val + sin(t * 4) * 40" spellcheck="false" autocomplete="off">`
    + `<div class="expr-st ${err ? 'bad' : curEx ? 'ok' : ''}">${err ? esc(err) : curEx ? 'Valid expression' : 'Vars: t, T, dur, fps, val, p · sin, cos, wiggle, noise, mix, clamp'}</div>`
    + `<div class="acts sm"><button type="button" data-exex="val + sin(t * 4) * 40">Sine wave</button><button type="button" data-exex="val + wiggle(3, 25)">Wiggle</button><button type="button" data-exex="val + t * 90">Linear</button><button type="button" id="exprclr">Clear</button></div></div>`;
}
function textAnimBody(c: Clip, pres: Record<string, string>) {
  const comboOpts = opt({ '': 'Choose…', ...Object.fromEntries(Object.entries(TEXT_COMBOS).map(([k, v]) => [k, v.label])) }, '');
  const wd = c.p.wdAnim || '', lp = c.p.txLoop || '';
  const needsPunch = ['pop', 'bounce', 'pill', 'single', 'glow'].includes(wd);
  const mates = capMates(c).length;
  return `<div class="f w"><label for="txcom">Preset</label><select id="txcom" data-txcom>${comboOpts}</select></div>`
    + `<div class="f w"><label for="a_in">In</label><div class="two"><select id="a_in" data-a="inA">${opt(pres, c.inA.k)}</select><input type="number" step="0.1" min="0.05" data-ad="inA" value="${c.inA.d}" aria-label="In duration"></div></div>`
    + `<div class="f w"><label for="a_out">Out</label><div class="two"><select id="a_out" data-a="outA">${opt(pres, c.outA.k)}</select><input type="number" step="0.1" min="0.05" data-ad="outA" value="${c.outA.d}" aria-label="Out duration"></div></div>`
    + sel_('txLoop', 'Loop', TEXT_LOOPS, lp)
    + (lp ? num('txLoopS', 'Loop speed', .1, 1, false) + num('txLoopA', 'Loop intensity %', 5, 100, false) : '')
    + sel_('wdAnim', 'Per-word', WORD_ANIMS, wd)
    + (wd ? (wd !== 'fadeWord' ? col('wdCol', 'Highlight color', false) : '') + (wd === 'pill' ? col('wdBg', 'Box color', false) : '') + (needsPunch ? num('wdS', 'Word punch %', 5, 100, false) : '') : '')
    + (wd ? `<p class="hint">${c.words?.length ? 'Synced to Whisper word timings.' : 'Timed across the clip duration, word by word. Whisper captions sync to exact speech.'}</p>` : '')
    + `<div class="acts sm"><button type="button" id="txazero">Reset</button>${mates ? '<button type="button" id="txaall">Apply to whole track</button>' : ''}</div>`;
}
function renderInsp() {
  const I = $('#insp'), c = cur(); updMB();
  if (!c) { renderProject(); return }
  const many = picks().length; if (many > 1) { I.dataset.at = ''; I.innerHTML = `<h3>${many} clips selected</h3><p class="hint">Drag any of them to move them all, on the timeline or on the preview. ⇧ click adds or removes a clip.</p>${picks().some(canSpeed) ? speedHTML(picks().filter(canSpeed)) : ''}<div class="acts"><button id="idup">Duplicate forward</button><button id="idupl">Duplicate to layer</button><button id="idel">Delete</button></div>`; return }
  const tx = c.type === 'text', md = isMedia(c), au = c.type === 'audio', nu = c.type === 'null', shp = SHAPES.has(c.type), ne = c.type === 'nest', same = ne ? nst.count(c.nest!) : 0;
  const pres = Object.fromEntries(Object.entries(PRESETS).filter(([k]) => c.type === 'fx' ? ['none', 'fade', 'blurIn', 'wipe', 'pop'].includes(k) : !TEXT_ONLY_PRESETS.has(k) || tx));
  const parents = [...P.clips].filter(o => o !== c && !isDesc(P, o, c) && o.type !== 'audio' && o.type !== 'fx').sort((a, b) => b.track - a.track);
  const nKids = P.clips.filter(o => o.parent === c.id).length;
  const lay = c.type === 'fx', has = { ctl: !au, col: md || lay, fx: !au && !nu, au: au || ne || c.type === 'video' } as Record<string, boolean>, T: Record<string, string> = { ctl: '', col: '', fx: '', au: '' };
  const on = has[tab] ? tab : au ? 'au' : 'ctl', head = `<h3>${esc(TYPES[c.type])}</h3><div class="f w"><label for="c_name">Name</label><input id="c_name" data-c="name"></div>`;
  let d3 = '', h = `
  <div class="f w"><label for="c_start">Start (s)</label><input id="c_start" type="number" step="0.1" min="0" data-c="start"></div>
  <div class="f w"><label for="c_dur">Duration (s)</label><input id="c_dur" type="number" step="0.1" min="0.05" data-c="dur"></div>`;
  if (canSpeed(c)) {
    const flowOn = c.type === 'video' && api.hasLocalAi();
    const fk = flowOn ? flowKey(c) : null, readyFlow = !!(fk && flowCache.has(fk)), busyFlow = flowRun?.id === c.id;
    const flowHint = busyFlow ? `Generating optical flow… ${flowRun!.pct}%`
      : c.p.optFlow && readyFlow ? 'Optical flow ready (2× frames). Preview and export use the same smooth frames.'
      : c.p.optFlow ? 'Optical flow enabled. Click Build optical flow if the clip was trimmed.'
      : api.isWin() ? 'Uses a local RIFE AI model to synthesize intermediate frames for smooth 0.5x slow motion.'
      : 'Uses Apple Vision to synthesize intermediate frames for smooth 0.5x slow motion.';
    h += speedHTML([c]) + (rate(c) !== 1 || hasRamp(c) ? chk('vari', 'Change pitch') : '')
      + (flowOn ? `<label class="f w"><span>Optical flow (0.5x)</span><input type="checkbox" id="optflow"${c.p.optFlow ? ' checked' : ''}></label>`
        + (busyFlow ? `<div class="acts sm"><button type="button" id="ofstop">Cancel</button></div>` : c.p.optFlow && !readyFlow ? `<div class="acts sm"><button type="button" id="ofbuild">Build optical flow</button></div>` : '')
        + `<p class="hint" id="ofstat">${flowHint}</p>` : '')
      + (c.type === 'video' || c.type === 'audio' ? `<div class="acts sm">${c.type === 'video' ? '<button type="button" id="cfreeze" title="Insert a 2s frozen frame at the playhead">Freeze frame</button><button type="button" id="cextend" title="Extend the last frame by 2s (drag edge for any length)">Extend frame</button>' : ''}<button type="button" id="crev"${revBusy === c.id ? ' disabled' : ''}>${revBusy === c.id ? 'Reversing…' : 'Reverse'}</button></div>` : '')
      + sec('Speed ramp', rampHTML(c), openSecs.has('Speed ramp'));
  }
  if (ne) h += `<div class="acts"><button id="nopen" class="pri">Open nest</button><button id="nun">Unnest</button></div>${same > 1 ? `<p class="hint">${same} clips share this nest: what you change inside shows up in all of them.</p><div class="acts sm"><button id="nown">Make this one independent</button></div>` : ''}`;
  if (!au && !lay) h += `<div class="f w"><label for="c_par">Parent</label><select id="c_par" data-par><option value="">None</option>${parents.map(o => `<option value="${esc(o.id)}"${o.id === c.parent ? ' selected' : ''}>${esc(o.name)} · V${o.track + 1}</option>`).join('')}</select></div>
  ${nKids ? `<p class="hint">Parent of ${nKids} ${nKids > 1 ? 'clips' : 'clip'}: moving, rotating or scaling this one carries ${nKids > 1 ? 'them' : 'it'} along.</p>` : ''}${c.parent ? '<p class="hint">X and Y are relative to the center of the parent.</p>' : ''}`;
  if (au) T.au = h; else T.ctl = h; h = '';
  if (tx) h += sec('Text', `<textarea id="i_text" data-p="text" aria-label="Text"></textarea><p class="hint">Use {{column}} to pull values from the CSV spreadsheet.</p>
    <div class="f w"><label for="i_font">Font</label><button id="i_font" class="fontb" aria-haspopup="listbox"><span>${esc(c.p.font)}</span></button></div>
    <div class="f w"><label for="i_weight">Weight</label><select id="i_weight" data-p="weight">${Object.entries(fonts.weights(c.p.font, c.p.weight)).map(([k, l]) => `<option value="${+k}"${+k === c.p.weight ? ' selected' : ''}>${l}</option>`).join('')}</select></div>
    ${chk('ital', 'Italic')}${chk('upper', 'Uppercase')}
    ${capMates(c).length ? `<div class="acts sm"><button id="capfit" title="The other captions on this track take this position and scale">Match all captions</button><button id="capup" aria-pressed="${[c, ...capMates(c)].every(o => o.p.upper)}" title="Uppercase on every caption of this track">ALL CAPS</button></div>` : ''}
    ${sel_('align', 'Alignment', { left: 'Left', center: 'Center', right: 'Right' }, c.p.align)}
    ${num('ls', 'Spacing')}${num('lh', 'Line height %', 1, 100, false)}`, openSecs.has('Text'));
  if (tx) h += sec('Text path', sel_('tPath', 'Path', TPATH_MODES, c.p.tPath || '')
    + (c.p.tPath ? num('tPathOff', 'Offset %', .5)
      + (c.p.tPath === 'arc' || c.p.tPath === 'wave' ? num('tPathBend', 'Curve / Bend', 1) : '')
      + (c.p.tPath !== 'custom' ? num('tPathW', 'Path width', 10, 1, false) + num('tPathH', 'Path height', 10, 1, false) : '')
      + chk('tPathFlip', 'Flip direction') : '')
    + `<div class="acts sm"><button type="button" id="tpdraw">Draw custom path</button>${c.p.tPath === 'custom' && c.p.tPathData ? '<button type="button" id="tpedit">Edit path points</button>' : ''}${c.p.tPath ? '<button type="button" id="tpzero">Reset</button>' : ''}</div>`
    + '<p class="hint">Flows the text along an arc, circle, wave, or a custom Bézier curve. Animate Offset % to slide text along the curve.</p>', openSecs.has('Text path'));
  if (tx) h += sec('Text animation', textAnimBody(c, pres), openSecs.has('Text animation'));
  if (tx) h += sec('Counter', counterBody(c), openSecs.has('Counter'));
  if (lay) h += sec('Area', `<p class="hint">The effects change everything on the tracks below, inside this area.</p>` + sel_('area', 'Shape', { rect: 'Rectangle', ellipse: 'Ellipse' }, c.p.area) + num('x', 'X') + num('y', 'Y') + num('w', 'Width') + num('h', 'Height') + num('rot', 'Rotation') + (c.p.area === 'ellipse' ? '' : num('rad', 'Corners')) + '<div class="acts sm"><button id="lfull">Cover the whole frame</button></div>', openSecs.has('Area'));
  else if (!au) h += sec('Transform', num('x', 'X') + num('y', 'Y') + (tx ? num('size', 'Size') : ne ? '' : num('w', 'Width') + num('h', 'Height')) + num('rot', 'Rotation') + num('scale', 'Scale', .05) + (nu ? '' : num('op', 'Opacity %', 1, 100)), openSecs.has('Transform'));
  if (shp || tx) h += sec('Fill', `${sel_('ftype', 'Type', { solid: 'Solid color', linear: 'Linear gradient', radial: 'Radial gradient', conic: 'Conic gradient' }, c.p.ftype)}
    ${col('fill', c.p.ftype === 'solid' ? 'Color' : 'Color 1')}${c.p.ftype !== 'solid' ? (c.p.use3 ? col('fill3', 'Middle color') : '') + col('fill2', c.p.use3 ? 'End color' : 'Color 2') + chk('use3', 'Three colors') : ''}${['linear', 'conic'].includes(c.p.ftype) ? num('ang', 'Angle') : ''}
    ${c.type === 'path' ? chk('nofill', 'Outline only') + `<label class="f w"><span>Closed shape</span><input type="checkbox" data-closed${(c.p.path || []).every((q: any) => q.c) ? ' checked' : ''}></label>` : ''}
    ${`<div class="f w"><label for="i_stroke">Outline</label><input id="i_stroke" type="color" data-p="stroke"></div>` + num('sw', 'Thickness', 1, 1, false)}
    ${c.type === 'rect' || c.type === 'line' ? num('rad', 'Corners') : ''}
    ${shp && c.type !== 'line' ? '<div class="acts"><button id="inodes">Edit points</button></div>' : ''}`, openSecs.has('Fill'));
  if (shp) h += sec('Repeater', num('repN', 'Copies', 1, 1, false)
    + ((+c.p.repN || 1) > 1 ? `<div class="f w"><label>Order</label><div class="acts sm" style="margin:0"><button type="button" data-repord="behind" aria-pressed="${c.p.repOrder !== 'front'}">Behind</button><button type="button" data-repord="front" aria-pressed="${c.p.repOrder === 'front'}">In front</button></div></div>`
      + num('repX', 'Offset X') + num('repY', 'Offset Y') + num('repRot', 'Rotation (°)', .5) + num('repSc', 'Scale %', 1, 100) + num('repOp', 'End opacity %', 1, 100)
      + '<div class="acts sm"><button type="button" id="repzero">Reset</button></div>' : '')
    + '<p class="hint">Clones the shape with cumulative offset, rotation, scale, and opacity falloff — great for rings, spirals, and grids.</p>', openSecs.has('Repeater'));
  if (!au && !lay && !nu) h += sec('Shadow', `<label class="f w"><span>On</span><input type="checkbox" id="shon"${c.p.shA > 0 ? ' checked' : ''}></label>` + (c.p.shA > 0 ? num('shA', 'Opacity %', 1, 100, false) + num('shX', 'Offset X', 1, 1, false) + num('shY', 'Offset Y', 1, 1, false) + num('shB', 'Blur', 1, 1, false) + num('shN', 'Density', 1, 1, false) + col('shC', 'Color', false) : ''), openSecs.has('Shadow'));
  if (md) h += sec('Media', sel_('fit', 'Fit', { cover: 'Fill (crops)', contain: 'Fit inside', fill: 'Stretch' }, c.p.fit)
    + num('rad', 'Corners')
    + `<div class="f w"><label for="i_stroke">Outline</label><input id="i_stroke" type="color" data-p="stroke"></div>` + num('sw', 'Thickness', 1, 1, false)
    + num('crL', 'Left %', 1, 100, false) + num('crT', 'Top %', 1, 100, false) + num('crR', 'Right %', 1, 100, false) + num('crB', 'Bottom %', 1, 100, false)
    + `<div class="acts sm"><button id="crped" aria-pressed="${inCrop(c)}">Crop</button><button id="crzero">Reset</button></div><p class="hint">Cuts the edges. On the preview, drag an edge to crop and drag inside to move the window.</p>`
    + `<div class="acts sm"><button type="button" id="cup2"${upBusy === c.id ? ' disabled' : ''}>${upBusy === c.id ? 'Upscaling…' : 'Upscale 2×'}</button><button type="button" id="cup4"${upBusy === c.id ? ' disabled' : ''}>Upscale 4×</button></div>`, openSecs.has('Media'));
  if ((c.type === 'video' || c.type === 'image') && api.hasLocalAi()) h += sec('Person', `<div class="f w"><label for="cutq">Quality</label><select id="cutq">${opt({ fast: 'Fast', balanced: 'Balanced', accurate: 'Accurate' }, c.p.cutQ || 'balanced')}</select></div>
    <div class="acts sm"><button id="cutgo" title="Click again to cancel">Make mask</button></div>
    <label class="f w"><span>Show only the person</span><input type="checkbox" id="cuton" disabled></label>
    <p class="hint">${api.isWin()
      ? (c.type === 'image' ? 'Offline AI model. Pick a quality, then make one mask for this picture. Lengthening the clip does not build it again. Avantik stores a small mask, not a second picture. Fast is the quickest. Accurate keeps more hair and is slower. Preview and export use the same mask.' : 'Offline AI model. Pick a quality, then make the mask for the part of the file this clip uses. Extending the clip builds the new part. Avantik stores a small mask, not a second video. Fast is the quickest. Accurate keeps more hair and is slower. Preview and export use the same mask.')
      : (c.type === 'image' ? 'Uses Apple Vision. Pick a quality, then make one mask for this picture. Lengthening the clip does not build it again. Avantik stores a small mask, not a second picture. Fast is the quickest. Accurate keeps more hair and is slower. Preview and export use the same mask.' : 'Uses Apple Vision. Pick a quality, then make the mask for the part of the file this clip uses. Extending the clip builds the new part. Avantik stores a small mask, not a second video. Fast is the quickest. Accurate keeps more hair and is slower. Preview and export use the same mask.')}</p>`, openSecs.has('Person'));
  if (!au && !nu) {
    const K = c.p.mask, lib = K === 'path' ? LIB.findIndex(l => JSON.stringify(normPath(parsePath(l[1])).path) === JSON.stringify(c.p.mPath)) : -1, v = lib >= 0 ? 'lib:' + lib : K;
    if (!lay) h += sec('Motion blur', chk('mb', 'On') + num('mbA', 'Amount %', 5, 100, false) + '<p class="hint">Blurs this clip while it moves, turns or changes size. 100% is a 180° camera shutter.</p>', openSecs.has('Motion blur'));
    if (!lay && canShake(c.type)) h += sec('Shake', shakeBody(c), openSecs.has('Shake'));
    if (!lay) h += sec('Procedural animation', procBody(c), openSecs.has('Procedural animation'));
    const trk = c.type === 'text' || c.type === 'nest' || !api.hasLocalAi() ? '' : trackRun?.id === c.id ? `<div class="acts sm"><button id="trkstop" title="Click to cancel">Tracking… ${trackRun.pct}%</button></div>`
      : `<div class="acts sm"><button data-trk="face">Track face</button>${K ? '<button data-trk="object">Track object</button>' : ''}</div><label class="f w"><span>Mask size follows</span><input type="checkbox" id="trksize"${trackSize ? ' checked' : ''}></label><p class="hint">Moves the mask with the video and writes keyframes. Track face finds the face nearest to the mask. Track object follows what is inside the mask at the playhead.</p>`;
    h += sec('Mask', `<div class="f w"><label for="mkt">Shape</label><select id="mkt" data-mkt>${opt({ '': 'None', rect: 'Rectangle', ellipse: 'Circle', ...(K === 'path' && lib < 0 ? { path: 'Custom' } : {}), draw: 'Draw my own…' }, v)}<optgroup label="Library">${LIB.map((l, i) => `<option value="lib:${i}"${i === lib ? ' selected' : ''}>${esc(l[0])}</option>`).join('')}</optgroup></select></div>`
      + (K ? `<div class="acts sm" style="margin-top:0"><button id="mked" aria-pressed="${inMask(c)}">Adjust on preview</button>${K === 'path' ? '<button id="mkpt">Edit points</button>' : ''}<button id="mkfit">${lay ? 'Cover the layer' : 'Cover the clip'}</button></div>` + num('mX', 'X %') + num('mY', 'Y %') + num('mW', 'Width %') + num('mH', 'Height %') + num('mRot', 'Rotation') + (K === 'rect' ? num('mRad', 'Corners') : '') + num('mFe', 'Feather') + chk('mInv', 'Invert') : `<p class="hint">${lay ? 'The effects change only what is inside the shape.' : 'Shows only the part of the clip inside the shape.'}</p>`) + trk, openSecs.has('Mask'));
    if (!lay) {
      const matteOpts: Record<string, string> = { '-1': 'None' };
      for (let i = P.tracks - 1; i >= 0; i--) {
        if (i === c.track) continue;
        const tn = P.vt[i]?.name;
        matteOpts[String(i)] = `V${i + 1}${tn ? ` · ${tn}` : ''}`;
      }
      const tmCur = c.p.tmTrack >= 0 ? String(c.p.tmTrack) : '-1';
      h += sec('Track matte', sel_('tmTrack', 'Matte track', matteOpts, tmCur)
        + (c.p.tmTrack >= 0 ? sel_('tmMode', 'Matte mode', TM_MODES, c.p.tmMode || '') : '')
        + '<p class="hint">Uses another video track’s transparency (Alpha) or brightness (Luma) to reveal or hide this clip. Clips on the matte track hide automatically.</p>', openSecs.has('Track matte'));
      h += sec('Corner pin', `<label class="f w"><span>Show pins</span><input type="checkbox" id="pinshow"${inPin(c) ? ' checked' : ''}></label>`
        + num('cpTLx', 'Top-left X %', .5) + num('cpTLy', 'Top-left Y %', .5)
        + num('cpTRx', 'Top-right X %', .5) + num('cpTRy', 'Top-right Y %', .5)
        + num('cpBLx', 'Bottom-left X %', .5) + num('cpBLy', 'Bottom-left Y %', .5)
        + num('cpBRx', 'Bottom-right X %', .5) + num('cpBRy', 'Bottom-right Y %', .5)
        + '<div class="acts sm"><button type="button" id="pinzero">Reset</button></div>'
        + '<p class="hint">Pins each of the four corners independently for perspective warps and screen replacements. Turn Show pins on to drag the four corners on the preview. All corners accept keyframes.</p>', openSecs.has('Corner pin'));
    }
  }
  if (!au && !lay) {
    const top = topOf(P, c), child = top !== c;
    d3 = sec('3D', `<div class="acts sm" style="margin-top:0"><button data-d3="tilt">Tilted card</button><button data-d3="spin">360° spin</button><button data-d3="sway">Sway</button><button data-d3="push">Push in</button><button data-d3="zero">Reset</button></div>`
      + num('ry', 'Turn (Y)') + num('rx', 'Tilt (X)') + num('z', 'Depth', 10) + (child ? `<p class="hint">The perspective comes from ${esc(top.name)}, at the top of the parent chain.</p>` : num('persp', 'Distance', 50) + sel_('pvo', 'Vanishing point', { self: 'Object center', comp: 'Frame center' }, c.p.pvo) + '<p class="hint">Camera distance: the smaller it is, the stronger the perspective.</p>')
      + (nu ? '<p class="hint">Parent clips to this null, then turn it or push it in: it works like a camera.</p>' : ne ? '' : num('th', 'Thickness', 1, 1, false) + num('thBev', 'Bevel', .5, 1, false) + col('thC', 'Side color', false) + (shp || tx ? '<div class="acts sm" style="margin-top:0"><button type="button" id="thmatch">Match fill color</button></div>' : '')), openSecs.has('3D'));
  }
  T.ctl += h; h = '';
  if (md || lay) {
    const ltNow = t - c.start, inClip = ltNow >= 0 && ltNow <= c.dur;
    const kfHas = WHEEL_KEYS.some(k => !!c.kf[k]?.length);
    const kfAt = inClip && WHEEL_KEYS.some(k => keyIdx(c, k, ltNow) >= 0);
    h += sec('Color wheels', wheelsHTML(scopes?.isOn() || false, kfAt, kfHas)
      + (lay ? '<p class="hint">Grades everything on the tracks below inside this layer (video, photos, text and shapes). Preview and export use the same curve.</p>'
        : '<p class="hint">Grades shadows (Lift), midtones (Gamma) and highlights (Gain) on the GPU. Preview and export use the same grade.</p>'), openSecs.has('Color wheels'));
  }
  if (md) h += sec('Color and LUT', `<div class="f w"><label for="i_lut">LUT</label><select id="i_lut" data-p="lut">${opt({ '': 'None', ...Object.fromEntries(Object.entries(P.luts).map(([k, v]) => [k, v.name])) }, c.p.lut)}</select></div>
    <div class="acts sm" style="margin-top:0"><button id="lutadd">Load .cube…</button></div>` + (c.p.lut ? num('lutMix', 'Intensity %', 1, 100) : '')
    + num('gExp', 'Exposure', .1) + num('gCon', 'Contrast', 1, 100) + num('gHi', 'Highlights', 1, 100) + num('gSh', 'Shadows', 1, 100) + num('gTemp', 'Temperature', 1, 100) + num('gTint', 'Tint', 1, 100) + num('gSat', 'Saturation', 1, 100)
    + `${(P.media[c.media || ''] as any)?.hdr ? '<p class="hint">HDR video: exposure is applied before the conversion and recovers blown highlights.</p>' : ''}<div class="acts sm"><button id="gzero">Reset color</button><button id="gall">Apply to the whole track</button></div>`, openSecs.has('Color and LUT'));
  if (md) h += sec('Chroma key', chk('ckOn', 'Enable chroma key')
    + (c.p.ckOn ? col('ckCol', 'Key color', false)
      + '<div class="acts sm" style="margin-top:0"><button type="button" data-ckcol="#00b140">Green</button><button type="button" data-ckcol="#0047bb">Blue</button><button type="button" id="ckzero">Reset</button></div>'
      + num('ckSim', 'Similarity %', 1, 100) + num('ckSm', 'Smoothness %', 1, 100) + num('ckSp', 'Spill suppression %', 1, 100) : '')
    + '<p class="hint">Removes a solid background color (green screen, blue screen, or any color) on the GPU. Preview and export use the same key.</p>', openSecs.has('Chroma key'));
  T.col = h; h = '';
  if (au || ne || c.type === 'video') h += sec('Audio', `${num('vol', 'Volume %', 1, 100)}${num('fi', 'Fade in (s)', .1, 1, false)}${num('fo', 'Fade out (s)', .1, 1, false)}
    ${au || c.type === 'video' ? sel_('chMode', 'Channels', CH_MODES, c.p.chMode || '') : ''}
    ${au ? '' : `<label class="f w"><span>Muted</span><input type="checkbox" data-p="mute"${c.p.mute ? ' checked' : ''}></label>`}${au || c.type === 'video' ? `<div class="f w"><label for="normt">Normalize</label><select id="normt">${opt(Object.fromEntries(Object.entries(NORM_PRESETS).map(([k, v]) => [k, v[0]])), normTarget)}</select></div><div class="acts sm"><button type="button" id="normgo"${normBusy === c.id ? ' disabled' : ''}>${normBusy === c.id ? 'Normalizing…' : 'Normalize'}</button>${c.type === 'video' ? (c.p.mute ? '<button type="button" id="irest">Restore audio</button>' : '<button type="button" id="idet">Detach audio</button>') : ''}</div><p class="hint">Measures this clip and adjusts Volume to hit the target without clipping. Touching audio clips automatically de-click; overlapping clips on an audio track crossfade smoothly.</p>` : ''}${ne ? '<p class="hint">Applies to everything that plays inside the nest.</p>' : ''}`, openSecs.has('Audio'));
  if ((au || c.type === 'video') && api.hasLocalAi()) h += sec('Voice', sel_('voice', 'Voice', { '': 'Original sound', isolate: 'Isolate voice', remove: 'Remove voice' }, c.p.voice || '') + '<p class="hint" id="vstat"></p>', openSecs.has('Voice'));
  if (au || c.type === 'video') {
    h += sec('Equalizer', `<div class="f w"><label for="fxp">Preset</label><select id="fxp" data-fxp>${opt({ '': 'Choose…', ...Object.fromEntries(Object.entries(FX_PRESETS).map(([k, v]) => [k, v[0]])) }, '')}</select></div>` + chk('eqOn', 'On') + eqHTML, openSecs.has('Equalizer'));
    h += sec('Compressor', `<div class="f w"><label for="cpp">Preset</label><select id="cpp" data-cpp>${opt({ '': 'Choose…', ...Object.fromEntries(Object.entries(COMP_PRESETS).map(([k, v]) => [k, v[0]])) }, '')}</select></div>` + chk('cOn', 'On') + compHTML + num('cT', 'Threshold (dB)', 1, 1, false) + num('cR', 'Ratio (x:1)', .5, 1, false) + num('cA', 'Attack (ms)', 1, 1, false) + num('cL', 'Release (ms)', 10, 1, false) + num('cK', 'Knee (dB)', 1, 1, false) + num('cM', 'Gain (dB)', .5, 1, false)
      + '<p class="hint">Turns down whatever goes over the threshold; gain brings everything back up.</p>', openSecs.has('Compressor'));
    h += sec('Reverb', chk('rvOn', 'On') + num('rvMix', 'Mix %', 1, 100, false) + num('rvRoom', 'Room size %', 1, 100, false) + num('rvDecay', 'Decay (s)', .1, 1, false) + num('rvDamp', 'Damping %', 1, 100, false)
      + '<p class="hint">Mix at 0 leaves the sound unchanged. The room keeps ringing after the clip ends, for the decay time. Preview and export use the same reverb.</p>', openSecs.has('Reverb'));
    h += sec('Distortion', chk('dsOn', 'On') + num('dsDrive', 'Drive %', 1, 100, false) + num('dsTone', 'Tone %', 1, 100, false) + num('dsMix', 'Mix %', 1, 100, false)
      + '<p class="hint">Drive at 0, or mix at 0, leaves the sound unchanged. The wet path is limited so it does not get louder than the dry sound.</p><div class="acts sm"><button id="fxall">Apply the sound effects to the whole track</button></div>', openSecs.has('Distortion'));
  }
  T.au += h; h = '';
  if (lay) {
    h = `<div class="f w"><label for="lpre">Preset</label><select id="lpre" data-lpre>${opt({ '': 'Choose…', ...Object.fromEntries(Object.entries(LAYERS).map(([k, v]) => [k, v[0]])) }, '')}</select></div>`
      + sec('Layer effects', num('op', 'Intensity %', 1, 100) + num('blur', 'Blur') + num('sharp', 'Sharpen %', 1, 100) + num('glow', 'Glow %', 1, 100) + num('rgb', 'RGB split') + num('ht', 'Halftone %', 1, 100) + num('htS', 'Dot size', 1, 1) + num('htCol', 'Halftone color %', 1, 100) + num('flk', 'Flicker %', 1, 100) + num('flkS', 'Flicker speed', .5)
        + num('disp', 'Turbulent displace') + num('dispS', 'Displace size') + num('dispSp', 'Displace speed', .1)
        + num('rip', 'Ripple') + num('ripS', 'Ripple size') + num('ripSp', 'Ripple speed', .2)
        + num('bulge', 'Bulge / Fisheye %', 1, 100) + num('swirl', 'Swirl / Vortex %', 1, 100)
        + num('gDisp', 'Glitch displace') + num('gDispS', 'Glitch speed', 1)
        + num('post', 'Posterize %', 1, 100) + num('vig', 'Vignette %', 1, 100) + num('grain', 'Grain %', 1, 100) + num('scan', 'Scanlines %', 1, 100) + num('bars', 'Cinema bars %', 1, 100)
        + num('bright', 'Brightness %', 1, 100) + num('contrast', 'Contrast %', 1, 100) + num('sat', 'Saturation %', 1, 100) + num('fTemp', 'Temperature', 1, 100) + num('hue', 'Hue (°)') + num('gray', 'Grayscale %', 1, 100) + num('sepia', 'Sepia %', 1, 100) + num('invert', 'Invert %', 1, 100) + '<div class="acts sm"><button id="lzero">Reset effects</button></div>', openSecs.has('Layer effects'))
      + sec('Shake', shakeBody(c), openSecs.has('Shake'));
  } else if (!au && !nu) {
    h += sec('Effects and filters', num('blur', 'Blur') + num('bright', 'Brightness %', 1, 100) + num('contrast', 'Contrast %', 1, 100) + num('sat', 'Saturation %', 1, 100) + num('hue', 'Hue (°)') + num('gray', 'Grayscale %', 1, 100) + num('sepia', 'Sepia %', 1, 100) + num('invert', 'Invert %', 1, 100) + num('flk', 'Flicker %', 1, 100) + num('flkS', 'Flicker speed', .5)
      + sel_('blend', 'Blend mode', BLENDS, c.p.blend), openSecs.has('Effects and filters'));
  }
  T.fx += h; h = '';
  const trSec = !au ? sec('Transition', `<div class="f w"><label for="tr_k">Type</label><div class="two"><select id="tr_k" data-tr>${opt({ '': 'None', ...TRANS }, c.trans?.k || '')}</select><input type="number" step="0.1" min="0.05" max="4" data-trd value="${c.trans?.d ?? .45}" aria-label="Transition duration"></div></div><p class="hint">Plays across the cut with the clip before this one on the same track. The sound cuts at the edit.</p>`, openSecs.has('Transition')) : '';
  if (!au && !nu) {
    if (!tx) h += sec('In and out animation', `<div class="f w"><label for="a_in">In</label><div class="two"><select id="a_in" data-a="inA">${opt(pres, c.inA.k)}</select><input type="number" step="0.1" min="0.05" data-ad="inA" value="${c.inA.d}" aria-label="In duration"></div></div>
    <div class="f w"><label for="a_out">Out</label><div class="two"><select id="a_out" data-a="outA">${opt(pres, c.outA.k)}</select><input type="number" step="0.1" min="0.05" data-ad="outA" value="${c.outA.d}" aria-label="Out duration"></div></div>`, openSecs.has('In and out animation'));
    h += trSec + d3;
    if (!lay) h += sec('Extra CSS', `<textarea class="code" id="i_css" data-p="css" placeholder="e.g. border-radius: 40px; outline: 4px solid white;"></textarea><p class="hint">CSS declarations applied to the element. Anything Chrome can draw works.</p>`, openSecs.has('Extra CSS'));
  }
  T.ctl += nu ? d3 + trSec : h;
  const tabs = TABS.filter(([k]) => has[k]);
  I.innerHTML = head + (tabs.length > 1 ? `<div class="tabs" role="tablist">${tabs.map(([k, l]) => `<button role="tab" id="tab_${k}" data-tab="${k}" aria-selected="${k === on}" aria-controls="tabp"${k === on ? '' : ' tabindex="-1"'}>${l}</button>`).join('')}</div>` : '')
    + `<div class="body" id="tabp" role="tabpanel">${T[on]}</div><div id="kfsec"></div><div class="acts"><button id="idup">Duplicate forward</button><button id="idupl">Duplicate to layer</button><button id="idel">Delete</button></div>`;
  const at = c.id + on; if (I.dataset.at !== at) { I.dataset.at = at; I.scrollTop = 0 }
  const sh = $('#shon') as HTMLInputElement | null; if (sh) sh.onchange = () => { c.p.shA = sh.checked ? .7 : 0; eng.touch(c); commit(); renderInsp(); draw() };
  if (cutRun?.id === c.id) { const b = $('#cutgo'); if (b) b.textContent = `Making mask… ${cutRun.pct}%` }
  armCut(c); syncInsp(); sound.draw(); ramp.draw(); wheels.draw(); voiceHint();
}
/** liga o checkbox só quando a máscara desta qualidade já existe */
function armCut(c: Clip) {
  const box = $('#cuton') as HTMLInputElement | null; if (!box) return;
  const m = c.media ? P.media[c.media] : null, q = c.p.cutQ, id = c.id;
  if (!m?.path || (q !== 'fast' && q !== 'balanced' && q !== 'accurate')) { box.disabled = true; box.checked = false; return }
  api.matteInfo(m.path, q).then((info: { segs?: { n: number }[] } | null) => {
    const b = $('#cuton') as HTMLInputElement | null; if (!b || cur()?.id !== id) return;
    const has = !!info?.segs?.length; b.disabled = !has; b.checked = has && !!c.p.cut;
  }).catch(() => { }); // sem máscara o quadro inteiro continua aparecendo
}
let cutRun: { id: string; pct: number } | null = null, cutGen = 0, fillKey = '', fillFail = '';
/** o trecho do arquivo que um clipe de vídeo com recorte ligado realmente mostra. Foto não entra: a máscara dela é um quadro só */
function cutGroups() {
  const groups = new Map<string, { file: string; q: 'fast' | 'balanced' | 'accurate'; spans: { a: number; b: number }[]; id: string }>();
  for (const seq of nst.seqs()) for (const c of seq.clips) {
    if (c.type !== 'video' || !c.p.cut) continue;
    const q = c.p.cutQ; if (q !== 'fast' && q !== 'balanced' && q !== 'accurate') continue;
    const m = c.media && P.media[c.media]; if (!m?.path || !(m.dur > 0)) continue;
    const a = Math.max(0, c.srcIn || 0), b = Math.min(m.dur, (c.srcIn || 0) + c.dur * rate(c)); if (!(b > a + 1e-3)) continue;
    const k = mattePair(m.path, q), g = groups.get(k);
    if (!g) groups.set(k, { file: m.path, q, spans: [{ a, b }], id: c.id }); else g.spans.push({ a, b });
  }
  return groups;
}
function covers(info: MaskInfo, a: number, b: number) {
  const eps = 0.5 / info.fps; let t = a;
  for (const s of [...info.segs].sort((x, y) => x.t0 - y.t0)) {
    const t1 = s.t0 + s.n / info.fps; if (t1 <= t + 1e-4) continue;
    if (s.t0 > t + eps) return false; t = t1; if (t >= b - eps) return true;
  }
  return t >= b - eps;
}
/** gera a máscara de pessoa do trecho que o clipe usa; o botão Make mask e o MCP passam por aqui.
 *  Não muda o clipe: quem chama liga o recorte. Texto: o motivo de não começar. true: pronta; false: cancelada */
function makeMask(c: Clip, q: CutQ): Promise<boolean> | string {
  const m = c.media ? P.media[c.media] : null, photo = c.type === 'image';
  if (!m?.path) return photo ? 'This clip has no picture' : 'This clip has no video file';
  const a = photo ? 0 : Math.max(0, c.srcIn || 0), b = photo ? 1 : Math.min(m.dur || 1e9, (c.srcIn || 0) + c.dur * rate(c));
  if (!photo && !(b > a + 1e-3)) return 'This clip has no video to mask';
  if (cutRun) { cutGen++; api.matteCancel() } // uma máscara por vez: a que estava sendo feita para
  const id = c.id, file = m.path, n = ++cutGen; fillKey = ''; fillFail = ''; cutRun = { id, pct: 0 };
  if (cur()?.id === id) { const g = $('#cutgo'); if (g) g.textContent = 'Making mask… 0%' }
  return api.matteBuild(file, q, [{ a, b }]).then((r: any) => {
    if (n !== cutGen) return false; cutRun = null;
    if (!r || r.cancelled) { if (cur()?.id === id) renderInsp(); return false }
    dropMatte(file); const info: MaskInfo = { fps: r.fps, segs: r.segs }; matteInfoCache.set(mattePair(file, q), info);
    if (!photo && !covers(info, a, b)) fillFail = mattePair(file, q) + '\0' + `${a.toFixed(3)}-${b.toFixed(3)}`; // o arquivo acabou antes: não pede o mesmo trecho de novo
    return true;
  }, (e: unknown) => { if (n !== cutGen) return false; cutRun = null; if (cur()?.id === id) renderInsp(); throw e });
}
let trackRun: { id: string; pct: number; mode: 'face' | 'object' } | null = null, trackGen = 0, trackSize = true;
export interface TrackOpts { mode: 'face' | 'object'; /** instante da timeline de onde parte */ at: number; resize?: boolean; /** folga em volta do rosto */ pad?: number; /** vídeo a seguir, quando não é o de baixo */ video?: Clip }
export interface TrackDone { /** grava os keyframes no clipe; texto: por que não deu */ write(): string | null; keys: number; video: string; /** trecho seguido e partes perdidas, em segundos da timeline */ from: number; to: number; lost: [number, number][]; miss: number }
/** segue um rosto ou o que está dentro da máscara; os botões do painel e o MCP passam por aqui.
 *  Não muda o clipe: quem chama grava. Texto: o motivo de não começar, ou de não ter achado nada. null: cancelado */
function trackMask(c: Clip, o: TrackOpts): Promise<TrackDone | string | null> | string {
  const { mode, at } = o, resize = o.resize ?? true, pad = o.pad ?? 1.5; if (at < c.start - 1e-6 || at >= c.start + c.dur - 1e-6) return 'Put the playhead inside the clip to track';
  const v = o.video || videoUnder(P, c, at); if (!v || at < v.start - 1e-6 || at >= v.start + v.dur - 1e-6) return 'There is no video under the mask at the playhead';
  const m = v.media ? P.media[v.media] : null; if (!m?.path) return 'This clip has no video file'; if (v !== c && (tilted(P, v) || tilted(P, c))) return 'Tracking does not work on clips in 3D';
  const from = mode === 'object' ? c.p.mask ? startAt(P, v, c, at) : null : undefined; if (from === null) return 'Put the mask over the object first';
  const want = c.p.mask ? maskBoxIn(P, v, c, at) : null, [a, b] = shared(v, c), srcA = srcAt(v, a - v.start), srcB = srcAt(v, b - v.start), seed = srcAt(v, at - v.start), n = ++trackGen, id = c.id, vid = v.id, media = v.media;
  trackRun = { id, pct: 0, mode }; if (cur()?.id === id) renderInsp();
  const over = () => { if (n === trackGen) { trackRun = null; if (cur()?.id === id) renderInsp() } };
  return api.trackMask(m.path, { mode, a: srcA, b: srcB, at: seed, box: from?.box }).then((r: Seen | { cancelled: true }) => {
    const mine = n === trackGen; over(); if (!mine || 'cancelled' in r) return null;
    const L = mode === 'face' ? followFace(r.boxes, Math.max(0, Math.min(r.boxes.length - 1, Math.floor(seed * r.fps + 1e-4) - r.i0)), want) : r.boxes.map(q => q[0] || null), S = steady(L); if (!S) return mode === 'face' ? 'No face was found in this part of the video' : 'The object could not be followed from this frame';
    const plan: Plan = { mode, resize, pad, from }, seen = { fps: r.fps, i0: r.i0, boxes: S as Box[] }, lost: [number, number][] = [], when = (i: number) => clamp(v.start + ((i + r.i0) / r.fps - srcAt(v, 0)) / rate(v), a, b);
    for (let i = 0; i < L.length; i++) if (!L[i]) { let j = i; while (j < L.length && !L[j]) j++; if (j - i > r.fps * .3) lost.push([f3(when(i)), f3(when(j))]); i = j }
    const D: TrackDone = { keys: 0, video: vid, from: f3(a), to: f3(b), lost, miss: L.filter(q => !q).length / L.length, write() {
      const C = byId(P, id), V = byId(P, vid); if (!C || !V || V.media !== media) return 'The clip changed while it was being tracked';
      const K = keysFor(P, V, C, seen, plan); if (!K.mX?.length) return 'The clip changed while it was being tracked';
      if (!C.p.mask) { C.p.mask = 'ellipse'; C.p.mPath = null } for (const k of TRACKED) C.kf[k] = K[k]; D.keys = TRACKED.reduce((s, k) => s + K[k].length, 0); return null;
    } }; return D;
  }, (e: unknown) => { const mine = n === trackGen; over(); if (!mine) return null; throw e });
}
function stopTrack() { trackGen++; trackRun = null; api.trackMaskStop(); renderInsp() }
api.onTrack((pct: number) => { if (!trackRun) return; trackRun.pct = pct; const b = $('#trkstop'); if (b && cur()?.id === trackRun.id) b.textContent = `Tracking… ${pct}%` });
/** gera só o que falta quando o clipe passa do trecho que a máscara já tem */
function fillMattes() {
  if (!api.hasLocalAi()) return;
  for (const [k, g] of cutGroups()) {
    const info = matteInfoCache.get(k); if (!info) continue;
    const uncovered = g.spans.filter(s => !covers(info, s.a, s.b)); if (!uncovered.length) continue;
    const key = k + '\0' + uncovered.map(s => `${s.a.toFixed(3)}-${s.b.toFixed(3)}`).join(',');
    if (key === fillKey || key === fillFail) continue;
    if (fillKey) { cutGen++; api.matteCancel() }
    fillKey = key; const n = ++cutGen; cutRun = { id: g.id, pct: 0 };
    if (cur()?.id === g.id) { const b = $('#cutgo'); if (b) b.textContent = 'Making mask… 0%' }
    api.matteBuild(g.file, g.q, uncovered).then((r: any) => {
      if (n !== cutGen) return; fillKey = ''; cutRun = null;
      if (!r || r.cancelled) { if (cur()?.id === g.id) renderInsp(); return }
      dropMatte(g.file); const next: MaskInfo = { fps: r.fps, segs: r.segs }; matteInfoCache.set(k, next);
      if (g.spans.some(s => !covers(next, s.a, s.b))) fillFail = key;
      vhost.repaint(); if (cur()?.id === g.id) renderInsp(); else draw();
    }).catch((e: unknown) => { if (n !== cutGen) return; fillKey = ''; fillFail = key; cutRun = null; showError(e, 'MED-010', g.file.split(/[\\/]/).pop()); if (cur()?.id === g.id) renderInsp() });
  }
}
const sound = makeSound({ cur, rig, media: c => { const e = eng.els.get(c.id); return e?.snd || e?.media }, playing: () => playing, commit, change: () => { eng.syncMedia(t, playing); syncInsp() } });
const ramp = makeRamp({ cur, t: () => t, fps: () => P?.fps || 30, locked, toast, setTime, apply: rampTo });
const FXK = Object.keys(FX_DEF);
/** predefinições das camadas de efeitos: nome e valores */
const LAYERS: Record<string, [string, Record<string, any>, string]> = {
  vazia: ['Blank adjustment', {}, 'none'], desfoque: ['Blur', { blur: 18 }, 'blur(3px)'], pb: ['Black and white', { gray: 1, contrast: 1.15 }, 'grayscale(1) contrast(1.15)'],
  quente: ['Warm', { fTemp: .6, sat: 1.1, contrast: 1.05 }, 'sepia(.45) saturate(1.5)'], frio: ['Cool', { fTemp: -.6, sat: .95, contrast: 1.05 }, 'hue-rotate(28deg) saturate(.75)'],
  antigo: ['Old film', { fTemp: .45, sat: .55, contrast: .92, bright: 1.05, vig: .55, grain: .4 }, 'sepia(.7) contrast(.9)'], cinema: ['Cinematic', { contrast: 1.2, sat: .85, fTemp: .12, vig: .4, grain: .15 }, 'contrast(1.3) saturate(.8)'],
  vinheta: ['Vignette', { vig: .7 }, 'brightness(.75)'], grao: ['Film grain', { grain: .5 }, 'contrast(1.2)'], brilho: ['Glow', { glow: .6 }, 'brightness(1.3) blur(1px)'],
  rgb: ['RGB split', { rgb: 14 }, 'saturate(2.5)'], neon: ['Neon', { sat: 1.7, contrast: 1.2, glow: .7, rgb: 5 }, 'saturate(2.6) contrast(1.2)'],
  tremor: ['Shake', { skOn: true, skI: 18 }, 'contrast(1.4)'],
  cintilar: ['Flicker', { flk: .65, flkS: 14 }, 'brightness(1.3) contrast(1.2)'],
  vhs: ['VHS / Retro', { rgb: 6, grain: .45, scan: .55, sat: .85, contrast: 1.1, vig: .45 }, 'contrast(1.15) saturate(.8) sepia(.2)'],
  sonho: ['Dreamy', { glow: .65, blur: 2, bright: 1.08, sat: 1.15, fTemp: .2 }, 'brightness(1.25) saturate(1.2) blur(1.5px)'],
  noir: ['Film noir', { gray: 1, contrast: 1.55, bright: .92, vig: .75, grain: .35 }, 'grayscale(1) contrast(1.7) brightness(.85)'],
  sepia: ['Sepia', { sepia: .85, contrast: 1.05, vig: .4 }, 'sepia(.9) contrast(1.05)'],
  nitidez: ['Sharpen', { sharp: .8, contrast: 1.06 }, 'contrast(1.25)'],
  cyber: ['Cyberpunk', { sat: 1.6, contrast: 1.25, hue: -22, glow: .55, rgb: 8, scan: .3 }, 'hue-rotate(-25deg) saturate(2.2) contrast(1.25)'],
  poster: ['Posterize', { post: .65, sat: 1.35, contrast: 1.2 }, 'contrast(1.8) saturate(1.6)'],
  halftone: ['Halftone', { ht: 1, htS: 12, htCol: 0 }, 'grayscale(1) contrast(2.2)'],
  halftoneC: ['Color halftone', { ht: 1, htS: 12, htCol: 1 }, 'contrast(1.8) saturate(1.8)'],
  negativo: ['Negative', { invert: 1 }, 'invert(1)'],
  barras: ['Cinema bars', { bars: .72, contrast: 1.12, sat: .92 }, 'contrast(1.2) brightness(.85)'],
  calor: ['Heat haze', { rip: 18, ripS: 56, ripSp: 3.5, fTemp: .25 }, 'saturate(1.3) contrast(1.1)'],
  agua: ['Underwater', { disp: 28, dispS: 140, dispSp: 1.4, fTemp: -.35, sat: 1.15 }, 'hue-rotate(18deg) saturate(1.25)'],
  olhoPeixe: ['Fisheye lens', { bulge: .65, vig: .35 }, 'contrast(1.15)'],
  vortice: ['Vortex swirl', { swirl: .55, sat: 1.15 }, 'saturate(1.4) contrast(1.1)'],
  rasgo: ['Glitch tear', { gDisp: 48, gDispS: 14, rgb: 8, scan: .25 }, 'contrast(1.35) saturate(1.7)'],
};
const LAYK = ['blur', 'bright', 'contrast', 'sat', 'hue', 'gray', 'sepia', 'invert', ...Object.keys(LAYER_DEF).filter(k => k !== 'area')];
function setLayer(c: Clip, k: string) {
  for (const q of LAYK) { delete c.kf[q]; c.p[q] = BASE[q] }
  for (const q of ['skI', 'skS', 'skX', 'skY', 'skR', ...WHEEL_KEYS]) delete c.kf[q];
  for (const q of WHEEL_KEYS) c.p[q] = (WHEELS_DEF as any)[q];
  c.p.skOn = false; c.p.skI = BASE.skI; c.p.skS = BASE.skS; c.p.skX = BASE.skX; c.p.skY = BASE.skY; c.p.skR = BASE.skR; c.p.skMb = BASE.skMb;
  Object.assign(c.p, LAYERS[k][1]);
}
function preset3D(c: Clip, k: string) {
  if (k === 'zero') { for (const p of ['rx', 'ry', 'z']) { delete c.kf[p]; c.p[p] = 0 } c.p.th = 0; c.p.thBev = 0; delete c.kf.persp; c.p.persp = BASE.persp }
  else if (k === 'tilt') { delete c.kf.rx; delete c.kf.ry; c.p.rx = 18; c.p.ry = -28 }
  else { const K = (a: [number, number][], e = 'smooth') => a.map(([u, v]) => ({ t: f3(u * c.dur), v, e })); if (k === 'spin') c.kf.ry = K([[0, 0], [1, 360]], 'linear'); if (k === 'sway') { c.kf.ry = K([[0, -25], [.5, 25], [1, -25]]); c.kf.rx = K([[0, 8], [.5, -8], [1, 8]]) } if (k === 'push') c.kf.z = K([[0, -600], [1, 250]], 'out') }
  eng.build(P); commit(); renderTL(); renderInsp(); draw();
  if (k === 'spin' || k === 'sway' || k === 'push') previewSpan(c.start, Math.min(c.start + c.dur, c.start + 3));
}
function renderProject() {
  const cf = Object.keys(FORMATS).find(f => FORMATS[f][0] === P.W && FORMATS[f][1] === P.H);
  const D = P.data;
  $('#insp').innerHTML = `<h3>Project</h3>
  <div class="f w"><label for="pname">Name</label><input id="pname" value="${esc(projName === 'Untitled' ? '' : projName)}" placeholder="Untitled" maxlength="120" spellcheck="false"></div>
  <p class="hint">Save and export use this name. On a saved project, renaming changes the file.</p>
  <div class="f w"><label for="pfmt">Format</label><select id="pfmt">${!cf ? `<option>${P.W}×${P.H}</option>` : ''}${Object.keys(FORMATS).map(f => `<option${f === cf ? ' selected' : ''}>${esc(f)}</option>`).join('')}</select></div>
  <div class="f w"><label for="pfps">Frames/s</label><select id="pfps">${[24, 25, 30, 50, 60].map(n => `<option${n === P.fps ? ' selected' : ''}>${n}</option>`).join('')}</select></div>
  <div class="f w"><label for="plite">Playback</label><select id="plite"><option value="auto">Real time (original)</option><option value="leve"${lite ? ' selected' : ''}>Light copies</option></select></div>
  <div class="f w"><label for="pbg">Background</label><input type="color" id="pbg" value="${esc(P.bg)}"></div>
  ${sec('Data (CSV)', D ? `<p class="hint">${esc(D.name || 'Spreadsheet')}: ${D.rows.length} rows. In text clips, use ${D.cols.slice(0, 3).map(c => '{{' + esc(c) + '}}').join(', ')}.</p>
    <div class="tbl"><table><thead><tr>${D.cols.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${D.rows.slice(0, 200).map((r, i) => `<tr data-row="${i}"${i === D.row ? ' class="on"' : ''}>${D.cols.map((_, j) => `<td>${esc(r[j] ?? '')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
    <p class="hint">Click a row to see it in the preview. Export video can make one video per row.</p><div class="acts"><button id="pcsv">Replace spreadsheet</button><button id="pcsvx">Remove</button></div>`
    : `<p class="hint">Import a spreadsheet and use {{column}} in text clips to make versions in bulk, like data-driven After Effects.</p><div class="acts"><button id="pcsv">Import CSV</button></div>`, openSecs.has('Data (CSV)'))}
  ${sec('Fonts', `<p class="hint">${api.isWin() ? 'Fonts installed on this PC, plus 12 from Google, are already in the Font field of any text clip. Import .ttf, .otf or .woff files here when they are not installed.' : 'Fonts installed on this Mac, plus 12 from Google, are already in the Font field of any text clip. Import .ttf, .otf or .woff files here when they are not installed.'}</p>
    ${(P.fonts || []).map((f, i) => `<div class="f w"><label>${esc(f.family)}</label><button data-rmfont="${i}">Remove</button></div>`).join('')}
    <div class="acts"><button id="pfont">Import font</button></div>`, openSecs.has('Fonts'))}
  ${sec('Project CSS', `<textarea class="code" id="pcss" placeholder=".clip { }  /* rules for the whole composition */">${esc(P.css || '')}</textarea>`, openSecs.has('Project CSS'))}
  ${sec('Shortcuts', `<dl class="keys"><dt>Space</dt><dd>Play and pause</dd><dt>V</dt><dd>Selection tool</dd><dt>C</dt><dd>Blade tool. Click a clip to split only that clip (⇧ click splits all tracks there)</dd><dt>S / ⇧C</dt><dd>Split the selected clips, or all clips, at the playhead</dd><dt>Q</dt><dd>Cut from the start of the clip to the playhead</dd><dt>W</dt><dd>Cut from the playhead to the end of the clip</dd><dt>Delete</dt><dd>Delete selected clips</dd><dt>⇧Delete</dt><dd>Ripple delete</dd><dt>⌘C ⌘X ⌘V</dt><dd>Copy, cut and paste clips at the playhead</dd><dt>⇧⌘C / ⇧⌘V</dt><dd>Copy and paste the look of a clip</dd><dt>⌘D / ⇧⌘D</dt><dd>Duplicate forward, or duplicate to another layer</dd><dt>⌥G / ⇧⌥G</dt><dd>Nest the selected clips, and unnest</dd><dt>Esc</dt><dd>Back to the selection tool; then clear the selection; then leave the open nest</dd><dt>⌘A</dt><dd>Select all clips</dd><dt>A / ⇧A</dt><dd>Select the clips after, or before, the playhead</dd><dt>Z</dt><dd>Detach or restore the audio of a video</dd><dt>⌥⇧K</dt><dd>Add a keyframe at the playhead</dd><dt>F7 F8 F9</dt><dd>Keyframe easing: in, out, smooth</dd><dt>G</dt><dd>Graph editor</dd><dt>⌘K</dt><dd>Search media, favorites and presets</dd><dt>⇧ click</dt><dd>Add or remove a clip from the selection</dd><dt>⌘Z / ⇧⌘Z</dt><dd>Undo and redo</dd><dt>← →</dt><dd>One frame (⇧: 1 s)</dd><dt>J K L</dt><dd>Back 1 s, pause, play (L again while playing: 2×)</dd><dt>⌘ + wheel, ⌘+ ⌘−</dt><dd>Timeline zoom</dd><dt>⇧Z</dt><dd>Fit the timeline in the window</dd><dt>⇧⌘F</dt><dd>Preview in full screen</dd><dt>P</dt><dd>Pen</dd><dt>Double-click</dt><dd>Edit the points of a shape</dd><dt>⌥ drag</dt><dd>Move without snapping</dd></dl>`, openSecs.has('Shortcuts'))}
  <p class="hint">Drop images, videos, audio, fonts, CSV spreadsheets or projects onto the window.</p>`;
}
function syncInsp() {
  const c = cur(); if (!c) return; const lt = t - c.start, inside = lt >= 0 && lt <= c.dur, A = document.activeElement;
  for (const inp of $$('#insp [data-p]') as HTMLInputElement[]) {
    if (inp === A) continue; const p = inp.dataset.p!; let v = ANIM.includes(p) ? kv(c, p, clamp(lt, 0, c.dur)) : c.p[p];
    if (inp.type === 'checkbox') { inp.checked = !!v; continue }
    if (inp.type === 'number' || inp.type === 'range') {
      v = v * (+inp.dataset.mul! || 1);
      const k = p === 'n0' || p === 'n1' ? 1e6 : p === 'nAt' || p === 'nDur' || p === 'skS' ? 1e3 : p === 'scale' || p === 'gExp' ? 100 : 10;
      v = Math.round(v * k) / k;
    }
    if (inp.value != String(v)) inp.value = v;
  }
  for (const s of $$('#insp input[type=range]') as HTMLInputElement[]) { // a parte acesa vai do zero (ou do começo) até o valor
    const lo = +s.min, hi = +s.max, at = (q: number) => clamp((q - lo) / (hi - lo), 0, 1), z = at(clamp(0, lo, hi)), v = at(+s.value);
    const px = (u: number) => `calc(7px + ${u.toFixed(4)} * (100% - 14px))`; s.style.setProperty('--a', px(Math.min(z, v))); s.style.setProperty('--b', px(Math.max(z, v)));
  }
  for (const inp of $$('#insp [data-c]') as HTMLInputElement[]) if (inp !== A) { const k = inp.dataset.c!; const v = k === 'name' ? c.name : f3((c as any)[k]); if (inp.value != String(v)) inp.value = String(v) }
  for (const b of $$('#insp .kb') as HTMLButtonElement[]) { const p = b.dataset.k!; b.classList.toggle('has', !!c.kf[p]?.length); b.classList.toggle('on', inside && keyIdx(c, p, lt) >= 0); b.disabled = !inside }
  const now = $('#cntnow'); if (now && c.type === 'text' && c.p.num) now.textContent = 'Now: ' + countText(c, Math.max(0, t - c.start));
  const sk = $('#sknow'); if (sk && c.p.skOn && canShake(c.type)) { const o = shakeOffset(c, Math.max(0, t - c.start)); sk.textContent = o ? `Now: ${o.x.toFixed(1)} px, ${o.y.toFixed(1)} px, ${o.r.toFixed(1)}°` : 'Now: still' }
  const ks2 = Object.keys(c.kf).filter(p => keyIdx(c, p, lt) >= 0), secEl = $('#kfsec');
  if (!secEl) return;
  if (inside && ks2.length) {
    const prop0 = ks2.find(p => !COLOR.has(p)) || ks2[0];
    const e0 = c.kf[prop0][keyIdx(c, prop0, lt)].e || 'smooth', mark = e0 + '|' + prop0;
    if (!secEl.dataset.on || secEl.dataset.e !== mark) { secEl.dataset.on = '1'; secEl.dataset.e = mark; secEl.innerHTML = `<h3>Keyframe at the playhead</h3><div class="f w"><label for="k_e">Easing</label><select id="k_e" data-ease>${opt(Object.fromEntries(Object.entries(EASES)), e0)}</select></div>${COLOR.has(prop0) ? '' : `<div class="acts sm"><button type="button" id="gedit" data-prop="${esc(prop0)}">Edit curve</button></div>`}<p class="hint">The easing runs from this keyframe to the next one. Reset curve in the graph returns it to smooth.</p>` }
  } else if (secEl.dataset.on) { secEl.dataset.on = ''; secEl.innerHTML = '' }
  wheels?.draw();
}
$('#insp').addEventListener('toggle', e => {
  const d = e.target as HTMLDetailsElement;
  if (!d?.matches?.('details.sec')) return;
  const s = d.dataset.sec || d.querySelector('summary')?.textContent || '';
  if (!s) return;
  if (d.open) { openSecs.add(s); sound.draw(); ramp.draw(); wheels.draw() } else openSecs.delete(s);
  savePrefs();
}, true);
function reformat(W: number, H: number) { rescale(W, H); eng.build(P); commit(); fit(); renderAll() }
/** muda o tamanho do quadro e leva junto a posição do que não tem pai. Só muda o projeto: quem chama desenha e guarda */
function rescale(W: number, H: number) {
  const fx = W / P.W, fy = H / P.H;
  for (const c of P.clips) { if (c.parent) continue; c.p.x *= fx; c.p.y *= fy; if (c.type === 'fx') { c.p.w *= fx; c.p.h *= fy; for (const q of c.kf.w || []) q.v *= fx; for (const q of c.kf.h || []) q.v *= fy } for (const q of c.kf.x || []) q.v *= fx; for (const q of c.kf.y || []) q.v *= fy }
  P.W = W; P.H = H;
}
$('#insp').addEventListener('input', e => {
  const el = e.target as HTMLInputElement, c = cur();
  if (el.id === 'pbg') { P.bg = el.value; root.style.background = P.bg; return }
  if (el.id === 'pcss') { P.css = el.value; eng.applyFonts(); return }
  if (!c) return;
  if (el.dataset.p) {
    const p = el.dataset.p; const isN = el.type === 'number' || el.type === 'range'; let v: any = isN ? parseFloat(el.value) / (+el.dataset.mul! || 1) : el.type === 'checkbox' ? el.checked : el.value;
    if (isN && !isFinite(v)) return; if (p === 'weight') v = +v;
    if (p === 'nDec') v = clamp(Math.round(v), 0, 6);
    else if (p === 'nPad') v = clamp(Math.round(v), 0, 8);
    else if (p === 'skSeed') v = clamp(Math.round(v), 1, 1e9);
    else if (p === 'n0' || p === 'n1') v = clamp(v, -1e12, 1e12);
    else if (p === 'nAt' || p === 'nDur') v = clamp(v, 0, 36000);
    else if (p === 'skI') v = clamp(v, 0, 4000);
    else if (p === 'skS') v = clamp(v, 0, 80);
    else if (p === 'skX' || p === 'skY') v = clamp(v, 0, 2);
    else if (p === 'skR') v = clamp(v, 0, 180);
    else if (p === 'skSm') v = clamp(v, 0, 1);
    else if (p === 'flk') v = clamp(v, 0, 1);
    else if (p === 'flkS') v = clamp(v, 0, 60);
    else if (p === 'ckSim' || p === 'ckSm' || p === 'ckSp') v = clamp(v, 0, 1);
    else if (p === 'nPre' || p === 'nSuf') v = String(v).slice(0, 32);
    else if (p === 'repN') v = clamp(Math.round(v), 1, 40);
    else if (p === 'repSc') v = clamp(v, 0.1, 3);
    else if (p === 'repOp') v = clamp(v, 0, 1);
    else if (p === 'tmTrack') { const n = parseInt(String(v), 10); v = Number.isInteger(n) && n >= 0 ? n : -1 }
    if ((PIN_KEYS as readonly string[]).includes(p) && !inPin(c)) {
      shapes.stop(); maskEd = null; cropEd = null; pinEd = c.id;
      const ps = $('#pinshow') as HTMLInputElement | null; if (ps) ps.checked = true;
    }
    if (p === 'nWay') {
      const aimed = aimCounter(+c.p.n0, +c.p.n1, el.value === 'down' ? 'down' : 'up');
      c.p.n0 = aimed.from; c.p.n1 = aimed.to; c.p.nWay = aimed.direction;
      eng.touch(c); updOverlay(); syncInsp(); graph.pulse(); return;
    }
    const lt = t - c.start; if (ANIM.includes(p) && c.kf[p]?.length && (lt < 0 || lt > c.dur)) { toast('Put the playhead inside the clip to change an animated value'); return }
    setProp(c, p, v);
    if (p === 'text' && c.type === 'text' && (trackMeta(P, c).cap || c.words?.length || c.name === 'Whisper caption' || c.name === 'Text' || c.name === 'Caption')) {
      c.name = captionClipName(String(v));
      const nm = $('#insp [data-c="name"]') as HTMLInputElement | null; if (nm) nm.value = c.name;
    }
    if (p === 'n0' || p === 'n1') { const a = +c.p.n0, b = +c.p.n1; if (b < a) c.p.nWay = 'down'; else if (b > a) c.p.nWay = 'up' }
    if (p === 'nEase') { if (v === 'bezier') { if (!Array.isArray(c.p.nBz) || c.p.nBz.length !== 4) c.p.nBz = [0.42, 0, 0.58, 1] } else delete c.p.nBz }
    if ((p === 'nDot' || p === 'nThou') && c.p.nThou && c.p.nThou === c.p.nDot) { c.p.nThou = ''; toast('Pick a thousands separator different from the decimal mark.') }
    if (p === 'voice' && c.media) voiceFail.delete(c.media); // escolher de novo é pedir outra tentativa
    if (p in FX_DEF || ['vol', 'fi', 'fo', 'mute', 'vari', 'chMode'].includes(p)) { eng.syncMedia(t, playing); sound.draw() } else eng.touch(c);
    if (p.startsWith('ck')) vhost.repaint();
    if (p === 'voice') { eng.syncMedia(t, playing); voiceHint() }
    updOverlay(); syncInsp(); graph.pulse();
  } else if (el.dataset.pf) {
    const idx = +(el.dataset.pi ?? -1), it = c.proc?.[idx]; if (!it) return;
    const f = el.dataset.pf;
    if (f === 'on') it.on = el.checked;
    else if (f === 'axis') it.axis = el.value as ProcAxis;
    else {
      const nv = parseFloat(el.value); if (!isFinite(nv)) return;
      (it as any)[f] = nv;
      const card = el.closest('.proc-card');
      if (card) for (const peer of card.querySelectorAll<HTMLInputElement>(`[data-pf="${f}"]`)) if (peer !== el) peer.value = String(nv);
    }
    eng.touch(c); updOverlay();
  } else if (el.id === 'expri') {
    const rawS = el.value.trim();
    const err = checkExpr(rawS);
    const st = el.parentElement?.querySelector('.expr-st');
    if (st) { st.textContent = err || (rawS ? 'Valid expression' : 'Vars: t, T, dur, fps, val, p · sin, cos, wiggle, noise, mix, clamp'); st.className = 'expr-st ' + (err ? 'bad' : rawS ? 'ok' : '') }
    if (!err) {
      if (rawS) { c.expr ||= {}; c.expr[exprPick] = rawS } else if (c.expr) { delete c.expr[exprPick]; if (!Object.keys(c.expr).length) delete c.expr }
      eng.touch(c); updOverlay();
    }
  } else if (el.dataset.c === 'name') { c.name = el.value; const n = $(`.tc[data-id="${c.id}"] .nm`); if (n) n.textContent = (c.parent ? '↳ ' : '') + c.name }
});
$('#insp').addEventListener('keydown', e => { const el = e.target as HTMLInputElement; if (el.id === 'pname' && e.key === 'Enter') { e.preventDefault(); el.blur() } });
$('#insp').addEventListener('change', e => {
  const el = e.target as HTMLInputElement, c = cur();
  if (el.id === 'pname') { void applyName(el.value); return } // o nome do arquivo não entra no projeto nem no desfazer
  if (el.id === 'pfmt') { const f = FORMATS[el.value]; if (f) reformat(f[0], f[1]); return }
  if (el.id === 'pfps') { P.fps = +el.value; commit(); renderAll(); return }
  if (el.id === 'plite') { lite = el.value === 'leve'; localStorage.setItem('previa', el.value); for (const [id, m] of Object.entries(P.media)) if (m.kind === 'video') delete ready[id]; for (const id of Object.keys(P.media)) loadMedia(id); eng.build(P); return }
  if (el.id === 'pbg' || el.id === 'pcss') { eng.build(P); commit(); return }
  if (el.hasAttribute('data-speed')) { const v = parseFloat(el.value); if (v > 0) speedTo(v); else renderInsp(); return }
  if (!c) return;
  if (el.id === 'trksize') { trackSize = (el as HTMLInputElement).checked; return }
  if (el.id === 'normt') { if (NORM_PRESETS[el.value]) { normTarget = el.value; localStorage.setItem('normTarget', normTarget) } return }
  if (el.id === 'cutq') return; // a qualidade entra no projeto quando a máscara fica pronta
  if (el.id === 'cuton') {
    if (lockMsg(c)) { el.checked = !!c.p.cut; return }
    if (el.checked && c.p.cutQ !== 'fast' && c.p.cutQ !== 'balanced' && c.p.cutQ !== 'accurate') { el.checked = false; return }
    c.p.cut = el.checked; eng.touch(c); commit(); vhost.repaint(); draw(); return;
  }
  if (el.id === 'optflow') {
    if (lockMsg(c)) { el.checked = !!c.p.optFlow; return }
    if (el.checked) {
      if (!hasRamp(c) && rate(c) >= 1 - 1e-3) speedTo(.5);
      const live = byId(P, c.id); if (!live) return;
      live.p.optFlow = true; commit(); void startFlow(live);
    } else {
      if (flowRun?.id === c.id) { api.flowCancel(); flowRun = null }
      c.p.optFlow = false; commit(); vhost.repaint(); renderInsp(); draw();
    }
    return;
  }
  if (el.hasAttribute('data-closed')) { for (const q of c.p.path) q.c = el.checked; if (!el.checked && !c.p.sw) { c.p.sw = 8; c.p.stroke = c.p.fill } }
  if (el.dataset.p === 'ftype' && el.value !== 'solid' && c.p.fill === c.p.fill2 && !c.kf.fill && !c.kf.fill2) { c.p.fill2 = c.p.fill === '#ff4d2e' ? '#ffd23f' : '#ff4d2e'; eng.touch(c) } // duas cores iguais esconderiam o gradiente
  if (el.dataset.p === 'lut' || el.dataset.p === 'area') renderInsp();
  if (el.hasAttribute('data-lpre')) { if (LAYERS[el.value]) { const was = Object.values(LAYERS).some(l => l[0] === c.name) || c.name === TYPES.fx; setLayer(c, el.value); if (was) c.name = LAYERS[el.value][0]; if (c.p.skOn) openSecs.add('Shake'); eng.touch(c); commit(); renderAll() } return }
  if (el.dataset.p === 'ftype' || el.dataset.p === 'use3' || el.hasAttribute('data-closed')) renderInsp();
  if (el.hasAttribute('data-mkt')) return setMask(c, el.value);
  if (el.hasAttribute('data-fxp')) { const f = FX_PRESETS[el.value]; if (f) { Object.assign(c.p, f[1]); eng.syncMedia(t, playing); commit(); renderInsp(); toast('Preset applied: ' + f[0]) } return }
  if (el.hasAttribute('data-cpp')) { const f = COMP_PRESETS[el.value]; if (f) { Object.assign(c.p, f[1]); eng.syncMedia(t, playing); commit(); renderInsp(); toast('Preset applied: ' + f[0]) } return }
  if (el.hasAttribute('data-txcom')) {
    const f = TEXT_COMBOS[el.value];
    if (f) {
      Object.assign(c.p, TEXT_ANIM_DEF, f.p);
      if (f.inA) c.inA = { k: f.inA.k, d: f3(Math.min(f.inA.d, c.dur)) };
      if (f.outA) c.outA = { k: f.outA.k, d: f3(Math.min(f.outA.d, c.dur)) };
      eng.build(P); commit(); renderTL(); renderInsp(); draw(); toast('Preset applied: ' + f.label);
      const end = c.dur <= 3.5 ? c.start + c.dur : Math.min(c.start + c.dur, c.start + Math.max(c.inA.k !== 'none' ? c.inA.d + .5 : 0, 2.5));
      previewSpan(c.start, end);
    }
    return;
  }
  if (el.hasAttribute('data-par')) { if (reparent(c, el.value)) { eng.build(P); commit(); renderAll() } else renderInsp(); return }
  if (el.dataset.c === 'start' || el.dataset.c === 'dur') {
    const v = parseFloat(el.value); if (!isFinite(v)) { syncInsp(); return }
    const prev = c.start, prevDur = c.dur;
    if (el.dataset.c === 'start') c.start = ft(Math.max(0, v)); else c.dur = +clamp(v, fr(), c.type === 'nest' ? Math.max(fr(), nst.length(c) - (c.srcIn || 0)) : 1e9).toFixed(6);
    if (el.dataset.c === 'start' && isV1(c) && linkOn) {
      const delta = c.start - prev;
      if (Math.abs(delta) > 1e-6) {
        const ids = new Set<string>();
        for (const f of followersIn(P.clips, prev, prev + prevDur, new Set([c.id]))) if (!locked(f)) { f.start = ft(f.start + delta); ids.add(f.id) }
        relieve(P, ids, parkClip, locked);
      }
    }
    if (isV1(c) && packOn) closeGaps();
    else if (overlap(c.track, c.start, c.dur, c.id, isA(c))) c.track = freeTrack(c.start, c.dur, c.id, isA(c));
  }
  let animPreview: 'inA' | 'outA' | null = null;
  if (el.dataset.a) { (c as any)[el.dataset.a].k = el.value; if (TEXT_ONLY_PRESETS.has(el.value) || el.value === 'blurIn') eng.build(P); if (el.value !== 'none' && (el.dataset.a === 'inA' || el.dataset.a === 'outA')) animPreview = el.dataset.a }
  if (el.dataset.ad) { const v = parseFloat(el.value); if (isFinite(v)) (c as any)[el.dataset.ad].d = f3(clamp(v, .05, c.dur)); if (el.dataset.ad === 'inA' || el.dataset.ad === 'outA') animPreview = el.dataset.ad }
  if (el.dataset.p === 'txLoop' || el.dataset.p === 'wdAnim') { eng.build(P); commit(); renderInsp(); draw(); if (el.value) previewSpan(c.start, Math.min(c.start + c.dur, c.start + 3)); return }
  if (el.hasAttribute('data-tr')) { if (!el.value || !TRANS[el.value]) delete c.trans; else { const d = parseFloat(($('#insp [data-trd]') as HTMLInputElement).value); c.trans = { k: el.value, d: f3(clamp(isFinite(d) ? d : .45, .05, 4)) } } eng.build(P); commit(); renderTL(); draw(); syncInsp(); graph.sync(); if (c.trans) previewTrans(c); return }
  if (el.hasAttribute('data-trd')) { const v = parseFloat(el.value); if (isFinite(v) && c.trans) c.trans.d = f3(clamp(v, .05, 4)); eng.build(P); commit(); renderTL(); draw(); syncInsp(); graph.sync(); if (c.trans) previewTrans(c); return }
  if (el.hasAttribute('data-ease')) { const lt = t - c.start; for (const p of Object.keys(c.kf)) { const i = keyIdx(c, p, lt); if (i >= 0) setEase(c.kf[p][i], el.value) } }
  if (el.dataset.p === 'num') { if (c.p.num) { openSecs.add('Counter'); if (!(+c.p.nDur > 0)) c.p.nDur = Math.max(+c.dur, 1 / 30) } renderInsp() }
  if (el.dataset.p === 'skOn') { if (c.p.skOn && canShake(c.type)) { openSecs.add('Shake'); if (!(+c.p.skI > 0) && !c.kf.skI?.length) c.p.skI = 18 } renderInsp() }
  if (el.dataset.p === 'ckOn') { if (c.p.ckOn) openSecs.add('Chroma key'); renderInsp() }
  if (el.id === 'procadd') {
    const k = el.value as ProcKind; if (!(k in PROC_KINDS)) return;
    const m = PROC_KINDS[k];
    const item: ProcItem = { id: uid(), kind: k, speed: m.defSpeed, amp: m.defAmp, phase: 0, ...(m.hasAxis ? { axis: k === 'scroll' ? 'x' : k === 'wiggle' ? 'both' : 'y' } : {}) };
    (c.proc ||= []).push(item); openSecs.add('Procedural animation'); eng.touch(c); commit(); renderInsp(); updOverlay();
    previewSpan(c.start, Math.min(c.start + c.dur, c.start + 2.5)); return;
  }
  if (el.id === 'exprp') { exprPick = el.value; renderInsp(); return }
  if (el.dataset.pf || el.id === 'expri') { commit(); renderTL(); return }
  if (el.id === 'pinshow') {
    if (el.checked) {
      shapes.stop(); maskEd = null; cropEd = null; pinEd = c.id; openSecs.add('Corner pin');
    } else pinEd = null;
    updOverlay(); return;
  }
  if (el.dataset.p === 'tPath') { if (c.p.tPath) openSecs.add('Text path'); if (c.p.tPath === 'custom' && !c.p.tPathData) { drawOwnTextPath(c); return } eng.touch(c); commit(); renderInsp(); updOverlay(); return }
  if (el.dataset.p === 'repN') { if ((+c.p.repN || 1) > 1) openSecs.add('Repeater'); eng.touch(c); commit(); renderInsp(); updOverlay(); return }
  if (el.dataset.p === 'tmTrack') { const n = parseInt(el.value, 10); c.p.tmTrack = Number.isInteger(n) && n >= 0 ? n : -1; if (c.p.tmTrack >= 0 && !c.p.tmMode) c.p.tmMode = 'alpha'; if (c.p.tmTrack < 0) c.p.tmMode = ''; openSecs.add('Track matte'); renderInsp() }
  if (el.dataset.p === 'tmMode') { renderInsp() }
  eng.touch(c); if (el.dataset.p?.startsWith('ck')) vhost.repaint(); commit(); renderTL(); draw(); syncInsp(); graph.sync();
  if (animPreview) previewAnim(c, animPreview);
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
  const tb = tg.closest('[data-tab]') as HTMLElement | null; if (tb) { tab = tb.dataset.tab!; savePrefs(); renderInsp(); $('#tab_' + tab)?.focus(); return }
  const fb = tg.closest('.fontb') as HTMLElement | null;
  if (fb && c) { fonts.open(fb, c.p.font, [...P.fonts.map(f => f.family), ...P.clips.filter(o => o.type === 'text').map(o => o.p.font)], f => { const W = Object.keys(fonts.weights(f, c.p.weight)).map(Number), ok = fonts.system.get(f)?.w || W; c.p.font = f; if (!ok.includes(c.p.weight)) c.p.weight = ok.reduce((a, b) => Math.abs(b - c.p.weight) < Math.abs(a - c.p.weight) ? b : a); eng.applyFonts(); eng.touch(c); commit(); renderInsp(); updOverlay(); document.fonts.ready.then(() => updOverlay()) }); return }
  if (!c) return;
  if (tg.id === 'gedit') { graph.open(tg.dataset.prop); return }
  const k = tg.closest('.kb') as HTMLElement | null;
  if (tg.id === 'mked') { shapes.stop(); cropEd = null; pinEd = null; maskEd = inMask(c) ? null : c.id; renderInsp(); updOverlay(); return }
  if (tg.id === 'crped') { if (inCrop(c)) { cropEd = null; renderInsp(); updOverlay(); return } if (t < c.start || t >= c.start + c.dur) { toast('Put the playhead inside the clip to crop it'); return } shapes.stop(); maskEd = null; pinEd = null; cropEd = c.id; renderInsp(); updOverlay(); return }
  if (tg.id === 'pinzero') { if (lockMsg(c)) return; for (const q of PIN_KEYS) { delete c.kf[q]; c.p[q] = (PIN_DEF as any)[q] } eng.touch(c); commit(); renderTL(); renderInsp(); updOverlay(); return }
  if (tg.dataset.repord) { if (lockMsg(c)) return; c.p.repOrder = tg.dataset.repord === 'front' ? 'front' : 'behind'; eng.touch(c); commit(); renderInsp(); draw(); return }
  if (tg.id === 'tpdraw') { if (!lockMsg(c)) drawOwnTextPath(c); return }
  if (tg.id === 'tpedit') { if (!lockMsg(c) && c.p.tPath === 'custom' && c.p.tPathData) { maskEd = null; cropEd = null; pinEd = null; shapes.editTextPath(c) } return }
  if (tg.id === 'tpzero') { if (lockMsg(c)) return; delete c.kf.tPathOff; delete c.kf.tPathBend; Object.assign(c.p, TPATH_DEF); eng.touch(c); commit(); renderTL(); renderInsp(); updOverlay(); return }
  if (tg.id === 'repzero') { if (lockMsg(c)) return; for (const q of ['repX', 'repY', 'repRot', 'repSc', 'repOp']) delete c.kf[q]; Object.assign(c.p, REP_DEF); eng.touch(c); commit(); renderTL(); renderInsp(); updOverlay(); return }
  if (tg.dataset.pdel != null) { if (lockMsg(c)) return; c.proc?.splice(+tg.dataset.pdel, 1); if (c.proc && !c.proc.length) delete c.proc; eng.touch(c); commit(); renderInsp(); updOverlay(); return }
  if (tg.dataset.exex) { if (lockMsg(c)) return; c.expr ||= {}; c.expr[exprPick] = tg.dataset.exex; openSecs.add('Procedural animation'); eng.touch(c); commit(); renderInsp(); updOverlay(); return }
  if (tg.id === 'exprclr') { if (lockMsg(c)) return; if (c.expr) { delete c.expr[exprPick]; if (!Object.keys(c.expr).length) delete c.expr } eng.touch(c); commit(); renderInsp(); updOverlay(); return }
  if (tg.id === 'capfit') { matchCaptions(c); return }
  if (tg.id === 'capup') { upperCaptions(c.track, ![c, ...capMates(c)].every(o => o.p.upper)); return }
  if (tg.id === 'crzero') { c.p.crL = c.p.crT = c.p.crR = c.p.crB = 0; eng.touch(c); commit(); renderInsp(); updOverlay(); return }
  if (tg.id === 'cutgo') {
    if (cutRun) { cutGen++; fillKey = ''; const mine = cutRun.id === c.id; cutRun = null; api.matteCancel(); if (mine) { renderInsp(); return } }
    if (lockMsg(c)) return;
    const q = ($('#cutq') as HTMLSelectElement).value; if (q !== 'fast' && q !== 'balanced' && q !== 'accurate') return;
    const id = c.id, name = c.media ? P.media[c.media]?.name : undefined, run = makeMask(c, q);
    if (typeof run === 'string') { toast(run); return }
    run.then(ok => {
      if (!ok || !byId(P, id)) return;
      c.p.cutQ = q; c.p.cut = true; eng.touch(c); commit(); vhost.repaint(); if (cur()?.id === id) renderInsp(); else draw(); toast('Person mask ready');
    }).catch((e: unknown) => showError(e, 'MED-010', name));
    return;
  }
  if (tg.id === 'ofstop') { api.flowCancel(); flowRun = null; c.p.optFlow = false; commit(); renderInsp(); return }
  if (tg.id === 'ofbuild') { void startFlow(c); return }
  if (tg.id === 'trkstop') { stopTrack(); return }
  if (tg.dataset.trk) {
    if (lockMsg(c)) return; if (playing) pause(); shapes.stop(); const id = c.id, run = trackMask(c, { mode: tg.dataset.trk as 'face' | 'object', at: t, resize: trackSize }); if (typeof run === 'string') { toast(run); return }
    run.then(r => {
      if (!r) return; const why = typeof r === 'string' ? r : r.write(); if (why || typeof r === 'string') { toast(why || ''); return }
      eng.build(P); commit(); renderTL(); if (cur()?.id === id) renderInsp(); draw(); const pct = Math.round(r.miss * 100); toast(`Mask tracked, ${r.keys} keyframes${pct ? `. Lost for ${pct}% of the time` : ''}`);
    }).catch((e: unknown) => showError(e, 'MED-011'));
    return;
  }
  if (tg.id === 'mkpt') { maskEd = null; cropEd = null; if (t < c.start || t >= c.start + c.dur) return toast('Put the playhead inside the clip to edit its mask'); shapes.editMask(c); return }
  if (tg.id === 'mkfit') { for (const q of ['mX', 'mY', 'mW', 'mH', 'mRot']) delete c.kf[q]; Object.assign(c.p, { mX: 0, mY: 0, mW: 100, mH: 100, mRot: 0 }); eng.touch(c); commit(); renderTL(); renderInsp(); updOverlay(); return }
  if (tg.id === 'lfull') { for (const q of ['x', 'y', 'w', 'h', 'rot', 'scale']) delete c.kf[q]; Object.assign(c.p, { x: P.W / 2, y: P.H / 2, w: P.W, h: P.H, rot: 0, scale: 1, rad: 0, area: 'rect' }); eng.touch(c); commit(); renderAll(); return }
  if (tg.id === 'lzero') { setLayer(c, 'vazia'); eng.touch(c); commit(); renderTL(); renderInsp(); return }
  if (tg.id === 'lutadd') { api.openLUT().then((l: string[]) => addLUTs(l, c)); return }
  if (tg.id === 'gzero') { for (const q of Object.keys(GRADE_DEF)) { delete c.kf[q]; c.p[q] = (GRADE_DEF as any)[q] } eng.touch(c); commit(); renderTL(); renderInsp(); return }
  if (tg.dataset.ckcol) { c.p.ckCol = tg.dataset.ckcol; c.p.ckOn = true; eng.touch(c); commit(); vhost.repaint(); syncInsp(); return }
  if (tg.id === 'ckzero') { for (const q of Object.keys(CHROMA_DEF)) { delete c.kf[q]; c.p[q] = (CHROMA_DEF as any)[q] } eng.touch(c); commit(); vhost.repaint(); renderTL(); renderInsp(); return }
  if (tg.id === 'gall') { const L = P.clips.filter(o => o !== c && !isA(o) && o.track === c.track && isMedia(o)); for (const o of L) for (const q of [...Object.keys(GRADE_DEF), ...WHEEL_KEYS]) { delete o.kf[q]; o.p[q] = kv(c, q, clamp(t - c.start, 0, c.dur)) } eng.build(P); commit(); renderTL(); toast(L.length ? `Color applied to ${L.length} more ${L.length > 1 ? 'clips' : 'clip'} on this track` : 'There are no other videos or photos on this track'); return }
  if (tg.id === 'nopen') return openNest(c); if (tg.id === 'nun') return void (lockMsg(c) || unnestSel()); if (tg.id === 'nown') { if (lockMsg(c)) return; nst.detach(c); eng.build(P); commit(); renderAll(); toast('This nest now has its own content'); return }
  if (tg.dataset.d3) return preset3D(c, tg.dataset.d3);
  if (tg.id === 'thmatch') {
    if (lockMsg(c)) return;
    c.p.thC = String(kv(c, 'fill', clamp(t - c.start, 0, c.dur)) || c.p.fill || '#7a2413');
    eng.touch(c); commit(); syncInsp(); draw(); return;
  }
  if (tg.id === 'cfreeze') return void freezeClip(c, false);
  if (tg.id === 'cextend') return void freezeClip(c, true);
  if (tg.id === 'crev') return void reverseClip(c);
  if (tg.id === 'cup2') return void upscaleClip(c, 2);
  if (tg.id === 'cup4') return void upscaleClip(c, 4);
  if (tg.id === 'fxall') { const L = P.clips.filter(o => o !== c && isA(o) === isA(c) && o.track === c.track && (isA(o) || o.type === 'video')); for (const o of L) for (const q of FXK) o.p[q] = c.p[q]; eng.syncMedia(t, playing); commit(); toast(L.length ? `Applied to ${L.length} more ${L.length > 1 ? 'clips' : 'clip'} on this track` : 'There are no other clips with sound on this track'); return }
  if (tg.id === 'txazero') { c.inA.k = 'none'; c.outA.k = 'none'; Object.assign(c.p, TEXT_ANIM_DEF); eng.build(P); commit(); renderTL(); renderInsp(); draw(); return }
  if (tg.id === 'txaall') {
    const L = capMates(c);
    for (const o of L) {
      o.inA = { k: c.inA.k, d: f3(Math.min(c.inA.d, o.dur)) };
      o.outA = { k: c.outA.k, d: f3(Math.min(c.outA.d, o.dur)) };
      for (const q of Object.keys(TEXT_ANIM_DEF)) o.p[q] = c.p[q];
    }
    eng.build(P); commit(); renderTL(); draw();
    toast(L.length ? `Applied to ${L.length} more ${L.length > 1 ? 'clips' : 'clip'} on this track` : 'There are no other captions on this track');
    return;
  }
  if (tg.id === 'normgo') { void normalizeClip(c); return }
  if (k) toggleKey(c, k.dataset.k!); else if (tg.id === 'inodes') shapes.editNodes(c); else if (tg.id === 'idet') detachAudio(c); else if (tg.id === 'irest') restoreAudio(c); else if (tg.id === 'idup') dup('forward'); else if (tg.id === 'idupl') dup('layer'); else if (tg.id === 'idel') del(false);
});

// dois cliques no nome de um controle: volta ao valor padrão
$('#insp').addEventListener('dblclick', e => { const l = (e.target as HTMLElement).closest('[data-reset]') as HTMLElement | null, c = cur(); if (!l || !c) return; const p = l.dataset.reset!, B = mk(c.type, {}, P.W, P.H).p; setProp(c, p, B[p]); if (p in FX_DEF || ['vol', 'fi', 'fo'].includes(p)) { eng.syncMedia(t, playing); sound.draw() } else eng.touch(c); commit(); syncInsp(); updOverlay(); renderTL() });
$('#insp').addEventListener('keydown', e => { const b = (e.target as HTMLElement).closest('[role=tab]'); if (!b || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return; e.preventDefault(); e.stopPropagation(); const L = $$('#insp [role=tab]'), n = L[(L.indexOf(b as HTMLElement) + (e.key === 'ArrowRight' ? 1 : -1) + L.length) % L.length]; n.click() });

/* ---------- mídia, fontes, CSV ---------- */
/** marca a mídia com defeito na janela de mídias e na timeline, e explica o que houve */
function badMedia(id: string, x: unknown, code: 'MED-003' | 'MED-005' | 'MED-008', epoch = mediaEpoch) {
  if (clearing || epoch !== mediaEpoch) return; // resposta de uma cópia que o Clear Cache já apagou
  const e = AvantikError.from(x, code), R = ready[id]; e.about = P.media[id]?.name; if (R) { R.err = e.title; R.miss = e.code === 'MED-001' } showError(e);
}
/** prepara tudo em segundo plano: proxy da prévia, forma de onda e miniaturas */
function loadMedia(id: string) {
  const m = P.media[id]; if (!m?.path || ready[id]) return;
  const epoch = mediaEpoch, R: (typeof ready)[string] = ready[id] = {};
  const mine = () => !clearing && epoch === mediaEpoch && ready[id] === R;
  const refresh = () => { if (mine() && P.media[id]) { eng.build(P); renderTL(); updOverlay(); renderPool() } };
  if (m.kind === 'image') { api.image(m.path).then((f: string) => { if (mine()) R.url = pics[id] = api.fileUrl(f) }).catch((e: unknown) => { if (mine()) badMedia(id, e, 'MED-008', epoch) }).then(() => { if (mine()) refresh() }); return }
  // enquanto o proxy não fica pronto, mostra o primeiro quadro
  if (m.kind === 'video') api.poster(m.path).then((p: string | null) => { if (!mine()) return; if (p) { pics[id] = p; renderPool() } if (p && !R.url && !R.vid) { R.poster = p; refresh() } }).catch((e: unknown) => { if (mine()) mild('MED-007')(e) });
  if (m.kind === 'video') realtime(id, epoch).catch(e => { if (!mine()) return false; note(e, 'MED-006'); return false }).then(ok => { if (mine() && !ok) return proxy(id, false, epoch) }); else api.prepare(m.path).then((f: string) => { if (mine()) R.url = api.fileUrl(f) }).catch((e: unknown) => { if (mine()) badMedia(id, e, 'MED-005', epoch) }).then(() => { if (mine()) refresh() });
  api.peaks(m.path).then((pk: number[]) => { if (!mine()) return; peaks[id] = pk; renderTL() }).catch((e: unknown) => { if (mine()) mild('AUD-002')(e) });
  if (m.kind === 'video') api.thumbs(m.path).then((f: any) => { if (!mine() || !f) return; const im = new Image(); im.onload = () => { if (!mine()) return; films[id] = { im, n: f.n, step: f.step }; renderTL() }; im.src = f.url }).catch((e: unknown) => { if (mine()) mild('MED-007')(e) });
}
/** só registra: o clipe continua funcionando */
const mild = (code: 'MED-007' | 'AUD-002') => (e: unknown) => { note(e, code) };
const rebuilt = (id: string) => { if (P.media[id]) { eng.build(P); renderTL(); updOverlay(); renderPool() } };
/** abre o arquivo para tocar direto na placa de vídeo. false: precisa de uma cópia */
async function playTrack(id: string, file: string, hdrOff = false, epoch = mediaEpoch) {
  const R = ready[id], v = await api.track(file) as Vid | null; if (!v || !R || clearing || epoch !== mediaEpoch || ready[id] !== R) return false; if (hdrOff) v.hdr = '';
  try { if (!(await VideoDecoder.isConfigSupported(config(v))).supported) return false } catch (e) { if (clearing || epoch !== mediaEpoch || ready[id] !== R) return false; note(e, 'MED-006'); return false }
  if (clearing || epoch !== mediaEpoch || ready[id] !== R) return false;
  R.vid = v; R.pct = undefined; return true;
}
async function realtime(id: string, epoch = mediaEpoch) {
  const m = P.media[id], R = ready[id]; await api.info(m.path); if (clearing || epoch !== mediaEpoch || ready[id] !== R || lite) return false;
  if (!await playTrack(id, m.path!, false, epoch)) return false;
  if (clearing || epoch !== mediaEpoch || ready[id] !== R) return false;
  R.real = true; R.poster = undefined; rebuilt(id); snd(id, m.path!, epoch); return true;
}
function snd(id: string, file: string, epoch = mediaEpoch) {
  api.sound(file).then((f: string | null) => { if (clearing || epoch !== mediaEpoch || !ready[id]?.vid) return; if (f) { ready[id].url = api.fileUrl(f); rebuilt(id) } }).catch((e: unknown) => { if (clearing || epoch !== mediaEpoch) return; const x = AvantikError.from(e, 'AUD-001'); x.about = P.media[id]?.name; tellError(x) });
}
/** voz separada, por mídia: os dois arquivos prontos, o andamento do que está sendo feito e o que falhou (só tenta de novo quando a pessoa muda a voz) */
const voiced: Record<string, { voice: string; rest: string }> = {}, voicing: Record<string, Promise<{ voice: string; rest: string }>> = {}, voicePct: Record<string, number> = {}, voiceFail = new Set<string>();
const voiceOn = (c: Clip) => (c.type === 'audio' || c.type === 'video') && (c.p.voice === 'isolate' || c.p.voice === 'remove');
/** o som que a prévia toca no clipe. Enquanto a separação não fica pronta, toca o original */
function voiceUrl(c: Clip) {
  if (!voiceOn(c) || !c.media || !P.media[c.media]?.path) return null;
  const v = voiced[c.media]; if (v) return api.fileUrl(c.p.voice === 'isolate' ? v.voice : v.rest);
  if (!voiceFail.has(c.media)) needVoice(c.media).catch(() => { /* o erro já apareceu em needVoice */ });
  return null;
}
function needVoice(id: string): Promise<{ voice: string; rest: string }> {
  if (voiced[id]) return Promise.resolve(voiced[id]);
  const file = P.media[id]?.path; if (!file) return Promise.reject(new AvantikError('AUD-006', 'no file'));
  if (!voicing[id]) {
    const epoch = mediaEpoch; voicePct[id] = 0; voiceHint();
    const task = api.voice(file).then((v: { voice: string; rest: string }) => { if (epoch === mediaEpoch) { voiced[id] = v; rebuilt(id); eng.syncMedia(t, playing) } return v }, (e: unknown) => {
      if (epoch === mediaEpoch) { voiceFail.add(id); const x = AvantikError.from(e, 'AUD-006'); x.about = P.media[id]?.name; tellError(x) }
      throw e;
    }).finally(() => { if (voicing[id] === task) { delete voicing[id]; delete voicePct[id] } voiceHint() });
    voicing[id] = task;
  }
  return voicing[id];
}
api.onVoiceProgress((file: string, n: number) => { for (const id of Object.keys(voicing)) if (P.media[id]?.path === file) voicePct[id] = n; voiceHint() });
/** a linha de estado da seção Voice */
function voiceHint() {
  const H = $('#vstat') as HTMLElement | null, c = cur(); if (!H || !c) return;
  const id = c.media || '', s = id in voicePct ? (api.isWin() ? `Separating the voice locally… ${Math.round(voicePct[id] * 100)}%` : `Separating the voice on this Mac… ${Math.round(voicePct[id] * 100)}%`)
    : voiceFail.has(id) && voiceOn(c) ? 'The voice could not be separated. The clip plays with its original sound.'
    : api.isWin() ? 'Separated locally on this PC by an offline AI model, the first time it is used on a file. Captions from Whisper hear only the voice when Isolate voice is on.'
    : 'Separated on this Mac by Apple voice isolation, the first time it is used on a file. Captions from Whisper hear only the voice when Isolate voice is on.';
  const T = tr(s); if (H.textContent !== T) H.textContent = T; // já na língua da tela: comparar com o inglês reescreveria a cada vez
}
/** alvo escolhido para a normalização de áudio, guardado entre clipes */
let normTarget = localStorage.getItem('normTarget') || 'lufs:-14';
if (!NORM_PRESETS[normTarget]) normTarget = 'lufs:-14';
let normBusy: string | null = null;
/** mede a intensidade do trecho usado pelo clipe e ajusta o Volume sem estourar o pico */
async function normalizeClip(c: Clip) {
  if (lockMsg(c) || normBusy) return;
  const m = c.media ? P.media[c.media] : null;
  if (!m?.path) { toast('This clip has no audio file'); return }
  const id = c.id, epoch = projectEpoch, preset = NORM_PRESETS[normTarget] || NORM_PRESETS['lufs:-14'];
  normBusy = id; renderInsp();
  try {
    const file = voiceOn(c) ? (await needVoice(c.media!))[c.p.voice === 'isolate' ? 'voice' : 'rest'] : m.path;
    if (epoch !== projectEpoch) return;
    const meas: Loudness = await api.loudness(file, c.srcIn || 0, srcSpan(c));
    if (epoch !== projectEpoch) return;
    const live = byId(P, id);
    if (!live || lockMsg(live)) return;
    const res = normalizeGain(meas, preset[1]);
    if (!res) { toast('This clip has no sound to normalize'); return }
    if (!applyNormalize(live, res.vol)) { toast('Volume keyframes are all at 0%'); return }
    eng.syncMedia(t, playing); commit(); renderTL(); syncInsp(); graph.sync();
    const db = (res.gainDb >= 0 ? '+' : '−') + Math.abs(res.gainDb).toFixed(1) + ' dB';
    toast(res.limited ? `Normalized (${db}, capped at −1 dB peak)` : res.byPeak && preset[1].mode === 'lufs' ? `Normalized by peak (${db})` : `Normalized to ${preset[0]} (${db})`);
  } catch (e) {
    if (epoch === projectEpoch) showError(e, 'AUD-007', m.name);
  } finally {
    if (normBusy === id) { normBusy = null; if (cur()?.id === id) renderInsp() }
  }
}
/** uma parte do disco foi apagada (Clear Cache ou Settings): esquece o que apontava para lá e prepara de novo o que a timeline usa */
function forgetStore(kind: string) {
  if (kind === 'masks') { cutGen++; fillKey = ''; fillFail = ''; cutRun = null; dropMatte(); eng.build(P); renderAll() }
  if (kind === 'flow') { flowRun = null; flowCache.clear(); flowAsked.clear(); vhost.repaint(); renderAll() }
  if (kind === 'voice') { mediaEpoch++; for (const id of Object.keys(voiced)) delete voiced[id]; voiceFail.clear(); eng.build(P); renderInsp() }
  if (kind === 'previews') {
    mediaEpoch++;
    for (const R of [ready, peaks, films, pics] as Record<string, unknown>[]) for (const id of Object.keys(R)) delete R[id];
    poolSig = ''; for (const id of Object.keys(P.media)) loadMedia(id);
    eng.build(P); renderAll();
  }
}
/** troca a língua da interface: a janela agora, o menu do Mac pelo processo principal */
function setLang(l: string) { setLanguage(l); api.setLang(l).catch((e: unknown) => note(e, 'APP-004')) }
/** cópia leve em segundo plano, para formatos que a placa não decodifica */
async function proxy(id: string, force = false, epoch = mediaEpoch) {
  const m = P.media[id], R = ready[id]; if (!m?.path || !R || clearing || epoch !== mediaEpoch) return; R.real = false;
  try {
    const f: string = await api.prepare(m.path, { force, keepHdr: true });
    if (clearing || epoch !== mediaEpoch || ready[id] !== R) return;
    if (!f.endsWith('.webm') && await playTrack(id, f, false, epoch)) snd(id, f, epoch); else if (ready[id] === R) R.url = api.fileUrl(f);
  } catch (e) { if (clearing || epoch !== mediaEpoch || ready[id] !== R) return; badMedia(id, e, 'MED-005', epoch); return rebuilt(id) }
  if (clearing || epoch !== mediaEpoch || ready[id] !== R) return;
  R.pct = undefined; R.poster = undefined; rebuilt(id);
}
async function addLUTs(paths: string[], c = cur()) {
  const target = P, epoch = projectEpoch;
  let last = ''; for (const p of paths) {
    const name = p.split(/[\\/]/).pop()!.replace(/\.cube$/i, ''); try { cubes[p] = parseCube(await api.readLUT(p)) } catch (e) { if (epoch === projectEpoch && P === target) showError(e, 'IMP-001', name); continue }
    if (epoch !== projectEpoch || P !== target) return;
    last = Object.keys(target.luts).find(k => target.luts[k].path === p) || uid(); target.luts[last] = { name, path: p };
  }
  if (!last || epoch !== projectEpoch || P !== target) return; if (c && isMedia(c) && target.clips.includes(c)) { c.p.lut = last; eng.touch(c); vhost.repaint() } else toast('LUT added. Pick it under Effects > Color and LUT on a video or photo'); commit(); renderInsp();
}
async function importSVG() { const target = P, epoch = projectEpoch, r = await api.openSVG(); if (r && epoch === projectEpoch && P === target) shapes.importSVG(r.text, r.name) }
/** põe um arquivo na janela de mídias (ou acha o que já está lá) */
async function register(f: { path: string; name: string; kind: string }): Promise<string | null> { try { return await register_(f) } catch (e) { showError(e, 'MED-003', f.name); return null } }
async function register_(f: { path: string; name: string; kind: string }): Promise<string> {
  const target = P, epoch = projectEpoch;
  const remember = (m: { name?: string; dur?: number; w?: number; h?: number } | undefined) => { try { lib.noteImport({ path: f.path, name: m?.name || f.name, kind: f.kind, dur: m?.dur, w: m?.w, h: m?.h }) } catch (e) { note(e, 'APP-004') } };
  const old = Object.keys(target.media).find(k => target.media[k].path === f.path); if (old) { remember(target.media[old]); return old }
  const m = await measure(f); if (epoch !== projectEpoch || P !== target) return '';
  const id = uid(); m.added = Date.now();
  if (poolFolder && (target.bins || []).some(b => b.id === poolFolder)) m.bin = poolFolder;
  target.media[id] = m; loadMedia(id); remember(m); return id;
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
  const target = P, epoch = projectEpoch, m: any = target.media[id]; if (!m) throw new AvantikError('MED-003', 'media is no longer in this project');
  const W = target.W, H = target.H; if (!m.w && m.kind !== 'audio') { if (m.kind === 'image') [m.w, m.h] = await sizeOf(ready[id]?.url || m.url || ''); else { const i = await api.info(m.path); m.w = i.w || 1280; m.h = i.h || 720; m.dur ||= i.dur } }
  if (m.kind === 'audio' && !m.dur && m.path) m.dur = (await api.info(m.path)).dur;
  if (epoch !== projectEpoch || P !== target || target.media[id] !== m) throw new AvantikError('MED-003', 'project changed while loading media');
  const nw = m.w || 1, nh = m.h || 1;
  const s = m.kind === 'video' ? Math.min(W / nw, H / nh) : Math.min(1, .6 * W / nw, .6 * H / nh);
  return mk(m.kind, { name: m.name, w: Math.round(nw * s), h: Math.round(nh * s), dur: f3(m.kind === 'image' ? 4 : m.dur || 5), media: id }, W, H);
}
async function useMedia(id: string, to: At | null = null, at: number[] | null = null) { const target = P, epoch = projectEpoch; let c: Clip; try { c = await clipOf(id) } catch (e) { if (epoch === projectEpoch && P === target) { const x = AvantikError.from(e, 'MED-003'); x.about = target.media[id]?.name; showError(x) } return } if (epoch !== projectEpoch || P !== target || !target.media[id]) return; if (at) { c.p.x = at[0]; c.p.y = at[1] } addClip(c, to) }

/* ---------- janela de mídias ---------- */
const pics: Record<string, string> = {}; let poolOn = localStorage.getItem('pool') !== '0', poolK = 'all', poolQ = '', poolSig = '';
/** a coluna da esquerda mostra mídia, legendas ou efeitos sonoros, nunca dois ao mesmo tempo */
let capOn = false, sfxOn = false;
function showCaps(on = !capOn) {
  capOn = on;
  if (on && poolOn) { poolOn = false; document.body.classList.toggle('poolon', false); $('#bmedia').setAttribute('aria-pressed', 'false'); savePrefs() }
  if (on && sfxOn) { sfxOn = false; sfx.stop(); document.body.classList.toggle('sfxon', false); $('#bsfx').setAttribute('aria-pressed', 'false') }
  document.body.classList.toggle('capon', on); $('#bcaps').setAttribute('aria-pressed', String(on)); if (P) { caps.render(true); layout() }
}
function showSfx(on = !sfxOn) {
  sfxOn = on;
  if (on && poolOn) { poolOn = false; showPreview(null); document.body.classList.toggle('poolon', false); $('#bmedia').setAttribute('aria-pressed', 'false'); savePrefs() }
  if (on && capOn) { capOn = false; document.body.classList.toggle('capon', false); $('#bcaps').setAttribute('aria-pressed', 'false') }
  if (!on) sfx.stop();
  document.body.classList.toggle('sfxon', on); $('#bsfx').setAttribute('aria-pressed', String(on));
  if (on) sfx.open();
  if (P) layout();
}
function showPool(on = !poolOn) {
  if (on && capOn) { capOn = false; document.body.classList.toggle('capon', false); $('#bcaps').setAttribute('aria-pressed', 'false') }
  if (on && sfxOn) { sfxOn = false; sfx.stop(); document.body.classList.toggle('sfxon', false); $('#bsfx').setAttribute('aria-pressed', 'false') }
  poolOn = on; if (!on) showPreview(null); document.body.classList.toggle('poolon', on); $('#bmedia').setAttribute('aria-pressed', String(on)); savePrefs(); if (P) { poolSig = ''; if (lib.isProject()) renderPool(); else lib.refresh(); layout() }
}
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const ICA = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.800" stroke-linecap="round"><path d="M3 12h2M7 8v8M11 5v14M15 9v6M19 7v10"/></svg>';
const FOLDER = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M3 6.5h6l2 2H21v9.5H3z"/></svg>';
let previewId: string | null = null;
const folderOf = (id: string | null) => id ? (P.bins || []).find(b => b.id === id) || null : null;
/** abre uma pasta da janela. A busca volta ao que está nessa pasta */
function openFolder(id: string | null) {
  poolFolder = id && folderOf(id) ? id : null; poolSel = null;
  if (poolQ) { poolQ = ''; const inp = $('#poolq') as HTMLInputElement | null; if (inp) inp.value = '' }
  showPreview(null); renderPool();
}
function poolChrome(on: boolean) {
  $('#poolbar')?.classList.toggle('on', on); $('#poolcrumb')?.classList.toggle('on', on);
  $('#poolview').setAttribute('aria-pressed', String(poolList)); $('#pooll').classList.toggle('list', on && poolList);
  if (!on) showPreview(null);
}
/** a prévia do item escolhido, por cima do palco, até a pessoa clicar fora dele. Não redesenha a lista: isso cortaria o arraste */
function showPreview(id: string | null) {
  if (!id || !P?.media[id] || !poolOn || !lib.isProject()) id = null;
  poolSel = id;
  for (const el of $$('#pooll .mi[data-mid]')) el.classList.toggle('on', !!id && el.dataset.mid === id);
  const box = $('#poolv'), was = previewId;
  if (!id) {
    if (!was) return; previewId = null; stopPreview(); box.innerHTML = ''; box.hidden = true; return;
  }
  const m = P.media[id], R = ready[id], vid = m.kind === 'video' ? R?.vid : undefined;
  if (vid && reel?.vid === vid && was === id) return reel.sound(R.url); // com `vid`, url é só o som
  const src = vid ? '' : R?.url || (m.kind === 'video' && m.path ? '' : m.path ? api.fileUrl(m.path) : m.url || ''); // vídeo ainda sem leitor nem cópia: fica o primeiro quadro
  const key = vid ? 'vid' : src || 'still:' + (pics[id] || ''); if (was === id && !vid && box.dataset.key === key) return;
  if (playing) pause(); stopPreview(); previewId = id; box.dataset.key = key; box.hidden = false;
  const tag = `<span class="cap"><b>Media preview</b><span class="mn">${esc(m.name)}</span></span>`, still = (u: string) => u ? `<img src="${esc(u)}" alt="">` : '<span></span>';
  box.innerHTML = (vid ? '' : m.kind === 'image' ? still(src) : m.kind === 'video' ? src ? `<video src="${esc(src)}" controls autoplay playsinline></video>` : still(pics[id] || '') : `<div class="au">${ICA}<audio src="${esc(src)}" controls autoplay></audio></div>`) + tag;
  if (vid) {
    reelHost ||= new VideoHost({ vid: k => ready[k]?.vid || null, lut: () => null, hdrLut: hdrOf, read: api.readAt, fail: vidFail, matte: () => null });
    const name = m.name; reel = new Reel(vid, mk('video', { name, media: id }, P.W, P.H), m.dur || vid.pts.reduce((a, b) => Math.max(a, b), 0), reelHost, e => note(e, 'AUD-001'));
    box.prepend(reel.el); reel.sound(R.url);
  }
}
let reel: Reel | null = null, reelHost: VideoHost | null = null;
const previewMedia = () => $('#poolv').querySelector('video,audio') as HTMLMediaElement | null;
function stopPreview() { reel?.close(); reel = null; previewMedia()?.pause() }
// clicar em qualquer outro lugar volta para a timeline
addEventListener('pointerdown', e => { if (previewId && !(e.target as HTMLElement).closest('#poolv,#grip,.rs,#ctx,#pooll [data-mid]')) showPreview(null) }, true);
function syncModes() {
  $('#blink')?.setAttribute('aria-pressed', String(linkOn));
  $('#bpack')?.setAttribute('aria-pressed', String(packOn));
  const s = $('#poolsort') as HTMLSelectElement | null; if (s && s.value !== poolSort) s.value = poolSort;
}
function setLink(on: boolean) { linkOn = on; syncModes(); savePrefs() }
/** ligar No gaps emenda a V1 na hora, num passo só do desfazer. Abrir um projeto não emenda */
function setPack(on: boolean) { packOn = on; syncModes(); savePrefs(); if (!on || !P) return; closeGaps(); eng.build(P); commit(); renderAll() }
function renderCrumbs() {
  const el = $('#poolcrumb'); if (!el) return;
  const up: { id: string; name: string }[] = [], seen = new Set<string>(); let id = poolFolder;
  while (id && !seen.has(id)) { seen.add(id); const b = folderOf(id); if (!b) break; up.unshift(b); id = b.parent }
  const chain = [{ id: '', name: 'Media' }, ...up];
  el.innerHTML = chain.map((b, i) => { const name = `<span class="mn">${esc(b.name)}</span>`, last = i === chain.length - 1; return last ? `<b aria-current="page">${name}</b>` : `<button type="button" data-fold="${b.id || 'root'}">${name}</button><i aria-hidden="true">›</i>` }).join('');
}
async function newFolder() {
  const n = await askText('New folder', '', 'Folders only organize the media window of this project.'); if (n === null) return;
  const name = n.trim().slice(0, 80) || 'Folder', parent = poolFolder && folderOf(poolFolder) ? poolFolder : null;
  (P.bins ||= []).push({ id: uid(), name, parent }); commit();
}
async function renameFolder(id: string) {
  const b = folderOf(id); if (!b) return; const n = await askText('Rename folder', b.name, 'This only changes the folder name.'); if (n === null) return;
  const name = n.trim().slice(0, 80); if (!name || name === b.name) return; b.name = name; commit();
}
/** apaga a pasta. O que estava nela, e as pastas de dentro, sobem para a pasta de cima. A mídia não sai do projeto */
function deleteFolder(id: string) {
  const list = P.bins; if (!list) return; const b = list.find(x => x.id === id); if (!b) return; const parent = b.parent;
  for (const k of list) if (k.parent === id) k.parent = parent;
  for (const m of Object.values(P.media)) if (m.bin === id) { if (parent) m.bin = parent; else delete m.bin }
  const rest = list.filter(x => x.id !== id); if (rest.length) P.bins = rest; else delete P.bins;
  if (poolFolder === id) poolFolder = parent; commit();
}
function moveToBin(id: string, bin: string | null) {
  const m = P.media[id]; if (!m || (bin && !folderOf(bin))) return; if ((m.bin || null) === bin) return;
  if (bin) m.bin = bin; else delete m.bin; commit();
}
function folderMenu(e: MouseEvent, id: string) {
  if (!folderOf(id)) return;
  openMenu(e.clientX, e.clientY, [
    { label: 'Open', run: () => openFolder(id) },
    { label: 'Rename folder', run: () => { void renameFolder(id) } },
    { label: 'Delete folder', run: () => deleteFolder(id) },
  ]);
}
/** soltar mídia do mesmo tipo em cima de um clipe troca o arquivo. Mais curta que o clipe: avisa e não troca, nem insere */
function tryReplace(id: string, ev: PointerEvent): boolean {
  const tile = (document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null)?.closest('.tc[data-id]') as HTMLElement | null;
  if (!tile) return false; const c = byId(P, tile.dataset.id), m = P.media[id];
  if (!c?.media || !m || m.kind !== c.type) return false;
  if (locked(c)) { toast('That track is locked'); return true }
  if (c.media === id) return true;
  if (m.kind !== 'image') {
    const have = m.dur || 0, need = c.dur * rate(c);
    if (have + 1 / P.fps < need) {
      const p = document.createElement('p'), s = document.createElement('span');
      s.className = 'mn'; s.setAttribute('translate', 'no'); s.textContent = m.name;
      p.append(s, document.createTextNode(` is shorter than this clip (${have.toFixed(2)} s of media, ${need.toFixed(2)} s needed), so it was not replaced.`));
      dialog('Shorter media', [p], [['OK', closeDlg, true]]); return true;
    }
  }
  const old = P.media[c.media]; c.media = id; if (m.kind !== 'image') c.srcIn = 0; if (old && c.name === old.name) c.name = m.name;
  loadMedia(id); eng.touch(c); eng.build(P); commit(); renderAll(); toast('Replaced the clip media'); return true;
}
function renderPool() {
  if (!poolOn || !P || !lib.isProject()) return; poolChrome(true);
  if (poolFolder && !folderOf(poolFolder)) poolFolder = null;
  const use: Record<string, number> = {}; for (const c of nst.seqs().flatMap(q => q.clips)) if (c.media) use[c.media] = (use[c.media] || 0) + 1;
  const all = Object.entries(P.media), q = poolQ.toLowerCase(), scoped = !q && poolK === 'all';
  const folders = (poolK === 'all' ? (P.bins || []) : []).filter(b => b.name.toLowerCase().includes(q) && (scoped ? b.parent === poolFolder : true)).sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) || a.id.localeCompare(b.id));
  const order = new Map(all.map(([id], i) => [id, i])), num = (id: string, m: { added?: number }) => m.added ?? order.get(id)!;
  const L = all.filter(([, m]) => (poolK === 'all' || m.kind === poolK) && m.name.toLowerCase().includes(q) && (scoped ? (m.bin || null) === poolFolder : true));
  L.sort((a, b) => {
    const [ia, ma] = a, [ib, mb] = b; let d = 0;
    if (poolSort === 'name') d = ma.name.localeCompare(mb.name, undefined, { sensitivity: 'base' });
    else if (poolSort === 'namez') d = mb.name.localeCompare(ma.name, undefined, { sensitivity: 'base' });
    else if (poolSort === 'type') d = ma.kind.localeCompare(mb.kind) || ma.name.localeCompare(mb.name, undefined, { sensitivity: 'base' });
    else if (poolSort === 'dur') d = (ma.kind === 'image' ? 0 : ma.dur || 0) - (mb.kind === 'image' ? 0 : mb.dur || 0) || ma.name.localeCompare(mb.name, undefined, { sensitivity: 'base' });
    else if (poolSort === 'newest') d = num(ib, mb) - num(ia, ma);
    else d = num(ia, ma) - num(ib, mb);
    return d || ia.localeCompare(ib);
  });
  const sig = JSON.stringify([poolK, poolQ, poolSort, poolFolder, (P.bins || []).map(b => [b.id, b.name, b.parent]), folders.map(b => b.id), L.map(([id, m]) => [id, m.name, m.bin || '', m.added || 0, use[id] || 0, pics[id] || '', ready[id]?.err || '', ready[id]?.miss ? 1 : 0, m.dur || 0])]);
  const paint = () => { if (poolSel && !P.media[poolSel]) poolSel = null; showPreview(poolSel) };
  if (sig === poolSig) { paint(); return } poolSig = sig;
  $('#poolk').innerHTML = [['all', 'All'], ['video', 'Video'], ['image', 'Photo'], ['audio', 'Audio']].map(([k, l]) => `<button data-pk="${k}" aria-pressed="${k === poolK}">${l}</button>`).join('');
  $('#poolx').hidden = !all.some(([id]) => !use[id]); renderCrumbs();
  const tiles = folders.map(b => `<div class="mi folder" role="button" tabindex="0" data-bin="${esc(b.id)}" title="${esc(b.name)}"><span class="th">${FOLDER}</span><span class="mn">${esc(b.name)}</span></div>`).join('');
  const items = L.map(([id, m]) => { const pic = pics[id] || (m.kind === 'image' ? m.url : ''), e = ready[id]?.err; return `<div class="mi${poolSel === id ? ' on' : ''}" role="button" tabindex="0" data-mid="${esc(id)}" title="${esc(m.name)}${e ? ' — ' + esc(e) : ''}"><span class="th">${pic ? `<img src="${esc(pic)}" alt="" draggable="false">` : m.kind === 'audio' ? ICA : ''}${m.dur && m.kind !== 'image' ? `<em>${mmss(m.dur)}</em>` : ''}${use[id] ? `<b title="Used in ${use[id]} ${use[id] > 1 ? 'clips' : 'clip'}">${use[id]}</b>` : ''}${e ? `<u${ready[id].miss ? ' data-relink-m title="Click to relink missing media"' : ''}>${ready[id].miss ? 'missing' : 'error'}</u>` : ''}<button data-add-m title="Add at the playhead" aria-label="Add ${esc(m.name)} at the playhead">+</button><button data-rm-m title="Remove from the project" aria-label="Remove ${esc(m.name)} from the project">×</button></span><span class="mn">${esc(m.name)}</span>${details(m)}</div>` }).join('');
  const hint = !all.length && !(P.bins || []).length ? 'Import videos, photos and sounds, or drop them here. Then drag them to the timeline or the preview.' : (q || poolK !== 'all' ? 'Nothing matches this filter.' : 'This folder is empty.');
  $('#pooll').innerHTML = tiles + items || `<p class="hint">${hint}</p>`; paint();
}
/** segunda linha da lista: tipo, duração e tamanho. Nos quadrinhos ela fica escondida (editor.css) */
function details(m: any) {
  const L = [{ video: 'Video', image: 'Photo', audio: 'Audio' }[m.kind as string] || '', m.dur && m.kind !== 'image' ? mmss(m.dur) : '', m.kind !== 'audio' && m.w ? `${m.w}×${m.h}` : '', m.hdr ? 'HDR' : ''];
  return `<span class="md">${L.filter(Boolean).map(x => `<i>${x}</i>`).join('')}</span>`;
}
function rmMedia(ids: string[]) {
  const out = (c: Clip) => !!c.media && ids.includes(c.media), C = nst.seqs().flatMap(q => q.clips.filter(out)), go = () => { closeDlg(); for (const q of nst.seqs()) { const gone = new Set(q.clips.filter(out).map(c => c.id)); if (!gone.size) continue; q.clips = q.clips.filter(c => !gone.has(c.id)); for (const c of q.clips) if (c.parent && gone.has(c.parent)) c.parent = null } for (const id of ids) delete P.media[id]; if (sel && !cur()) select(null); eng.build(P); commit(); renderAll() };
  if (!C.length) return go();
  dialog('Remove media', [`<p>${esc(P.media[ids[0]].name)} is used in ${C.length} ${C.length > 1 ? 'clips' : 'clip'} on the timeline. Removing it also deletes ${C.length > 1 ? 'those clips' : 'that clip'}. The file on disk stays where it is.</p>`], [['Cancel', closeDlg], ['Remove', go, true]]);
}
/** importar para a janela, sem mexer na timeline */
async function chooseMediaImport(toPool = true, to: At | null = null) {
  const epoch = projectEpoch, target = P;
  const list = await api.importMedia();
  if (epoch !== projectEpoch || P !== target || !list?.length) return;
  if (toPool) await importPool(list); else await addMediaFiles(list, to);
}
async function importPool(list: { path: string; name: string; kind: string }[]) {
  const epoch = projectEpoch, target = P; showPool(true); let n = 0; const rest: typeof list = []; for (const f of list) if (['image', 'video', 'audio'].includes(f.kind)) { if (await register(f)) n++; if (epoch !== projectEpoch || P !== target) return } else rest.push(f);
  if (rest.length) await addMediaFiles(rest); if (epoch !== projectEpoch || P !== target) return; if (n) { commit(); renderPool(); toast(`${n} ${n > 1 ? 'files' : 'file'} in the media window`) }
}
$('#pool').addEventListener('click', async e => {
  const g = e.target as HTMLElement, it = g.closest('[data-mid]') as HTMLElement | null, k = g.closest('[data-pk]') as HTMLElement | null;
  if (g.id === 'poolc') return showPool(false);
  if (lib.onClick(e)) return;
  const fold = g.closest('[data-fold]') as HTMLElement | null;
  if (fold) return openFolder(fold.dataset.fold === 'root' ? null : fold.dataset.fold || null);
  const bin = g.closest('[data-bin]') as HTMLElement | null;
  if (bin && !g.closest('button')) return openFolder(bin.dataset.bin || null);
  if (k) { poolK = k.dataset.pk!; return renderPool() } if (g.id === 'pooli') return chooseMediaImport(true)
  if (g.id === 'poolx') { const u = new Set(nst.seqs().flatMap(q => q.clips.map(c => c.media))); return rmMedia(Object.keys(P.media).filter(id => !u.has(id))) }
  if (it && g.closest('[data-relink-m]')) { void openRelinkDialog(); return }
  if (it && g.closest('[data-add-m]')) return useMedia(it.dataset.mid!); if (it && g.closest('[data-rm-m]')) return rmMedia([it.dataset.mid!]);
  if (it && lib.isProject()) showPreview(it.dataset.mid!);
});
$('#pool').addEventListener('dblclick', e => { if (!lib.isProject()) return; const g = e.target as HTMLElement, it = g.closest('[data-mid]') as HTMLElement | null; if (it && !g.closest('button')) useMedia(it.dataset.mid!) });
$('#pool').addEventListener('keydown', e => {
  if (!lib.isProject()) return; const g = e.target as HTMLElement;
  if (g.dataset.bin && e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); openFolder(g.dataset.bin); return }
  if (g.dataset.mid && (e.key === 'Enter' || e.key === 'Delete' || e.key === 'Backspace')) { e.preventDefault(); e.stopPropagation(); if (e.key === 'Enter') useMedia(g.dataset.mid); else rmMedia([g.dataset.mid]) }
});
$('#poolq').addEventListener('input', e => { poolQ = (e.target as HTMLInputElement).value; if (lib.isProject()) renderPool(); else lib.render() });
$('#pooll').addEventListener('pointerdown', e => {
  if (!lib.isProject() || e.button) return; const g = e.target as HTMLElement;
  if (g.closest('button') || g.closest('[data-bin]')) return;
  const it = g.closest('[data-mid]') as HTMLElement | null; if (!it) return; const id = it.dataset.mid!, m = P.media[id]; if (!m) return;
  dragNew(e, m.name, m.kind === 'image' ? 4 : m.dur || 5, (to, at, ev) => {
    if (ev) {
      const hit = document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null;
      const bin = hit?.closest('[data-bin]') as HTMLElement | null;
      if (bin?.dataset.bin) { moveToBin(id, bin.dataset.bin); return }
      if (tryReplace(id, ev)) return;
    }
    void useMedia(id, to, at);
  }, m.kind === 'audio', true, () => showPreview(null)); // arrastando, o palco tem de aparecer para receber o item
});
$('#blink').onclick = () => setLink(!linkOn);
$('#bpack').onclick = () => setPack(!packOn);
$('#poolview').onclick = () => { poolList = !poolList; savePrefs(); if (P) renderPool() };
$('#poolsort').addEventListener('change', () => { poolSort = poolSortOf(($('#poolsort') as HTMLSelectElement).value); savePrefs(); if (P) renderPool() });
$('#poolnew').onclick = () => { void newFolder() };
const overPool = (e: { clientX: number; clientY: number }) => { if (!poolOn) return false; const r = $('#pool').getBoundingClientRect(); return e.clientX >= r.left && e.clientX < r.right && e.clientY >= r.top && e.clientY < r.bottom };

async function addMediaFiles(list: { path: string; name: string; kind: string }[], to: At | null = null) {
  const epoch = projectEpoch, target = P;
  for (const f of list as (typeof list[0] & { fault_?: any })[]) {
    if (epoch !== projectEpoch || P !== target) return;
    if (f.fault_) { showError(AvantikError.of(f.fault_)); continue }
    if (f.kind === 'project') { await openPath(f.path); if (epoch !== projectEpoch || P !== target) return; continue }
    if (f.kind === 'csv') { try { setCSV(await api.readText(f.path), f.name) } catch (e) { showError(e, 'IMP-007', f.name) } continue }
    if (f.kind === 'font') { P.fonts.push({ family: f.name.replace(/\.(ttf|otf|woff2?)$/i, '').replace(/[-_]+/g, ' '), path: f.path, url: api.fileUrl(f.path) }); eng.build(P); commit(); toast('Font imported: ' + P.fonts[P.fonts.length - 1].family); continue }
    if (f.kind === 'lut') { await addLUTs([f.path]); continue }
    if (!f.kind) { showError('not a known media file', 'MED-002', f.name); continue }
    const id = await register(f); if (epoch !== projectEpoch || P !== target) return; if (!id) continue; const c = await clipOf(id); if (epoch !== projectEpoch || P !== target) return; // register já leu o tamanho e a duração
    const here = to && to.au === isA(c) ? to : null; addClip(c, here); if (here) { here.start = ft(c.start + c.dur); here.track = c.track } // os próximos entram em seguida
  }
}
async function importCSV() { const target = P, epoch = projectEpoch, r = await api.openCSV(); if (r && epoch === projectEpoch && P === target) setCSV(r.text, r.name) }
function setCSV(text: string, name: string) {
  const rows = parseCSV(text); if (!rows.length) { showError('no rows', 'IMP-005', name); return }
  P.data = { cols: rows[0].map(s => s.trim()), rows: rows.slice(1), row: 0, name };
  eng.build(P); commit(); sel = null; renderInsp(); toast(`Spreadsheet with ${P.data.rows.length} rows and ${P.data.cols.length} columns`);
}
async function importFont() {
  const target = P, epoch = projectEpoch, list = await api.importFont();
  if (epoch !== projectEpoch || P !== target) return;
  for (const f of list) target.fonts.push({ family: f.family, path: f.path, url: api.fileUrl(f.path) });
  if (list.length) { eng.build(P); commit(); renderInsp(); toast('Font imported: ' + list[0].family + '. It shows at the top of the font list') }
}
/** chamado pelo processo principal, que tem permissão para listar as fontes */
(window as any).__fonts = () => fonts.load().then(() => { if (cur()?.type === 'text') renderInsp(); return fonts.system.size });
$('#bmedia').onclick = () => showPool();
$('#bcaps').onclick = () => showCaps(); $('#capc').onclick = () => showCaps(false);
$('#bsfx').onclick = () => showSfx(); $('#sfxc').onclick = () => showSfx(false);
function openAppSettings() {
  openSettings({
    dialog,
    closeDlg: () => { closeDlg(); if (sfxOn) sfx.refresh() },
    toast,
    lang: setLang,
    cleared: k => { if (playing) pause(); forgetStore(k) },
  });
}
const sfx = makeSfxPanel({
  esc, toast, fileUrl: api.fileUrl, reveal: api.reveal, openMenu, openSettings: openAppSettings,
  drag: (e, label, dur, drop, au) => dragNew(e, label, dur, drop, au),
  placeAudio: async (p, name, to) => {
    const id = await register({ path: p, name, kind: 'audio' });
    if (!id) return;
    await useMedia(id, to && to.au ? to : null);
  },
});
const caps = makeCaptions({
  P: () => P, t: () => t, sel: () => sel, esc,
  go: c => { if (playing) pause(); select(c.id); setTime(c.start); follow() },
  touched: c => { eng.touch(c); updOverlay(); syncInsp() },
  commit: () => commit(), toast, locked,
  cut: (c, at) => cutOne(c, at),
  upper: (track, on) => upperCaptions(track, on),
  remove: c => { if (playing) pause(); sel = c.id; multi = new Set([c.id]); del(false) },
  rebuilt: n => { sel = n.id; multi = new Set([n.id]); eng.build(P); commit(); renderAll(); setTime(n.start) },
});
const dragAu = (e: DragEvent) => { const L = [...(e.dataTransfer?.items || [])].filter(i => i.kind === 'file'); return !!L.length && L.every(i => i.type.startsWith('audio/')) };
addEventListener('dragover', e => { e.preventDefault(); const on = overTL(e), op = overPool(e); $('#pool').classList.toggle('over', op); $('#drop').hidden = on || op; if (on) aim(e.clientX, e.clientY, dragAu(e), 3); else mark(null) });
addEventListener('dragleave', e => { if (!e.relatedTarget) { $('#drop').hidden = true; mark(null) } });
addEventListener('drop', async e => {
  e.preventDefault(); $('#drop').hidden = true; $('#pool').classList.remove('over'); const op = overPool(e), to = overTL(e) ? aim(e.clientX, e.clientY, dragAu(e), 1 / P.fps) : null; mark(null);
  const epoch = projectEpoch, target = P;
  const paths = [...(e.dataTransfer?.files || [])].map(f => api.pathOf(f)).filter(Boolean);
  if (paths.length) {
    if (op && !lib.isProject()) { if (lib.tab() === 'favorites') await lib.addDropped(paths); else toast('Switch to Project or Favorites to drop files here') }
    else { const L = await api.classify(paths); if (epoch !== projectEpoch || P !== target) return; if (op) importPool(L); else addMediaFiles(L, to) }
  }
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
/** sugestão do Save: o nome, ou a pasta do projeto já salvo mais esse nome */
function suggestPath() { const stem = projectStem(); return file ? file.slice(0, file.lastIndexOf('/') + 1) + stem + '.json' : stem }
async function saveTo(to: string | null) {
  const was = file, f: string | null = await api.saveProject(to, JSON.stringify(nst.whole(), null, 1), to ? undefined : suggestPath());
  if (f) { drop(was); if (f !== was) drop(f); api.current(f); diskSnap = ''; file = f; projName = cleanName(stemOf(f)) || stemOf(f); dirty = false; updBtns(); autosave(); api.addRecent(f); toast('Project saved') }
  return !!f;
}
/** dá o nome. Sem arquivo, fica só na memória. Com arquivo, renomeia o json e a cópia ao lado, sem desfazer e sem marcar mudança */
async function applyName(raw: string) {
  const n = cleanName(raw);
  if (!n) { if (file || projName !== 'Untitled') toast('Type a project name'); restoreName(); return }
  if (n === projName) { restoreName(); return }
  if (!file) { projName = n; restoreName(); autosave(); toast('Named ' + n); return }
  try {
    const r: any = await api.renameProject(file, n);
    if (r?.exists) { toast('A project with that name is already in this folder'); restoreName(); return }
    if (r?.bad) { toast('Type a project name'); restoreName(); return }
    if (typeof r === 'string') {
      const moved = r !== file; file = r; projName = cleanName(stemOf(r)) || stemOf(r); api.current(file); restoreName(); autosave();
      if (moved) { api.addRecent(file); toast('Renamed to ' + projName) }
    }
  } catch (e) { showError(e, 'PRJ-010'); restoreName() }
}
/** pergunta o nome. Cancelar ou Esc devolve null e não muda nada */
function askText(title: string, current: string, hint: string): Promise<string | null> {
  return new Promise(res => {
    const inp = document.createElement('input'); inp.maxLength = 240; inp.spellcheck = false; inp.value = current;
    let done = false; const finish = (v: string | null) => { if (done) return; done = true; onCloseDlg = null; closeDlg(); res(v) };
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); finish(inp.value) } });
    onCloseDlg = () => finish(null);
    dialog(title, [inp, `<p>${hint}</p>`], [['Cancel', () => finish(null)], ['OK', () => finish(inp.value), true]]);
    inp.focus(); inp.select();
  });
}
function askName(title: string, current: string): Promise<string | null> {
  return new Promise(res => {
    const inp = document.createElement('input'); inp.placeholder = 'Untitled'; inp.maxLength = 120; inp.spellcheck = false; inp.value = current === 'Untitled' ? '' : current;
    let done = false;
    const finish = (v: string | null) => { if (done) return; done = true; onCloseDlg = null; closeDlg(); res(v) };
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); finish(inp.value) } });
    onCloseDlg = () => finish(null);
    dialog(title, [inp, '<p>Save and export use this name. On a saved project, this also renames the file.</p>'], [['Cancel', () => finish(null)], ['OK', () => finish(inp.value), true]]);
    inp.focus(); inp.select(); requestAnimationFrame(() => { inp.focus(); inp.select() });
  });
}
async function promptName(title: string) { const n = await askName(title, projName); if (n !== null) await applyName(n) }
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
  const J = JSON.parse(text); await relink(J, file); const next = normProject(J); releaseProjectResources(); nst.load(next); fresh(); dirty = true; autosave(); updBtns(); for (const id of Object.keys(P.media)) loadMedia(id);
}
/** há um estado mais novo que o arquivo salvo? Oferece de volta. mem: a sessão guardada pelo app, com mudanças não salvas */
async function offerRecovery(crashed: boolean, mem: { text: string; at: number } | null = null) {
  let A: any = null, best = mem; try { A = await api.readAutosave(file) } catch (e) { showError(e, 'PRJ-006') }
  if (A && A.at > A.saved && (!mem || A.at > mem.at)) { try { if (bare(JSON.stringify(normProject(JSON.parse(A.text)))) !== bare(last) || dirty) best = A; else drop(file) } catch (e) { showError(e, 'PRJ-006') } }
  if (!best) return; const b = best, name = file ? file.split(/[\\/]/).pop()! : projName, when = new Date(b.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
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
    dialog('Save changes first?', [`<p>${esc(file ? file.split(/[\\/]/).pop()! : projName)} has changes that were not saved.</p>`], [
      ['Cancel', () => end(false)], ["Don't save", async () => { await backup(JSON.stringify(nst.whole())); await drop(file); end(true) }], ['Save', async () => { if (await save()) end(true) }, true]]);
  });
}
async function open() { let r: any; try { r = await api.openProject() } catch (e) { showError(e, 'PRJ-003'); return } if (r && await canClose()) await openText(r.text, r.path) }
async function openPath(p: string) {
  const name = p.split(/[\\/]/).pop(); let r: any; try { r = await api.readProject(p) } catch (e) { showError(e, 'PRJ-003', name); return } if (!r) { showError('the file does not exist', 'PRJ-001', name); return }
  if (await canClose()) await openText(r.text, r.path);
}
/** arquivos que mudaram de pasta junto com o projeto */
async function relink(J: any, path: string | null) {
  const Q = J.proj || J, L = [...Object.values<any>(Q.media || {}), ...Object.values<any>(Q.luts || {}), ...(Q.fonts || [])].filter(m => m?.path), N = await api.relink(path, L.map(m => m.path));
  for (const m of L) if (N[m.path]) { m.path = N[m.path]; if (m.url) m.url = api.fileUrl(m.path) }
}
/** empacota o projeto atual junto com todas as mídias, fontes e LUTs num único arquivo .avntk */
async function packageAvntk() {
  try {
    const text = JSON.stringify(nst.whole(), null, 2);
    toast('Packaging project…');
    const res = await api.packageProject(text, file || projName);
    if (!res) return;
    const base = res.path.split(/[\\/]/).pop() || 'project.avntk';
    const warn = res.missing.length ? ` (${res.missing.length} missing skipped)` : '';
    toast(`Packaged ${base} with ${res.files} ${res.files === 1 ? 'file' : 'files'}${warn}`);
  } catch (e) { showError(e, 'PRJ-004') }
}

interface MissingItem { kind: 'media' | 'lut' | 'font'; id: string; subKind: string; name: string; oldPath: string; newPath?: string }

/** lista todas as mídias, LUTs e fontes do projeto cujo arquivo não existe no disco */
async function findMissingAssets(): Promise<MissingItem[]> {
  const all: MissingItem[] = [];
  for (const [id, m] of Object.entries(P.media || {})) if (m?.path) all.push({ kind: 'media', id, subKind: m.kind || 'video', name: m.name || m.path.split(/[\\/]/).pop() || id, oldPath: m.path });
  for (const [id, l] of Object.entries(P.luts || {})) if (l?.path) all.push({ kind: 'lut', id, subKind: 'lut', name: l.name || l.path.split(/[\\/]/).pop() || id, oldPath: l.path });
  for (let i = 0; i < (P.fonts || []).length; i++) { const f = P.fonts[i]; if (f?.path) all.push({ kind: 'font', id: String(i), subKind: 'font', name: f.path.split(/[\\/]/).pop() || f.family, oldPath: f.path }) }
  if (!all.length) return [];
  const missSet = new Set(await api.checkMissing(all.map(a => a.oldPath)));
  return all.filter(a => missSet.has(a.oldPath));
}

/** aplica um novo caminho a um ativo revinculado e recarrega prévia/miniaturas */
async function applyRelinkItem(it: MissingItem, newPath: string) {
  it.newPath = newPath;
  if (it.kind === 'media') {
    const m = P.media[it.id]; if (!m) return;
    m.path = newPath;
    if (m.kind === 'image' && m.url) m.url = api.fileUrl(newPath);
    delete ready[it.id]; delete peaks[it.id]; delete films[it.id]; delete pics[it.id];
    loadMedia(it.id);
  } else if (it.kind === 'lut') {
    const l = P.luts[it.id]; if (!l) return;
    l.path = newPath;
    try { cubes[newPath] = parseCube(await api.readLUT(newPath)) } catch (e) { note(e, 'IMP-001') }
  } else if (it.kind === 'font') {
    const f = P.fonts[+it.id]; if (!f) return;
    f.path = newPath; f.url = api.fileUrl(newPath);
    eng.applyFonts();
  }
}

/** diálogo interativo para localizar arquivos de mídia, LUTs e fontes ausentes */
async function openRelinkDialog(quietIfOk = false) {
  let items: MissingItem[];
  try { items = await findMissingAssets() } catch (e) { showError(e, 'PRJ-003'); return }
  if (!items.length) { if (!quietIfOk) toast('All media files in this project are online'); return }

  const box = document.createElement('div');
  const intro = document.createElement('p');
  const list = document.createElement('div'); list.className = 'rl-list';
  box.append(intro, list);

  const finishChanges = () => { eng.build(P); commit(); renderAll() };

  const drawRows = () => {
    const left = items.filter(i => !i.newPath).length;
    intro.textContent = left
      ? `${left} ${left === 1 ? 'file is' : 'files are'} missing from disk. Locate files individually or search a folder to relink all matches at once.`
      : 'All missing files have been relinked.';
    list.innerHTML = '';
    for (const it of items) {
      const row = document.createElement('div'); row.className = 'rl-row' + (it.newPath ? ' ok' : '');
      const info = document.createElement('div'); info.className = 'rl-info';
      const nm = document.createElement('div'); nm.className = 'rl-name'; nm.textContent = it.name + (it.newPath ? ' — Relinked' : '');
      const ptEl = document.createElement('div'); ptEl.className = 'rl-path'; ptEl.textContent = it.newPath || it.oldPath; ptEl.title = it.newPath || it.oldPath;
      info.append(nm, ptEl);
      const btn = document.createElement('button'); btn.type = 'button'; btn.textContent = it.newPath ? 'Change…' : 'Locate…';
      btn.onclick = async () => {
        const picked = await api.pickRelinkFile(it.oldPath, it.subKind);
        if (!picked) return;
        await applyRelinkItem(it, picked);
        finishChanges(); drawRows();
      };
      row.append(info, btn);
      list.append(row);
    }
  };
  drawRows();

  dialog('Relink missing media', [box], [
    ['Search folder…', async () => {
      const pending = items.filter(i => !i.newPath);
      if (!pending.length) return;
      const names = [...new Set(pending.map(i => i.oldPath.split(/[\\/]/).pop() || i.name))];
      const res = await api.searchRelinkFolder(names);
      if (!res) return;
      let count = 0;
      for (const it of pending) {
        const base = (it.oldPath.split(/[\\/]/).pop() || it.name).toLowerCase();
        const hit = res.found[base];
        if (hit) { await applyRelinkItem(it, hit); count++ }
      }
      if (count) { finishChanges(); drawRows(); toast(`Relinked ${count} ${count === 1 ? 'file' : 'files'}`) }
      else toast('No matching files were found in that folder');
    }],
    ['Remove missing', () => {
      const ids = items.filter(i => !i.newPath && i.kind === 'media').map(i => i.id);
      closeDlg();
      if (ids.length) rmMedia(ids);
    }],
    ['Done', closeDlg, true],
  ]);
}

async function openText(text: string, path: string | null, crashed = false) {
  let next: Project;
  try { const J = JSON.parse(text); if (!Array.isArray((J?.proj || J)?.clips)) throw new Error('no clips list'); await relink(J, path); next = normProject(J) } catch (e) { showError(e, 'PRJ-002', path?.split(/[\\/]/).pop()); if (!P && !crashed) newProject(); return false }
  releaseProjectResources(); nst.load(next);
  if (path?.endsWith('.autosave.json')) path = null; // aberto à mão: ao salvar, pede um nome
  file = path; projName = path ? (cleanName(stemOf(path)) || 'Untitled') : 'Untitled'; fresh(); if (path) api.addRecent(path);
  for (const id of Object.keys(P.media)) loadMedia(id);
  if (path) await offerRecovery(crashed);
  if (!crashed) void openRelinkDialog(true);
  return true;
}
/** depois de uma queda: volta ao projeto que estava aberto e oferece a cópia não salva. Não apaga nada antes da pessoa escolher. */
async function recoverCrash(down: { file: string | null }) {
  let s: any = null; try { s = JSON.parse(localStorage.getItem(KEY) || 'null') } catch (e) { note(e, 'PRJ-007') }
  const which = down.file || s?.file || null;
  let disk: any = null; if (which) { try { disk = await api.readProject(which) } catch (e) { showError(e, 'PRJ-003') } }
  // a sessão pode estar atrasada: se o arquivo salvo é mais novo, vale o arquivo
  if (disk && (!s?.proj || s.file !== disk.path || disk.at >= (s.at || 0))) { if (await openText(disk.text, disk.path, true)) return }
  if (s?.proj) {
    file = s.file ? await api.findProject(s.file) : null; await relink(s.proj, file); const next = normProject(s.proj); releaseProjectResources(); nst.load(next); fresh();
    if (s.dirty) { dirty = true; autosave(); updBtns() }
    for (const id of Object.keys(P.media)) loadMedia(id);
    await offerRecovery(true, s.dirty ? { text: last, at: s.at || 0 } : null);
    return;
  }
  newProject({ session: false }); if (which) { file = which; api.current(file) }
  await offerRecovery(true);
}
function releaseProjectResources() {
  if (P) { if (playing) pause(); shapes.stop(); stopTrack() }
  else { playing = false; trackGen++; trackRun = null }
  cutGen++; cutRun = null; fillKey = ''; fillFail = ''; normBusy = null; extractBusy = false; flowRun = null; revBusy = null; upBusy = null;
  const bf = $('#bframe') as HTMLButtonElement | null; if (bf) { bf.disabled = false; bf.textContent = 'Extract frame' }
  api.matteCancel(); api.flowCancel();
  projectEpoch++; mediaEpoch++;
  for (const R of [ready, peaks, films, pics, voiced, voicing, voicePct] as Record<string, unknown>[]) for (const id of Object.keys(R)) delete R[id];
  voiceFail.clear(); matteInfoCache.clear(); matteFrames.clear(); matteFlying.clear(); flowCache.clear(); flowAsked.clear(); waveCache.clear(); poolSig = '';
  vhost.reset(); eng.release();
}
function fresh(opt?: { session?: boolean }) {
  api.current(file); diskSnap = ''; sel = null; poolFolder = null; showPreview(null); t = 0; hist = []; fut = []; last = snap(); dirty = false; eng.build(P); updBtns(); if (opt?.session !== false) autosave(); fit(); renderAll(); setTime(0) }
function newProject(opt?: { session?: boolean }) { const W = P && nst.whole(), next = normProject({ W: W?.W || 1920, H: W?.H || 1080, fps: 30, bg: '#101014', tracks: 3, clips: [] }); releaseProjectResources(); nst.load(next); file = null; projName = 'Untitled'; fresh(opt) }

/* ---------- exportar ---------- */
/** legendas em texto (.txt, uma por linha) ou com os tempos (.srt) */
function exportCaptions() {
  const L = captions(); if (!L.length) { toast('This project has no text clips to export'); return }
  const S = document.createElement('select'); S.id = 'capt';
  S.innerHTML = L.map((q, i) => `<option value="${i}">${esc(q.name)} · ${q.n} ${q.n > 1 ? 'captions' : 'caption'}</option>`).join('');
  const box = document.createElement('div'), pre = document.createElement('pre'); box.className = 'f w'; box.innerHTML = '<label for="capt">Track</label>'; box.append(S); pre.className = 'capp';
  const txt = () => L[+S.value].txt, srt = () => L[+S.value].srt;
  const go = async (ext: string, text: string) => { const f = await api.saveText(projectStem() + '.' + ext, text).catch((e: unknown) => { showError(e, 'EXP-009') }); if (f) { closeDlg(); toast('Saved ' + f.split(/[\\/]/).pop()) } };
  const show = () => { pre.textContent = srt() }; S.onchange = show; show();
  dialog('Export captions', [box, pre], [['Cancel', closeDlg], ['Save .txt', () => go('txt', txt())], ['Save .srt', () => go('srt', srt()), true]]);
}
/** transcreve no próprio Mac o som do projeto inteiro ou de um clipe específico e põe um texto por frase, nos tempos da fala */
async function whisperCaptions() {
  const all = P.clips.filter(c => (c.type === 'video' || c.type === 'audio') && c.media && P.media[c.media]?.path).sort((a, b) => a.start - b.start || a.track - b.track);
  if (!all.length) { toast('Add a video or audio clip to the timeline first'); return }
  const audible = all.filter(c => !c.p.mute && !trackMeta(P, c).mute);
  const projClips = audible.length ? audible : all;
  const chosen = cur(), chosenIdx = chosen ? all.indexOf(chosen) : -1;
  const sourceSel = document.createElement('select');
  const oAll = document.createElement('option');
  oAll.value = 'all';
  oAll.textContent = projClips.length > 1 ? `Entire project (${projClips.length} clips)` : 'Entire project';
  sourceSel.append(oAll);
  all.forEach((c, i) => { const o = document.createElement('option'); o.value = String(i); o.textContent = `${P.media[c.media!].name} · ${f3(c.start)}s`; sourceSel.append(o) });
  sourceSel.value = projClips.length > 1 || chosenIdx < 0 ? 'all' : String(chosenIdx);
  const language = document.createElement('select');
  for (const [v, label] of [['pt', 'Portuguese'], ['auto', 'Detect automatically'], ['en', 'English'], ['es', 'Spanish'], ['fr', 'French'], ['de', 'German'], ['it', 'Italian'], ['ja', 'Japanese'], ['ko', 'Korean'], ['zh', 'Chinese'], ['ru', 'Russian']]) { const o = document.createElement('option'); o.value = v; o.textContent = label; language.append(o) }
  const form = document.createElement('div'); form.className = 'f w';
  const l1 = document.createElement('label'); l1.textContent = 'Source'; form.append(l1, sourceSel);
  const l2 = document.createElement('label'); l2.textContent = 'Spoken language'; form.append(l2, language);
  const privacy = document.createElement('p'); privacy.className = 'hint'; privacy.textContent = api.isWin() ? 'Audio is transcribed locally on this PC and is never uploaded. Entire project skips muted tracks/clips and transcribes each source file only once. The first time, the app downloads a roughly 550 MB model.' : 'Audio is transcribed on this Mac and is never uploaded. Entire project skips muted tracks/clips and transcribes each source file only once. The first time, the app downloads a roughly 550 MB model.';
  dialog('Generate captions', [form, privacy], [['Cancel', closeDlg], ['Continue', () => {
    const target = sourceSel.value === 'all' ? projClips : [all[+sourceSel.value]];
    const lang = language.value;
    onCloseDlg = null; closeDlg(); void runWhisper(target, lang);
  }, true]]);
}
/** a pessoa cancelou: vale também para o que vem antes do Whisper, como a separação da voz */
let whisperStopped = false;
function whisperProgressDialog(title: string, initial: string) {
  const p = document.createElement('p'); p.setAttribute('role', 'status'); p.textContent = initial; whisperStopped = false;
  let prefix = '';
  const stop = () => { onCloseDlg = null; whisperStopped = true; void api.whisperCancel().catch(() => { /* já tinha acabado */ }); closeDlg() };
  onCloseDlg = () => { onCloseDlg = null; whisperStopped = true; void api.whisperCancel().catch(() => { /* já tinha acabado */ }) };
  dialog(title, [p], [['Cancel', stop]]);
  api.onWhisperProgress((s: string) => { const msg = s || initial; p.textContent = prefix ? `${prefix} · ${msg}` : msg });
  return Object.assign(() => { onCloseDlg = null; closeDlg() }, {
    step(pre: string, msg: string) { prefix = pre; p.textContent = pre ? `${pre} · ${msg}` : msg },
  });
}
const whisperWasCancelled = (e: any) => /cancel/i.test(`${e?.detail || ''} ${e?.message || ''}`);
async function runWhisper(targets: Clip[], lang: string) {
  try {
    const s = await api.whisperStatus();
    if (!s.ready) {
      const info = document.createElement('p'); info.textContent = api.isWin()
        ? `${s.modelName}. The audio stays on this PC. ${s.engine ? 'Setup downloads the model once.' : 'Setup downloads whisper.cpp (with GPU acceleration when available) and the model once.'}`
        : `${s.modelName}. The audio stays on this Mac. ${s.engine ? 'Setup downloads the model once.' : 'Setup builds whisper.cpp with Metal acceleration, then downloads the model once.'}`;
      dialog('Set up local Whisper?', [info], [['Cancel', closeDlg], ['Set up Whisper', () => {
        const done = whisperProgressDialog('Setting up Whisper', 'Preparing the local engine…');
        void api.whisperSetup().then(async () => { done(); await transcribeWords(targets, lang) }).catch(e => { done(); if (!whisperWasCancelled(e)) showError(e, 'WHI-001') });
      }, true]]); return;
    }
    await transcribeWords(targets, lang);
  } catch (e) { showError(e, 'WHI-001') }
}
async function transcribeWords(targets: Clip[], lang: string) {
  const iso = targets.some(c => c.p.voice === 'isolate');
  const dlg = whisperProgressDialog('Transcribing locally', iso ? 'Isolating the voice…' : 'Preparing audio…');
  try {
    const clips = await hearClips(targets, lang, () => whisperStopped, (pre, msg) => dlg.step(pre, msg));
    dlg(); if (!clips) return; // cancelou enquanto a voz era separada; a separação fica pronta para a prévia
    if (!clips.length) { toast(targets.length > 1 ? 'No speech was detected in this project' : 'No speech was detected inside this clip'); return }
    const k = capTrack(clips); for (const q of clips) { q.track = k; P.clips.push(q) }
    sel = clips[0].id; eng.build(P); commit(); renderAll(); setTime(clips[0].start); toast(`Added ${clips.length} caption entries`);
  } catch (e) {
    dlg(); if (!whisperWasCancelled(e)) showError(e, 'WHI-002');
  }
}
/** transcreve um ou mais clipes deduplicando arquivos-fonte repetidos (cortes do mesmo vídeo transcrevem só uma vez) */
async function hearClips(targets: Clip[], lang: string, stopped: () => boolean = () => false, onStep?: (pre: string, msg: string) => void): Promise<Clip[] | null> {
  const ordered = [...targets].sort((a, b) => a.start - b.start || a.track - b.track);
  const sources: { key: string; mediaId: string; path: string; iso: boolean }[] = [];
  const seen = new Set<string>();
  for (const c of ordered) {
    const p = c.media ? P.media[c.media]?.path : null; if (!p) continue;
    const iso = c.p.voice === 'isolate', key = `${p}|${iso ? 1 : 0}`;
    if (!seen.has(key)) { seen.add(key); sources.push({ key, mediaId: c.media!, path: p, iso }) }
  }
  const byKey = new Map<string, { text: string; start: number; end: number }[]>();
  for (let i = 0; i < sources.length; i++) {
    if (stopped()) return null;
    const src = sources[i], pre = sources.length > 1 ? `File ${i + 1} of ${sources.length}` : '';
    onStep?.(pre, src.iso ? 'Isolating the voice…' : 'Preparing audio…');
    // com a voz isolada no clipe, o Whisper ouve o mesmo arquivo que a prévia e a exportação: só a voz, no mesmo tempo do original
    const file = src.iso ? (await needVoice(src.mediaId)).voice : src.path;
    if (stopped()) return null;
    const result = await api.whisperTranscribe(file, lang);
    byKey.set(src.key, result.words || []);
  }
  const words: TimedWord[] = [];
  for (const c of ordered) {
    const p = c.media ? P.media[c.media]?.path : null; if (!p) continue;
    const key = `${p}|${c.p.voice === 'isolate' ? 1 : 0}`;
    words.push(...mapClipWords(c, byKey.get(key) || []));
  }
  return groupCaptionWords(words, P.W, P.H, P.fps);
}
/** transcreve o som de um único clipe pelo Whisper (usado pelo MCP) */
async function hearClip(c: Clip, lang: string, stopped: () => boolean = () => false): Promise<Clip[] | null> {
  return hearClips([c], lang, stopped);
}
/** os textos do projeto inteiro, pista por pista (também as de dentro dos aninhados), com os tempos do vídeo final. A pista com mais textos vem primeiro */
function captions(): { name: string; n: number; txt: string; srt: string }[] {
  const R = nst.whole(), by = new Map<string, { name: string; L: { a: number; b: number; s: string[] }[] }>();
  for (const c of flat(R).clips) {
    const [a, b] = span(c), s = c.type === 'text' ? String(c.p.upper ? String(c.p.text).toUpperCase() : c.p.text).split('\n').map(q => q.trim()).filter(Boolean) : []; if (!s.length || isCover(c) || b - a < 1e-6) continue;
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
/** nome do arquivo: o do projeto, sem os caracteres que o sistema recusa no nome */
function projectStem() { return cleanName(projName) || 'Untitled' }
const projectDir = () => file && file.includes('/') ? file.slice(0, file.lastIndexOf('/')) : '';
const secs = (s: number) => s >= 60 ? Math.floor(s / 60) + ' min ' + Math.round(s % 60) + ' s' : Math.ceil(s) + ' s';
export interface ExpOpts { size: number; fps: number; quality: string; codec: string; hw: boolean }
/** exportação em andamento ou a última. O Claude acompanha por aqui */
export interface Job { f: number; n: number; t0: number; state: 'running' | 'done' | 'canceled' | 'failed'; out: string; info?: string; e?: AvantikError; warn: string[]; end: Promise<void> }
let job: Job | null = null, extractBusy = false;
/** extrai o quadro atual como PNG na resolução do projeto e coloca na janela de mídias */
async function extractCurrentFrame() {
  if (extractBusy) return;
  if (job?.state === 'running') { toast('Wait for the export to finish'); return }
  if (playing) pause(); shapes.stop();
  extractBusy = true;
  const btn = $('#bframe') as HTMLButtonElement | null;
  if (btn) { btn.disabled = true; btn.textContent = 'Extracting…' }
  const target = P, epoch = projectEpoch, at = t;
  try {
    const r: { path: string; name: string; w: number; h: number } = await api.extractFrame(JSON.stringify(P), at, file);
    if (epoch !== projectEpoch || P !== target) return;
    const id = uid(), m: any = { kind: 'image', name: r.name, path: r.path, w: r.w, h: r.h, added: Date.now() };
    if (poolFolder && (target.bins || []).some(b => b.id === poolFolder)) m.bin = poolFolder;
    target.media[id] = m; loadMedia(id);
    try { lib.noteImport({ path: r.path, name: r.name, kind: 'image', w: r.w, h: r.h }) } catch (e) { note(e, 'APP-004') }
    commit(); showPool(true); if (!lib.isProject()) lib.show('project'); renderPool();
    toast(`Frame extracted to media pool: ${r.name}`);
  } catch (e) {
    if (epoch === projectEpoch) showError(e, 'EXP-003');
  } finally {
    if (epoch === projectEpoch) {
      extractBusy = false;
      if (btn) { btn.disabled = false; btn.textContent = 'Extract frame' }
    }
  }
}
/** exporta o projeto inteiro mostrando o andamento. `rows`: um vídeo por linha da planilha, na pasta `out` */
function runExport(o: ExpOpts, out: string, rows: (number | undefined)[] = [undefined]) {
  const R = nst.whole(), D = R.data, ext = CODECS[o.codec][1], json = JSON.stringify(R), J: Job = job = { f: 0, n: 0, t0: performance.now(), state: 'running', out, warn: [], end: Promise.resolve() };
  const pg = document.createElement('div'); pg.className = 'pg'; const bar = document.createElement('i'); pg.append(bar);
  const info = document.createElement('p'); info.textContent = 'Preparing…'; const name = document.createElement('p'); name.className = 'hint'; name.textContent = out.split(/[\\/]/).pop()!;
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
  <label class="opt" id="x_hwl"><input type="checkbox" id="x_hw"${o.hw ? ' checked' : ''}> ${api.isWin() ? 'Encode with the graphics card (much faster; turn off for the finest quality)' : "Encode with the Mac's chip (much faster; turn off for the finest quality)"}</label>
  ${D ? `<label class="opt"><input type="checkbox" id="xrows"> One video for each spreadsheet row (${D.rows.length})</label>` : ''}${nst.depth() ? '<p class="hint">The whole project is exported, not only the open nest.</p>' : ''}<p id="x_info"></p>`;
  const V = (id: string) => ($('#' + id) as HTMLSelectElement).value;
  /** bytes estimados. H.264 em bits por pixel; ProRes a partir de 1080p a 24 quadros/s. Sem vídeo nem áudio, o som conta zero */
  const about = (W: number, H: number, fps: number, dur: number, n: number) => {
    const px = W * H, sc = px / (1920 * 1080) * (fps / 24), q = o.quality;
    const bpf: Record<string, number> = { baixa: .07, media: .12, alta: .18, maxima: .3 }, pr: Record<string, number> = { baixa: 102, media: 147, alta: 220, maxima: 220 }, abr: Record<string, number> = { baixa: 128e3, media: 192e3, alta: 256e3, maxima: 320e3 };
    const vb = o.codec === 'prores4444' ? 330e6 * sc : o.codec === 'prores' ? (pr[q] || 220) * 1e6 * sc : (bpf[q] || .18) * px * fps * (o.codec === 'hevc' ? .55 : 1) * (o.hw ? 1.15 : 1);
    const ab = flat(R).clips.some(c => c.type === 'audio' || c.type === 'video') ? (o.codec.startsWith('prores') ? 1.536e6 : abr[q] || 256e3) : 0;
    return (vb + ab) * dur / 8 * n;
  };
  const upd = () => {
    Object.assign(o, { size: +V('x_res'), fps: +V('x_fps'), quality: V('x_q'), codec: V('x_codec'), hw: ($('#x_hw') as HTMLInputElement).checked });
    const pro = o.codec.startsWith('prores'), k = o.size ? o.size / short : 1, ev = (v: number) => Math.round(v * k / 2) * 2, vids = flat(R).clips.some(isMedia);
    const rowsN = ($('#xrows') as HTMLInputElement | null)?.checked && D ? D.rows.length : 1;
    $('#x_hwl').hidden = pro || !soft; ($('#x_q') as HTMLSelectElement).disabled = o.codec === 'prores4444';
    $('#x_info').textContent = `${ev(R.W)}×${ev(R.H)}, ${o.fps || R.fps} frames/s, ${secs(total(R))}.` + (k > 1 ? ' Shapes and text are redrawn at this resolution and stay sharp.' + (vids ? ' Videos and images are scaled up.' : '') : '') + ` About ${mb(about(ev(R.W), ev(R.H), o.fps || R.fps, total(R), rowsN))}${rowsN > 1 ? ` for ${rowsN} videos` : ''}.`;
  };
  dialog('Export video', [body], [['Cancel', closeDlg], ['Export', async () => {
    upd(); localStorage.setItem('export2', JSON.stringify(o));
    const perRow = !!($('#xrows') as HTMLInputElement | null)?.checked, out = await api.chooseOut(CODECS[o.codec][1], perRow, projectStem(), projectDir()); if (!out) return;
    const rows = perRow ? D!.rows.map((_, i) => i) : undefined, J = runExport(o, out, rows); await J.end;
    if (J.state === 'failed') return showError(J.e, 'EXP-002'); if (J.state === 'canceled') return toast('Export canceled');
    dialog('Video ready', [`<p>${esc(rows && rows.length > 1 ? `${rows.length} videos in ${out}` : J.out)}</p><p>${J.info}</p>`], [[api.isWin() ? 'Show in Explorer' : 'Show in Finder', () => { api.reveal(J.out); closeDlg() }], ['Close', closeDlg, true]]);
    for (const n of J.warn) showError('the image did not decode', 'EXP-010', n);
  }, true]]);
  for (const id of ['x_res', 'x_fps', 'x_codec', 'x_q', 'x_hw']) $('#' + id).onchange = upd; const xr = $('#xrows'); if (xr) xr.onchange = upd; upd();
}
/** as últimas escolhas de exportação */
function expOpts(soft: boolean): ExpOpts {
  let o: ExpOpts = { size: 0, fps: 0, quality: 'alta', codec: 'h264', hw: true }; try { o = { ...o, ...JSON.parse(localStorage.getItem('export2') || '{}') } } catch (e) { note(e, 'APP-004') }
  if (!CODECS[o.codec]) o.codec = 'h264'; if (!QUAL[o.quality]) o.quality = 'alta'; if (!soft) o.hw = true; return o;
}

/* ---------- ligações gerais ---------- */
function renderAll() { crumbs(); renderTL(); renderInsp(); caps.render(); if (lib.isProject()) renderPool(); else lib.refresh(); graph.sync(); draw(); $('#pinfo').textContent = `${P.W}×${P.H} · ${P.fps} fps` }
const popfx = $('#popfx');
popfx.innerHTML = `<h4>Effect layer</h4><p class="hint">Changes everything on the tracks below it. Click to add on top, or drag onto the timeline.</p><div class="fxs">${Object.entries(LAYERS).map(([k, [n, , f]]) => `<button data-lay="${k}"><i style="filter:${f}"></i>${esc(n)}</button>`).join('')}</div>`;
$('#bfx').onclick = () => { popfx.hidden = !popfx.hidden; popfx.style.top = Math.min($('#bfx').getBoundingClientRect().top, innerHeight - popfx.offsetHeight - 12) + 'px' };
popfx.onclick = e => { const b = (e.target as HTMLElement).closest('[data-lay]') as HTMLElement | null; if (!b) return; popfx.hidden = true; addLayer(b.dataset.lay!) };
const addLayer = (k: string, to: At | null = null) => { const c = mk('fx', { name: LAYERS[k][0], dur: 4 }, P.W, P.H); setLayer(c, k); tab = 'fx'; addClip(c, to) };
popfx.onpointerdown = e => { const b = (e.target as HTMLElement).closest('[data-lay]') as HTMLElement | null; if (b) dragNew(e, b.textContent!, 4, to => addLayer(b.dataset.lay!, to)) };
addEventListener('pointerdown', e => { if (!popfx.hidden && !(e.target as HTMLElement).closest('#popfx,#bfx')) popfx.hidden = true }, true);

/* ---------- prévia em cima ou na lateral ---------- */
/** 'auto': vai para a lateral quando o projeto é vertical */
const readLay = (v: string | null): LayoutPref => v === 'side' || v === 'top' || v === 'auto' ? v : 'auto';
let lay: LayoutPref = readLay(localStorage.getItem('layout')), pvw = +(localStorage.getItem('layoutw') || 0);
let layTall: boolean | null = null;
/** tamanho que a pessoa deu a cada painel, em px. 0 = o original, do CSS */
type Panel = 'left' | 'insp' | 'tl' | 'graph';
const panels: Record<Panel, number> = { left: 0, insp: 0, tl: 0, graph: 0 }, PVAR: Record<Panel, string> = { left: '--plw', insp: '--inw', tl: '--tlh', graph: '--grh' };
function readPanels(o: any) { for (const k of Object.keys(panels) as Panel[]) if (o?.[k] > 0 && o[k] < 1e4) panels[k] = Math.round(o[k]) }
try { readPanels(JSON.parse(localStorage.getItem('panels') || '{}')) } catch { /* preferência ilegível: fica o tamanho original */ }
/** aplica os tamanhos, sem deixar a prévia sumir numa janela menor */
function sizePanels(side: boolean) {
  const open = poolOn || capOn || sfxOn, S = document.body.style, g = document.body.classList.contains('graphon'), H = innerHeight - $('#top').offsetHeight - $('#bar').offsetHeight - 160;
  // o primeiro de cada par manda: o vizinho só encolhe depois que a prévia chega ao mínimo
  const left = clamp(panels.left || (capOn || sfxOn ? 284 : 244), 230, Math.max(230, Math.min(620, innerWidth - 84 - (side ? 520 : 240 + (panels.insp ? 260 : 344)))));
  const tl = clamp(panels.tl || Math.max(150, innerHeight * .3), 120, Math.max(120, H - (g ? panels.graph ? 110 : 168 : 0)));
  const use: Record<Panel, number> = { left, tl, insp: clamp(panels.insp, 260, Math.max(260, Math.min(620, innerWidth - 84 - (open ? left : 0) - 240))), graph: clamp(panels.graph, 110, Math.max(110, H - tl)) };
  for (const k of Object.keys(use) as Panel[]) if (panels[k]) S.setProperty(PVAR[k], use[k] + 'px'); else S.removeProperty(PVAR[k]);
}
/** põe cada divisória em cima da borda do painel dela */
function placeBars() {
  const side = document.body.classList.contains('side'), box = (q: string) => { const r = $(q).getBoundingClientRect(); return r.width && r.height ? r : null };
  const at: Record<Panel, DOMRect | null> = { left: box(capOn ? '#caps' : sfxOn ? '#sfx' : '#pool'), insp: side ? null : box('#insp'), tl: box('#tl'), graph: box('#graph') };
  for (const el of document.querySelectorAll<HTMLElement>('.rs')) {
    const k = el.dataset.rs as Panel, r = at[k]; el.hidden = !r; if (!r) continue;
    const [x, y, w, h] = k === 'left' ? [r.right - 2, r.top, 7, r.height] : k === 'insp' ? [r.left - 5, r.top, 7, r.height] : [r.left, r.top - 4, r.width, 7];
    Object.assign(el.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' });
  }
}
for (const el of document.querySelectorAll<HTMLElement>('.rs')) {
  const k = el.dataset.rs as Panel, done = () => { el.classList.remove('on'); savePrefs() };
  el.onpointerdown = e => {
    if (e.button) return; e.preventDefault(); el.setPointerCapture(e.pointerId); el.classList.add('on');
    const q = { left: capOn ? '#caps' : sfxOn ? '#sfx' : '#pool', insp: '#insp', tl: '#tl', graph: '#graph' }[k], r = $(q).getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY;
    el.onpointermove = ev => { panels[k] = Math.max(1, Math.round(k === 'left' ? r.width + ev.clientX - x0 : k === 'insp' ? r.width + x0 - ev.clientX : r.height + y0 - ev.clientY)); layout() };
  };
  // fica guardado o tamanho que coube, não o que o ponteiro pediu
  el.onlostpointercapture = () => { if (!el.onpointermove) return; el.onpointermove = null; const v = parseFloat(document.body.style.getPropertyValue(PVAR[k])); if (v) panels[k] = v; done() };
  el.ondblclick = () => { panels[k] = 0; layout(); done() };
}
function layout() {
  const r = resolveLayout(lay, layTall, P.W, P.H);
  layTall = r.tall;
  if (r.changedPref) { lay = r.pref; savePrefs() }
  const side = r.side, B = document.body, b = $('#blay'); B.classList.toggle('side', side); b.setAttribute('aria-pressed', String(side));
  b.title = side ? 'Move the preview above the timeline' : 'Move the preview to the side, at full window height'; b.setAttribute('aria-label', b.title);
  sizePanels(side);
  if (side) { const h = innerHeight - $('#top').offsetHeight - 32, w = pvw || Math.round(h * P.W / P.H) + 32; B.style.setProperty('--pvw', clamp(w, 220, Math.max(240, innerWidth - (poolOn || capOn || sfxOn ? 556 + (panels.left ? parseFloat(B.style.getPropertyValue('--plw')) : 244) : 560))) + 'px') }
  placeBars();
}
$('#blay').onclick = () => { lay = toggleLayout(document.body.classList.contains('side'), P.W, P.H); layout(); savePrefs(); fit(); renderTL() };
$('#grip').onpointerdown = e => { e.preventDefault(); const mv = (ev: PointerEvent) => { pvw = Math.round(innerWidth - ev.clientX); layout() }, up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); savePrefs() }; addEventListener('pointermove', mv); addEventListener('pointerup', up) };
$('#grip').ondblclick = () => { pvw = 0; layout(); savePrefs() };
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
  if (b.id === 'bmedia') return dragNew(e, 'Media', 3, async to => chooseMediaImport(false, to)); // solta no lugar e depois escolhe o arquivo
  dragNew(e, b.title && !b.querySelector('span') ? b.title : b.textContent!.trim(), 3, (to, at) => { const c = fresh_(b); if (at) { c.p.x = at[0]; c.p.y = at[1] } addClip(c, to) });
});
addEventListener('pointerdown', e => { if (!pop.hidden && !(e.target as HTMLElement).closest('#pop,#bshapes')) pop.hidden = true }, true);
$('#play').onclick = () => segPreview ? stopSegPreview(true) : playing ? pause() : play();
$('#bstart').onclick = () => { if (playing) pause(); setTime(0); follow() };
$('#bprev').onclick = () => stepT(-fr()); $('#bnext').onclick = () => stepT(fr());
$('#bframe').onclick = () => { void extractCurrentFrame() };
$('#bmb').onclick = () => { const L = mbSet(), on = !L.every(usesBlur); for (const c of L) c.p.mb = on; eng.build(P); commit(); renderInsp(); draw(); toast(`Motion blur ${on ? 'on' : 'off'}: ${picks().filter(mbAble).length ? L.length + (L.length > 1 ? ' clips' : ' clip') : 'whole project'}`) };
$('#bsplit').onclick = () => split(); $('#bdup').onclick = () => dup('forward'); $('#bdupl').onclick = () => dup('layer'); $('#bnest').onclick = () => { nestSel() }; $('#bdel').onclick = () => del(false); $('#bripple').onclick = () => del(true);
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
$('#bopen').onclick = open; $('#bsave').onclick = () => save(); $('#bname').onclick = () => promptName('Rename project'); $('#bcap').onclick = exportCaptions; $('#bvid').onclick = exportVideo;
$('#bwhis').onclick = () => whisperCaptions();
/** digitando num campo? Num slider, só as setas são dele */
const inField = (k = '') => { const a = document.activeElement as HTMLInputElement | null; return !!a?.closest?.('input,textarea,select') && (a.type !== 'range' || /^(Arrow|Home|End|Page)/.test(k)) };
const openPending = async () => { let r: any; try { r = await api.pending() } catch (e) { showError(e, 'PRJ-003'); return false } if (!r) return false; if (await canClose()) await openText(r.text, r.path); return true };
api.onOpenPending(openPending);
api.onPrepare((path: string, p: number) => { if (clearing) return; for (const [id, m] of Object.entries(P.media)) if (m.path === path && ready[id] && !ready[id].url) { const first = ready[id].pct === undefined; ready[id].pct = p; if (first) renderTL(); else for (const e of $$(`[data-pv="${id}"]`)) e.textContent = `preview ${p}%` } });
api.onMatte((pct: number, file: string) => {
  if (!cutRun) return; const c = byId(P, cutRun.id), m = c?.media && P.media[c.media]; if (!m || m.path !== file) return;
  cutRun.pct = pct; const b = $('#cutgo'); if (b && cur()?.id === cutRun.id) b.textContent = `Making mask… ${pct}%`;
});
api.onFlow((pct: number, file: string) => {
  if (!flowRun || flowRun.file !== file) return;
  flowRun.pct = pct; const s = $('#ofstat'); if (s && cur()?.id === flowRun.id) s.textContent = tr(`Generating optical flow… ${pct}%`);
});
let closing = false;
api.onMenu(async (cmd: string) => {
  if (cmd === 'quit') {
    if (closing) return; closing = true;
    try { if (await canClose()) await api.quit() } finally { closing = false }
    return;
  }
  if (cmd === 'clearCache') {
    dialog('Clear cache?', [`<p>This deletes preview copies, voice isolation, person masks, optical flow and log files. Previews, voice and optical flow are made again when needed. Person masks are removed until you make them again.</p>`], [
      ['Cancel', closeDlg],
      ['Clear', async () => {
        closeDlg(); if (clearing) return; if (playing) pause(); clearing = true; let busy = false, failed = false;
        try {
          const r: any = await api.clearCache();
          if (r?.busy) { busy = true; toast('Wait for the export to finish'); return }
        } catch (e) { failed = true; showError(e, 'APP-008') }
        finally {
          if (!busy) { forgetStore('masks'); forgetStore('flow'); forgetStore('voice'); forgetStore('previews'); if (!failed) toast('Cache cleared') }
          clearing = false;
        }
      }, true],
    ]);
    return;
  }
  if (cmd === 'undo') return inField() ? document.execCommand('undo') : undo();
  if (cmd === 'redo') return inField() ? document.execCommand('redo') : redo();
  if (cmd === 'new') { if (await canClose()) { newProject(); const n = await askName('Name this project', projName); if (n !== null) await applyName(n) } return }
  if (cmd === 'rename') { await promptName('Rename project'); return }
  if (cmd === 'open') return open();
  if (cmd === 'save') return save();
  if (cmd === 'saveAs') return save(true);
  if (cmd === 'packageAvntk') return void packageAvntk();
  if (cmd === 'relinkMedia') return void openRelinkDialog();
  if (cmd === 'import') return chooseMediaImport(true);
  if (cmd === 'search') { lib.search(); return }
  if (cmd === 'favorites') { showPool(true); lib.show('favorites'); return }
  if (cmd === 'presets') { showPool(true); lib.show('presets'); return }
  if (cmd === 'report') return reportBug();
  if (cmd === 'captions') return showCaps();
  if (cmd === 'sfx') return showSfx();
  if (cmd === 'scopes') { scopes.toggle(); return }
  if (cmd === 'settings') return openAppSettings();
  if (cmd === 'mcp') return mcp.manage().catch(e => showError(e, 'MCP-001'));
  if (cmd === 'svg') return importSVG();
  if (cmd === 'csv') return importCSV();
  if (cmd === 'font') return importFont();
  if (cmd === 'exportVideo') return exportVideo();
  if (cmd === 'extractFrame') return void extractCurrentFrame();
  if (cmd === 'exportCaptions') return exportCaptions();
  if (cmd === 'whisper') return whisperCaptions();
  if (cmd === 'dup') return dup('forward');
  if (cmd === 'dupLayer') return dup('layer');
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
  commit(); renderTL(); renderInsp(); draw(); graph.sync();
}
/** curva dos keyframes que estão na playhead */
function easeHere(k: string) {
  let n = 0; for (const c of under()) { const lt = t - c.start; for (const p in c.kf) { const i = keyIdx(c, p, lt); if (i >= 0) { setEase(c.kf[p][i], k); n++ } } eng.touch(c) }
  if (!n) { toast('Put the playhead on a keyframe of the selected clip'); return } commit(); renderTL(); renderInsp(); draw(); graph.sync(); toast(`${EASES[k]} from this keyframe to the next one`);
}
function fullPreview() { (document.fullscreenElement ? document.exitFullscreen() : $('#wrap').requestFullscreen()).catch(e => note(e, 'APP-001')) }
const board = makeClipboard({
  P: () => P, t: () => t, picks, cur, locked, del: () => del(false), overlap, freeTrack, nTracks, lockedTrack: (i, au) => !!metas(au)[i]?.lock, fitV1: c => { if (!v1Open()) return false; placeOnV1(c); return true }, open: () => nst.depth() ? nst.trail().map(c => c.nest!) : [], loadMedia, toast,
  done: ids => { eng.build(P); sel = ids[ids.length - 1] || null; multi = new Set(ids); commit(); renderAll() }, idle: () => !inField() && !errorOpen() && !$('#dlg').classList.contains('on') && !getSelection()?.toString(),
});
type MenuItem = { label: string; kbd?: string; run: () => void } | 'sep';
function closeMenu() { const m = $('#ctx'); if (m) m.hidden = true }
function openMenu(x: number, y: number, items: MenuItem[]) {
  const M = $('#ctx'); if (!M) return; M.innerHTML = '';
  for (const it of items) {
    if (it === 'sep') { M.insertAdjacentHTML('beforeend', '<hr>'); continue }
    const b = document.createElement('button'); b.type = 'button'; b.setAttribute('role', 'menuitem');
    const kbd = it.kbd && api.isWin() ? it.kbd.replace(/⇧⌘/g, 'Ctrl+Shift+').replace(/⌘/g, 'Ctrl+').replace(/⇧⌥/g, 'Alt+Shift+').replace(/⌥/g, 'Alt+').replace(/⇧/g, 'Shift+') : it.kbd;
    b.innerHTML = `${esc(it.label)}${kbd ? `<kbd>${esc(kbd)}</kbd>` : ''}`;
    b.onclick = () => { closeMenu(); it.run() }; M.append(b);
  }
  if (!M.childElementCount) return;
  M.hidden = false; const w = M.offsetWidth, h = M.offsetHeight;
  M.style.left = Math.max(8, Math.min(x, innerWidth - w - 8)) + 'px';
  M.style.top = Math.max(8, Math.min(y, innerHeight - h - 8)) + 'px';
}
function renameTrack(au: boolean, i: number) {
  const n = document.querySelector(`#rows .row[data-tr="${i}"][data-au="${au ? 1 : ''}"] .tn`);
  n?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
}
function addTrackBeside(au: boolean, i: number, above: boolean) {
  insertTrack(au ? (above ? i : i + 1) : (above ? i + 1 : i), au); eng.build(P); commit(); renderTL();
}
function clipMenu(e: MouseEvent, c: Clip) {
  if (!isSel(c.id)) select(c.id);
  const inside = t - c.start > 1e-3 && t - c.start < c.dur - 1e-3;
  const src = c.media ? P.media[c.media] : null;
  const items: MenuItem[] = [
    { label: 'Cut', kbd: '⌘X', run: () => board.command('cut') },
    { label: 'Copy', kbd: '⌘C', run: () => board.command('copy') },
    ...(board.canPaste() ? [{ label: 'Paste', kbd: '⌘V', run: () => board.command('paste') } as MenuItem] : []),
    { label: 'Duplicate forward', kbd: '⌘D', run: () => dup('forward') },
    { label: 'Duplicate to layer', kbd: '⇧⌘D', run: () => dup('layer') },
    'sep',
    ...(inside ? [{ label: 'Split at playhead', kbd: 'S', run: () => split() } as MenuItem] : []),
    { label: 'Delete', kbd: 'Delete', run: () => del(false) },
    { label: 'Ripple delete', kbd: '⇧Delete', run: () => del(true) },
    ...(c.type === 'video' ? [(c.p.mute
      ? { label: 'Restore audio', kbd: 'Z', run: () => { if (!lockMsg(c)) restoreAudio(c) } }
      : { label: 'Detach audio', kbd: 'Z', run: () => { if (!lockMsg(c)) detachAudio(c) } }) as MenuItem] : []),
    'sep',
    ...(c.type === 'nest' ? [{ label: 'Save as Preset', run: () => { void lib.saveNest(c) } } as MenuItem] : []),
    { label: 'Rename', run: () => { void renameClip(c) } },
    ...(src?.path ? [{ label: 'Reveal source media', run: () => api.reveal(src.path!) } as MenuItem] : []),
    { label: 'Copy appearance', kbd: '⇧⌘C', run: () => board.copyAttrs() },
    ...(board.canLook() ? [{ label: 'Paste appearance', kbd: '⇧⌘V', run: () => board.pasteAttrs() } as MenuItem] : []),
  ];
  openMenu(e.clientX, e.clientY, items);
}
function trackMenu(e: MouseEvent, au: boolean, i: number) {
  const m = metas(au)[i] || {}, snd = au || P.clips.some(c => !isA(c) && c.track === i && (c.type === 'video' || c.type === 'nest'));
  const empty = !P.clips.some(c => isA(c) === au && c.track === i);
  const items: MenuItem[] = [
    { label: 'Add track above', run: () => addTrackBeside(au, i, true) },
    { label: 'Add track below', run: () => addTrackBeside(au, i, false) },
    { label: 'Rename track', run: () => renameTrack(au, i) },
    { label: 'Duplicate track', run: () => dupTrack(au, i) },
    'sep',
    { label: m.lock ? 'Unlock' : 'Lock', run: () => { const q: any = metas(au)[i] || (metas(au)[i] = {}); q.lock = !q.lock; eng.build(P); commit(); renderTL() } },
  ];
  if (snd) items.push({ label: m.mute ? 'Unmute' : 'Mute', run: () => { const q: any = metas(au)[i] || (metas(au)[i] = {}); q.mute = !q.mute; eng.build(P); eng.syncMedia(t, playing); commit(); renderTL(); updOverlay() } });
  if (!au) items.push({ label: m.cap ? 'Make regular track' : 'Make caption track', run: () => { if (m.lock) return toast('That track is locked'); const q: any = metas(au)[i] || (metas(au)[i] = {}); q.cap = !q.cap; if (!q.cap) delete q.cap; commit(); eng.build(P); renderTL(); draw(); toast(q.cap ? 'Caption track: it stays in front of the other tracks' : 'Regular track') } });
  if (!au) items.push({ label: m.off ? 'Show track' : 'Hide track', run: () => { const q: any = metas(au)[i] || (metas(au)[i] = {}); q.off = !q.off; eng.build(P); commit(); renderTL(); updOverlay() } });
  if (empty && nTracks(au) > 1) items.push('sep', { label: 'Delete track', run: () => delTrack(au, i) });
  openMenu(e.clientX, e.clientY, items);
}
function emptyMenu(e: MouseEvent, au: boolean, i: number) {
  const items: MenuItem[] = [];
  if (board.canPaste()) items.push({ label: 'Paste', kbd: '⌘V', run: () => { if (playing) pause(); setTime(timeAt(e.clientX)); board.command('paste') } });
  items.push({ label: 'Add track', run: () => addTrackBeside(au, i, true) });
  items.push({ label: 'Insert media…', run: () => { void insertMediaAt(au, i, e.clientX) } });
  openMenu(e.clientX, e.clientY, items);
}
async function insertMediaAt(au: boolean, i: number, x: number) {
  const epoch = projectEpoch, target = P;
  let list: { path: string; name: string; kind: string }[] = [];
  try { list = await api.importMedia() } catch (err) { showError(err, 'MED-003'); return }
  if (epoch !== projectEpoch || P !== target || !list?.length) return;
  const start = timeAt(x), lockedHere = !!metas(au)[i]?.lock;
  addMediaFiles(list, { au, start, track: lockedHere ? null : i, gap: au ? i + 1 : i });
}
function mediaMenu(e: MouseEvent, id: string) {
  const m = P.media[id]; if (!m) return;
  const moves: MenuItem[] = [];
  if (m.bin) moves.push({ label: 'Move into folder: Media', run: () => moveToBin(id, null) });
  for (const b of [...(P.bins || [])].sort((a, c) => a.name.localeCompare(c.name, undefined, { sensitivity: 'base' }))) if (b.id !== m.bin) moves.push({ label: `Move into folder: ${b.name}`, run: () => moveToBin(id, b.id) });
  const items: MenuItem[] = [
    { label: 'Add to timeline', kbd: 'Enter', run: () => { void useMedia(id) } },
    ...(m.path ? [{ label: api.isWin() ? 'Reveal in Explorer' : 'Reveal in Finder', run: () => api.reveal(m.path!) } as MenuItem] : []),
    ...(m.path && (m.kind === 'image' || m.kind === 'video' || m.kind === 'audio') ? [{ label: 'Add to Favorites', run: () => { void lib.addDropped([m.path!]) } } as MenuItem] : []),
    { label: 'Rename', run: () => { void renameMedia(id) } },
    { label: 'Show media information', run: () => { void mediaInfo(id) } },
    ...(moves.length ? ['sep' as MenuItem, ...moves] : []),
    'sep',
    { label: 'Remove from media bin', run: () => rmMedia([id]) },
  ];
  openMenu(e.clientX, e.clientY, items);
}
async function renameMedia(id: string) {
  const m = P.media[id]; if (!m) return; const n = await askText('Rename media', m.name, 'This is the name in the media bin. Clips that still use this name change with it. The file on disk stays as it is.');
  if (n === null) return; const name = n.trim(); if (!name || name === m.name) return; const old = m.name; m.name = name;
  for (const q of nst.seqs()) for (const c of q.clips) if (c.media === id && c.name === old) c.name = name;
  commit(); renderAll();
}
async function renameClip(c: Clip) {
  const n = await askText('Rename clip', c.name, 'The name is only a label. The media does not change.');
  if (n === null) return; const name = n.trim(); if (!name || name === c.name) return;
  c.name = name; commit(); renderTL(); renderInsp();
}
async function mediaInfo(id: string) {
  const m = P.media[id]; if (!m) return;
  const lines = [`<p><b>${esc(m.name)}</b></p>`, `<p>${esc(m.kind)}${m.w && m.h ? ` · ${m.w}×${m.h}` : ''}${m.dur ? ` · ${m.dur.toFixed(2)} s` : ''}</p>`];
  if (m.path) {
    try {
      const i = await api.info(m.path);
      const bits = [i.codec, i.acodec && `audio ${i.acodec}`, i.fps ? `${Math.round(i.fps)} fps` : '', i.audio ? `${i.ach || 2} ch` : 'no audio'].filter(Boolean);
      lines.push(`<p>${esc(bits.join(' · '))}</p>`, `<p class="hint">${esc(m.path)}</p>`);
    } catch (err) { note(err, 'MED-003'); lines.push('<p>The file could not be read.</p>'); }
  }
  dialog('Media information', lines, [['Close', closeDlg, true]]);
}
$('#rows').addEventListener('contextmenu', e => {
  e.preventDefault(); const tg = e.target as HTMLElement;
  const cl = tg.closest('.tc') as HTMLElement | null;
  if (cl) { const c = byId(P, cl.dataset.id); if (c) clipMenu(e, c); return }
  const row = tg.closest('.row[data-tr]') as HTMLElement | null; if (!row) return;
  const au = !!row.dataset.au, i = +row.dataset.tr!;
  if (tg.closest('.lab')) trackMenu(e, au, i); else if (tg.closest('.lane')) emptyMenu(e, au, i);
});
$('#tl').addEventListener('contextmenu', e => {
  if ((e.target as HTMLElement).closest('#rows')) return;
  e.preventDefault();
  const items: MenuItem[] = [];
  if (board.canPaste()) items.push({ label: 'Paste', kbd: '⌘V', run: () => { if (playing) pause(); setTime(timeAt(e.clientX)); board.command('paste') } });
  items.push({ label: 'Add video track', run: () => { P.tracks++; commit(); renderTL() } }, { label: 'Add audio track', run: () => { P.atracks++; commit(); renderTL() } });
  openMenu(e.clientX, e.clientY, items);
});
$('#pooll').addEventListener('contextmenu', e => {
  if (!lib.isProject()) return; const g = e.target as HTMLElement;
  const bin = g.closest('[data-bin]') as HTMLElement | null, it = g.closest('[data-mid]') as HTMLElement | null;
  e.preventDefault();
  if (bin?.dataset.bin) folderMenu(e, bin.dataset.bin);
  else if (it?.dataset.mid) mediaMenu(e, it.dataset.mid!);
  else openMenu(e.clientX, e.clientY, [{ label: 'New folder', run: () => { void newFolder() } }]);
});
addEventListener('pointerdown', e => {
  const tg = e.target as HTMLElement;
  if (!tg.closest('#ctx')) closeMenu();
  if (segPreview && !tg.closest('#play')) stopSegPreview(!tg.closest('#ticks'));
}, true);
addEventListener('keydown', e => { if ($('#ctx').hidden || e.key !== 'Escape') return; e.preventDefault(); e.stopPropagation(); closeMenu() }, true);
addEventListener('keydown', e => {
  if (errorOpen()) return;
  if (!$('#ctx').hidden) return;
  if ($('#dlg').classList.contains('on')) { if (e.key === 'Escape') closeDlg(); return }
  const m = e.metaKey || e.ctrlKey, K = e.key, k2 = K.toLowerCase();
  if (segPreview && (K === ' ' || K === 'Escape')) {
    const a = document.activeElement as HTMLInputElement | null;
    const typing = !!a?.closest?.('textarea') || (a?.tagName === 'INPUT' && !/^(range|checkbox|radio|button|color)$/.test(a.type));
    if (!typing || K === 'Escape') { e.preventDefault(); stopSegPreview(true); return }
  }
  if (m && !e.altKey && !e.shiftKey && k2 === 'k') { e.preventDefault(); lib.search(); return }
  if (lib.findOpen() && K === 'Escape') { e.preventDefault(); lib.closeSearch(); return }
  if (inField(e.key)) return;
  if (lib.findOpen()) return;
  if (m) {
    if (e.altKey) return;
    if (K === '+' || K === '=' || K === '-' || K === '_') { e.preventDefault(); zoomTL(pps * (K === '-' || K === '_' ? 1 / 1.3 : 1.3)) }
    else if (e.shiftKey && k2 === 'f') { e.preventDefault(); fullPreview() }
    return;
  }
  if (previewId && !/^(Shift|Alt|Control|Meta|CapsLock|Tab)$/.test(K)) { // com a prévia de uma mídia aberta, Espaço toca a mídia; outra tecla volta para a timeline
    const v = previewMedia(), on = e.target as HTMLElement; if (K === ' ' && reel && !on.closest('#poolv button')) { e.preventDefault(); reel.toggle(); return }
    if (on.closest('#poolv') && K !== 'Escape') return;
    if (K === ' ' && v) { e.preventDefault(); if (v.paused) void v.play().catch(() => {}); else v.pause(); return } // play() recusa quando é pausado logo depois
    showPreview(null); if (K === 'Escape') { e.preventDefault(); return }
  }
  if (shapes.key(K)) { e.preventDefault(); return }
  if (K === ' ') { e.preventDefault(); playing ? pause() : play() }
  else if (e.altKey && e.shiftKey && e.code === 'KeyK') { e.preventDefault(); keyHere() }
  else if (k2 === 's') split();
  else if (k2 === 'c' && !e.shiftKey && !e.altKey) { shapes.stop(); setTool('blade') }
  else if (e.shiftKey && k2 === 'c') split(t, P.clips);
  else if (k2 === 'v' && !e.shiftKey && !e.altKey) { shapes.stop(); setTool('select') }
  else if (k2 === 'a' && !e.altKey) selectSide(e.shiftKey);
  else if (e.shiftKey && k2 === 'z') fitTL();
  else if (k2 === 'z' && !e.altKey) { const c = cur(); if (c?.type !== 'video') toast('Select a video to detach or restore its audio'); else if (!lockMsg(c)) { if (c.p.mute) restoreAudio(c); else detachAudio(c) } }
  else if (k2 === 'g' && !e.altKey && !e.shiftKey) { e.preventDefault(); graph.toggle() }
  else if (K === 'F7' || K === 'F8' || K === 'F9') { e.preventDefault(); easeHere(K === 'F7' ? 'in' : K === 'F8' ? 'out' : 'smooth') }
  else if ((k2 === 'q' || k2 === 'w') && !e.repeat) trimTo(k2);
  else if (k2 === 'p') shapes.startPen();
  else if (K === 'Delete' || K === 'Backspace') { e.preventDefault(); del(e.shiftKey) }
  else if (K === 'ArrowLeft' || K === 'ArrowRight') { e.preventDefault(); stepT((K === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 1 : fr())) }
  else if (K === 'Home') setTime(0); else if (K === 'End') setTime(total(P));
  else if (k2 === 'k') pause(); else if (k2 === 'l') { if (e.repeat) return; if (playing) { if (playRate !== 2) { playRate = 2; eng.playAt = 2; vhost.clock = 2; eng.syncMedia(t, true); $('#time').textContent = timeText(t) } } else play() } else if (k2 === 'j') stepT(-1);
  else if (K === 'Escape') { if (maskEd) { maskEd = null; renderInsp(); updOverlay() } else if (cropEd) { cropEd = null; renderInsp(); updOverlay() } else if (pinEd) { pinEd = null; renderInsp(); updOverlay() } else if (tool !== 'select') setTool('select'); else if (sel) select(null); else closeNest() }
});
new ResizeObserver(() => { if (P) fit() }).observe($('#wrap'));
new ResizeObserver(() => { if (P) renderTL() }).observe($('#tl'));
{ const ro = new ResizeObserver(() => { if (P) placeBars() }); for (const q of ['#pool', '#caps', '#sfx', '#insp', '#graph', '#tl', '#main']) ro.observe($(q)) }

const mcp = makeMcp({
  P: () => P, t: () => t, sel: () => picks().map(c => c.id), file: () => file, projName: () => projName, dirty: () => dirty, last: () => last, busy: () => $('#dlg').classList.contains('on'),
  flush: () => { if (playing) pause(); shapes.stop(); commit() },
  apply: ids => { eng.build(P); commit(); selectMany(ids.filter(id => byId(P, id))); renderAll() },
  restore: s => { if (snap() !== s) { const was = picks().map(c => c.id); nst.load(normProject(JSON.parse(s))); eng.build(P); selectMany(was.filter(id => byId(P, id))); fit(); renderAll() } },
  overlap, free: c => isA(c) ? freeTrack(c.start, c.dur, c.id, true) : c.type === 'video' && !P.vt[0]?.lock && !overlap(0, c.start, c.dur, c.id) ? 0 : topTrack(c),
  reparent, clipOf, split: (ids, at) => { selectMany(ids); split(at); return picks().map(c => c.id) }, del: (ids, ripple) => { selectMany(ids); del(ripple) }, undo, toast, dialog, closeDlg,
  whole: nst.whole, trail: () => nst.depth() ? nst.trail() : [], span: nst.length, shared: c => nst.count(c.nest!), nest: nst.nest, unnest: nst.unnest, detach: nst.detach, openNest, closeNest,
  speedOpts, measure, lut: async p => { cubes[p] = parseCube(await api.readLUT(p)) }, loadMedia, clearMediaCache: id => { delete ready[id]; delete peaks[id]; delete films[id]; delete pics[id] }, saveTo, captions,
  mac: () => api.hasLocalAi(), trackMask, trackRun: () => trackRun, makeMask, maskRun: () => cutRun,
  whisperReady: async () => !!(await api.whisperStatus())?.ready, hear: (c, lang) => hearClip(c, lang), rescale: (W, H) => { rescale(W, H); fit(); setTimeout(fit) }, splitAudio, capTrack,
  job: () => job, startExport: async (o, out) => { const { hw } = expOpts(await api.softEncode()); return runExport({ size: 0, fps: 0, quality: 'alta', codec: 'h264', ...o, hw }, out) },
  linkOn: () => linkOn, packOn: () => packOn, v1Open, placeOnV1, closeGaps, deleteFollowers, relieve: (ids: Set<string>) => relieve(P, ids, parkClip, locked),
});
function applyWorkspace(w: any) {
  if (!w || typeof w !== 'object') return;
  if (w.trackH === 'compact' || w.trackH === 'normal' || w.trackH === 'expanded' || w.trackH === '') trackH = w.trackH;
  if (typeof w.pps === 'number' && w.pps >= 2 && w.pps <= 400) pps = w.pps;
  if (typeof w.poolOn === 'boolean') poolOn = w.poolOn;
  if (w.lay === 'auto' || w.lay === 'side' || w.lay === 'top') lay = w.lay;
  if (typeof w.pvw === 'number' && isFinite(w.pvw)) pvw = w.pvw;
  if (Array.isArray(w.openSecs)) {
    const ptToEn = new Map<string, string>(); for (const [en, pt] of Object.entries(PT)) if (!ptToEn.has(pt)) ptToEn.set(pt, en);
    openSecs.clear();
    for (const s of w.openSecs) if (typeof s === 'string' && s.length < 80) openSecs.add(ptToEn.get(s) || s);
  }
  if (w.tab === 'ctl' || w.tab === 'col' || w.tab === 'fx' || w.tab === 'au') tab = w.tab;
  if (w.scopes && typeof w.scopes === 'object') wantScopes = w.scopes;
  if (typeof w.graphOn === 'boolean') wantGraph = w.graphOn;
  if (w.libTab === 'project' || w.libTab === 'favorites' || w.libTab === 'presets' || w.libTab === 'recent') wantTab = w.libTab;
  if (typeof w.linkOn === 'boolean') linkOn = w.linkOn;
  if (typeof w.packOn === 'boolean') packOn = w.packOn;
  if (typeof w.poolSort === 'string') poolSort = poolSortOf(w.poolSort);
  if (typeof w.poolList === 'boolean') poolList = w.poolList;
  readPanels(w.panels);
  syncModes();
  const z = $('#zoom') as HTMLInputElement; if (z) z.value = String(Math.round(pps));
}
const graph = makeGraph({
  cur, t: () => t, fps: () => P?.fps || 30, locked, toast, touch: c => { eng.touch(c) }, commit, refresh: () => { renderTL(); renderInsp(); draw() }, setTime, prefs: savePrefs,
});
const scopes = makeScopes({
  stage: () => $('#stage'),
  capture: (r, maxW) => api.captureStage(r, maxW),
  isPlaying: () => playing,
  onToggle: () => wheels?.draw(),
  save: savePrefs,
});
const wheels = makeWheels({
  cur, t: () => t, locked: c => lockMsg(c),
  setVal: (c, k, v) => setProp(c, k, v),
  toggleKeys: (c, keys) => {
    const lt = t - c.start; if (lt < 0 || lt > c.dur) { toast('Put the playhead inside the clip to add keyframes'); return }
    const allAt = keys.some(k => keyIdx(c, k, lt) >= 0);
    for (const k of keys) {
      const i = keyIdx(c, k, lt);
      if (allAt) {
        if (i >= 0) { const v = c.kf[k][i].v; c.kf[k].splice(i, 1); if (!c.kf[k].length) { delete c.kf[k]; c.p[k] = v } }
      } else if (i < 0) {
        const v = kv(c, k, lt); (c.kf[k] = c.kf[k] || []).push({ t: lt, v, e: 'smooth' }); c.kf[k].sort((x, y) => x.t - y.t);
      }
    }
    eng.touch(c); if (isMedia(c)) vhost.repaint(); commit(); renderTL(); syncInsp(); draw(); graph.sync();
  },
  hasKeyAt: (c, keys) => { const lt = t - c.start; return lt >= 0 && lt <= c.dur && keys.some(k => keyIdx(c, k, lt) >= 0) },
  hasAnyKey: (c, keys) => keys.some(k => !!c.kf[k]?.length),
  live: c => { eng.touch(c); if (isMedia(c)) vhost.repaint(); draw(); syncInsp() },
  commit: () => { commit(); renderTL(); graph.sync() },
  toggleScopes: () => scopes.toggle(),
  scopesOn: () => scopes.isOn(),
});
const lib = makeAssets({
  P: () => P, whole: nst.whole, depth: nst.depth, esc, toast, dialog, closeDlg, armClose: fn => { onCloseDlg = fn }, addClip, loadMedia, drag: dragNew,
  showProject: () => { poolSig = ''; renderPool() }, chrome: poolChrome, register, measure, useMedia, warmLut: async (p: string) => { cubes[p] = parseCube(await api.readLUT(p)) },
  fileUrl: api.fileUrl, reveal: api.reveal, openMenu, prefs: savePrefs, mmss,
});
// abertura normal: projeto vazio, sem mexer na sessão, nas cópias nem nos recentes.
// queda: o registro some ao ser lido, e a próxima abertura oferece o que não foi salvo.
// tamanho e língua da interface antes de abrir o projeto, para a janela já aparecer como a pessoa deixou
applySize(); setLang(uiLang());
(async () => {
  try {
    let w: any = null; try { w = await api.workspaceGet() } catch (e) { note(e, 'APP-004') }
    if (w) applyWorkspace(w);
    const down = await api.crashed();
    if (down) await recoverCrash(down);
    if (!P) newProject({ session: false });
    if (wantGraph) graph.setOpen(true);
    if (wantScopes) scopes.restore(wantScopes);
    if (wantTab && wantTab !== 'project') lib.setTab(wantTab);
  } finally {
    prefsOn = true; syncModes(); showPool(poolOn); if (P) { graph.sync(); layout() }
  }
  await openPending();
  $('#play').innerHTML = ICON.play;
  document.fonts.ready.then(() => draw());
})().catch(e => { showError(e); if (!P) newProject({ session: false }) }); // sem projeto aberto a janela ficaria morta
(window as any).__player = vhost; (window as any).__autosave = autosaveDisk; // para os testes automáticos
