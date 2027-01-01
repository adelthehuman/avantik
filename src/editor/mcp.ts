// Conexão com o Claude, do lado do editor: executa as ferramentas no projeto aberto e mostra o estado na barra de cima.
// Cada pedido de mudança é tudo ou nada e vira um passo só do desfazer. Passa pelas mesmas funções que a pessoa usa.
import { ANIM, BASE, byId, Clip, CUT_Q, CutQ, EASES, mkPath, f3, hasRamp, isA, isDesc, isMedia, flipClip, isVisual, kv, MASKK, mk, NEST_MAX, normBez, onFrame, parseCSV, PRESETS, Project, rampRange, rate, sliceRamp, SPEED, speedAt, srcAt, srcSpan, SHAPES, total, TrackMeta, TRANS, TYPES, uid } from '../engine/model';
import { BARS_MAX, STATIC_MAX, STATIC_MIN, TONE_MIN } from '../engine/bars';
import { clockText, isClock } from '../engine/clock';
import { barsClips, staticClip } from './generate';
import { aimCounter, canShake, counterProof, countText, thouMark } from '../engine/count';
import { captionClipName, TEXT_ONLY_PRESETS } from '../engine/textanim';
import { checkExpr, EXPR_PROPS, normProc, PROC_KINDS } from '../engine/proc';
import { MASTER_DEF } from '../engine/master';
import type { Lock, Stab } from '../engine/stab';
import { ALIAS, checkProp, checkArgs, GROUPS, QUALITY, Refuse, rulesFor, SPLIT_CELL, SPLIT_HELP, SPLIT_LINES } from '../mcp/spec';
import { boxOn } from '../engine/track';
import { addMark, clipBeats, dropMarks, MARK_COLORS } from '../engine/marks';
import type { Beats, Marker } from '../engine/model';
import { applyBatch, applyEffects, planCurve, readBez, writeCurve } from '../mcp/curves';
import { adoptPreset, nestDepth, packNest } from '../library/place';
import { normPath, parsePath, Sub } from '../engine/path';
import { AvantikError, Code, note } from '../errors';
import type { McpState } from '../main/mcp';
import type { ExpOpts, Job, TrackDone, TrackOpts } from './app';
import { bare } from './nest';
import { cutPieces } from './cut';
import { talkTracks } from './transcript';
import type { Kit, KitItem } from '../library/brand';
import { fillers, lineUp, paragraphs, PAUSE_KEEP, PAUSE_MIN, pauses, repeats, tidyRanges, type Heard, type Piece } from '../engine/speech';
import { followersIn, followersOf, isV1 } from './link';
import { beside, roll, rollRange, slide, slideRange, slip, slipRange, type Reel } from './trims';
import { camOf, switchCam } from '../engine/cams';
import { canSpeed, setSpeed, speedPlan } from './speed';
import type { SplitView } from './splitview';
import { bestLayout, CELL_MIN, cellClip, layoutOf, LAYOUT_KEYS, limits, spare, ZOOM_MAX } from '../engine/split';
import { api, showError } from './faults';

interface Ctx {
  P(): Project; t(): number; sel(): string[]; file(): string | null; /** nome mostrado, mesmo sem arquivo */ projName(): string; dirty(): boolean; last(): string; busy(): boolean;
  /** desenha tudo de novo e guarda no histórico, se algo mudou */ apply(ids: string[]): void; /** volta ao estado dado, sem passar pelo histórico */ restore(s: string): void; /** guarda o que a pessoa deixou no meio */ flush(): void;
  overlap(track: number, s: number, d: number, ex: string, au: boolean): boolean; free(c: Clip): number; reparent(c: Clip, pid: string | null): boolean; clipOf(id: string): Promise<Clip>;
  split(ids: string[], at: number): string[]; del(ids: string[], ripple: boolean): void; undo(): void; toast(s: string): void; dialog(title: string, body: (Node | string)[], btns: [string, () => void, boolean?][]): void; closeDlg(): void;
  /** aninhados: o projeto inteiro, os clipes abertos (de fora para dentro), a duração do conteúdo e quantos clipes dividem o mesmo */ whole(): Project; trail(): Clip[]; span(c: Clip): number; shared(c: Clip): number; nest(L: Clip[], name?: string): Clip | string; unnest(c: Clip): { ids: string[]; lost: string }; detach(c: Clip): void; /** Split view: as mesmas ações da interface */ sv(): SplitView; openNest(c: Clip): void; closeNest(n?: number): void;
  /** máscara de pessoa: só no Mac; makeMask devolve o motivo (texto) ou a geração (true pronta, false cancelada) */ mac(): boolean; makeMask(c: Clip, q: CutQ): Promise<boolean> | string; maskRun(): { id: string; pct: number } | null;
  /** segue um rosto ou objeto: texto é o motivo de não dar, null é cancelado */ trackMask(c: Clip, o: TrackOpts): Promise<TrackDone | string | null> | string; trackRun(): { id: string; pct: number } | null;
  /** o clipe inteiro acompanha um rosto ou objeto do vídeo; mesmas respostas */ trackClip(c: Clip, v: Clip, o: { mode: 'face' | 'object'; at: number; resize: boolean; box?: { x: number; y: number; width: number; height: number } }): Promise<TrackDone | string | null> | string;
  /** Whisper: pronto para transcrever, e as legendas de um clipe (sem pôr no projeto) */ whisperReady(): Promise<boolean>; hear(c: Clip, lang: string): Promise<Clip[] | null>;
  /** muda o tamanho do quadro, levando as posições junto; separa o som de um vídeo num clipe de áudio */ rescale(W: number, H: number): void; splitAudio(c: Clip): Clip; /** pista de legenda livre para estes clipes, criada se preciso */ capTrack(L: Clip[]): number;
  /** fala: clipes com som de uma pista, o que já se transcreveu do arquivo, e transcrever o que falta */ talkers(track: string): Clip[]; heardNow(c: Clip): Promise<Heard | null>; listen(L: Clip[], lang: string): Promise<void>;
  /** kits de marca: aplicar é um passo do desfazer */ brandKits(): Promise<Kit[]>; brandRun(k: Kit, on: Set<string>): Promise<string>; brandHas(i: KitItem): boolean;
  /** batidas de um arquivo de som, sem pôr no projeto (null: sem ritmo firme), e cortar clipes nelas (texto: o motivo de não dar) */ hearBeats(media: string): Promise<Beats | null>; cutToBeat(L: Clip[], every: number): number | string;
  /** cortes de cena de um clipe, em instantes da timeline, e dividir neles; multicâmera a partir de clipes (texto: o motivo) */ findScenes(c: Clip, sens: string): Promise<number[]>; stabilize(c: Clip): Promise<Stab | null | string>; lockOn(c: Clip, box: { x: number; y: number; width: number; height: number }, at: number): Promise<Lock | null | string>; splitScenes(c: Clip, T: number[]): Clip[]; multicam(L: Clip[], sound: string): Clip[] | string; cutClip(c: Clip, at: number): Clip; reel(): Reel;
  speedOpts: Parameters<typeof setSpeed>[3]; measure(f: { path: string; name: string; kind: string }): Promise<any>; lut(path: string): Promise<void>; loadMedia(id: string): void; clearMediaCache(id: string): void; saveTo(path: string): Promise<boolean>; captions(): { name: string; n: number; txt: string; srt: string }[]; job(): Job | null; startExport(o: Partial<ExpOpts>, out: string): Promise<Job>;
  /** modos da janela, não do arquivo: a ligação e o encaixe sem buracos */ linkOn(): boolean; packOn(): boolean;
  /** a V1 aceita encaixe: não está travada e só tem mídia */ v1Open(): boolean; /** põe o clipe na V1 antes de ele entrar na lista */ placeOnV1(c: Clip): void; closeGaps(): void;
  /** apaga quem começa em [a, b) nas outras pistas. Pista travada fica */ deleteFollowers(a: number, b: number): void; /** seguidor que ficou em cima de outro vai para uma pista nova do tipo dele */ relieve(ids: Set<string>): void;
}
const r6 = (v: number) => +v.toFixed(6), clone = <T,>(o: T): T => JSON.parse(JSON.stringify(o)), E = 1e-4;
const brief = (c: Clip) => short(c.type === 'text' ? c.p.text : c.name);
const short = (s: string, n = 60) => { const o = s.replace(/\s+/g, ' ').trim(); return o.length > n ? o.slice(0, n - 1) + '…' : o };

export function makeMcp(X: Ctx) {
  const P = () => X.P(), snap = (v: number) => r6(Math.round(v * P().fps) / P().fps);
  const no = (s: string): never => { throw new Refuse(s) };
  const clip = (id: string) => byId(P(), id) || no(`There is no clip "${id}". Use list_clips to get the current ids.`);
  const meta = (au: boolean, i: number): TrackMeta => (au ? P().at : P().vt)[i] || {}, count = (au: boolean) => au ? P().atracks : P().tracks;
  const tname = (c: Clip) => (isA(c) ? 'A' : 'V') + (c.track + 1);
  const open = (c: Clip) => { if (meta(isA(c), c.track).lock) no(`Track ${tname(c)} is locked by the person ("${c.name}"). Ask them to unlock it.`); return c };
  /** 'V3' -> índice; a pista logo depois da última é criada */
  function track(s: string, au: boolean, make = true) {
    const m = /^([VA])(\d+)$/i.exec(s.trim()); if (!m) return no(`"${s}" is not a track. Use V1, V2… or A1, A2…`);
    if ((m[1].toUpperCase() === 'A') !== au) no(au ? 'Audio clips go on tracks A1, A2…' : 'This clip goes on tracks V1, V2…'); const i = +m[2] - 1, n = count(au);
    if (i < 0 || i > n || (i === n && !make)) no(`There is no track ${s.toUpperCase()}. The last one is ${au ? 'A' : 'V'}${n}.`);
    if (i === n) { if (au) P().atracks++; else P().tracks++ } if (make && meta(au, i).lock) no(`Track ${s.toUpperCase()} is locked by the person.`); return i;
  }
  /** cria as pistas que o pedido usa logo depois da última, em qualquer ordem */
  function grow(L: (string | undefined)[]) { for (const au of [false, true]) { const W = new Set(L.filter(Boolean).map(s => s!.trim().toUpperCase())); while (W.has((au ? 'A' : 'V') + (count(au) + 1))) if (au) P().atracks++; else P().tracks++ } }
  const time = (v: number, what = 'start') => v < 0 ? no(`${what} cannot be before 0.`) : snap(v), length = (v: number) => Math.max(1 / P().fps, v) === v ? Math.max(snap(v), r6(1 / P().fps)) : no(`dur must be at least one frame (${f3(1 / P().fps)} s).`);
  const setA = (c: Clip, k: 'inA' | 'outA', a: any) => { if (!PRESETS[a.preset]) no(`Unknown animation preset "${a.preset}". Call describe_properties for the list.`); if (TEXT_ONLY_PRESETS.has(a.preset) && c.type !== 'text') no(`The "${a.preset}" preset is only for text clips.`); if (!isVisual(c) && a.preset !== 'none') no(`A ${c.type} clip has no entrance or exit animation.`); if (a.dur !== undefined && !(a.dur > 0 && a.dur <= 60)) no('The animation dur must be between 0 and 60 seconds.'); c[k] = { k: a.preset, d: a.dur ?? c[k].d } };
  const setTr = (c: Clip, a: any) => { if (isA(c)) no('Audio clips have no transition.'); if (!a || a.preset === 'none') { delete c.trans; return } if (!TRANS[a.preset]) no(`Unknown transition "${a.preset}". Use ${Object.keys(TRANS).join(', ')}, or none.`); if (a.dur !== undefined && !(a.dur >= .05 && a.dur <= 5)) no('The transition dur must be between 0.05 and 5 seconds.'); c.trans = { k: a.preset, d: a.dur ?? c.trans?.d ?? .45 } };
  function setProps(c: Clip, o: Record<string, any>) {
    for (const k in o) {
      const [p, v] = checkProp(c.type, k, o[k]);
      if (c.kf[p]?.length) no(`"${p}" of clip ${c.id} has keyframes. Change it with set_keyframes.`);
      if (p === 'lut' && v && !P().luts[v]) no(`There is no LUT "${v}". get_project lists the LUTs; import_media adds .cube files.`);
      if (p === 'flipX' || p === 'flipY') { if (c.p[p] !== v) flipClip(c, p); continue } // o recorte e a máscara viram junto, como no botão
      if (p === 'tmTrack') {
        const ti = Math.round(v);
        if (ti >= 0 && (ti >= P().tracks || ti === c.track)) no(`tmTrack ${ti} must be another video track (0 to ${P().tracks - 1}, excluding this clip's track V${c.track + 1}), or -1 for none.`);
        c.p.tmTrack = ti;
        if (ti >= 0 && !c.p.tmMode) c.p.tmMode = 'alpha';
        else if (ti < 0) c.p.tmMode = '';
        continue;
      }
      c.p[p] = v;
      if (p === 'text' && c.type === 'text' && (meta(false, c.track).cap || c.words?.length)) c.name = captionClipName(String(v));
    }
  }
  /** caminho personalizado para texto em caminho */
  function textPath(c: Clip, d: unknown) {
    if (c.type !== 'text') no(`text_path applies only to text clips, not ${c.type}.`);
    if (d === null || d === '') { c.p.tPath = ''; c.p.tPathData = null; return }
    const { path, box } = normPath(svg(d, 'text_path'));
    c.p.tPath = 'custom'; c.p.tPathData = path;
    c.p.tPathW = Math.max(80, Math.min(8000, Math.round(box.w)));
    c.p.tPathH = Math.max(80, Math.min(8000, Math.round(box.h)));
  }
  /** comportamentos procedurais empilháveis */
  function setProc(c: Clip, raw: unknown) {
    if (isA(c)) no('Audio clips do not support procedural animation.');
    if (raw === null || (Array.isArray(raw) && !raw.length)) { delete c.proc; return }
    if (!Array.isArray(raw)) return no('proc must be an array of behaviors or null.');
    for (const it of raw) if (!it || typeof it.kind !== 'string' || !(it.kind in PROC_KINDS)) no(`Unknown procedural kind "${it?.kind}". Use: ${Object.keys(PROC_KINDS).join(', ')}.`);
    const cleaned = normProc(raw);
    if (cleaned?.length) c.proc = cleaned; else delete c.proc;
  }
  /** expressões matemáticas seguras por propriedade */
  function setExpr(c: Clip, raw: unknown) {
    if (isA(c)) no('Audio clips do not support expressions.');
    if (raw === null) { delete c.expr; return }
    if (typeof raw !== 'object' || Array.isArray(raw)) no('expr must be an object mapping property names to expressions, or null.');
    const next: Record<string, string> = { ...(c.expr || {}) };
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (!(k in EXPR_PROPS)) no(`Expression property "${k}" is not supported. Use: ${Object.keys(EXPR_PROPS).join(', ')}.`);
      if (v === null || v === '') { delete next[k]; continue }
      if (typeof v !== 'string') return no(`Expression for "${k}" must be a string or null.`);
      const s = v.trim().slice(0, 240), err = checkExpr(s);
      if (err) no(`Invalid expression for "${k}": ${err}`);
      next[k] = s;
    }
    if (Object.keys(next).length) c.expr = next; else delete c.expr;
  }
  /** depois das mudanças: nada em cima de nada (exceto crossfade parcial de áudio na mesma pista), e só mídia que existe */
  function check(L: Clip[]) {
    for (const c of new Set(L)) {
      const hit = P().clips.find(o => {
        if (o === c || isA(o) !== isA(c) || o.track !== c.track) return false;
        if (!(c.start < o.start + o.dur - E && c.start + c.dur > o.start + E)) return false;
        // áudio na mesma pista permite sobreposição parcial (crossfade equal-power), desde que um não engula o outro
        if (isA(c) && !((c.start <= o.start + E && c.start + c.dur >= o.start + o.dur - E) || (o.start <= c.start + E && o.start + o.dur >= c.start + c.dur - E))) return false;
        return true;
      });
      if (hit) no(`"${short(c.name)}" (${f3(c.start)}-${f3(c.start + c.dur)} s) would overlap "${short(hit.name)}" (${hit.id}, ${f3(hit.start)}-${f3(hit.start + hit.dur)} s) on ${tname(c)}. Use another track or time.`);
      const m = c.media ? P().media[c.media] : null; if (c.srcIn < -E) no(`"${short(c.name)}" would start before the beginning of its media.`);
      if (m?.dur && m.kind !== 'image' && !c.p.freeze && srcAt(c, c.dur) > m.dur + speedAt(c, c.dur) / P().fps + E) no(`"${short(c.name)}" needs ${f3(srcAt(c, c.dur))} s of media, but the file has ${f3(m.dur)} s.`);
      if (c.nest && c.srcIn + c.dur > X.span(c) + 1 / P().fps + E) no(`"${short(c.name)}" needs ${f3(c.srcIn + c.dur)} s, but the content of the nest has ${f3(X.span(c))} s.`);
    }
  }
  /** espera a pessoa soltar o mouse e faz a mudança inteira, ou nada */
  let held = false; addEventListener('pointerdown', () => { held = true }, true); for (const e of ['pointerup', 'pointercancel', 'blur']) addEventListener(e, () => { held = false }, true);
  const mine: string[] = [];
  interface Mask { q: CutQ; end: boolean; job: Promise<string> }
  /** máscaras de pessoa pedidas pelo MCP, por clipe, até alguém ver o resultado */ const masks = new Map<string, Mask>();
  /** rastreamentos pedidos pelo MCP, por clipe, com o pedido que os começou */ const tracks = new Map<string, { ask: string; end: boolean; job: Promise<string> }>();
  /** transcrições pedidas pelo MCP, por clipe */ const hears = new Map<string, { end: boolean; job: Promise<string> }>(); let listening: Promise<string> | null = null;
  /** trabalho longo: responde quando acaba ou quando a espera passa; o trabalho segue sozinho */
  const beating = new Map<string, Promise<string>>();
  async function follow(job: Promise<string>, wait: number | undefined, pending: () => string, code: Code): Promise<string> {
    const done = await Promise.race([job.then(s => ({ s }), (x: unknown) => ({ x })), sleep(Math.min(45, Math.max(0, wait ?? 40))).then(() => null)]);
    if (!done) return pending();
    if ('x' in done) { if (done.x instanceof Refuse) throw done.x; const x = AvantikError.from(done.x, code); return no(`${x.title}. ${x.text} ${x.hint}`) }
    return done.s;
  }
  /** caminho SVG (d) em subcaminhos, conferido */
  function svg(d: unknown, what: string): Sub[] {
    if (typeof d !== 'string' || !d.trim() || d.length > 200000) no(`${what} must be SVG path data, like "M0 0 L100 0 L50 80 Z".`);
    let L: Sub[] = []; try { L = parsePath(d as string) } catch { /* abaixo diz o que fazer */ }
    L = L.filter(q => q.p.length && q.p.every(n => n.length === 6 && n.every(Number.isFinite)));
    if (!L.some(q => q.p.length > 1)) no(`${what} has no drawable segment. Use M, L, H, V, C, S, Q, T, A and Z commands.`);
    return L;
  }
  /** máscara desenhada: o caminho vem em pixels do clipe, com 0,0 no canto de cima à esquerda */
  function maskPath(c: Clip, d: unknown) {
    if (!rulesFor(c.type).mask) no(`A ${c.type} clip cannot have a mask.`);
    for (const q of ['mX', 'mY', 'mW', 'mH']) if (c.kf[q]?.length) no(`"${q}" of clip ${c.id} has keyframes. Remove them with set_keyframes before drawing the mask.`);
    if (d === null || d === '') { c.p.mask = ''; c.p.mPath = null; return }
    const w = c.type === 'nest' ? P().W : c.p.w, h = c.type === 'nest' ? P().H : c.p.h, { path, box } = normPath(svg(d, 'mask_path'));
    const m = { mX: (box.x + box.w / 2 - w / 2) / w * 100, mY: (box.y + box.h / 2 - h / 2) / h * 100, mW: box.w / w * 100, mH: box.h / h * 100 };
    if (Math.abs(m.mX) > 500 || Math.abs(m.mY) > 500 || m.mW < 1 || m.mH < 1 || m.mW > 1000 || m.mH > 1000) no(`mask_path must stay near the clip: it is drawn in the clip's own pixels, 0 0 at its top left and ${f3(w)} ${f3(h)} at its bottom right.`);
    c.p.mask = 'path'; c.p.mPath = path; for (const k in m) c.p[k] = r6((m as any)[k]);
  }
  async function calm() {
    for (let i = 0; held && i < 100; i++) await new Promise(r => setTimeout(r, 50)); if (held) no('The person is dragging something. Try again in a moment.');
    if (X.busy()) no('Avantik has a dialog open (an export or a question). Try again when the person closes it.');
    X.flush();
  }
  async function edit(f: () => string[], say: (ids: string[]) => string): Promise<string> {
    await calm(); const before = X.last(); let ids: string[], cut = '';
    try { ids = f(); const n = [count(false), count(true)]; X.apply(ids); if (n[0] !== count(false) || n[1] !== count(true)) cut = ` Empty tracks were removed and the rest renumbered: now V1-V${count(false)} and A1-A${count(true)}.` } catch (e) { X.restore(before); throw e }
    if (X.last() !== before) { mine.push(bare(X.last())); if (mine.length > 200) mine.shift() } const s = say(ids); X.toast(`MCP: ${s} (⌘Z to undo)`); return s[0].toUpperCase() + s.slice(1) + '.' + cut;
  }
  const many = (n: number, w = 'clip') => `${n} ${w}${n === 1 ? '' : 's'}`;
  const modes = () => `Modes: Link ${X.linkOn() ? 'on' : 'off'}, No gaps ${X.packOn() ? 'on' : 'off'}.`;
  /** pasta pelo id ou pelo nome exato, quando só uma tem esse nome */
  function folderId(ref: string): string {
    const bins = P().bins || [], hit = bins.find(b => b.id === ref); if (hit) return hit.id;
    const named = bins.filter(b => b.name === ref);
    if (named.length === 1) return named[0].id;
    if (named.length > 1) no(`Several folders are named ${JSON.stringify(ref)}: ${named.map(b => b.id).join(', ')}. Pass the id.`);
    no(`There is no folder ${JSON.stringify(ref)}.${bins.length ? ` Folders: ${bins.map(b => `${b.id} ${JSON.stringify(b.name)}`).join(', ')}.` : ' The project has no folders. set_media_bins creates them.'}`);
  }
  /** troca o arquivo de um clipe que já tem mídia. Mais curto: recusa o pedido inteiro */
  function replaceMedia(c: Clip, id: string) {
    const m = P().media[id]; if (!m) no(`There is no media "${id}". get_project lists them.`);
    if (!c.media) no(`Clip ${c.id} has no media to replace.`); if (m.kind !== c.type) no(`Media ${id} is ${m.kind}, not ${c.type}.`); if (c.media === id) return;
    if (m.kind !== 'image') { const have = m.dur || 0, need = srcSpan(c); if (have + 1 / P().fps < need) no(`"${m.name}" is shorter than this clip (${have.toFixed(2)} s of media, ${need.toFixed(2)} s needed), so it was not replaced.`) }
    const old = P().media[c.media]; c.media = id; if (m.kind !== 'image') c.srcIn = 0; if (old && c.name === old.name) c.name = m.name; X.loadMedia(id);
  }
  /** mover o início na V1, com a ligação ligada, leva quem começa no trecho antigo. Quem tem o próprio início no pedido fica */
  function shiftLinked(shifts: { id: string; start: number; dur: number; delta: number }[], own: Set<string>) {
    if (!X.linkOn() || !shifts.length) return; const moved = new Set<string>();
    for (const s of shifts) for (const f of followersIn(P().clips, s.start, s.start + s.dur, new Set([s.id]))) {
      if (meta(isA(f), f.track).lock || moved.has(f.id) || own.has(f.id)) continue;
      f.start = onFrame(f.start + s.delta, P().fps); moved.add(f.id);
    }
    if (moved.size) X.relieve(moved);
  }

  // ---------- leitura ----------
  const speedTag = (c: Clip) => hasRamp(c) ? ` ramp ${rampRange(c.ramp!).map(f3).join('–')}x` : rate(c) !== 1 ? ` at ${f3(rate(c))}x` : '';
  const extras = (c: Clip) => [c.nest && P().nests[c.nest]?.split ? `split view ${P().nests[c.nest].split!.k}` : '', camOf(P(), c) ? `camera ${c.cam!.k + 1} of ${P().cams![c.cam!.id].angles.length}` : '', c.type !== 'text' && SHAPES.has(c.type) ? c.p.fill : '', isClock(c) ? `timer ${c.p.nBack ? 'down' : 'up'} from ${clockText(c.p.nBase * 1000, { ms: c.p.nMs })}` : c.type === 'text' && c.p.num ? `counter ${c.p.n0}→${c.p.n1}` : '', c.type === 'text' && c.p.tPath ? `path ${c.p.tPath}` : '', SHAPES.has(c.type) && (+c.p.repN || 1) > 1 ? `repeat ×${c.p.repN}` : '', c.p.skOn && canShake(c.type) ? `shake ${c.p.skI}px` : '', c.proc?.length ? `proc ${c.proc.map(i => i.kind).join(',')}` : '', c.expr && Object.keys(c.expr).length ? `expr ${Object.keys(c.expr).join(',')}` : '', c.p.mask ? `mask ${c.p.mask}${c.p.mInv ? ' inverted' : ''}` : '', c.p.tmTrack >= 0 && c.p.tmMode ? `matte ${c.p.tmMode}:V${c.p.tmTrack + 1}` : '', c.p.freeze ? `frozen@${f3(c.p.freezeT)}s` : '', c.media ? `media ${c.media}${c.srcIn ? ` from ${f3(c.srcIn)}s` : ''}${speedTag(c)}` : '', Object.keys(c.kf).filter(k => c.kf[k]?.length).length ? 'keyframes: ' + Object.keys(c.kf).filter(k => c.kf[k]?.length).join(',') : '', c.inA.k !== 'none' ? 'in: ' + c.inA.k : '', c.outA.k !== 'none' ? 'out: ' + c.outA.k : '', c.trans ? 'transition: ' + c.trans.k : '', c.parent ? 'parent ' + c.parent : '', c.p.mute ? 'muted' : '', c.nest && !P().nests[c.nest]?.split ? `nest of ${many(P().nests[c.nest]?.clips.length || 0)}, ${f3(X.span(c))} s${c.srcIn ? `, from ${f3(c.srcIn)}s` : ''}${X.shared(c) > 1 ? `, shared by ${X.shared(c)} clips` : ''}` : ''].filter(Boolean).join('; ');
  const line = (c: Clip) => [c.id, tname(c), `${f3(c.start)}-${f3(c.start + c.dur)}`, c.type, JSON.stringify(short(c.type === 'text' ? c.p.text : c.name)), extras(c)].filter(Boolean).join(' | ');
  const differ = ['x', 'y', 'w', 'h', 'rot', 'scale', 'op', 'text', 'fill', 'font', 'size', 'vol'];
  /** vista curta de um clipe: sem caminhos, e só as propriedades pedidas quando há uma lista */
  function viewClip(c: Clip, opt: { props?: string[]; keys?: boolean; sample?: boolean }) {
    const D = mk(c.type, {}, P().W, P().H).p, names = opt.props?.length ? opt.props : differ, props: any = {}, lt = Math.max(0, Math.min(c.dur, X.t() - c.start));
    for (const k0 of names) {
      const k = ALIAS[k0] || k0; if (!(k in rulesFor(c.type))) continue; if (c.type === 'text' && (k === 'w' || k === 'h')) continue;
      const v = opt.sample && ANIM.includes(k) ? kv(c, k, lt) : c.p[k];
      if (opt.props?.length || JSON.stringify(v) !== JSON.stringify(D[k])) props[k] = v;
    }
    const o: any = { id: c.id, type: c.type, name: c.name, track: tname(c), start: f3(c.start), end: f3(c.start + c.dur) };
    if (c.nest) o.nest = c.nest; if (c.media) o.media = c.media; if (c.parent) o.parent = c.parent;
    if (Object.keys(props).length) o.props = props;
    Object.assign(o, look(c));
    if (opt.keys) {
      const kf: any = {}, want = opt.props?.length ? new Set(opt.props.map(n => ALIAS[n] || n)) : null;
      for (const k in c.kf) if (c.kf[k]?.length && (!want || want.has(k))) kf[k] = c.kf[k].map(q => ({ t: f3(q.t), v: q.v, ease: q.e || 'smooth', ...(q.e === 'bezier' && q.bz ? { bezier: [...q.bz] } : {}) }));
      if (Object.keys(kf).length) o.keyframes = kf;
    }
    return o;
  }
  /** contador e tremor explícitos, mesmo iguais ao padrão e mesmo com filtro de props */
  function look(c: Clip) {
    const o: any = {};
    if (isClock(c)) o.timer = { from: c.p.nBase, at: c.p.nAt, direction: c.p.nBack ? 'down' : 'up', milliseconds: c.p.nMs, format: c.p.nFmt, stop_at_zero: c.p.nStop, prefix: c.p.nPre, suffix: c.p.nSuf, now: countText(c, Math.max(0, X.t() - c.start)) };
    else if (c.type === 'text' && c.p.num) o.counter = {
      from: c.p.n0, to: c.p.n1, at: c.p.nAt, duration: c.p.nDur, direction: c.p.nWay,
      decimals: c.p.nDec, decimal: c.p.nDot, thousands: c.p.nThou, prefix: c.p.nPre, suffix: c.p.nSuf,
      pad: c.p.nPad, ease: c.p.nEase, ...(c.p.nEase === 'bezier' && Array.isArray(c.p.nBz) ? { bezier: [...c.p.nBz] } : {}),
      now: countText(c, Math.max(0, X.t() - c.start)),
    };
    if (c.p.skOn && canShake(c.type)) o.shake = {
      intensity: c.p.skI, speed: c.p.skS, x: c.p.skX, y: c.p.skY, rotation: c.p.skR, seed: c.p.skSeed, smooth: c.p.skSm,
      keyed: ['skI', 'skS', 'skX', 'skY', 'skR'].filter(k => c.kf[k]?.length),
    };
    if (c.proc?.length) o.proc = c.proc;
    if (c.expr && Object.keys(c.expr).length) o.expr = c.expr;
    return o;
  }
  const curveCtx = () => ({ clip, open, fps: P().fps, no, lutOk: (id: string) => !!P().luts[id] });
  const markLine = (m: Marker) => `${m.id} | ${f3(m.t)} | ${JSON.stringify(m.name)}${m.color !== 'yellow' ? ` | ${m.color}` : ''}`;
  const READ: Record<string, (a: any) => any> = {
    async get_project() {
      const p = P(), rows = (au: boolean) => Array.from({ length: count(au) }, (_, i) => { const L = p.clips.filter(c => isA(c) === au && c.track === i), m = meta(au, i); return `${au ? 'A' : 'V'}${i + 1}${m.name ? ` "${m.name}"` : ''}: ${many(L.length)}${[m.cap && 'caption track, always in front', m.lock && 'locked', m.off && 'hidden', m.mute && 'muted', m.view === 'film' && 'thumbnails', m.view === 'wave' && 'waveform'].filter(Boolean).map(s => ', ' + s).join('')}` });
      const M = Object.entries(p.media), T = rows(false).reverse(), empty = T.filter(s => /: 0 clips(,|$)/.test(s)).length;
      const O = X.trail(), L = Object.entries(p.luts);
      const folder = (bin?: string) => { if (!bin) return ''; const b = (p.bins || []).find(x => x.id === bin); return ` | folder ${JSON.stringify(b ? b.name : bin)}` };
      const allPaths = M.map(([, m]) => m.path).filter((x): x is string => !!x);
      const missSet = new Set(allPaths.length && typeof api.checkMissing === 'function' ? await api.checkMissing(allPaths) : []);
      const missIds = M.filter(([, m]) => m.path && missSet.has(m.path)).map(([id]) => id);
      return [`Project: ${X.projName()}${X.dirty() ? ' (not saved)' : ''}`, ...(O.length ? [`Open timeline: ${O.map(c => JSON.stringify(c.name)).join(' > ')}, a nest. Everything below is about it. open_nest with null goes back to the main timeline.`] : []), `Frame: ${p.W}x${p.H}, ${p.fps} fps, background ${p.bg}`, `Duration: ${f3(total(p))} s, ${many(p.clips.length)}`, `Playhead: ${f3(X.t())} s. Selected: ${X.sel().slice(0, 20).join(', ') || 'nothing'}`, modes(),
        ...(missIds.length ? [`Missing media (${missIds.length}): ${missIds.join(', ')}. Use clip_action action="relink" to locate files or scan a folder.`] : []),
        ...(p.io ? [`Marked range: ${f3(p.io.a ?? 0)} to ${f3(p.io.b ?? total(p))} s.`] : []), ...(p.marks?.length ? ['Markers (id | time | name):', ...p.marks.slice(0, 100).map(markLine), ...(p.marks.length > 100 ? [`and ${p.marks.length - 100} more`] : [])] : []),
        `Tracks, front to back:`, ...T.filter(s => !/: 0 clips(,|$)/.test(s)), ...(empty ? [`(${empty} empty video tracks)`] : []), ...rows(true),
        ...(p.bins?.length ? ['Folders:', ...p.bins.map(b => `${b.id} | ${JSON.stringify(b.name)}${b.parent ? ` | inside ${JSON.stringify((p.bins || []).find(x => x.id === b.parent)?.name || b.parent)}` : ''}`)] : []),
        M.length ? 'Media:' : 'Media: none. import_media adds files.', ...M.slice(0, 200).map(([id, m]) => `${id} | ${m.kind} | ${JSON.stringify(m.name)}${m.path && missSet.has(m.path) ? ' | MISSING' : ''}${m.dur && m.kind !== 'image' ? ` | ${f3(m.dur)} s` : ''}${m.w && m.kind !== 'audio' ? ` | ${m.w}x${m.h}` : ''}${folder(m.bin)}${m.beats ? ` | beats found, ${m.beats.bpm} BPM` : ''}${m.lib ? ' | from a preset' : ''}`), ...(M.length > 200 ? [`and ${M.length - 200} more`] : []),
        ...(L.length ? ['LUTs: ' + L.map(([id, l]) => `${id} = ${JSON.stringify(l.name)}`).join(', ')] : []), ...(p.fonts.length ? ['Project fonts: ' + p.fonts.map(f => f.family).join(', ')] : []), ...(p.data ? [`Spreadsheet: ${p.data.rows.length} rows, columns ${p.data.cols.join(', ')}. Use {{column}} in texts.`] : [])].join('\n');
    },
    list_clips(a) {
      const tr = a.track ? track(a.track, /^a/i.test(a.track), false) : -1, au = /^a/i.test(a.track || ''), q = a.query?.toLowerCase();
      const L = P().clips.filter(c => (tr < 0 || (c.track === tr && isA(c) === au)) && (!a.type || c.type === a.type) && (a.from === undefined || c.start + c.dur > a.from) && (a.to === undefined || c.start < a.to) && (!q || (c.name + '\n' + (c.type === 'text' ? c.p.text : '')).toLowerCase().includes(q))).sort((x, y) => x.start - y.start || x.track - y.track);
      const at = Math.max(0, Math.floor(a.offset || 0)), n = Math.min(500, Math.max(1, Math.floor(a.limit || 100))), S = L.slice(at, at + n); return (L.length ? `${many(L.length)}${S.length < L.length ? `, showing ${S.length ? `${at + 1}-${at + S.length}` : 'none at this offset'}` : ''}:\n` : 'No clips match.') + S.map(line).join('\n');
    },
    get_clips(a) {
      return JSON.stringify(a.ids.map((id: string) => {
        const c = clip(id), D = mk(c.type, {}, P().W, P().H).p, p: any = {}; for (const k in rulesFor(c.type)) if (['x', 'y', 'w', 'h', 'fill', 'text', 'font', 'size'].includes(k) ? !(c.type === 'text' && (k === 'w' || k === 'h')) : JSON.stringify(c.p[k]) !== JSON.stringify(D[k])) p[k] = c.p[k];
        const kf: any = {}; for (const k in c.kf) if (c.kf[k]?.length) kf[k] = c.kf[k].map(q => ({ t: f3(q.t), v: q.v, ease: q.e || 'smooth', ...(q.e === 'bezier' && q.bz ? { bezier: [...q.bz] } : {}) }));
        return { id, type: c.type, name: c.name, track: tname(c), start: f3(c.start), dur: f3(c.dur), ...(c.media ? { media: c.media, src_in: f3(c.srcIn), ...(rate(c) !== 1 ? { speed: f3(rate(c)) } : {}) } : {}), ...(c.nest && P().nests[c.nest]?.split ? { split_view: P().nests[c.nest].split!.k, src_in: f3(c.srcIn) } : c.nest ? { nest_seconds: f3(X.span(c)), src_in: f3(c.srcIn), shared_by: X.shared(c) } : {}), ...(c.parent ? { parent: c.parent } : {}), props: p, ...(Object.keys(kf).length ? { keyframes: kf } : {}), ...(c.inA.k !== 'none' ? { anim_in: { preset: c.inA.k, dur: c.inA.d } } : {}), ...(c.outA.k !== 'none' ? { anim_out: { preset: c.outA.k, dur: c.outA.d } } : {}), ...(c.trans ? { transition: { preset: c.trans.k, dur: c.trans.d } } : {}), ...look(c) };
      }));
    },
    describe_properties(a) {
      const rule = (r: any) => typeof r === 'string' ? { color: 'color "#rrggbb"', bool: 'true or false', text: 'text', lut: 'LUT id from get_project, or "" for none' }[r] : typeof r[1] === 'number' ? `${r[1]} to ${r[2]}; ${r[0]}` : r.map((v: string) => v || '"" (none)').join(' | ');
      return [...GROUPS.filter(g => !a.type || g[1](a.type)).map(([n, on, o]) => `${n} (${Object.keys(TYPES).filter(on).join(', ')})\n` + Object.entries(o).map(([k, r]) => `  ${k}${ANIM.includes(k) ? '*' : ''}: ${rule(r)}; default ${JSON.stringify(BASE[k])}`).join('\n')),
        ...(!a.type || a.type === 'nest' ? [SPLIT_HELP] : []), '* can have keyframes. Defaults of w, h, rad and fill change with the clip type.', 'Easing "bezier" stores handles on that key as bezier: [x1, y1, x2, y2]. x is 0 to 1 and y is -1.5 to 2.5, so the curve can overshoot. linear, smooth, in and out stay the same presets. back, bounce, elastic and hold are unchanged.', 'Text counters use set_counter: one call sets the range, the timing, the formatting and the type. While num is on, the number replaces the text on screen. Shake uses set_shake. On an effect layer it moves the elements on the tracks below, inside the layer area, and the layer stays put. On video, image, text and shapes it moves that clip. Intensity, speed, the axis shares and the rotation can have keyframes. The same frame always gives the same offset.', 'Masks use set_mask: shape or drawn path, position, size, feather, invert and keyframes in one call. On an effect layer the mask limits where the effects act, shake included. track_mask writes the keyframes that make a mask follow a face or an object.', 'Person cutout runs locally on macOS, Windows and Linux, on a video or a still image: cut shows the mask, cutQ is fast, balanced or accurate. make_person_mask (or Make mask in the app) builds the mask and turns cut on. On a video it covers the source time that clip uses, and extending the clip builds the new part into the same mask. A still image is one mask for the whole picture. The mask is stored by the app, not in the project. Setting cut without that mask changes nothing. Preview and export use the same mask.', 'Also accepted: ' + Object.entries(ALIAS).map(([k, v]) => `${k} = ${v}`).join(', '), 'Easings: ' + Object.keys(EASES).join(', '), 'In and out presets: ' + Object.entries(PRESETS).map(([k, v]) => `${k} (${v})`).join(', '),         'Transitions, on the incoming clip (add_clips and update_clips field "transition", not a property): ' + Object.entries(TRANS).map(([k, v]) => `${k} (${v})`).join(', ') + '. preset "none" removes it. The picture moves across the cut with the previous clip on the same track; the sound cuts.',
        'Text on custom path: set tPath ("arc"|"circle"|"wave") via props, or pass add_clips/update_clips field text_path with SVG path data (null clears). Animate tPathOff (%) and tPathBend (-100..100).',
        'Procedural animation (add_clips/update_clips fields proc and expr): proc is an array of {kind, speed?, amp?, phase?, axis?, seed?, on?} with kinds: ' + Object.keys(PROC_KINDS).join(', ') + '. expr maps props (' + Object.keys(EXPR_PROPS).join(', ') + ') to safe math expressions with vars t, T, dur, fps, val, p, w, h and functions sin, cos, tan, abs, min, max, clamp, floor, ceil, round, sqrt, pow, mod, mix, smoothstep, step, saw, tri, noise, wiggle.',
        'clip_action runs freeze (splits video at "at" and inserts "dur" s frozen clip), extend (extends last frame by "dur" s), reverse (creates reversed video/audio copy), upscale (factor 2 or 4 native Lanczos+sharpen), or relink (replacement file with media id, or folder path to auto-relink all missing media).',
        'save_project accepts .json or self-contained .avntk packages (bundles JSON + all media, fonts, and LUTs).'].join('\n');
    },
    where: () => ({ file: X.file(), name: X.projName(), keep: [...Object.values(P().media).map(m => m.path), ...Object.values(P().luts).map(l => l.path), ...P().fonts.map(f => f.path)].filter(Boolean) }) as any,
    captions_text: () => X.captions() as any,
    project_json: () => ({ json: JSON.stringify(P()), last: Math.max(0, total(P()) - 1 / P().fps) }) as any,
    async list_presets(a) {
      const L: any[] = await api.presetList(), q = String(a.query || '').toLowerCase();
      const S = L.filter(p => (!a.category || p.category === a.category) && (!q || (p.name + p.description + p.category).toLowerCase().includes(q)));
      if (!S.length) return L.length ? 'No presets match.' : 'No presets saved. In the app, right-click a nest and choose Save as Preset.';
      return S.map(p => `${p.id} | ${JSON.stringify(p.name)}${p.category ? ' | ' + JSON.stringify(p.category) : ''} | ${p.clips} clips | ${p.media} media${p.description ? ' | ' + JSON.stringify(short(p.description, 80)) : ''}`).join('\n');
    },
    inspect_project(a) {
      const p = P(), lim = Math.min(500, Math.max(1, Math.floor(a.limit || 200))), opt = { props: a.props, keys: !!a.keys, sample: !!a.sample };
      const row = (au: boolean) => Array.from({ length: count(au) }, (_, i) => {
        const m = meta(au, i), n = p.clips.filter(c => isA(c) === au && c.track === i).length;
        return { name: (au ? 'A' : 'V') + (i + 1), ...(m.name ? { label: m.name } : {}), ...(m.lock ? { locked: true } : {}), ...(m.cap ? { caption: true } : {}), ...(m.off ? { hidden: true } : {}), ...(m.mute ? { muted: true } : {}), ...(m.solo ? { solo: true } : {}), clips: n };
      });
      const nests = Object.entries(p.nests || {}).map(([id, q]) => ({
        id, clips: q.clips.length,
        children: q.clips.slice(0, 40).map(c => ({ id: c.id, type: c.type, name: short(c.name), start: f3(c.start), end: f3(c.start + c.dur), ...(c.nest ? { nest: c.nest } : {}), ...(c.media ? { media: c.media } : {}), ...(c.parent ? { parent: c.parent } : {}) })),
      }));
      const clips = [...p.clips].sort((x, y) => x.start - y.start || x.track - y.track).slice(0, lim).map(c => viewClip(c, opt));
      return JSON.stringify({
        name: X.projName(), saved: !X.dirty(), frame: { w: p.W, h: p.H, fps: p.fps, bg: p.bg }, duration: f3(total(p)), playhead: f3(X.t()),
        modes: { link: X.linkOn(), noGaps: X.packOn() }, ...(p.io ? { range: { from: f3(p.io.a ?? 0), to: f3(p.io.b ?? total(p)) } } : {}), ...(p.marks ? { markers: p.marks.slice(0, 200).map(m => ({ id: m.id, time: f3(m.t), name: m.name, color: m.color })) } : {}),
        open: X.trail().map(c => ({ id: c.id, name: c.name })), tracks: { video: row(false), audio: row(true) }, clips,
        ...(p.clips.length > lim ? { more: p.clips.length - lim } : {}), nests,
        ...(p.bins?.length ? { bins: p.bins.map(b => ({ id: b.id, name: b.name, parent: b.parent })) } : {}),
        media: Object.entries(p.media).slice(0, 200).map(([id, m]) => ({ id, kind: m.kind, name: m.name, ...(m.dur && m.kind !== 'image' ? { dur: f3(m.dur) } : {}), ...(m.bin ? { bin: m.bin } : {}) })),
      });
    },
    project_state(a) {
      if (!a.ids?.length) return JSON.stringify({ clips: P().clips.length, duration: f3(total(P())), playhead: f3(X.t()), selected: X.sel().slice(0, 30), nests: Object.keys(P().nests || {}).length, media: Object.keys(P().media).length, link: X.linkOn(), noGaps: X.packOn(), open: X.trail().map(c => c.id) });
      return JSON.stringify({ playhead: f3(X.t()), clips: (a.ids as string[]).map(id => viewClip(clip(id), { props: a.props, keys: !!a.keys })) });
    },
  };

  // ---------- mudanças ----------
  const EDIT: Record<string, (a: any) => Promise<string>> = {
    async add_clips(a) {
      // a mídia é lida antes: depois de começar, a mudança não pode esperar por nada
      const base: (Clip | null)[] = []; for (const o of a.clips) { const m = ['video', 'image', 'audio'].includes(o.type); if (!m) { if (o.media || o.src_in !== undefined) no(`A ${o.type} clip does not use media.`); base.push(null); continue } const M = P().media[o.media]; if (!M) no(`${o.type === 'video' ? 'A' : 'An'} ${o.type} clip needs the id of a media from get_project${o.media ? `; "${o.media}" does not exist` : ''}.`); if (M.kind !== o.type) no(`Media ${o.media} is ${M.kind}, not ${o.type}.`); base.push(await X.clipOf(o.media)) }
      return edit(() => {
        const L: Clip[] = []; grow(a.clips.map((o: any) => o.track)); a.clips.forEach((o: any, i: number) => {
          if (o.type === 'path' ? !o.d : o.d !== undefined) no(o.type === 'path' ? 'A path clip needs d: its outline as SVG path data.' : `d is only for path clips, not ${o.type}.`);
          const c = base[i] || (o.type === 'path' ? mkPath(svg(o.d, 'd'), {}, P().W, P().H) : mk(o.type, {}, P().W, P().H)), au = isA(c); c.start = time(o.start); c.srcIn = o.src_in || 0; const fit = c.media && o.type !== 'image'; // a mídia vai até o último quadro inteiro que ela tem
          c.dur = o.dur !== undefined ? length(o.dur) : Math.max(r6(1 / P().fps), fit ? r6(Math.floor((c.dur - c.srcIn) * P().fps + E) / P().fps) : snap(c.dur));
          if (o.parent) { const p = clip(o.parent); if (isA(p) || p.type === 'fx' || au || c.type === 'fx') no('Audio and effect layers cannot have or be a parent.'); c.parent = o.parent; if (c.type !== 'path') { c.p.x = 0; c.p.y = 0 } } // o caminho já vem em pixels do centro do pai
          if (o.props) setProps(c, o.props); if (o.keyframes) for (const curve of o.keyframes) writeCurve(c, curve.prop, planCurve(c, curve.prop, curve.keys || [], curve.mode, P().fps, no)); if (o.name) c.name = o.name; else if (c.type === 'text') c.name = short(c.p.text, 40) || 'Text'; if (o.anim_in) setA(c, 'inA', o.anim_in); if (o.anim_out) setA(c, 'outA', o.anim_out); if (o.transition) setTr(c, o.transition); if (o.mask_path !== undefined) maskPath(c, o.mask_path); if (o.text_path !== undefined) textPath(c, o.text_path); if (o.proc !== undefined) setProc(c, o.proc); if (o.expr !== undefined) setExpr(c, o.expr);
          if (o.track) { c.track = track(o.track, au); if (!au && c.track === 0 && X.v1Open()) X.placeOnV1(c); P().clips.push(c) } L.push(c); // V1 aberta empurra quem está na frente, ou emenda se No gaps está ligado
        });
        L.forEach((c, i) => { if (a.clips[i].track) return; if (c.type === 'video' && X.v1Open()) { X.placeOnV1(c); P().clips.push(c); return } c.track = X.free(c); P().clips.push(c) }); check(L); // quem escolheu a pista entra antes de quem aceita qualquer uma
        return L.map(c => c.id);
      }, ids => `added ${many(ids.length)}`).then(s => s + '\n' + mineIds.map(id => line(clip(id))).join('\n'));
    },
    async update_clips(a) {
      return edit(() => {
        const moved: Clip[] = [], L: Clip[] = [], own = new Set<string>(), pinned = new Map<string, number>();
        const origin = new Map<string, { start: number; dur: number; v1: boolean }>(); let pack = false;
        grow(a.updates.map((u: any) => u.track)); for (const u of a.updates) {
          const c = open(clip(u.id)); L.push(c); if (!origin.has(c.id)) origin.set(c.id, { start: c.start, dur: c.dur, v1: isV1(c) });
          if (u.parent !== undefined && (u.parent || null) !== (c.parent || null)) { if (u.parent) { const p = clip(u.parent); if (isA(p) || p.type === 'fx' || isA(c) || c.type === 'fx') no('Audio and effect layers cannot have or be a parent.'); if (p === c || isDesc(P(), p, c)) no('That parent would create a loop.') } X.reparent(c, u.parent || null) }
          if (u.start !== undefined) { c.start = time(u.start); own.add(c.id) } if (u.dur !== undefined) c.dur = length(u.dur); if (u.src_in !== undefined) { if (!c.media && !c.nest) no(`Clip ${c.id} has no media.`); c.srcIn = r6(u.src_in) } if (u.track) c.track = track(u.track, isA(c));
          if (u.media !== undefined) replaceMedia(c, u.media);
          if (u.media !== undefined || u.start !== undefined || u.dur !== undefined || u.track || u.src_in !== undefined) moved.push(c);
          if (u.name !== undefined) c.name = u.name; if (u.props) setProps(c, u.props); if (u.anim_in) setA(c, 'inA', u.anim_in); if (u.anim_out) setA(c, 'outA', u.anim_out); if (u.transition) setTr(c, u.transition); if (u.mask_path !== undefined) maskPath(c, u.mask_path); if (u.text_path !== undefined) textPath(c, u.text_path); if (u.proc !== undefined) setProc(c, u.proc); if (u.expr !== undefined) setExpr(c, u.expr);
        }
        const shifts: { id: string; start: number; dur: number; delta: number }[] = [];
        for (const [id, o] of origin) {
          const c = byId(P(), id); if (!c) continue;
          if (own.has(id)) pinned.set(id, c.start);
          if (!o.v1) continue;
          const delta = c.start - o.start;
          if (Math.abs(delta) > E) shifts.push({ id, start: o.start, dur: o.dur, delta });
          if (Math.abs(delta) > E || Math.abs(c.dur - o.dur) > E || !isV1(c)) pack = true;
        }
        shiftLinked(shifts, own); if (pack) X.closeGaps();
        for (const [id, start] of pinned) { const c = byId(P(), id); if (c && !isV1(c)) c.start = start } // o início pedido numa outra pista fica; na V1, No gaps emenda por cima
        check(moved); return L.map(c => c.id);
      }, ids => `changed ${many(new Set(ids).size)}`);
    },
    async clip_action(a) {
      const act = a.action as 'freeze' | 'extend' | 'reverse' | 'upscale' | 'relink' | 'slip' | 'slide' | 'roll' | 'scenes' | 'multicam' | 'camera' | 'stabilize' | 'lock', it = () => open(clip(a.id || no(`${act} needs a clip id.`)));
      const need = <T,>(v: T | string): T => typeof v === 'string' ? no(v + '.') : v;
      if (act === 'slip' || act === 'slide' || act === 'roll') {
        await calm(); const c = it(), d = typeof a.by === 'number' && isFinite(a.by) && a.by ? snap(a.by) : no(`${act} needs by: how many seconds, negative for left.`), R = X.reel(), N = beside(P().clips, c, P().fps); let L = [c], r: [number, number];
        if (act === 'slip') r = need(slipRange(c, R)); else if (act === 'slide') { if (tname(c) === 'V1' && X.packOn() && !(N.cutA && N.cutB)) no('With No gaps on, slide needs a clip on both sides.'); r = need(slideRange(P().clips, c, R)); L = [c, ...(N.cutA ? [N.prev!] : []), ...(N.cutB ? [N.next!] : [])] }
        else { if (!N.cutB) return no(`No clip touches the end of ${c.id}. Pass the clip on the left of the cut.`); L = [c, open(N.next!)]; r = rollRange(c, N.next!, R) }
        L.forEach(open); if (d < r[0] - E || d > r[1] + E) no(`by must be from ${f3(r[0])} to ${f3(r[1])} here: the files or the neighbors do not reach further.`);
        const s = await edit(() => { if (act === 'slip') slip(c, d); else if (act === 'slide') { const F = X.linkOn() && tname(c) === 'V1' ? followersOf(P().clips, c).filter(f => !meta(isA(f), f.track).lock && !L.includes(f)) : []; slide(P().clips, c, d, P().fps); for (const f of F) f.start = onFrame(Math.max(0, f.start + d), P().fps); if (F.length) X.relieve(new Set(F.map(f => f.id))) } else roll(c, N.next!, d, P().fps); X.closeGaps(); return L.map(q => q.id) }, () => `${act} by ${f3(d)} s`);
        return s + '\n' + L.map(line).join('\n');
      }
      if (act === 'lock') {
        await calm(); const c = it(), mid = c.media, at = a.at === undefined ? X.t() : time(a.at, 'at'); if (c.type !== 'video' || !mid || !P().media[mid]?.path || c.p.freeze) no(`Clip ${c.id} is not a video with a file.`); if (at < c.start || at >= c.start + c.dur) no(`at must be inside clip ${c.id}.`);
        if (!(a.box?.width > 0 && a.box?.height > 0)) no('lock needs box: the center and size of the subject in frame pixels at the moment at.'); const r = await X.lockOn(c, a.box, at); if (typeof r === 'string') no(r + '.'); if (!r) no('The person stopped it.');
        const s = await edit(() => { const q = it(); if (q.media !== mid) no('The clip changed meanwhile. Try again.'); q.lockOn = r as Lock; return [q.id] }, () => 'locked the subject in place'); return s + '\nTune with lkMid (center), lkRot, lkSize, lkZ (zoom limit) and lkEdge.';
      }
      if (act === 'stabilize') {
        await calm(); const c = it(), mid = c.media; if (c.type !== 'video' || !mid || !P().media[mid]?.path) no(`Clip ${c.id} is not a video with a file.`); const r = await X.stabilize(c); if (typeof r === 'string') no(r + '.'); if (!r) no('The person stopped the analysis.');
        const s = await edit(() => { const q = it(); if (q.media !== mid) no('The clip changed meanwhile. Try again.'); P().media[mid!].stab = r as Stab; if (!(q.p.stab > 0)) q.p.stab = .5; return [q.id] }, () => 'stabilized a video'); return s + '\n' + line(it()) + '\nTune with stab (smoothness), stabFix and stabZ.';
      }
      if (act === 'scenes') {
        await calm(); const c = it(); if (c.type !== 'video' || c.p.freeze || !c.media || !P().media[c.media]?.path) no(`Clip ${c.id} is not a video with a file.`); const was = [c.start, c.dur, c.srcIn, c.media].join(), T = await X.findScenes(c, a.sensitivity || 'medium'); if (!T.length) return 'No scene cuts were found. Nothing changed.'; let L: Clip[] = [];
        const s = await edit(() => { const q = it(); if ([q.start, q.dur, q.srcIn, q.media].join() !== was) no('The clip changed meanwhile. Try again.'); L = X.splitScenes(q, T); return L.map(o => o.id) }, () => `split at ${many(T.length, 'scene cut')}`); return s + '\n' + L.slice(0, 200).map(line).join('\n');
      }
      if (act === 'multicam') {
        await calm(); const L = ((a.ids || []) as string[]).map(q => open(clip(q))); if (a.sound && !L.some(c => c.id === a.sound)) L.push(open(clip(a.sound))); let R: Clip[] = [];
        const s = await edit(() => { R = need(X.multicam(L, a.sound || '')); return R.map(c => c.id) }, () => `made a multicam from ${many(L.length)}`); return s + '\n' + R.map(line).join('\n');
      }
      if (act === 'camera') {
        await calm(); const c = it(), k = Math.round(+a.camera) - 1; if (!(k >= 0)) no('camera is a number from 1.'); if (a.at !== undefined && (a.at < c.start || a.at >= c.start + c.dur)) no(`at must be inside clip ${c.id}.`); let r = c;
        const s = await edit(() => { r = need(switchCam(P(), c, k, a.at === undefined ? null : time(a.at, 'at'), X.cutClip)); return [r.id] }, () => `switched to camera ${k + 1}`); return s + '\n' + line(r);
      }
      if (act === 'freeze' || act === 'extend') {
        const c = open(clip(a.id || no(`${act} needs a video clip id.`)));
        if (c.type !== 'video') no(`Clip ${c.id} is a ${c.type}. ${act} applies to video clips.`);
        const dur = a.dur !== undefined ? length(a.dur) : snap(2);
        const F = 1 / P().fps;
        let madeId = c.id;
        const s = await edit(() => {
          const shiftAfter = (tr: number, from: number, delta: number, skipId?: string) => {
            for (const o of P().clips) if (!isA(o) && o.track === tr && o.id !== skipId && o.start >= from - E) o.start = onFrame(o.start + delta, P().fps);
          };
          if (act === 'extend' && c.p.freeze) {
            const end0 = c.start + c.dur;
            c.dur = r6(c.dur + dur);
            shiftAfter(c.track, end0, dur, c.id);
            return [c.id];
          }
          const at = a.at !== undefined ? time(a.at, 'at') : X.t();
          const inside = act === 'freeze' && at > c.start + F && at < c.start + c.dur - F;
          const lt = inside ? at - c.start : Math.max(0, c.dur - 0.5 * F);
          const atT = srcAt(c, lt);
          let insertAt = c.start + c.dur;
          if (inside) {
            const cutAt = onFrame(at, P().fps), d1 = r6(cutAt - c.start), d2 = r6(c.start + c.dur - cutAt);
            const right: Clip = clone(c); right.id = uid(); right.start = onFrame(cutAt + dur, P().fps); right.dur = d2;
            if (hasRamp(c)) {
              right.srcIn = r6(srcAt(c, d1)); right.ramp = sliceRamp(c.ramp!, d1, c.dur); c.ramp = sliceRamp(c.ramp!, 0, d1);
            } else right.srcIn = r6((c.srcIn || 0) + d1 * rate(c));
            c.dur = d1;
            shiftAfter(c.track, cutAt + d2 - E, dur, c.id);
            P().clips.push(right);
            insertAt = cutAt;
          } else {
            shiftAfter(c.track, insertAt, dur, c.id);
          }
          const frz: Clip = clone(c);
          frz.id = uid(); frz.name = c.name.replace(/ \(freeze\)$/, '') + ' (freeze)';
          frz.start = onFrame(insertAt, P().fps); frz.dur = dur; delete frz.ramp; delete frz.speed; delete frz.trans; frz.kf = {};
          frz.p.freeze = true; frz.p.freezeT = r6(atT); frz.p.mute = true; frz.p.optFlow = false;
          P().clips.push(frz); madeId = frz.id;
          return [frz.id];
        }, () => act === 'extend' ? `extended frame by ${f3(dur)} s` : `inserted ${f3(dur)} s freeze frame`);
        return s + '\n' + line(clip(madeId));
      }
      if (act === 'reverse') {
        await calm();
        const c = open(clip(a.id || no('reverse needs a video or audio clip id.')));
        if (c.type !== 'video' && c.type !== 'audio') no(`Clip ${c.id} is a ${c.type}. Only video and audio clips can be reversed.`);
        const m = c.media ? P().media[c.media] : null;
        if (!m?.path) no(`Clip ${c.id} has no media file on disk.`);
        const r: { path: string; name: string; kind: 'video' | 'audio'; w?: number; h?: number; dur?: number } = await api.reverseMedia(m.path, c.srcIn || 0, Math.max(0.05, srcSpan(c)), c.type === 'audio');
        let mid = '';
        const s = await edit(() => {
          const live = open(clip(c.id));
          mid = uid();
          P().media[mid] = { kind: r.kind, name: r.name, path: r.path, w: r.w, h: r.h, dur: r.dur, added: Date.now() };
          live.media = mid; live.srcIn = 0; live.p.freeze = false; live.p.optFlow = false;
          if (!live.name.endsWith(' (rev)')) live.name += ' (rev)';
          return [live.id];
        }, () => `reversed clip ${c.id}`);
        X.loadMedia(mid);
        return s + '\n' + line(clip(c.id));
      }
      if (act === 'upscale') {
        await calm();
        const c = open(clip(a.id || no('upscale needs an image or video clip id.')));
        if (!isMedia(c)) no(`Clip ${c.id} is a ${c.type}. Only image and video clips can be upscaled.`);
        const m = c.media ? P().media[c.media] : null;
        if (!m?.path) no(`Clip ${c.id} has no media file on disk.`);
        const factor = a.factor === 4 ? 4 : 2;
        const r: { path: string; name: string; kind: 'image' | 'video'; w?: number; h?: number; dur?: number } = await api.upscaleMedia(m.path, c.type === 'image' ? 'image' : 'video', factor);
        let mid = '';
        const s = await edit(() => {
          const live = open(clip(c.id));
          mid = uid();
          P().media[mid] = { kind: r.kind, name: r.name, path: r.path, w: r.w, h: r.h, dur: r.dur, added: Date.now() };
          live.media = mid;
          return [live.id];
        }, () => `upscaled clip ${c.id} ${factor}× (${r.w}×${r.h})`);
        X.loadMedia(mid);
        return s + '\n' + line(clip(c.id));
      }
      // relink: arquivo único (id + path) ou busca recursiva em pasta (path = folder)
      await calm();
      if (a.id) {
        const m = P().media[a.id]; if (!m) no(`There is no media "${a.id}". get_project lists them.`);
        const s = await edit(() => {
          m.path = a.path; if (m.kind === 'image' && m.url) m.url = api.fileUrl(a.path);
          return X.sel();
        }, () => `relinked media ${a.id}`);
        X.clearMediaCache(a.id); X.loadMedia(a.id);
        return s;
      }
      const entries = Object.entries(P().media).filter(([, m]) => !!m?.path);
      const missPaths = new Set(entries.length ? await api.checkMissing(entries.map(([, m]) => m.path!)) : []);
      const missing = entries.filter(([, m]) => missPaths.has(m.path!));
      if (!missing.length) return 'All media files in this project are already online.';
      const names = [...new Set(missing.map(([, m]) => m.path!.split(/[\\/]/).pop() || m.name))];
      const found: Record<string, string> = await api.scanRelinkFolder(a.path, names);
      const matched: [string, string][] = [];
      for (const [id, m] of missing) {
        const base = (m.path!.split(/[\\/]/).pop() || m.name).toLowerCase();
        if (found[base]) matched.push([id, found[base]]);
      }
      if (!matched.length) return `No matching files found in ${a.path} for ${missing.length} missing media item${missing.length === 1 ? '' : 's'}.`;
      const s = await edit(() => {
        for (const [id, np] of matched) { const m = P().media[id]; if (m) { m.path = np; if (m.kind === 'image' && m.url) m.url = api.fileUrl(np) } }
        return X.sel();
      }, () => `relinked ${many(matched.length, 'file')}`);
      for (const [id] of matched) { X.clearMediaCache(id); X.loadMedia(id) }
      return `${s} (${missing.length - matched.length} still missing).`;
    },
    async trim_clips(a) {
      return edit(() => {
        const jobs = new Map<string, { c: Clip; start: number; dur: number; srcAdd: number; kf: number }>(), spans: [number, number][] = [];
        for (const u of a.trims) {
          const c = open(clip(u.id)), prev = jobs.get(c.id), curS = prev ? prev.start : c.start, curD = prev ? prev.dur : c.dur;
          const s = u.start === undefined ? curS : time(u.start), e = u.end === undefined ? r6(curS + curD) : time(u.end, 'end'), d = r6(s - curS);
          if (e - s < 1 / P().fps - E) no(`Clip ${c.id} would have no length left.`);
          if (isV1(c)) { if (s > curS + E) spans.push([curS, s]); const oldEnd = r6(curS + curD); if (e < oldEnd - E) spans.push([e, oldEnd]) } // o trecho tirado, medido antes de mexer
          const j = prev || { c, start: s, dur: 0, srcAdd: 0, kf: 0 }; j.start = s; j.dur = r6(e - s); j.kf = r6(j.kf + d);
          if (c.media || c.nest) j.srcAdd = r6(j.srcAdd + (c.type === 'image' ? 0 : srcAt(c, d) - (c.srcIn || 0))); jobs.set(c.id, j);
        }
        for (const [x, y] of spans) X.deleteFollowers(x, y);
        const left: Clip[] = []; for (const j of jobs.values()) {
          if (!P().clips.includes(j.c)) continue;
          const oldStart = j.c.start;
          j.c.start = j.start; j.c.dur = j.dur; if (j.c.media || j.c.nest) j.c.srcIn = r6((j.c.srcIn || 0) + j.srcAdd); if (hasRamp(j.c)) j.c.ramp = sliceRamp(j.c.ramp!, j.start - oldStart, j.start - oldStart + j.dur); for (const K of Object.values(j.c.kf)) for (const q of K) q.t = r6(q.t - j.kf); left.push(j.c);
        }
        X.closeGaps(); check(left); return left.map(c => c.id);
      }, ids => `trimmed ${many(ids.length)}`);
    },
    async split_clips(a) {
      const T = time(a.time, 'time'); let out: string[] = [];
      const s = await edit(() => { for (const id of a.ids) { const c = open(clip(id)); if (!(T > c.start + E && T < c.start + c.dur - E)) no(`Clip ${id} (${f3(c.start)}-${f3(c.start + c.dur)} s) is not on screen at ${f3(T)} s.`) } return out = X.split(a.ids, T) }, ids => `split ${many(ids.length)}`);
      return s + '\nSecond halves:\n' + out.map(id => line(clip(id))).join('\n');
    },
    async delete_clips(a) { const n = new Set(a.ids).size; return edit(() => { for (const id of a.ids) open(clip(id)); X.del(a.ids, !!a.ripple); return [] }, () => `deleted ${many(n)}`) },
    async cut_ranges(a) {
      const p = P(), end = total(p), R: [number, number][] = []; let cut = 0, gone: Clip[] = [], halves = new Set<string>(), words = new Set<string>(), cutShort = new Set<string>();
      for (const q of a.ranges.map((q: any): [number, number] => [time(q.start), Math.min(time(q.end, 'end'), snap(end))]).sort((x: any, y: any) => x[0] - y[0])) {
        if (q[1] - q[0] < 1 / p.fps - E) no(`The range that starts at ${f3(q[0])} s has no length. The timeline ends at ${f3(end)} s.`); const l = R[R.length - 1]; if (l && q[0] <= l[1] + E) l[1] = Math.max(l[1], q[1]); else R.push(q);
      }
      for (const id of a.also_cut || []) if (!P().media[id]) no(`There is no media "${id}". get_project lists them.`);
      const stuck = P().clips.find(c => meta(isA(c), c.track).lock && c.start + c.dur > R[0][0] + E); if (stuck) no(`Track ${tname(stuck)} is locked by the person and has "${brief(stuck)}" after the first cut, so it would fall out of sync. Ask them to unlock it.`);
      const s = await edit(() => {
        const r = cutPieces(P(), R, { also: a.also_cut, reparent: X.reparent, seen: (L, x, y) => { for (const c of L) if (c.type === 'text' && (c.start < x - E || c.start + c.dur > y + E)) words.add(c.id) } });
        gone = r.gone; halves = new Set(r.split); cutShort = new Set(r.short); cut = r.cut;
        X.closeGaps(); // No gaps emenda a V1 depois. Quem atravessa o corte só encurta: isso fica dentro do cutRange
        return [];
      }, () => `cut ${f3(cut)} s in ${many(R.length, 'piece')}, on all tracks`);
      const on = (S: Set<string>) => [...S].map(id => byId(P(), id)).filter((c): c is Clip => !!c).sort((x, y) => x.start - y.start), list = (h: string, L: string[], n = 60) => L.length ? `\n${h}\n${L.slice(0, n).join('\n')}${L.length > n ? `\nand ${L.length - n} more` : ''}` : '';
      return s + ` The timeline now has ${f3(total(P()))} s.` + list('Texts that cross a cut, check the words:', on(words).map(line)) + list('Split in two:', on(halves).map(line)) + list('Shortened:', on(cutShort).filter(c => !words.has(c.id) && !halves.has(c.id)).map(line)) + list('Deleted:', gone.sort((x, y) => x.start - y.start).map(c => `${c.id} | ${tname(c)} | ${c.type} | ${JSON.stringify(brief(c))}`));
    },
    async set_speed(a) {
      if (!(a.speed >= SPEED[0] && a.speed <= SPEED[1])) no(`speed must be between ${SPEED[0]} and ${SPEED[1]}. 1 is normal, 2 is twice as fast.`);
      const L = (a.ids as string[]).map(id => open(clip(id))); for (const c of L) if (!canSpeed(c)) no(`Clip ${c.id} is a ${c.type}. Only video and audio clips have a speed${c.type === 'nest' ? '; open the nest and change the clips inside it' : ''}.`);
      const from = Math.min(1e9, ...L.filter(c => speedPlan(P(), c, X.speedOpts).base).map(c => c.start)), stuck = P().clips.find(c => meta(isA(c), c.track).lock && c.start + c.dur > from + E);
      if (stuck) no(`Track ${tname(stuck)} is locked by the person and has "${brief(stuck)}" after the change, so it would fall out of sync. Ask them to unlock it.`);
      let r!: ReturnType<typeof setSpeed>; const s = await edit(() => { r = setSpeed(P(), a.ids, a.speed, X.speedOpts); check(r.done); return r.done.map(c => c.id) }, ids => `set ${many(ids.length)} to ${f3(a.speed)}x`);
      const list = (h: string, Q: Clip[]) => Q.length ? `\n${h}\n${Q.slice(0, 60).map(line).join('\n')}${Q.length > 60 ? `\nand ${Q.length - 60} more` : ''}` : '';
      return s + (r.moved ? ` The other tracks moved along. The timeline now has ${f3(total(P()))} s.` : ' Nothing else moved.') + list('Changed:', r.done) + list('Same file, over the changed clips, still at their own speed:', r.loose) + list('Deleted, too short to show:', r.gone);
    },
    async set_markers(a) {
      if (!a.set?.length && !a.delete?.length) no('Pass set or delete.'); const out: Marker[] = [];
      const has = (id: string) => P().marks?.find(m => m.id === id) || no(`There is no marker "${id}". get_project lists them.`), when = (t: number) => t >= 0 && t <= 86400 ? snap(t) : no('time is in seconds, from 0.');
      for (const q of a.set || []) { if (q.color !== undefined && !Object.hasOwn(MARK_COLORS, q.color)) no(`color must be one of: ${Object.keys(MARK_COLORS).join(', ')}.`); if (!q.id && q.time === undefined) no('A new marker needs time.') }
      const s = await edit(() => {
        for (const id of a.delete || []) { has(id); dropMarks(P(), [id]) }
        for (const q of a.set || []) {
          const m = q.id ? has(q.id) : null, t = q.time === undefined ? m!.t : when(q.time), hit = P().marks?.find(o => o !== m && Math.abs(o.t - t) < .5 / P().fps); if (hit) no(`There is already a marker at ${f3(t)} s (${hit.id}).`);
          if (!m) { out.push(addMark(P(), t, q).mark); continue } m.t = t; if (q.name !== undefined) m.name = q.name.slice(0, 200); if (q.color) m.color = q.color; out.push(m);
        }
        P().marks?.sort((x, y) => x.t - y.t); return X.sel();
      }, () => 'updated the markers'); return s + (out.length ? '\n' + out.map(markLine).join('\n') : '');
    },
    async beats(a) {
      if (a.every !== undefined && ![1, 2, 4, 8].includes(a.every)) no('every must be 1, 2, 4 or 8 beats.');
      await calm(); const c = clip(a.id); if (c.type !== 'audio' && c.type !== 'video') no(`Clip ${c.id} is a ${c.type} clip. Beats come from the sound of an audio or video clip.`); const id = c.media; if (!id || !P().media[id]?.path) return no(`Clip ${c.id} has no media file.`);
      const L = ((a.cut || []) as string[]).map(q => open(clip(q))), bad = L.find(q => !isMedia(q)); if (bad) no(`Clip ${bad.id} is a ${bad.type}. Only photos and videos can be cut to the beat.`);
      const tell = () => { const q = byId(P(), c.id), b = P().media[id]?.beats; if (!q || !b) return ''; const T = clipBeats(q, b).map(l => f3(q.start + l)); return `\nAbout ${b.bpm} BPM. Beats of clip ${q.id} on the timeline, in seconds:\n${T.slice(0, 600).join(', ')}${T.length > 600 ? `, and ${T.length - 600} more` : ''}` };
      let r = 'The beats of this file were already found.';
      if (!P().media[id].beats) {
        let job = beating.get(id); if (!job) { job = X.hearBeats(id).then(b => { if (!b) return no('No steady beat was found in this sound.'); return edit(() => { const m = P().media[id]; if (!m) return no('That file left the project.'); m.beats = b; return X.sel() }, () => `found ${many(b.t.length, 'beat')}`) }); beating.set(id, job); const off = () => { beating.delete(id) }; job.then(off, off) }
        r = await follow(job, a.wait, () => 'Still finding the beats. Call beats with the same arguments to follow it.', 'AUD-009'); if (!P().media[id]?.beats) return r;
      }
      if (!L.length) return r + tell(); let on = 0; const K = L.map(q => open(clip(q.id)));
      const s = await edit(() => { const n = X.cutToBeat(K, a.every ?? 2); if (typeof n === 'string') return no(n + '.'); on = n; check(K); return K.map(q => q.id) }, () => `cut ${on} of ${many(K.length)} to the beat`); return s + '\n' + K.map(q => line(clip(q.id))).join('\n');
    },
    async make_person_mask(a) {
      await calm(); if (!X.mac()) no('Person cutout is not supported on this platform.');
      const c = open(clip(a.id)); if (c.type !== 'video' && c.type !== 'image') no(`Clip ${c.id} is a ${c.type} clip. The person cutout works on video and image clips.`);
      if (a.quality !== undefined && !(CUT_Q as readonly string[]).includes(a.quality)) no(`quality is ${CUT_Q.join(', ')}.`);
      const q: CutQ = a.quality || ((CUT_Q as readonly string[]).includes(c.p.cutQ) ? c.p.cutQ : 'balanced');
      let m = masks.get(c.id);
      if (m && !m.end && m.q !== q) no(`The mask of clip ${c.id} is being made with quality ${m.q}. Follow it with make_person_mask and quality ${m.q}, then ask again.`);
      if (!m || m.end) {
        const run = X.maskRun(); if (run && run.id !== c.id) no(`Avantik is making the person mask of clip ${run.id} (${run.pct}%). Only one mask is made at a time: wait for it, then try again.`);
        const go = X.makeMask(c, q); if (typeof go === 'string') no(go + '.');
        const id = c.id, media = c.media, e: Mask = { q, end: false, job: Promise.resolve('') };
        // a geração segue depois da resposta; quando acaba, o recorte liga num passo do desfazer, mesmo se ninguém perguntar de novo
        e.job = (go as Promise<boolean>).then(ok => ok ? edit(() => { const o = open(clip(id)); if (o.media !== media) no(`Clip ${id} changed its media while the mask was being made. Ask again.`); o.p.cutQ = q; o.p.cut = true; return [id] }, () => `person mask of clip ${id} ready (${q}), cutout on: only the person shows, and the tracks below show around them`)
          : no('The mask was canceled, by the person or by another mask. Call make_person_mask again to start over.'));
        e.job.then(() => { e.end = true }, () => { e.end = true }); masks.set(id, m = e);
      }
      const job = m.job; job.then(() => { if (masks.get(c.id)?.job === job) masks.delete(c.id) }, () => { if (masks.get(c.id)?.job === job) masks.delete(c.id) });
      return follow(job, a.wait, () => { const r = X.maskRun(); return `Making the person mask of clip ${c.id}${r?.id === c.id ? `: ${r.pct}%` : ''}. It keeps going and turns the cutout on by itself when it ends. Call make_person_mask with the same id to follow it.` }, 'MED-010');
    },
    async track_mask(a) {
      await calm(); if (!X.mac()) no('Tracking is not supported on this platform.');
      const c = open(clip(a.id)); if (!rulesFor(c.type).mask || c.type === 'nest') no(`Clip ${c.id} is a ${c.type}. Tracking works on the mask of an effect layer, video, image or shape.`);
      const { wait: _w, ...rest } = a, ask = JSON.stringify(rest), bare = Object.keys(rest).length === 1; let m = tracks.get(c.id);
      if (m && !m.end && !bare && m.ask !== ask) no(`Clip ${c.id} is still being tracked. Call track_mask with only the id to follow it.`);
      if (!m || (m.end && !bare && m.ask !== ask)) {
        const run = X.trackRun(); if (run) no(`Avantik is tracking the mask of clip ${run.id} (${run.pct}%). Only one runs at a time: wait for it, then try again.`);
        const mode = a.target || 'face', t = X.t(), at = snap(a.at ?? (t >= c.start && t < c.start + c.dur - E ? t : c.start + c.dur / 2)), video = a.video ? clip(a.video) : undefined;
        if (at < c.start - E || at > c.start + c.dur - E) no(`at must be inside clip ${c.id}, from ${f3(c.start)} to ${f3(c.start + c.dur)} s.`); if (video && video.type !== 'video') no(`Clip ${video.id} is a ${video.type}, not a video.`);
        if (a.padding !== undefined && !(a.padding >= 1 && a.padding <= 4)) no('padding must be from 1 to 4.'); if (a.box && !(a.box.width > 0 && a.box.height > 0)) no('box needs a width and a height above 0.');
        // a caixa pedida vira a máscara de partida numa cópia: o clipe só muda quando o rastreamento termina
        const p = a.box ? clone(c) : c; if (a.box) { const B = boxOn(P(), c, a.box, at); for (const k in B) { delete p.kf[k]; p.p[k] = (B as any)[k] } p.p.mask ||= mode === 'face' ? 'ellipse' : 'rect' }
        const go = X.trackMask(p, { mode, at, resize: a.resize, pad: a.padding, video: video === c ? p : video }); if (typeof go === 'string') no(go + '.');
        const id = c.id, e = { ask, end: false, job: Promise.resolve('') };
        e.job = (go as Promise<TrackDone | string | null>).then(async r => {
          if (r === null) no('The tracking was canceled. Call track_mask again to start over.'); if (typeof r === 'string') no(r + '. Look at the frame with render_frame and try another moment with at, or pass box.'); const D = r as TrackDone;
          const s = await edit(() => { const o = open(clip(id)); if (a.box) { if (!o.p.mask) { o.p.mask = p.p.mask; o.p.mPath = null } o.p.mRot = p.p.mRot; delete o.kf.mRot } const why = D.write(); if (why) no(why + '. Ask again.'); return [id] }, () => `mask of clip ${id} follows the ${mode}`);
          return `${s}\n${D.keys} keyframes on mX, mY, mW and mH, from ${D.from} to ${D.to} s, following video ${D.video}.${D.lost.length ? ` The ${mode} was not seen at ${D.lost.slice(0, 12).map(q => `${q[0]}-${q[1]}`).join(', ')} s${D.lost.length > 12 ? ' and other moments' : ''}: there the mask ${mode === 'face' ? 'moves in a straight line between the moments it was seen' : 'stays where it was'}. Check those moments with render_frame.` : ''}`;
        });
        e.job.then(() => { e.end = true }, () => { e.end = true }); tracks.set(id, m = e);
      }
      const job = m.job, drop = () => { if (tracks.get(c.id)?.job === job) tracks.delete(c.id) };
      const s = await follow(job, a.wait, () => { const r = X.trackRun(); return `Tracking the mask of clip ${c.id}${r?.id === c.id ? `: ${r.pct}%` : ''}. It keeps going and writes the keyframes by itself when it ends. Call track_mask with only the id to follow it.` }, 'MED-011').catch(x => { drop(); throw x });
      if (m.end) drop(); return s;
    },
    async track_clip(a) {
      await calm(); if (!X.mac()) no('Tracking is not supported on this platform.');
      const c = open(clip(a.id)), v = clip(a.follow); if (isA(c)) no('Audio clips cannot follow a video.'); if (v.type !== 'video') no(`Clip ${v.id} is a ${v.type}, not a video. To follow any other clip, set parent with update_clips.`);
      const key = 'clip ' + c.id, { wait: _w, ...rest } = a, ask = JSON.stringify(rest); let m = tracks.get(key);
      if (m && !m.end && m.ask !== ask) no(`Clip ${c.id} is still being tracked. Repeat the same call to follow it.`);
      if (!m || (m.end && m.ask !== ask)) {
        const run = X.trackRun(); if (run) no(`Avantik is tracking clip ${run.id} (${run.pct}%). Only one runs at a time: wait for it, then try again.`);
        const mode = a.target || 'face', t = X.t(), lo = Math.max(c.start, v.start), hi = Math.min(c.start + c.dur, v.start + v.dur); if (hi - lo < E) no(`Clips ${c.id} and ${v.id} never show at the same time.`);
        const at = snap(a.at ?? (t >= lo && t < hi - E ? t : (lo + hi) / 2)); if (at < lo - E || at > hi - E) no(`at must be a moment when both clips show, from ${f3(lo)} to ${f3(hi)} s.`);
        if (mode === 'object' && !(a.box?.width > 0 && a.box?.height > 0)) no('An object needs box: its center and size in frame pixels at the moment at.');
        const go = X.trackClip(c, v, { mode, at, resize: a.resize ?? true, box: a.box }); if (typeof go === 'string') no(go + '.');
        const id = c.id, e = { ask, end: false, job: Promise.resolve('') };
        e.job = (go as Promise<TrackDone | string | null>).then(async r => {
          if (r === null) no('The tracking was canceled. Call track_clip again to start over.'); if (typeof r === 'string') no(r + '. Try another moment with at, or another box.'); const D = r as TrackDone;
          const s = await edit(() => { open(clip(id)); const why = D.write(); if (why) no(why + '. Ask again.'); return [id] }, () => `clip ${id} follows the ${mode}`);
          return `${s}\n${D.keys} keyframes on x, y${a.resize === false ? '' : ' and scale'}, from ${D.from} to ${D.to} s.${D.lost.length ? ` The ${mode} was not seen at ${D.lost.slice(0, 12).map(q => `${q[0]}-${q[1]}`).join(', ')} s: check those moments with render_frame.` : ''}`;
        });
        e.job.then(() => { e.end = true }, () => { e.end = true }); tracks.set(key, m = e);
      }
      const job = m.job, drop = () => { if (tracks.get(key)?.job === job) tracks.delete(key) };
      const s = await follow(job, a.wait, () => { const r = X.trackRun(); return `Tracking clip ${c.id}${r?.id === c.id ? `: ${r.pct}%` : ''}. It keeps going and writes the keyframes by itself when it ends. Repeat the same call to follow it.` }, 'MED-011').catch(x => { drop(); throw x });
      if (m.end) drop(); return s;
    },
    async transcribe_captions(a) {
      await calm(); const c = open(clip(a.id)); if (c.type !== 'video' && c.type !== 'audio') no(`Clip ${c.id} is a ${c.type} clip. Captions come from the sound of a video or audio clip.`);
      if (!c.media || !P().media[c.media]?.path) no(`Clip ${c.id} has no media file.`);
      const lang = a.language ?? 'auto'; if (!/^(auto|[a-z]{2})$/.test(lang)) no('language is a two-letter code like "pt" or "en", or "auto".');
      const like = a.style_from ? clip(a.style_from) : null; if (like && (like.type !== 'text' || like.parent)) no(`style_from must be a text clip without a parent.`);
      let h = hears.get(c.id);
      if (!h || h.end) {
        if ([...hears.values()].some(q => !q.end)) no('Avantik is already transcribing another clip. Follow it with transcribe_captions on that clip, then ask again.');
        if (!await X.whisperReady()) no('Whisper is not set up on this Mac yet. The first time, it is built and the speech model is downloaded (a few hundred MB): ask the person to use Generate captions once in Avantik, then try again.');
        const id = c.id, tr: string | undefined = a.track, style = like ? clone(like) : null, e = { end: false, job: Promise.resolve('') };
        e.job = X.hear(c, lang).then(L => {
          if (!L) return no('The transcription was stopped. Call transcribe_captions again to start over.');
          if (!L.length) return no(`No speech was found in clip ${id}.`);
          return edit(() => {
            grow([tr]); let k = tr ? track(tr, false) : X.capTrack(L);
            // legenda do Whisper fica sempre em pista de legenda: a vazia vira uma, e a que já tem outras coisas não é usada
            if (!meta(false, k).cap) { if (P().clips.some(q => !isA(q) && q.track === k)) k = X.capTrack(L); else { while (P().vt.length <= k) P().vt.push({}); P().vt[k].cap = true } }
            for (const q of L) { if (style) { const words = q.words, text = q.p.text; Object.assign(q.p, clone(style.p)); for (const p in style.kf) if (style.kf[p]?.length) q.p[p] = kv(style, p, style.dur / 2); q.p.text = text; q.words = words; q.inA = clone(style.inA); q.outA = clone(style.outA) } q.track = k; P().clips.push(q) }
            check(L); return L.map(q => q.id);
          }, ids => `added ${many(ids.length, 'caption')} from clip ${id} on ${ids.length ? tname(clip(ids[0])) : ''}`).then(s => s + '\nCheck the words against the audio, and fix names with update_clips:\n' + mineIds.map(q => line(clip(q))).join('\n'));
        });
        e.job.then(() => { e.end = true }, () => { e.end = true }); hears.set(id, h = e);
      }
      const job = h.job; job.then(() => { if (hears.get(c.id)?.job === job) hears.delete(c.id) }, () => { if (hears.get(c.id)?.job === job) hears.delete(c.id) });
      return follow(job, a.wait, () => `Transcribing clip ${c.id} on this Mac with Whisper. It keeps going and adds the captions by itself when it ends. Call transcribe_captions with the same id to follow it.`, 'WHI-002');
    },
    async get_transcript(a) {
      await calm(); const T = talkTracks(P(), X.talkers); if (!T.length) no('No track has a video or audio clip with sound on.');
      const lang = a.language ?? 'auto'; if (!/^(auto|[a-z]{2})$/.test(lang)) no('language is a two-letter code like "pt" or "en", or "auto".');
      const min = a.pause ?? .5, keep = a.keep ?? .2; if (!(min >= PAUSE_MIN[0] && min <= PAUSE_MIN[1])) no(`pause goes from ${PAUSE_MIN[0]} to ${PAUSE_MIN[1]} seconds.`); if (!(keep >= PAUSE_KEEP[0] && keep <= PAUSE_KEEP[1])) no(`keep goes from ${PAUSE_KEEP[0]} to ${PAUSE_KEEP[1]} seconds.`);
      let k = a.track ? String(a.track).trim().toUpperCase() : ''; if (k && !T.includes(k)) no(`Track ${k} has no clip with sound on. Tracks that do: ${T.join(', ')}.`);
      const read = async (q: string) => { const m = new Map<string, Heard>(); for (const c of X.talkers(q)) { const h = await X.heardNow(c); if (h) m.set(c.id, h) } return m };
      if (!k) { for (const q of T) if ((await read(q)).size) { k = q; break } k ||= T[0] }
      let H = await read(k); const miss = X.talkers(k).filter(c => !H.has(c.id));
      if (miss.length || listening) {
        if (!listening) { if ([...hears.values()].some(q => !q.end)) no('Avantik is already transcribing a clip. Ask again when it ends.'); if (!await X.whisperReady()) no('Whisper is not set up yet: ask the person to use Transcribe once in the Transcript panel, then try again.'); listening = X.listen(miss, lang).then(() => 'ok').finally(() => { listening = null }) }
        const r = await follow(listening, a.wait, () => `Transcribing track ${k} on this computer with Whisper. Call get_transcript again to follow it.`, 'WHI-002'); if (r !== 'ok') return r; H = await read(k);
      }
      const L = X.talkers(k), { words, runs } = lineUp(L, c => H.get(c.id)); if (!words.length) return `No speech was found on track ${k}.`;
      const a0 = a.from ?? 0, b0 = a.to ?? 1e9, inside = (x: number, y: number) => y > a0 && x < b0, get = (c: Clip) => H.get(c.id), f2 = (v: number) => v.toFixed(2);
      const par = paragraphs(words), text = par.map((i, n) => { const W = words.slice(i, par[n + 1] ?? words.length).filter(w => inside(w.a, w.b)); return !W.length ? '' : a.words ? W.map(w => `${f2(w.a)}-${f2(w.b)} ${w.text}`).join('\n') : `[${f2(W[0].a)}-${f2(W[W.length - 1].b)}] ${W.map(w => w.text).join(' ')}` }).filter(Boolean).join('\n');
      const M = [...pauses({ words, runs }, L, get, min, keep), ...fillers(words, [...H.values()][0].lang), ...repeats(words)].sort((x, y) => x.a - y.a), near = (g: Piece) => g.kind === 'pause' ? `after "${words[g.after]?.text ?? '(start)'}"` : `"${words.slice(g.from!, g.to! + 1).map(w => w.text).join(' ')}"`;
      const cuts = M.flatMap(g => { const [r] = tidyRanges([g], P().fps); return r && inside(r[0], r[1]) ? [`${f3(r[0])}-${f3(r[1])} | ${g.kind} ${f2(g.len)} s | ${near(g)}`] : [] });
      return `Speech on ${k}, timeline seconds:\n${text}\n\n` + (cuts.length ? `Suggested cuts (start-end for cut_ranges). Listen to the sense before cutting repeats, some are on purpose:\n${cuts.slice(0, 200).join('\n')}${cuts.length > 200 ? `\nand ${cuts.length - 200} more: use from and to` : ''}` : 'No pauses, hesitations or repeats to suggest.');
    },
    async brand_kits(a) {
      const L = await X.brandKits(); if (!L.length) return 'There are no brand kits yet. The person creates them in the Brand panel.';
      if (!a.apply) return L.map(k => `${k.id} | ${JSON.stringify(k.name)} | colors ${k.colors.join(' ') || 'none'} | fonts ${k.fonts.map(f => f.family).join(', ') || 'none'} | caption style ${k.caption ? 'yes' : 'no'} | ${k.items.map(i => `${i.role} ${JSON.stringify(i.name)}`).join(', ') || 'no elements'}`).join('\n');
      await calm(); const q = String(a.apply).trim().toLowerCase(), k = L.find(x => x.id === q) || L.find(x => x.name.toLowerCase() === q); if (!k) return no(`There is no brand kit "${a.apply}". There are: ${L.map(x => x.name).join(', ')}.`);
      const parts = new Set<string>(a.parts?.length ? a.parts : ['captions', 'fonts', 'logo', 'outro']), on = new Set<string>(); if (parts.has('captions') && k.caption) on.add('cap'); if (parts.has('fonts')) on.add('fonts');
      for (const role of ['logo', 'outro'] as const) { const R = k.items.filter(i => i.role === role); if (parts.has(role) && R.length && !R.some(X.brandHas)) on.add(R[0].id) }
      if (!on.size) no('This kit has nothing new for the project.'); const s = await X.brandRun(k, on); if (s !== 'Brand kit applied') no(s || 'The kit could not be read.');
      return `Applied "${k.name}": ${[...on].map(o => o === 'cap' ? 'caption style' : o === 'fonts' ? 'fonts' : k.items.find(i => i.id === o)!.name).join(', ')}. One undo step.`;
    },
    async detach_audio(a) {
      return edit(() => [...new Set<string>(a.ids)].map(id => {
        const c = open(clip(id)); if (c.type !== 'video') no(`Clip ${c.id} is a ${c.type} clip. Only video clips have sound to detach.`); if (c.p.mute) no(`Clip ${c.id} is muted: its sound was already detached or turned off.`);
        const b = X.splitAudio(c); check([b]); return b.id;
      }), ids => `detached the sound of ${many(ids.length)}`).then(s => s + '\n' + mineIds.map(q => line(clip(q))).join('\n'));
    },
    async set_project(a) {
      if (X.trail().length) no('Project settings change from the main timeline. Call open_nest with null first.');
      const said: string[] = [];
      return edit(() => {
        if (a.width !== undefined || a.height !== undefined) {
          const W = a.width ?? P().W, H = a.height ?? P().H; if (![W, H].every(v => Number.isInteger(v) && v >= 16 && v <= 8192 && v % 2 === 0)) no('width and height are even whole pixels from 16 to 8192.');
          if (W !== P().W || H !== P().H) { X.rescale(W, H); said.push(`frame ${W}x${H}, everything scaled along when the ratio is kept`) }
        }
        if (a.fps !== undefined) { if (![24, 25, 30, 50, 60].includes(a.fps)) no('fps is 24, 25, 30, 50 or 60.'); P().fps = a.fps; said.push(`${a.fps} fps`) }
        if (a.background !== undefined) { if (!/^#[0-9a-f]{6}$/i.test(a.background)) no('background must be a color like "#101014".'); P().bg = a.background.toLowerCase(); said.push('background ' + P().bg) }
        if (a.data_row !== undefined) { const D = P().data; if (!D) no('The project has no spreadsheet. import_media adds a .csv file.'); if (!Number.isInteger(a.data_row) || a.data_row < 1 || a.data_row > D!.rows.length) no(`data_row is 1 to ${D!.rows.length}.`); D!.row = a.data_row - 1; said.push(`spreadsheet row ${a.data_row}`) }
        if (a.loudness !== undefined || a.peak !== undefined) {
          const m = { ...(P().master || MASTER_DEF) }; if (a.loudness !== undefined && a.loudness !== 0 && !(a.loudness >= -40 && a.loudness <= -5)) no('loudness is from -40 to -5 LUFS, or 0 to turn the limiter off.'); if (a.peak !== undefined && !(a.peak >= -12 && a.peak <= 0)) no('peak is from -12 to 0 dB.');
          if (a.loudness !== undefined) { m.on = a.loudness !== 0; if (m.on && m.target !== a.loudness) { m.target = a.loudness; m.gain = 0 } } if (a.peak !== undefined) m.ceil = a.peak; P().master = m; said.push(m.on ? `mix ${m.target === null ? '' : `at ${m.target} LUFS, `}peaks under ${m.ceil} dB (the export measures and applies it)` : 'mix limiter off');
        }
        if (!said.length) no('Nothing to change: pass width, height, fps, background, data_row, loudness or peak.');
        return [];
      }, () => 'set ' + said.join(', '));
    },
    async set_tracks(a) {
      return edit(() => {
        for (const o of a.tracks) {
          const m0 = /^([VA])(\d+)$/i.exec(String(o.track).trim()); if (!m0) no(`"${o.track}" is not a track. Use V1, V2… or A1, A2…`);
          const au = m0![1].toUpperCase() === 'A', i = track(o.track, au, false), M = au ? P().at : P().vt; while (M.length < count(au)) M.push({}); const m = M[i] || (M[i] = {}); if (!P().clips.some(c => isA(c) === au && c.track === i)) m.keep = true; // quem prepara a pista antes de pôr clipes não a perde
          if (m.lock) no(`Track ${o.track.toUpperCase()} is locked by the person. Ask them to unlock it.`);
          if (o.name !== undefined) { const n = String(o.name).trim(); if (n.length > 60) no('A track name has at most 60 characters.'); if (n) m.name = n; else delete m.name }
          if (o.hidden !== undefined) { if (au) no('Audio tracks are not hidden: use muted.'); m.off = !!o.hidden }
          if (o.muted !== undefined) m.mute = !!o.muted; if (o.solo !== undefined) { if (o.solo) m.solo = true; else delete m.solo }
          if (o.caption !== undefined) { if (au) no('Only video tracks can be caption tracks.'); m.cap = !!o.caption }
        }
        return [];
      }, () => `changed ${many(a.tracks.length, 'track')}`);
    },
    async save_preset(a) {
      await calm(); const c = clip(a.id); if (!c.nest) no(`Clip ${c.id} is not a nest. Presets are saved from nests: nest_clips makes one.`);
      const name = String(a.name || '').trim(); if (!name || name.length > 120) no('name must have 1 to 120 characters.');
      const packed = packNest(P(), X.whole(), c.id); if (typeof packed === 'string') no(packed + '.');
      try { await api.presetSave({ ...(packed as any), name, description: String(a.description || '').trim().slice(0, 500), category: String(a.category || '').trim().slice(0, 60) }) }
      catch (e) { const x = AvantikError.from(e, 'APP-009'); no(`${x.title}. ${x.text}`) }
      X.toast(`Claude saved the preset "${name}"`); return `Saved the preset "${name}". apply_preset inserts it in any project.`;
    },
    async set_keyframes(a) {
      return edit(() => a.sets.map((s: any) => {
        const c = open(clip(s.id)); writeCurve(c, s.prop, planCurve(c, s.prop, s.keys, s.mode, P().fps, no)); return c.id;
      }), ids => `set keyframes on ${many(new Set(ids).size)}`);
    },
    async set_counter(a) {
      if (a.id && (a.start !== undefined || a.dur !== undefined || a.track || a.name !== undefined)) no('start, dur, track and name apply only when creating a counter. Leave the id out, or move the clip with update_clips.');
      if (a.direction !== undefined && a.direction !== 'up' && a.direction !== 'down') no('direction must be up or down.');
      const typeOf: Record<string, any> = {};
      for (const k of ['text', 'font', 'size', 'weight', 'fill', 'align', 'x', 'y', 'ital']) if (a[k] !== undefined) typeOf[k] = a[k];
      return edit(() => {
        let c: Clip;
        if (a.id) { c = open(clip(a.id)); if (c.type !== 'text') no(`Clip ${c.id} is a ${c.type}. A counter is a text clip.`) }
        else {
          if (a.track) grow([a.track]);
          c = mk('text', {}, P().W, P().H); c.name = a.name || (a.mode === 'timer' ? 'Timer' : 'Counter'); if (a.mode === 'timer' && a.text === undefined) c.p.text = 'Timer';
          c.start = a.start === undefined ? time(X.t()) : time(a.start); c.dur = a.dur !== undefined ? length(a.dur) : snap(3);
          c.track = a.track ? track(a.track, false) : X.free(c); P().clips.push(c);
        }
        const was = !!c.p.num;
        c.p.num = a.count !== false;
        if (a.mode) c.p.nMode = a.mode; const clock = c.p.nMode === 'timer';
        if (clock) {
          for (const k of ['to', 'duration', 'ease', 'bezier', 'decimals', 'thousands', 'pad']) if (a[k] !== undefined) no(`${k} is only for number counters, not for a timer.`);
          if (a.direction) c.p.nBack = a.direction === 'down'; if (a.from !== undefined) c.p.nBase = checkProp('text', 'nBase', a.from)[1]; if (a.milliseconds !== undefined) c.p.nMs = a.milliseconds; if (a.format) c.p.nFmt = a.format; if (a.stop_at_zero !== undefined) c.p.nStop = a.stop_at_zero;
          if (c.p.nBack && !(c.p.nBase > 0) && c.p.nStop) no('A timer that counts down needs from: its start time in seconds.');
        } else if (['milliseconds', 'format', 'stop_at_zero'].some(k => a[k] !== undefined)) no('milliseconds, format and stop_at_zero need mode timer.');
        else if (a.from !== undefined || a.to !== undefined || a.direction) {
          const from = checkProp('text', 'n0', a.from !== undefined ? a.from : +c.p.n0)[1], to = checkProp('text', 'n1', a.to !== undefined ? a.to : +c.p.n1)[1];
          const aim = aimCounter(from, to, a.direction);
          c.p.n0 = aim.from; c.p.n1 = aim.to; c.p.nWay = aim.direction;
        }
        if (a.at !== undefined) c.p.nAt = checkProp('text', 'nAt', a.at)[1];
        if (a.duration !== undefined) c.p.nDur = checkProp('text', 'nDur', a.duration)[1];
        if (a.decimals !== undefined) c.p.nDec = Math.round(checkProp('text', 'nDec', a.decimals)[1]);
        if (a.pad !== undefined) c.p.nPad = Math.round(checkProp('text', 'nPad', a.pad)[1]);
        if (a.prefix !== undefined) c.p.nPre = checkProp('text', 'nPre', a.prefix)[1];
        if (a.suffix !== undefined) c.p.nSuf = checkProp('text', 'nSuf', a.suffix)[1];
        const dot = a.decimal !== undefined ? checkProp('text', 'nDot', a.decimal)[1] : c.p.nDot;
        const thou = a.thousands !== undefined ? thouMark(String(a.thousands)) : c.p.nThou;
        if (thou && !['', ',', '.', ' '].includes(thou)) no('thousands must be none, comma, dot, space, or that mark.');
        if (thou && thou === dot) no('The thousands separator must differ from the decimal mark.');
        if (a.decimal !== undefined) c.p.nDot = dot;
        if (a.thousands !== undefined) c.p.nThou = thou;
        let ease = a.ease as string | undefined; if (!ease && a.bezier) ease = 'bezier';
        if (ease || a.bezier) {
          if (a.bezier && ease !== 'bezier') readBez(a.bezier, ease || '', no);
          const e = checkProp('text', 'nEase', ease || c.p.nEase)[1]; c.p.nEase = e;
          if (e === 'bezier') c.p.nBz = a.bezier ? readBez(a.bezier, 'bezier', no) : (normBez(c.p.nBz) || [0.42, 0, 0.58, 1]);
          else delete c.p.nBz;
        }
        if (c.p.num && !was && !(+c.p.nDur > 0)) c.p.nDur = Math.max(+c.dur, 1 / 30);
        if (Object.keys(typeOf).length) setProps(c, typeOf);
        if (!a.id) check([c]);
        return [c.id];
      }, ids => { const c = clip(ids[0]); return isClock(c) ? `set a timer on ${ids[0]}` : c.p.num ? `set a counter on ${ids[0]}, ${c.p.n0} to ${c.p.n1}` : `turned the counter off on ${ids[0]}` })
        .then(s => { const c = clip(mineIds[0]); return isClock(c) ? `${s}\n${countText(c, 0)} → ${countText(c, c.dur)}` : c.p.num ? `${s}\n${c.p.n0} → ${c.p.n1} (${c.p.nWay}) ${counterProof(c)}` : s });
    },
    async set_shake(a) {
      const names: Record<string, string> = { intensity: 'skI', speed: 'skS', horizontal: 'skX', vertical: 'skY', rotation: 'skR' };
      return edit(() => {
        const clips: Clip[] = a.ids.map((id: string) => open(clip(id)));
        for (const c of clips) if (!canShake(c.type)) no(`Clip ${c.id} is a ${c.type}. Shake applies to an effect layer, or to video, image, text and shapes.`);
        const vals: Record<string, number> = {};
        for (const [k, p] of Object.entries(names)) if (a[k] !== undefined) vals[p] = a[k];
        const curves = new Map<string, any>();
        for (const k of a.keyframes || []) curves.set(k.prop, k); // o último do mesmo nome vence
        for (const c of clips) for (const p of Object.keys(vals)) if (c.kf[p]?.length && !curves.has(p)) no(`"${p}" of clip ${c.id} has keyframes. Pass that curve in this call, or remove it with an empty keys list.`);
        const plans = clips.flatMap(c => [...curves].map(([prop, curve]) => ({ c, prop, all: planCurve(c, prop, curve.keys || [], curve.mode, P().fps, no) })));
        const was = clips.map(c => !!c.p.skOn), on = a.on !== false;
        for (const c of clips) {
          c.p.skOn = on;
          if (a.seed !== undefined) c.p.skSeed = Math.round(checkProp(c.type, 'skSeed', a.seed)[1]);
          if (a.smooth !== undefined) c.p.skSm = checkProp(c.type, 'skSm', a.smooth)[1];
          if (a.motion_blur !== undefined) c.p.skMb = checkProp(c.type, 'skMb', a.motion_blur)[1];
          for (const [p, v] of Object.entries(vals)) c.p[p] = checkProp(c.type, p, v)[1];
        }
        for (const q of plans) { if (q.all?.length) q.c.kf[q.prop] = q.all; else delete q.c.kf[q.prop] } // apagar a curva não reescreve o valor estático
        clips.forEach((c, i) => { if (on && !was[i] && a.intensity === undefined && !c.kf.skI?.length && !(+c.p.skI > 0)) c.p.skI = 18 });
        return clips.map(c => c.id);
      }, ids => `set shake on ${many(new Set(ids).size)}`).then(s => s + '\n' + mineIds.map(id => {
        const c = clip(id), keyed = ['skI', 'skS', 'skX', 'skY', 'skR'].filter(p => c.kf[p]?.length);
        return `${id}: on ${c.p.skOn ? 'yes' : 'no'}, intensity ${c.p.skI}, speed ${c.p.skS}, seed ${c.p.skSeed}, smooth ${c.p.skSm}, x ${c.p.skX}, y ${c.p.skY}, rot ${c.p.skR}${keyed.length ? `, keyframes ${keyed.join(',')}` : ''}`;
      }).join('\n'));
    },
    async set_mask(a) {
      const names: Record<string, string> = { x: 'mX', y: 'mY', width: 'mW', height: 'mH', rotation: 'mRot', corners: 'mRad', feather: 'mFe' };
      return edit(() => {
        if (a.path !== undefined && a.shape !== undefined) no('Pass shape or path, not both.');
        const clips: Clip[] = [...new Set<string>(a.ids)].map(id => open(clip(id))), curves = new Map<string, any>();
        for (const c of clips) if (!rulesFor(c.type).mask) no(`Clip ${c.id} is a ${c.type}. A mask applies to an effect layer, or to video, image, shapes and nests.`);
        for (const k of a.keyframes || []) { if (curves.has(k.prop)) no(`"${k.prop}" appears twice in keyframes.`); curves.set(k.prop, k) }
        const given = Object.entries(names).filter(([k]) => a[k] !== undefined).map(([k, p]) => [p, a[k]] as [string, number]);
        if (a.shape === 'none') { if (a.invert !== undefined || given.length || curves.size) no('shape none only removes the mask. Pass it alone.'); for (const c of clips) { c.p.mask = ''; c.p.mPath = null } return clips.map(c => c.id) }
        for (const c of clips) {
          const plans = [...curves].map(([prop, q]) => ({ prop, all: planCurve(c, prop, q.keys || [], q.mode, P().fps, no) }));
          for (const q of plans) writeCurve(c, q.prop, null); // a curva que vai ser trocada não impede o desenho nem o valor novo
          if (a.path !== undefined) { if (!a.path.trim()) no('path is empty. To remove the mask, pass shape "none".'); maskPath(c, a.path) } else if (a.shape) { c.p.mask = a.shape; c.p.mPath = null } else if (!c.p.mask) c.p.mask = 'rect';
          for (const [p, v] of given) { if (c.kf[p]?.length) no(`"${p}" of clip ${c.id} has keyframes. Pass that curve in this call, or remove it with an empty keys list.`); c.p[p] = checkProp(c.type, p, v)[1] }
          if (a.invert !== undefined) c.p.mInv = a.invert;
          for (const q of plans) if (q.all) writeCurve(c, q.prop, q.all);
        }
        return clips.map(c => c.id);
      }, ids => `${a.shape === 'none' ? 'removed the mask of' : 'set the mask of'} ${many(ids.length)}`).then(s => s + '\n' + mineIds.map(id => {
        const c = clip(id), p = c.p, keyed = MASKK.filter(k => c.kf[k]?.length);
        return !p.mask ? `${id}: no mask` : `${id}: ${p.mask === 'path' ? 'drawn shape' : p.mask}${p.mInv ? ', inverted' : ''}, x ${f3(p.mX)}%, y ${f3(p.mY)}%, width ${f3(p.mW)}%, height ${f3(p.mH)}%, rotation ${f3(p.mRot)}, corners ${f3(p.mRad)}, feather ${f3(p.mFe)}${keyed.length ? `, keyframes ${keyed.join(',')}` : ''}`;
      }).join('\n'));
    },
    async batch_edit(a) { return edit(() => applyBatch(a.edits, curveCtx()), ids => `changed ${many(new Set(ids).size)}`) },
    async animate(a) { return edit(() => applyBatch(a.clips.map((c: any) => ({ id: c.id, keyframes: c.curves })), curveCtx()), ids => `animated ${many(new Set(ids).size)}`) },
    async apply_effects(a) { return edit(() => applyEffects(a.ids, a.effects, curveCtx()), ids => `set effects on ${many(new Set(ids).size)}`) },
    async apply_preset(a) {
      const list: any[] = await api.presetList(); let id = a.id as string | undefined;
      if (!id) {
        if (!a.name) no('Pass a preset id or an exact name. list_presets shows them.');
        const hit = list.filter(p => p.name === a.name);
        if (!hit.length) no(`There is no preset named "${a.name}". list_presets shows the saved ones.`);
        if (hit.length > 1) no(`Several presets are named "${a.name}": ${hit.map(p => p.id).join(', ')}. Pass the id.`);
        id = hit[0].id;
      } else if (!list.some(p => p.id === id)) no(`There is no preset "${id}". list_presets shows the saved ones.`);
      let doc: any; try { doc = await api.presetGet(id) } catch (e) { const x = AvantikError.from(e, 'APP-010'); if (x.code === 'APP-010') no(`Preset "${id}" is missing a file it needs. Save it again from the nest.`); throw e }
      if (X.trail().length + nestDepth(doc) > NEST_MAX) no(`Nests can go ${NEST_MAX} levels deep at most.`);
      for (const l of Object.values<any>(doc.luts || {})) { try { await X.lut(l.path) } catch { no(`The LUT "${l.name}" in this preset could not be read.`) } }
      let nid = '', fresh: string[] = [];
      const s = await edit(() => {
        const r = adoptPreset(P(), doc); fresh = r.mediaIds;
        for (const f of P().fonts) if (f.path && !f.url) f.url = api.fileUrl(f.path);
        const c = r.clip; c.start = a.start === undefined ? time(X.t()) : time(a.start); c.track = a.track ? track(a.track, false) : X.free(c);
        P().clips.push(c); check([c]); nid = c.id; return [c.id];
      }, () => `inserted preset ${JSON.stringify(doc.name)}`);
      for (const mid of fresh) X.loadMedia(mid); api.recentPresetTouch(id!).catch((e: unknown) => note(e, 'APP-004'));
      return s + '\n' + line(clip(nid));
    },
    async add_captions(a) {
      const like = a.style_from ? clip(a.style_from) : null; if (like && like.type !== 'text') no(`Clip ${a.style_from} is not a text clip.`); let where = '';
      const s = await edit(() => {
        const L: Clip[] = a.captions.map((q: any, i: number) => {
          const k = Math.min(P().W, P().H), c = like ? { ...clone(like), id: uid(), kf: {}, parent: null } as Clip : mk('text', { y: Math.round(P().H * .82), size: Math.round(k * .06), shA: .6, shY: Math.round(k * .004), shB: Math.round(k * .015) }, P().W, P().H);
          if (like) for (const p in like.kf) if (like.kf[p]?.length) c.p[p] = kv(like, p, like.dur / 2); // sem levar a animação: o estilo é o do meio do clipe
          if (!q.text.trim()) no(`Caption ${i + 1} has no text.`); if (like?.parent) no('The caption in style_from has a parent. Choose one without it.'); c.start = time(q.start); const e = time(q.end, 'end'); c.dur = e > c.start ? r6(e - c.start) : no(`Caption ${i + 1} ends before it starts.`);
          if (a.props) setProps(c, a.props); c.p.text = checkProp('text', 'text', q.text)[1]; c.name = short(q.text, 40); if (a.anim_in) setA(c, 'inA', a.anim_in); if (a.anim_out) setA(c, 'outA', a.anim_out); return c;
        }).sort((x: Clip, y: Clip) => x.start - y.start);
        for (let i = 1; i < L.length; i++) if (L[i].start < L[i - 1].start + L[i - 1].dur - E) no(`Captions "${short(L[i - 1].p.text, 30)}" and "${short(L[i].p.text, 30)}" overlap.`);
        const k = a.track ? track(a.track, false) : X.capTrack(L); for (const c of L) c.track = k; P().clips.push(...L); check(L); where = tname(L[0]); return L.map(c => c.id);
      }, ids => `added ${many(ids.length, 'caption')}`);
      return `${s} Track: ${where}. Ids: ${mineIds.join(', ')}`;
    },
    // ---------- aninhados ----------
    async nest_clips(a) {
      const n = new Set(a.ids).size, s = await edit(() => { const r = X.nest(a.ids.map((id: string) => open(clip(id))), a.name?.trim()); return typeof r === 'string' ? no(r + '.') : [r.id] }, () => `nested ${many(n)}`), c = clip(mineIds[0]), L = P().nests[c.nest!].clips;
      return `${s}${L.length > n ? ` ${many(L.length - n, 'more clip')} linked by a parent went along.` : ''}${L.some(q => q.type === 'fx') ? ' The effect layer now changes only what is inside the nest.' : ''}\n${line(c)}`;
    },
    async unnest_clips(a) {
      let lost = ''; const s = await edit(() => [...new Set<string>(a.ids)].flatMap(id => { const c = open(clip(id)); if (!c.nest) no(`Clip ${id} is not a nest.`); const r = X.unnest(c); lost ||= r.lost; return r.ids }), () => `unnested ${many(new Set(a.ids).size)}`);
      return `${s}${lost ? ` ${lost}.` : ''}\n${mineIds.filter(id => byId(P(), id)).map(id => line(clip(id))).join('\n')}`;
    },
    async split_view(a) {
      const V = X.sv(), p0 = P(), M: Clip[] = [], byCell = new Map<any, Clip>(), making = !a.id, load = async (id: string) => { const m = P().media[id]; if (!m) no(`There is no media "${id}". get_project lists them.`); if (m.kind === 'audio') no(`Media ${id} is audio. A Split view takes videos and photos.`); return X.clipOf(id) };
      if (a.id && !V.is(clip(a.id))) no(`Clip ${a.id} is not a Split view.`); if (a.id && (a.clips || a.media || a.track || a.start !== undefined)) no('clips, media, start and track are for a new Split view. Use cells to change this one, and update_clips to move it.'); if (making && !!a.clips === !!a.media) no('Pass clips (from the timeline) or media (ids) to create a Split view, or id to change one.');
      if (a.clips && a.start !== undefined) no('A Split view made from clips takes their place. Leave start out.'); if (a.clips && a.track) no('A Split view made from clips takes their place. Leave track out.');
      (a.cells || []).forEach((q: any, i: number) => checkArgs(SPLIT_CELL, q, `cells[${i}]`)); (a.line_keys || []).forEach((q: any, i: number) => checkArgs(SPLIT_LINES, q, `line_keys[${i}]`));
      if (a.layout !== undefined && !LAYOUT_KEYS.includes(a.layout)) no(`Unknown layout "${a.layout}". Use: ${LAYOUT_KEYS.join(', ')}.`);
      if (Object.keys(a).some(k => k !== 'id')) {
        for (const id of a.media || []) M.push(await load(id)); for (const q of a.cells || []) if (typeof q.media === 'string') byCell.set(q, await load(q.media)); if (P() !== p0) no('The person opened another project meanwhile. Nothing was changed.');
        const fps = P().fps, s = await edit(() => {
          let c: Clip;
          if (a.clips) { const r = V.gather([...new Set<string>(a.clips)].map(id => { const q = open(clip(id)); if (q.type !== 'video' && q.type !== 'image') no(`Clip ${id} is a ${q.type}. A Split view takes videos and photos.`); return q }), a.layout); c = typeof r === 'string' ? no(r + '.') : r }
          else if (a.media) {
            const k = a.layout || bestLayout(M.length, P().W, P().H); if (layoutOf(k)!.n < M.length) no(`Layout ${k} has ${layoutOf(k)!.n} cells for ${M.length} media.`); if (X.trail().length + 1 > NEST_MAX) no(`Nests can go ${NEST_MAX} levels deep at most.`);
            c = V.fresh(k); c.start = a.start === undefined ? time(X.t()) : time(a.start); V.putIn(c, M, null); c.track = a.track ? track(a.track, false) : X.free(c); P().clips.push(c);
          } else { c = open(clip(a.id)); if (a.layout && a.layout !== V.seq(c)!.split.k) V.relayout(V.seq(c)!, a.layout) }
          const Q = V.seq(c)!, S = Q.split, L = layoutOf(S.k)!; if (a.dur !== undefined) c.dur = length(a.dur); if (a.name) c.name = a.name.trim().slice(0, 200) || c.name; const t0 = c.srcIn || 0;
          const lines = (v: number[]) => { if (v.length !== L.div.length) no(`Layout ${S.k} has ${L.div.length} lines, not ${v.length}.`); v.forEach((_, i) => { const [lo, hi] = limits(L, v, i); if (!(v[i] >= lo - E && v[i] <= hi + E)) no(`Line ${i + 1} at ${v[i]} would squash a cell. Every cell needs at least ${CELL_MIN} of the frame.`) }); return [...v] };
          const when = (t: number) => t < -E || t > c.dur + E ? no(`Keyframe at ${t} s is outside the clip, which lasts ${f3(c.dur)} s.`) : r6(t0 + snap(t)), ease = (e?: string) => { const k = e || 'smooth'; if (!(k in EASES) || k === 'bezier') no(`Unknown easing "${k}". Use: ${Object.keys(EASES).filter(q => q !== 'bezier').join(', ')}.`); return k };
          if (a.lines) { if (S.kf?.length && !a.line_keys) no('The lines are animated. Send line_keys, or [] to stop the animation.'); S.d = lines(a.lines); }
          if (a.line_keys) { if (a.line_keys.length) S.kf = a.line_keys.map((q: any) => ({ t: when(q.t), v: lines(q.lines), e: ease(q.ease) })).sort((x: any, y: any) => x.t - y.t); else delete S.kf }
          const px = (v: any, what: string, max: number) => v >= 0 && v <= max ? v : no(`${what} is 0 to ${max} px.`); if (a.gap !== undefined) S.gap = px(a.gap, 'gap', 400); if (a.border !== undefined) S.pad = px(a.border, 'border', 400); if (a.corners !== undefined) S.rad = px(a.corners, 'corners', 2000);
          if (a.background !== undefined) S.bg = a.background === '' || /^#[0-9a-f]{6}$/i.test(a.background) ? a.background.toLowerCase() : no('background must be a color like "#101010", or "" for none.');
          for (const q of a.cells || []) {
            const i = q.cell - 1; if (!Number.isInteger(i) || i < 0 || i >= L.n) no(`Cell ${q.cell} does not exist. This layout has cells 1 to ${L.n}.`);
            if (q.media === null) { Q.clips = Q.clips.filter(o => o.cell?.i !== i); continue } if (byCell.has(q)) V.putIn(c, [byCell.get(q)!], i); const o = cellClip(Q, i); if (!o) return no(`Cell ${q.cell} is empty. Pass media to fill it.`);
            const num = (v: number, lo: number, hi: number, what: string) => v >= lo && v <= hi ? v : no(`${what} is ${lo} to ${hi}.`), D = P().media[o.media!]?.dur || 0;
            if (q.start_from !== undefined) { if (o.type !== 'video') no(`Cell ${q.cell} is a photo: it has no start.`); o.srcIn = snap(num(q.start_from, 0, f3(D - 1 / fps), 'start_from')) } if (q.delay !== undefined) o.start = snap(num(q.delay, 0, 36000, 'delay'));
            if (q.before) o.cell!.pre = q.before; if (q.after) o.cell!.end = q.after; if (q.fit) o.p.fit = q.fit; if (q.volume !== undefined) o.p.vol = num(q.volume, 0, 10, 'volume'); if (q.muted !== undefined) o.p.mute = q.muted;
            for (const [k, w, lo, hi] of [['x', 'pnX', 0, 1], ['y', 'pnY', 0, 1], ['zoom', 'pnZ', 1, ZOOM_MAX]] as const) {
              if (q[k] !== undefined) { if (o.kf[w]?.length && !q.keys) no(`"${k}" of cell ${q.cell} is animated. Send keys, or [] to stop the animation.`); o.p[w] = num(q[k], lo, hi, k) }
              if (q.keys) { const K = q.keys.filter((z: any) => z[k] !== undefined).map((z: any) => ({ t: when(z.t), v: num(z[k], lo, hi, k), e: ease(z.ease) })).sort((x: any, y: any) => x.t - y.t); if (K.length) o.kf[w] = K; else delete o.kf[w] }
            }
          }
          check([c]); return [c.id];
        }, () => making ? 'made a Split view' : 'changed a Split view'); for (const c of [...M, ...byCell.values()]) X.loadMedia(c.media!); return s + '\n' + tell(clip(mineIds[0]));
      }
      return tell(clip(a.id));
      function tell(c: Clip): string {
        const Q = V.seq(c)!, S = Q.split, L = layoutOf(S.k)!, t0 = c.srcIn || 0, keys = (o: Clip) => { const T = [...new Set(['pnX', 'pnY', 'pnZ'].flatMap(k => (o.kf[k] || []).map(z => z.t)))].sort((x, y) => x - y); return T.length ? { keys: T.map(t => ({ t: f3(t - t0), x: f3(kv(o, 'pnX', t)), y: f3(kv(o, 'pnY', t)), zoom: f3(kv(o, 'pnZ', t)) })) } : {} };
        return line(c) + '\n' + JSON.stringify({ layout: S.k, lines: L.div.map((q, i) => ({ line: i + 1, kind: q.ax === 'x' ? 'vertical' : 'horizontal', at: f3(S.d[i]) })), ...(S.kf ? { line_keys: S.kf.map(q => ({ t: f3(q.t - t0), lines: q.v.map(f3), ease: q.e })) } : {}), gap: S.gap, border: S.pad, corners: S.rad, background: S.bg,
          cells: L.cells.map((_, i) => { const o = cellClip(Q, i); return !o ? { cell: i + 1, empty: true } : { cell: i + 1, media: o.media, name: short(o.name), ...(o.type === 'video' ? { start_from: f3(o.srcIn), media_dur: f3(P().media[o.media!]?.dur || 0), after: o.cell!.end, volume: o.p.vol, muted: !!o.p.mute } : {}), delay: f3(o.start), before: o.cell!.pre, fit: o.p.fit, x: o.p.pnX, y: o.p.pnY, zoom: o.p.pnZ, ...keys(o) } }), ...(spare(Q).length ? { hidden: spare(Q).map(o => o.name) } : {}) });
      }
    },
    async open_nest(a) {
      await calm(); if (a.id === null) { if (!X.trail().length) return 'The main timeline was already open.'; X.closeNest(99); X.toast('Claude went back to the main timeline') }
      else { const c = clip(a.id); if (!c.nest) no(`Clip ${c.id} is not a nest.`); if (P().nests[c.nest!]?.split) no('A Split view has no timeline of its own. Use split_view to change its cells.'); const n = X.trail().length; X.openNest(c); if (X.trail().length === n) no('This nest could not be opened.'); X.toast(`Claude opened ${short(c.name, 30)}`) }
      return READ.get_project({});
    },
    async make_nest_independent(a) { return edit(() => { const c = open(clip(a.id)); if (!c.nest) no(`Clip ${c.id} is not a nest.`); if (X.shared(c) < 2) no('No other clip shares this nest.'); X.detach(c); return [c.id] }, () => 'made a nest independent') },

    // ---------- arquivos. O processo principal já conferiu os caminhos ----------
    async generate(a) {
      const st = a.kind === 'static', p0 = P(), dur = Math.max(1 / p0.fps, snap(a.dur ?? (st ? 5 : 10))), at = a.start === undefined ? time(X.t()) : time(a.start), top = st ? STATIC_MAX : BARS_MAX;
      if (st ? a.pattern || a.tone : a.volume !== undefined) no(st ? 'pattern and tone are for color bars.' : 'volume is for the static. For bars, pick the tone level.');
      if (!(a.dur === undefined || a.dur > 0) || dur > top) no(`dur goes up to ${top} seconds.`); if (a.volume !== undefined && !(a.volume >= 0 && a.volume <= 1)) no('volume is 0 to 1.');
      const F = st ? { video: await api.makeStatic({ w: p0.W, h: p0.H, sec: Math.max(STATIC_MIN, Math.ceil(dur)) }) } : await api.makeBars({ bars: { kind: a.pattern || 'hd', w: p0.W, h: p0.H }, ...(a.tone === 'none' ? {} : { tone: { db: +(a.tone || -20), sec: Math.max(TONE_MIN, Math.ceil(dur)) } }) });
      const M: [string, any][] = []; for (const f of Object.values<any>(F)) M.push([uid(), await X.measure(f)]);
      if (P() !== p0) no('The person opened another project meanwhile. Nothing was added.');
      const s = await edit(() => {
        for (const [id, m] of M) { m.added = Date.now(); P().media[id] = m }
        const L = st ? [staticClip(P(), M[0][0], dur, a.volume ?? 1)] : barsClips(P(), M[0][0], M[1]?.[0] || null, dur);
        for (const c of L) { c.start = at; c.track = X.free(c); P().clips.push(c) } check(L); return L.map(c => c.id);
      }, ids => `added ${st ? 'TV static' : 'color bars'} (${many(ids.length)})`); for (const [id] of M) X.loadMedia(id); return s + '\n' + mineIds.map(id => line(clip(id))).join('\n');
    },
    async import_media(a) {
      const bin = typeof a.bin === 'string' && a.bin.trim() ? folderId(a.bin.trim()) : null;
      const F: any[] = await api.classify(a.paths), bad = (n: string, e: unknown): never => { const x = AvantikError.from(e, 'MED-003'); return no(`"${n}": ${x.title}. ${x.text} ${x.hint}`) };
      const add: (() => string)[] = [], fresh: string[] = [], p0 = P(); let sheets = 0;
      for (const f of F) { // lê tudo antes: se um arquivo não serve, nada entra
        const q = JSON.stringify(f.name); if (f.fault_) bad(f.name, AvantikError.of(f.fault_)); if (!f.kind) no(`${q} is not a kind of file Avantik can use.`); if (f.kind === 'project') no(`${q} is a project or another .json file. Ask the person to open it with File > Open.`);
        if (['video', 'image', 'audio'].includes(f.kind)) {
          const id = Object.keys(p0.media).find(k => p0.media[k].path === f.path) || uid(), m = p0.media[id] || await X.measure(f).catch(e => bad(f.name, e));
          add.push(() => { if (P().media[id]?.lib) { delete P().media[id].lib; P().media[id].added = Date.now() } if (!P().media[id]) { m.added = Date.now(); if (bin) m.bin = bin; P().media[id] = m; fresh.push(id) } return `${id} | ${m.kind} | ${q}${m.dur && m.kind !== 'image' ? ` | ${f3(m.dur)} s` : ''}${m.w && m.kind !== 'audio' ? ` | ${m.w}x${m.h}` : ''}${m.bin ? ` | folder ${JSON.stringify((P().bins || []).find(b => b.id === m.bin)?.name || m.bin)}` : ''}` });
        } else if (f.kind === 'lut') { await X.lut(f.path).catch(e => no(`${q}: ${AvantikError.from(e, 'IMP-001').text}`)); add.push(() => { const id = Object.keys(P().luts).find(k => P().luts[k].path === f.path) || uid(); P().luts[id] = { name: f.name.replace(/\.cube$/i, ''), path: f.path }; return `${id} | LUT | ${q}` }) }
        else if (f.kind === 'csv') { if (sheets++) no('A project uses one spreadsheet. Import a single .csv file.'); const R = parseCSV(await api.readText(f.path).catch((e: unknown) => bad(f.name, e))); if (!R.length) no(`${q} has no rows.`); add.push(() => { P().data = { cols: R[0].map(s => s.trim()), rows: R.slice(1), row: 0, name: f.name }; return `spreadsheet | ${q} | ${R.length - 1} rows | columns ${R[0].join(', ')}` }) }
        else if (f.kind === 'subs') no(`${q} is a caption file. Read it and use add_captions, or ask the person to use File > Import Captions.`);
        else add.push(() => { const family = f.name.replace(/\.(ttf|otf|woff2?)$/i, '').replace(/[-_]+/g, ' '); if (!P().fonts.some(x => x.path === f.path)) P().fonts.push({ family, path: f.path, url: api.fileUrl(f.path) }); return `font | ${JSON.stringify(family)}` });
      }
      let out: string[] = []; const s = await edit(() => { out = add.map(g => g()); return X.sel() }, () => `imported ${many(F.length, 'file')}`); for (const id of fresh) X.loadMedia(id); return s + '\n' + [...new Set(out)].join('\n');
    },
    async set_media_bins(a) {
      const n = (a.create?.length || 0) + (a.rename?.length || 0) + (a.delete?.length || 0) + (a.move?.length || 0);
      if (!n) no('Say what to do: create, rename, delete or move.');
      const made: string[] = [];
      const s = await edit(() => {
        const bins = () => P().bins || [];
        for (const o of a.create || []) {
          const name = String(o.name || '').trim().slice(0, 80) || 'Folder', parent = o.parent ? folderId(String(o.parent)) : null, id = uid();
          (P().bins ||= []).push({ id, name, parent }); made.push(id);
        }
        for (const o of a.rename || []) {
          const b = bins().find(x => x.id === o.id) || no(`There is no folder "${o.id}".`);
          const name = String(o.name || '').trim().slice(0, 80); if (!name) no('A folder needs a name.'); b.name = name;
        }
        for (const o of a.move || []) {
          const m = P().media[o.id] || no(`There is no media "${o.id}". get_project lists them.`);
          if (o.bin === null || o.bin === '') delete m.bin; else m.bin = folderId(String(o.bin));
        }
        for (const id of a.delete || []) {
          const list = P().bins; if (!list?.some(x => x.id === id)) no(`There is no folder "${id}".`);
          const b = list.find(x => x.id === id)!, parent = b.parent;
          for (const k of list) if (k.parent === id) k.parent = parent;
          for (const m of Object.values(P().media)) if (m.bin === id) { if (parent) m.bin = parent; else delete m.bin }
          const rest = list.filter(x => x.id !== id); if (rest.length) P().bins = rest; else delete P().bins;
        }
        return made.filter(id => (P().bins || []).some(b => b.id === id));
      }, () => 'updated the media folders');
      const lines = made.filter(id => (P().bins || []).some(b => b.id === id)).map(id => { const b = P().bins!.find(x => x.id === id)!; return `${id} | ${JSON.stringify(b.name)}` });
      return s + (lines.length ? '\n' + lines.join('\n') : '');
    },
    async save_project(a) { await calm(); await X.saveTo(a.path); return `${/\.avntk$/i.test(a.path) ? 'Packaged' : 'Saved'} as ${a.path.split(/[\\/]/).pop()}.` },
    async export_video(a) {
      await calm(); if (!X.whole().clips.length) no('The project has no clips to export.'); if (X.job()?.state === 'running') no('Another export is running. Follow it with export_status.');
      const end = total(X.whole()), part: [number, number] | null = a.from === undefined && a.to === undefined ? null : [a.from ?? 0, Math.min(a.to ?? end, end)];
      if (part && !(part[0] >= 0 && part[1] - part[0] >= .5 / X.whole().fps)) no(`from and to are seconds of the main timeline, with from before to. It has ${f3(end)} s.`);
      const J = await X.startExport({ codec: a.codec || 'h264', quality: QUALITY[a.quality || 'high'], size: a.size || 0, fps: a.fps || 0, ...(part ? { range: part } : {}) }, a.path);
      J.end.then(() => X.toast(J.state === 'done' ? `Claude exported ${J.out.split(/[\\/]/).pop()}` : J.state === 'canceled' ? 'Export canceled' : 'The export did not finish')); await Promise.race([J.end, sleep(25)]); return jobText(J);
    },
    async export_status(a) {
      const J = X.job(); if (!J) return 'Nothing was exported since Avantik opened.'; if (a.cancel && J.state === 'running') { await api.cancelExport(); await Promise.race([J.end, sleep(20)]) }
      else if (a.wait && J.state === 'running') await Promise.race([J.end, sleep(Math.min(45, Math.max(0, a.wait)))]); return jobText(J);
    },
    async undo() {
      await calm(); if (!mine.length) return no('There is no change of yours to undo.'); if (bare(X.last()) !== mine[mine.length - 1]) no('The person changed the project after your last change, so it was not undone. Make a new change instead.');
      mine.pop(); X.undo(); X.toast('Claude undid its last change'); return 'Your last change was undone.';
    },
  };
  const sleep = (s: number) => new Promise<void>(r => setTimeout(r, s * 1000));
  /** andamento ou resultado da exportação, para o Claude */
  function jobText(J: Job) {
    const f = J.out.split(/[\\/]/).pop(), el = (performance.now() - J.t0) / 1000, u = J.n ? J.f / J.n : 0;
    if (J.state === 'running') return `Exporting ${f}: ${J.n ? `frame ${J.f} of ${J.n} (${Math.floor(u * 100)}%)${u > .02 ? `, about ${Math.ceil(el / u * (1 - u))} s left` : ''}` : 'preparing'}. Call export_status with wait to follow it.`;
    if (J.state === 'canceled') return `The export of ${f} was canceled.`; if (J.state === 'failed') throw J.e;
    return `Exported ${J.out}\n${J.info}${J.warn.length ? `\nLeft out because they could not be drawn: ${J.warn.join(', ')}` : ''}`;
  }
  let mineIds: string[] = []; const apply0 = X.apply; X.apply = ids => { mineIds = ids; apply0(ids) };

  // ---------- pedidos ----------
  api.onMcp(async (id: number, tool: string, args: any) => {
    let r: any; try { r = { ok: await (Object.hasOwn(READ, tool) ? READ[tool](args) : EDIT[tool](args)) } } catch (e) { r = e instanceof Refuse ? { refused: e.message } : { fault: note(e, 'MCP-002', 'error').toFault() } }
    await api.mcpReply(id, r);
  });

  // ---------- estado na barra de cima ----------
  const chip = document.querySelector('#bmcp') as HTMLButtonElement, word = chip.querySelector('span')!; let S: McpState = { on: false, clients: [], busy: 0 }, until = 0, T: any, redraw: (() => void) | null = null;
  function show(s: McpState) {
    S = s; const now = performance.now(); if (s.busy) until = now + 900; const busy = s.busy > 0 || now < until; clearTimeout(T); if (!s.busy && now < until) T = setTimeout(() => show(S), until - now + 10); // um pedido leva milésimos: segura o aviso para dar tempo de ver
    const k = s.error && !s.on ? 'bad' : !s.on ? 'off' : busy ? 'busy' : s.clients.length ? 'live' : 'idle'; chip.hidden = k === 'off'; chip.dataset.k = k;
    word.textContent = { bad: 'MCP: not working', off: '', busy: 'MCP is working', live: 'MCP connected', idle: 'MCP: waiting' }[k];
    chip.title = { bad: 'The MCP connection did not start. Click for details.', off: '', busy: 'An MCP client is reading or changing this project', live: `Connected: ${s.clients.join(', ')}. Click to manage.`, idle: 'MCP is on. No client is connected yet. Click to manage.' }[k]; redraw?.();
  }
  api.onMcpState(show); api.mcpState().then(show).catch((e: unknown) => note(e, 'MCP-001'));
  async function manage() {
    const how = await api.mcpSetup(), box = document.createElement('div'); box.className = 'mcpbox';
    const isWin = api.isWin(), nonMac = !api.isMac();
    box.innerHTML = `<p>Lets Claude read and edit the project open here: clips, keyframes, captions and nests. It can also see frames of your video, import files you point it to, save the project and export. Every edit shows up live and can be undone with ${nonMac ? 'Ctrl+Z' : '⌘Z'}. It does not replace other files unless you tell it to.</p><label class="opt"><input type="checkbox" id="mcpon"> Allow Claude to connect</label><p id="mcpst" role="status"></p>
      <div id="mcphow"><h3>Claude Code</h3><p>Run this once in ${isWin ? 'PowerShell' : 'Terminal'}, then start a new session.</p><pre class="capp"></pre><button data-c="code">Copy command</button><h3>Claude Desktop</h3><p>Add this to Settings > Developer > Edit Config, then reopen Claude. If the file already has <b>mcpServers</b>, put only the <b>avantik</b> part inside it.</p><pre class="capp"></pre><button data-c="desktop">Copy configuration</button></div><p class="hint">The connection stays on this ${nonMac ? 'PC' : 'Mac'} and only works while Avantik is open. What Claude reads, including frames and captions, goes to your Claude account.</p>`;
    const pre = box.querySelectorAll('pre'); pre[0].textContent = how.code; pre[1].textContent = how.desktop; const on = box.querySelector<HTMLInputElement>('#mcpon')!, st = box.querySelector('#mcpst')!;
    for (const b of box.querySelectorAll<HTMLButtonElement>('[data-c]')) b.onclick = () => api.copy(how[b.dataset.c!]).then(() => { b.textContent = 'Copied' }).catch(showError);
    redraw = () => { if (!box.isConnected) { redraw = null; return } on.checked = S.on; st.textContent = S.on ? S.clients.length ? `Connected: ${S.clients.join(', ')}` : 'On. Waiting for Claude to connect.' : S.error || 'Off'; box.querySelector<HTMLElement>('#mcphow')!.hidden = !S.on };
    on.onchange = async () => { on.disabled = true; try { show(await api.mcpSet(on.checked)) } catch (e) { showError(AvantikError.from(e, 'MCP-001')) } on.disabled = false; redraw?.() };
    X.dialog('Claude connection', [box], [['Close', X.closeDlg, true]]); redraw();
  }
  chip.onclick = () => { manage().catch(e => showError(e, 'MCP-001')) };
  return { manage };
}
