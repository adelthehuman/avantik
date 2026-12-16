// Conexão com o Claude, do lado do editor: executa as ferramentas no projeto aberto e mostra o estado na barra de cima.
// Cada pedido de mudança é tudo ou nada e vira um passo só do desfazer. Passa pelas mesmas funções que a pessoa usa.
import { ANIM, BASE, byId, Clip, EASES, f3, isA, isDesc, isVisual, Key, kv, mk, parseCSV, PRESETS, Project, rate, SPEED, srcAt, SHAPES, total, TrackMeta, TYPES, uid } from '../engine/model';
import { ALIAS, checkProp, GROUPS, QUALITY, Refuse, rulesFor } from '../mcp/spec';
import { AvantikError, note } from '../errors';
import type { McpState } from '../main/mcp';
import type { ExpOpts, Job } from './app';
import { bare } from './nest';
import { cutRange, hasSource, source } from './cut';
import { canSpeed, setSpeed, speedPlan } from './speed';
import { api, showError } from './faults';

interface Ctx {
  P(): Project; t(): number; sel(): string[]; file(): string | null; dirty(): boolean; last(): string; busy(): boolean;
  /** desenha tudo de novo e guarda no histórico, se algo mudou */ apply(ids: string[]): void; /** volta ao estado dado, sem passar pelo histórico */ restore(s: string): void; /** guarda o que a pessoa deixou no meio */ flush(): void;
  overlap(track: number, s: number, d: number, ex: string, au: boolean): boolean; free(c: Clip): number; reparent(c: Clip, pid: string | null): boolean; clipOf(id: string): Promise<Clip>;
  split(ids: string[], at: number): string[]; del(ids: string[], ripple: boolean): void; undo(): void; toast(s: string): void; dialog(title: string, body: (Node | string)[], btns: [string, () => void, boolean?][]): void; closeDlg(): void;
  /** aninhados: o projeto inteiro, os clipes abertos (de fora para dentro), a duração do conteúdo e quantos clipes dividem o mesmo */ whole(): Project; trail(): Clip[]; span(c: Clip): number; shared(c: Clip): number; nest(L: Clip[], name?: string): Clip | string; unnest(c: Clip): { ids: string[]; lost: string }; detach(c: Clip): void; openNest(c: Clip): void; closeNest(n?: number): void;
  speedOpts: Parameters<typeof setSpeed>[3]; measure(f: { path: string; name: string; kind: string }): Promise<any>; lut(path: string): Promise<void>; loadMedia(id: string): void; saveTo(path: string): Promise<boolean>; captions(): { name: string; n: number; txt: string; srt: string }[]; job(): Job | null; startExport(o: Partial<ExpOpts>, out: string): Promise<Job>;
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
  const setA = (c: Clip, k: 'inA' | 'outA', a: any) => { if (a.preset === 'type' && c.type !== 'text') no('The "type" preset is only for text clips.'); if (!isVisual(c) && a.preset !== 'none') no(`A ${c.type} clip has no entrance or exit animation.`); if (a.dur !== undefined && !(a.dur > 0 && a.dur <= 60)) no('The animation dur must be between 0 and 60 seconds.'); c[k] = { k: a.preset, d: a.dur ?? c[k].d } };
  function setProps(c: Clip, o: Record<string, any>) { for (const k in o) { const [p, v] = checkProp(c.type, k, o[k]); if (c.kf[p]?.length) no(`"${p}" of clip ${c.id} has keyframes. Change it with set_keyframes.`); if (p === 'lut' && v && !P().luts[v]) no(`There is no LUT "${v}". get_project lists the LUTs; import_media adds .cube files.`); c.p[p] = v } }
  /** depois das mudanças: nada em cima de nada, e só mídia que existe */
  function check(L: Clip[]) {
    for (const c of new Set(L)) {
      const hit = P().clips.find(o => o !== c && isA(o) === isA(c) && o.track === c.track && c.start < o.start + o.dur - E && c.start + c.dur > o.start + E);
      if (hit) no(`"${short(c.name)}" (${f3(c.start)}-${f3(c.start + c.dur)} s) would overlap "${short(hit.name)}" (${hit.id}, ${f3(hit.start)}-${f3(hit.start + hit.dur)} s) on ${tname(c)}. Use another track or time.`);
      const m = c.media ? P().media[c.media] : null; if (c.srcIn < -E) no(`"${short(c.name)}" would start before the beginning of its media.`);
      if (m?.dur && m.kind !== 'image' && srcAt(c, c.dur) > m.dur + rate(c) / P().fps + E) no(`"${short(c.name)}" needs ${f3(srcAt(c, c.dur))} s of media, but the file has ${f3(m.dur)} s.`);
      if (c.nest && c.srcIn + c.dur > X.span(c) + 1 / P().fps + E) no(`"${short(c.name)}" needs ${f3(c.srcIn + c.dur)} s, but the content of the nest has ${f3(X.span(c))} s.`);
    }
  }
  /** espera a pessoa soltar o mouse e faz a mudança inteira, ou nada */
  let held = false; addEventListener('pointerdown', () => { held = true }, true); for (const e of ['pointerup', 'pointercancel', 'blur']) addEventListener(e, () => { held = false }, true);
  const mine: string[] = [];
  async function calm() {
    for (let i = 0; held && i < 100; i++) await new Promise(r => setTimeout(r, 50)); if (held) no('The person is dragging something. Try again in a moment.');
    if (X.busy()) no('Avantik has a dialog open (an export or a question). Try again when the person closes it.');
    X.flush();
  }
  async function edit(f: () => string[], say: (ids: string[]) => string): Promise<string> {
    await calm(); const before = X.last(); let ids: string[];
    try { ids = f(); X.apply(ids) } catch (e) { X.restore(before); throw e }
    if (X.last() !== before) { mine.push(bare(X.last())); if (mine.length > 200) mine.shift() } const s = say(ids); X.toast(`Claude: ${s} (⌘Z to undo)`); return s[0].toUpperCase() + s.slice(1) + '.';
  }
  const many = (n: number, w = 'clip') => `${n} ${w}${n === 1 ? '' : 's'}`;

  // ---------- leitura ----------
  const extras = (c: Clip) => [c.type !== 'text' && SHAPES.has(c.type) ? c.p.fill : '', c.media ? `media ${c.media}${c.srcIn ? ` from ${f3(c.srcIn)}s` : ''}${rate(c) !== 1 ? ` at ${f3(rate(c))}x` : ''}` : '', Object.keys(c.kf).filter(k => c.kf[k]?.length).length ? 'keyframes: ' + Object.keys(c.kf).filter(k => c.kf[k]?.length).join(',') : '', c.inA.k !== 'none' ? 'in: ' + c.inA.k : '', c.outA.k !== 'none' ? 'out: ' + c.outA.k : '', c.parent ? 'parent ' + c.parent : '', c.p.mute ? 'muted' : '', c.nest ? `nest of ${many(P().nests[c.nest]?.clips.length || 0)}, ${f3(X.span(c))} s${c.srcIn ? `, from ${f3(c.srcIn)}s` : ''}${X.shared(c) > 1 ? `, shared by ${X.shared(c)} clips` : ''}` : ''].filter(Boolean).join('; ');
  const line = (c: Clip) => [c.id, tname(c), `${f3(c.start)}-${f3(c.start + c.dur)}`, c.type, JSON.stringify(short(c.type === 'text' ? c.p.text : c.name)), extras(c)].filter(Boolean).join(' | ');
  const READ: Record<string, (a: any) => string> = {
    get_project() {
      const p = P(), rows = (au: boolean) => Array.from({ length: count(au) }, (_, i) => { const L = p.clips.filter(c => isA(c) === au && c.track === i), m = meta(au, i); return `${au ? 'A' : 'V'}${i + 1}${m.name ? ` "${m.name}"` : ''}: ${many(L.length)}${[m.lock && 'locked', m.off && 'hidden', m.mute && 'muted'].filter(Boolean).map(s => ', ' + s).join('')}` });
      const M = Object.entries(p.media), T = rows(false).reverse(), empty = T.filter(s => /: 0 clips$/.test(s)).length;
      const O = X.trail(), L = Object.entries(p.luts);
      return [`Project: ${X.file()?.split('/').pop() || 'untitled'}${X.dirty() ? ' (not saved)' : ''}`, ...(O.length ? [`Open timeline: ${O.map(c => JSON.stringify(c.name)).join(' > ')}, a nest. Everything below is about it. open_nest with null goes back to the main timeline.`] : []), `Frame: ${p.W}x${p.H}, ${p.fps} fps, background ${p.bg}`, `Duration: ${f3(total(p))} s, ${many(p.clips.length)}`, `Playhead: ${f3(X.t())} s. Selected: ${X.sel().slice(0, 20).join(', ') || 'nothing'}`,
        `Tracks, front to back:`, ...T.filter(s => !/: 0 clips$/.test(s)), ...(empty ? [`(${empty} empty video tracks)`] : []), ...rows(true), M.length ? 'Media:' : 'Media: none. import_media adds files.', ...M.slice(0, 200).map(([id, m]) => `${id} | ${m.kind} | ${JSON.stringify(m.name)}${m.dur && m.kind !== 'image' ? ` | ${f3(m.dur)} s` : ''}${m.w && m.kind !== 'audio' ? ` | ${m.w}x${m.h}` : ''}`), ...(M.length > 200 ? [`and ${M.length - 200} more`] : []),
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
        const kf: any = {}; for (const k in c.kf) if (c.kf[k]?.length) kf[k] = c.kf[k].map(q => ({ t: f3(q.t), v: q.v, ease: q.e || 'smooth' }));
        return { id, type: c.type, name: c.name, track: tname(c), start: f3(c.start), dur: f3(c.dur), ...(c.media ? { media: c.media, src_in: f3(c.srcIn), ...(rate(c) !== 1 ? { speed: f3(rate(c)) } : {}) } : {}), ...(c.nest ? { nest_seconds: f3(X.span(c)), src_in: f3(c.srcIn), shared_by: X.shared(c) } : {}), ...(c.parent ? { parent: c.parent } : {}), props: p, ...(Object.keys(kf).length ? { keyframes: kf } : {}), ...(c.inA.k !== 'none' ? { anim_in: { preset: c.inA.k, dur: c.inA.d } } : {}), ...(c.outA.k !== 'none' ? { anim_out: { preset: c.outA.k, dur: c.outA.d } } : {}) };
      }));
    },
    describe_properties(a) {
      const rule = (r: any) => typeof r === 'string' ? { color: 'color "#rrggbb"', bool: 'true or false', text: 'text', lut: 'LUT id from get_project, or "" for none' }[r] : typeof r[1] === 'number' ? `${r[1]} to ${r[2]}; ${r[0]}` : r.map((v: string) => v || '"" (none)').join(' | ');
      return [...GROUPS.filter(g => !a.type || g[1](a.type)).map(([n, on, o]) => `${n} (${Object.keys(TYPES).filter(on).join(', ')})\n` + Object.entries(o).map(([k, r]) => `  ${k}${ANIM.includes(k) ? '*' : ''}: ${rule(r)}; default ${JSON.stringify(BASE[k])}`).join('\n')),
        '* can have keyframes. Defaults of w, h, rad and fill change with the clip type.', 'Also accepted: ' + Object.entries(ALIAS).map(([k, v]) => `${k} = ${v}`).join(', '), 'Easings: ' + Object.keys(EASES).join(', '), 'In and out presets: ' + Object.entries(PRESETS).map(([k, v]) => `${k} (${v})`).join(', ')].join('\n');
    },
    where: () => ({ file: X.file(), keep: [...Object.values(P().media).map(m => m.path), ...Object.values(P().luts).map(l => l.path), ...P().fonts.map(f => f.path)].filter(Boolean) }) as any,
    captions_text: () => X.captions() as any,
    project_json: () => ({ json: JSON.stringify(P()), last: Math.max(0, total(P()) - 1 / P().fps) }) as any,
  };

  // ---------- mudanças ----------
  const EDIT: Record<string, (a: any) => Promise<string>> = {
    async add_clips(a) {
      // a mídia é lida antes: depois de começar, a mudança não pode esperar por nada
      const base: (Clip | null)[] = []; for (const o of a.clips) { const m = ['video', 'image', 'audio'].includes(o.type); if (!m) { if (o.media || o.src_in !== undefined) no(`A ${o.type} clip does not use media.`); base.push(null); continue } const M = P().media[o.media]; if (!M) no(`${o.type === 'video' ? 'A' : 'An'} ${o.type} clip needs the id of a media from get_project${o.media ? `; "${o.media}" does not exist` : ''}.`); if (M.kind !== o.type) no(`Media ${o.media} is ${M.kind}, not ${o.type}.`); base.push(await X.clipOf(o.media)) }
      return edit(() => {
        const L: Clip[] = []; grow(a.clips.map((o: any) => o.track)); a.clips.forEach((o: any, i: number) => {
          const c = base[i] || mk(o.type, {}, P().W, P().H), au = isA(c); c.start = time(o.start); c.srcIn = o.src_in || 0; const fit = c.media && o.type !== 'image'; // a mídia vai até o último quadro inteiro que ela tem
          c.dur = o.dur !== undefined ? length(o.dur) : Math.max(r6(1 / P().fps), fit ? r6(Math.floor((c.dur - c.srcIn) * P().fps + E) / P().fps) : snap(c.dur));
          if (o.parent) { const p = clip(o.parent); if (isA(p) || p.type === 'fx' || au || c.type === 'fx') no('Audio and effect layers cannot have or be a parent.'); c.parent = o.parent; c.p.x = 0; c.p.y = 0 }
          if (o.props) setProps(c, o.props); if (o.name) c.name = o.name; else if (c.type === 'text') c.name = short(c.p.text, 40) || 'Text'; if (o.anim_in) setA(c, 'inA', o.anim_in); if (o.anim_out) setA(c, 'outA', o.anim_out);
          if (o.track) { c.track = track(o.track, au); P().clips.push(c) } L.push(c);
        });
        L.forEach((c, i) => { if (!a.clips[i].track) { c.track = X.free(c); P().clips.push(c) } }); check(L); // quem escolheu a pista entra antes de quem aceita qualquer uma
        return L.map(c => c.id);
      }, ids => `added ${many(ids.length)}`).then(s => s + '\n' + mineIds.map(id => line(clip(id))).join('\n'));
    },
    async update_clips(a) {
      return edit(() => {
        const moved: Clip[] = [], L: Clip[] = []; grow(a.updates.map((u: any) => u.track)); for (const u of a.updates) {
          const c = open(clip(u.id)); L.push(c);
          if (u.parent !== undefined && (u.parent || null) !== (c.parent || null)) { if (u.parent) { const p = clip(u.parent); if (isA(p) || p.type === 'fx' || isA(c) || c.type === 'fx') no('Audio and effect layers cannot have or be a parent.'); if (p === c || isDesc(P(), p, c)) no('That parent would create a loop.') } X.reparent(c, u.parent || null) }
          if (u.start !== undefined) c.start = time(u.start); if (u.dur !== undefined) c.dur = length(u.dur); if (u.src_in !== undefined) { if (!c.media && !c.nest) no(`Clip ${c.id} has no media.`); c.srcIn = r6(u.src_in) } if (u.track) c.track = track(u.track, isA(c)); if (u.start !== undefined || u.dur !== undefined || u.track || u.src_in !== undefined) moved.push(c);
          if (u.name !== undefined) c.name = u.name; if (u.props) setProps(c, u.props); if (u.anim_in) setA(c, 'inA', u.anim_in); if (u.anim_out) setA(c, 'outA', u.anim_out);
        } check(moved); return L.map(c => c.id);
      }, ids => `changed ${many(new Set(ids).size)}`);
    },
    async trim_clips(a) {
      return edit(() => a.trims.map((u: any) => {
        const c = open(clip(u.id)), s = u.start === undefined ? c.start : time(u.start), e = u.end === undefined ? r6(c.start + c.dur) : time(u.end, 'end'), d = r6(s - c.start); if (e - s < 1 / P().fps - E) no(`Clip ${c.id} would have no length left.`);
        c.start = s; c.dur = r6(e - s); if (c.media || c.nest) c.srcIn = r6((c.srcIn || 0) + (c.type === 'image' ? 0 : d * rate(c))); for (const K of Object.values(c.kf)) for (const q of K) q.t = r6(q.t - d); check([c]); return c.id;
      }), ids => `trimmed ${many(ids.length)}`);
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
        for (const [x, y] of [...R].reverse()) { // do fim para o começo: um corte não muda o tempo dos que faltam
          const L = P().clips.filter(c => c.start < y - E && c.start + c.dur > x + E), V = L.filter(c => c.type === 'video'), N = V.length ? V : L.filter(c => c.type === 'nest'), low = Math.min(...N.map(c => c.track)), base = N.filter(c => c.track === low);
          const src = new Set<string>([...(a.also_cut || []), ...base.map(source)]);
          for (const c of L) if (c.type === 'text' && (c.start < x - E || c.start + c.dur > y + E)) words.add(c.id);
          const r = cutRange(P(), x, y, { main: base[0], locked: () => false, reparent: X.reparent, synced: c => hasSource(c) && src.has(source(c)) });
          gone.push(...r.gone); r.split.forEach(id => halves.add(id)); r.short.forEach(id => cutShort.add(id)); cut += y - x;
        }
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
    async set_keyframes(a) {
      return edit(() => a.sets.map((s: any) => {
        const c = open(clip(s.id)); if (!(s.prop in rulesFor(c.type))) checkProp(c.type, s.prop, null);
        const keys: Key[] = s.keys.map((k: any) => { if (k.t < -E || k.t > c.dur + E) no(`Keyframe at ${k.t} s is outside clip ${c.id}, which lasts ${f3(c.dur)} s. Times start at the clip, not at the timeline.`); return { t: r6(Math.min(c.dur, Math.max(0, snap(k.t)))), v: checkProp(c.type, s.prop, k.v)[1], e: k.ease || 'smooth' } });
        const near = (x: number, y: number) => Math.abs(x - y) < .5 / P().fps, old = s.mode === 'merge' ? (c.kf[s.prop] || []).filter(q => !keys.some(k => near(k.t, q.t))) : [];
        keys.forEach((k, i) => { if (keys.some((q, j) => j < i && near(q.t, k.t))) no(`Two keyframes of ${s.prop} fall on the same frame (${k.t} s).`) });
        const all = [...old, ...keys].sort((x, y) => x.t - y.t); if (all.length) c.kf[s.prop] = all; else { if (c.kf[s.prop]?.length) c.p[s.prop] = kv(c, s.prop, 0); delete c.kf[s.prop] } return c.id;
      }), ids => `set keyframes on ${many(new Set(ids).size)}`);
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
        const z = L[L.length - 1], span = { ...L[0], dur: r6(z.start + z.dur - L[0].start) }, k = a.track ? track(a.track, false) : X.free(span); for (const c of L) c.track = k; P().clips.push(...L); check(L); where = tname(L[0]); return L.map(c => c.id);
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
    async open_nest(a) {
      await calm(); if (a.id === null) { if (!X.trail().length) return 'The main timeline was already open.'; X.closeNest(99); X.toast('Claude went back to the main timeline') }
      else { const c = clip(a.id); if (!c.nest) no(`Clip ${c.id} is not a nest.`); const n = X.trail().length; X.openNest(c); if (X.trail().length === n) no('This nest could not be opened.'); X.toast(`Claude opened ${short(c.name, 30)}`) }
      return READ.get_project({});
    },
    async make_nest_independent(a) { return edit(() => { const c = open(clip(a.id)); if (!c.nest) no(`Clip ${c.id} is not a nest.`); if (X.shared(c) < 2) no('No other clip shares this nest.'); X.detach(c); return [c.id] }, () => 'made a nest independent') },

    // ---------- arquivos. O processo principal já conferiu os caminhos ----------
    async import_media(a) {
      const F: any[] = await api.classify(a.paths), bad = (n: string, e: unknown): never => { const x = AvantikError.from(e, 'MED-003'); return no(`"${n}": ${x.title}. ${x.text} ${x.hint}`) };
      const add: (() => string)[] = [], fresh: string[] = [], p0 = P(); let sheets = 0;
      for (const f of F) { // lê tudo antes: se um arquivo não serve, nada entra
        const q = JSON.stringify(f.name); if (f.fault_) bad(f.name, AvantikError.of(f.fault_)); if (!f.kind) no(`${q} is not a kind of file Avantik can use.`); if (f.kind === 'project') no(`${q} is a project or another .json file. Ask the person to open it with File > Open.`);
        if (['video', 'image', 'audio'].includes(f.kind)) {
          const id = Object.keys(p0.media).find(k => p0.media[k].path === f.path) || uid(), m = p0.media[id] || await X.measure(f).catch(e => bad(f.name, e));
          add.push(() => { if (!P().media[id]) { P().media[id] = m; fresh.push(id) } return `${id} | ${m.kind} | ${q}${m.dur && m.kind !== 'image' ? ` | ${f3(m.dur)} s` : ''}${m.w && m.kind !== 'audio' ? ` | ${m.w}x${m.h}` : ''}` });
        } else if (f.kind === 'lut') { await X.lut(f.path).catch(e => no(`${q}: ${AvantikError.from(e, 'IMP-001').text}`)); add.push(() => { const id = Object.keys(P().luts).find(k => P().luts[k].path === f.path) || uid(); P().luts[id] = { name: f.name.replace(/\.cube$/i, ''), path: f.path }; return `${id} | LUT | ${q}` }) }
        else if (f.kind === 'csv') { if (sheets++) no('A project uses one spreadsheet. Import a single .csv file.'); const R = parseCSV(await api.readText(f.path).catch((e: unknown) => bad(f.name, e))); if (!R.length) no(`${q} has no rows.`); add.push(() => { P().data = { cols: R[0].map(s => s.trim()), rows: R.slice(1), row: 0, name: f.name }; return `spreadsheet | ${q} | ${R.length - 1} rows | columns ${R[0].join(', ')}` }) }
        else add.push(() => { const family = f.name.replace(/\.(ttf|otf|woff2?)$/i, '').replace(/[-_]+/g, ' '); if (!P().fonts.some(x => x.path === f.path)) P().fonts.push({ family, path: f.path, url: api.fileUrl(f.path) }); return `font | ${JSON.stringify(family)}` });
      }
      let out: string[] = []; const s = await edit(() => { out = add.map(g => g()); return X.sel() }, () => `imported ${many(F.length, 'file')}`); for (const id of fresh) X.loadMedia(id); return s + '\n' + [...new Set(out)].join('\n');
    },
    async save_project(a) { await calm(); await X.saveTo(a.path); return `Saved as ${a.path.split('/').pop()}.` },
    async export_video(a) {
      await calm(); if (!X.whole().clips.length) no('The project has no clips to export.'); if (X.job()?.state === 'running') no('Another export is running. Follow it with export_status.');
      const J = await X.startExport({ codec: a.codec || 'h264', quality: QUALITY[a.quality || 'high'], size: a.size || 0, fps: a.fps || 0 }, a.path);
      J.end.then(() => X.toast(J.state === 'done' ? `Claude exported ${J.out.split('/').pop()}` : J.state === 'canceled' ? 'Export canceled' : 'The export did not finish')); await Promise.race([J.end, sleep(25)]); return jobText(J);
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
    const f = J.out.split('/').pop(), el = (performance.now() - J.t0) / 1000, u = J.n ? J.f / J.n : 0;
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
    word.textContent = { bad: 'Claude: not working', off: '', busy: 'Claude is working', live: 'Claude connected', idle: 'Claude: waiting' }[k];
    chip.title = { bad: 'The Claude connection did not start. Click for details.', off: '', busy: 'Claude is reading or changing this project', live: `Connected: ${s.clients.join(', ')}. Click to manage.`, idle: 'The connection is on. No app is connected yet. Click to manage.' }[k]; redraw?.();
  }
  api.onMcpState(show); api.mcpState().then(show).catch((e: unknown) => note(e, 'MCP-001'));
  async function manage() {
    const how = await api.mcpSetup(), box = document.createElement('div'); box.className = 'mcpbox';
    box.innerHTML = `<p>Lets Claude read and edit the project open here: clips, keyframes, captions and nests. It can also see frames of your video, import files you point it to, save the project and export. Every edit shows up live and can be undone with ⌘Z. It does not replace other files unless you tell it to.</p><label class="opt"><input type="checkbox" id="mcpon"> Allow Claude to connect</label><p id="mcpst" role="status"></p>
      <div id="mcphow"><h3>Claude Code</h3><p>Run this once in Terminal, then start a new session.</p><pre class="capp"></pre><button data-c="code">Copy command</button><h3>Claude Desktop</h3><p>Add this to Settings > Developer > Edit Config, then reopen Claude. If the file already has <b>mcpServers</b>, put only the <b>avantik</b> part inside it.</p><pre class="capp"></pre><button data-c="desktop">Copy configuration</button></div><p class="hint">The connection stays on this Mac and only works while Avantik is open. What Claude reads, including frames and captions, goes to your Claude account.</p>`;
    const pre = box.querySelectorAll('pre'); pre[0].textContent = how.code; pre[1].textContent = how.desktop; const on = box.querySelector<HTMLInputElement>('#mcpon')!, st = box.querySelector('#mcpst')!;
    for (const b of box.querySelectorAll<HTMLButtonElement>('[data-c]')) b.onclick = () => api.copy(how[b.dataset.c!]).then(() => { b.textContent = 'Copied' }).catch(showError);
    redraw = () => { if (!box.isConnected) { redraw = null; return } on.checked = S.on; st.textContent = S.on ? S.clients.length ? `Connected: ${S.clients.join(', ')}` : 'On. Waiting for Claude to connect.' : S.error || 'Off'; box.querySelector<HTMLElement>('#mcphow')!.hidden = !S.on };
    on.onchange = async () => { on.disabled = true; try { show(await api.mcpSet(on.checked)) } catch (e) { showError(AvantikError.from(e, 'MCP-001')) } on.disabled = false; redraw?.() };
    X.dialog('Claude connection', [box], [['Close', X.closeDlg, true]]); redraw();
  }
  chip.onclick = () => { manage().catch(e => showError(e, 'MCP-001')) };
  return { manage };
}
