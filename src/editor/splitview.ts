// Split view na interface: criar, encher as células, arrastar as linhas, enquadrar cada vídeo e escolher onde ele começa.
// As contas ficam em src/engine/split.ts. Aqui nada é desenhado no vídeo: as linhas, os lugares vazios e a tira são só da janela.
import { Clip, clamp, cropPlace, cropRect, flipClip, Key, kv, lookAt, mk, Project, rate, Seq, uid, hasRamp } from '../engine/model';
import { bestLayout, Cell, CELL_MAX, cellAt, cellBox, cellClip, crossings, dividersAt, freeCells, keyAt, layoutOf, layoutsFor, moveDivider, newSplit, playable, reach, setLayout, spare, Split, toCell, toggleKey, ZOOM_MAX } from '../engine/split';

type SplitSeq = Seq & { split: Split };
interface Ctx {
  P(): Project; t(): number; ks(): number; epoch(): number; playing(): boolean; pause(): void; setTime(t: number): void;
  /** o único clipe selecionado */ one(): Clip | null; picks(): Clip[]; select(id: string | null): void; locked(c: Clip): boolean; lockMsg(c: Clip): boolean; reparent(c: Clip, pid: string | null): boolean;
  world(c: Clip): any; toLocal(o: any, x: number, y: number): number[]; pt(e: { clientX: number; clientY: number }): number[]; /** clipes sob um ponto do quadro, da frente para trás */ hits(x: number, y: number): Clip[]; /** clipes visíveis agora */ vis(): Clip[];
  /** outra ferramenta está usando a prévia */ busy(): boolean; /** o Split view mudou por dentro */ touch(c: Clip): void; draw(): void; insp(): void; /** desenha tudo e guarda no histórico */ done(): void; commit(): void;
  add(c: Clip, to?: any): void; overlap(tr: number, s: number, d: number, ex: string): boolean; topTrack(c: Clip): number; closeGaps(): void; /** cabe mais um nível de aninhado aqui */ room(): boolean;
  clipOf(media: string): Promise<Clip>; /** a pessoa escolhe arquivos; devolve os ids das mídias */ pick(): Promise<string[]>; film(media: string): { im: HTMLImageElement; n: number; step: number } | null; picture(id: string): CanvasImageSource | null;
  esc(s: string): string; toast(s: string): void; fail(e: unknown, about?: string): void; tr(s: string): string;
}
const E = 1e-6, r5 = (v: number) => +v.toFixed(5), pc = (v: number) => (v * 100).toFixed(3) + '%';
/** desenho pequeno de uma divisão */
export function layoutIcon(k: string): string {
  const L = layoutOf(k)!, S = { ...newSplit(k), gap: 2.4 }, W = 36, H = 26;
  return `<svg viewBox="0 0 ${W} ${H}" aria-hidden="true">${L.cells.map((_, i) => { const b = cellBox(S, S.d, i, W, H); return `<rect x="${(b.x - b.w / 2).toFixed(2)}" y="${(b.y - b.h / 2).toFixed(2)}" width="${b.w.toFixed(2)}" height="${b.h.toFixed(2)}" rx="1.500"/>` }).join('')}</svg>`;
}
const layoutName = (k: string) => {
  const L = layoutOf(k)!, m = /^([a-zA-Z])(\d)/.exec(k)!; return k[0] === 'c' ? `${L.n} columns` : k[0] === 'r' ? `${L.n} rows` : k[0] === 'g' || k[0] === 'b' ? `Grid of ${L.n}` : `Large on the ${({ L: 'left', R: 'right', T: 'top', B: 'bottom' } as any)[m[1]]}, ${L.n} in all`;
};

export function makeSplitView(X: Ctx) {
  const ov = document.querySelector('#ov') as HTMLElement, wrap = document.querySelector('#wrap') as HTMLElement, box = document.createElement('div'), ghost = document.createElement('canvas'), strip = document.createElement('div');
  box.id = 'svov'; ghost.id = 'svghost'; ghost.hidden = true; strip.id = 'svstrip'; strip.hidden = true; ov.append(ghost, box); wrap.append(strip);
  /** célula aberta para editar, e célula debaixo do que está sendo arrastado */
  let ed: { id: string; i: number } | null = null, hot: { id: string; i: number } | null = null, html = '', dragging = false;

  const seq = (c: Clip | null | undefined): SplitSeq | null => { const q = c?.nest ? X.P().nests[c.nest] : null; return q?.split ? q as SplitSeq : null };
  const is = (c: Clip | null | undefined) => !!seq(c), count = (Q: SplitSeq) => layoutOf(Q.split.k)!.n;
  /** instante de dentro do Split view, o mesmo dos keyframes dele */
  const inner = (c: Clip) => (c.srcIn || 0) + clamp(X.t() - c.start, 0, c.dur), onNow = (c: Clip) => X.t() >= c.start - E && X.t() < c.start + c.dur - E;
  function now(): { c: Clip; Q: SplitSeq; i: number; q: Clip | undefined } | null {
    const c = X.one(), Q = seq(c); if (!ed || !c || !Q || ed.id !== c.id || ed.i >= count(Q)) return null; return { c, Q, i: ed.i, q: cellClip(Q, ed.i) };
  }
  const editing = (c?: Clip | null) => { const n = now(); return !!n && (!c || n.c === c) };
  function enter(c: Clip, i: number) { ed = { id: c.id, i }; if (X.one() !== c) X.select(c.id); else { X.insp(); X.draw() } }
  function leave() { if (!ed) return false; ed = null; X.insp(); X.draw(); return true }

  // ---------- valores de uma célula ----------
  const val = (q: Clip, k: string, s: number) => +kv(q, k, s);
  function put(q: Clip, k: string, v: number, s: number) { const K = q.kf[k]; if (!K?.length) { q.p[k] = v; return } const hit = K.find(z => Math.abs(z.t - s) < .5 / X.P().fps); if (hit) hit.v = v; else { K.push({ t: s, v, e: 'smooth' }); K.sort((a, b) => a.t - b.t) } }
  function flipKey(q: Clip, k: string, s: number) {
    const K = q.kf[k] || [], i = K.findIndex(z => Math.abs(z.t - s) < .5 / X.P().fps), v = val(q, k, s);
    if (i < 0) { q.kf[k] = [...K, { t: s, v, e: 'smooth' } as Key].sort((a, b) => a.t - b.t); return } K.splice(i, 1); if (!K.length) { delete q.kf[k]; q.p[k] = v }
  }
  /** onde a imagem inteira cai dentro da célula, e o ponto do centro já preso às bordas dela */
  function view(Q: SplitSeq, q: Clip, i: number, s: number) {
    const m = X.P().media[q.media || ''], b = cellBox(Q.split, dividersAt(Q.split, s), i, Q.W, Q.H), cr = cropRect(q.p), look = lookAt(q, s) || [.5, .5, 1], w = m?.w || 16, h = m?.h || 9, base = cropPlace(q.p.fit, b.w, b.h, w, h, cr, [.5, .5, 1]);
    const cw = cr[2] - cr[0], ch = cr[3] - cr[1], win = (z: number) => [base.w * cw * z, base.h * ch * z], hold = (f: number, size: number, bx: number) => size <= bx ? .5 : clamp(f, bx / 2 / size, 1 - bx / 2 / size);
    const at = (x: number, y: number, z: number): [number, number, number] => { const [W, H] = win(z); return [hold(x, W, b.w), hold(y, H, b.h), z] };
    return { b, win, at, look: at(look[0], look[1], look[2]), place: cropPlace(q.p.fit, b.w, b.h, w, h, cr, look as [number, number, number]) };
  }
  function frame(q: Clip, s: number, v: [number, number, number]) { put(q, 'pnX', r5(v[0]), s); put(q, 'pnY', r5(v[1]), s); put(q, 'pnZ', r5(v[2]), s) }
  function recenter(c: Clip, q: Clip) { for (const k of ['pnX', 'pnY', 'pnZ']) delete q.kf[k]; q.p.pnX = q.p.pnY = .5; q.p.pnZ = 1; X.touch(c); X.commit(); X.insp(); X.draw() }

  // ---------- encher, trocar e tirar ----------
  /** põe clipes nas células: o primeiro em `i`, se houver, e os outros nas vazias. Falta lugar: passa para uma divisão maior. Só muda o projeto; devolve quantos ficaram de fora */
  function putIn(c: Clip, L: Clip[], i: number | null): number {
    const Q = seq(c)!, P = X.P(), fresh = !Q.clips.length, rest = [...L]; let ramps = false;
    const place = (q: Clip, at: number) => { ramps ||= hasRamp(q); Q.clips = Q.clips.filter(o => o.cell?.i !== at); Q.clips.push(toCell(q, at)) };
    if (i !== null && rest.length) place(rest.shift()!, i);
    if (rest.length > freeCells(Q).length) { const n = Math.min(CELL_MAX, Q.clips.length + rest.length); if (n > count(Q)) relayout(Q, bestLayout(n, Q.W, Q.H)) }
    for (const at of freeCells(Q)) if (rest.length) place(rest.shift()!, at);
    if (fresh) { // recém-criado: passa a durar o vídeo mais longo, até o clipe seguinte
      const len = Math.max(...Q.clips.filter(q => q.type === 'video').map(q => playable(q, P.media[q.media || ''], P.fps)).filter(isFinite), 0), next = Math.min(...P.clips.filter(o => o !== c && o.type !== 'audio' && o.track === c.track && o.start >= c.start + c.dur - E).map(o => o.start));
      if (len > 0) c.dur = Math.max(1 / P.fps, Math.min(len, next - c.start));
    }
    if (ramps) X.toast('The speed ramp was left out: cells play at one speed'); return rest.length;
  }
  /** troca a divisão sem perder mídia: quem ficou sem lugar vai para uma célula vazia, ou fica guardado */
  function relayout(Q: SplitSeq, k: string): number {
    setLayout(Q.split, k); for (const at of freeCells(Q)) { const q = spare(Q)[0]; if (!q) break; q.cell!.i = at } return spare(Q).length;
  }
  async function fill(c: Clip, i: number | null, ids: string[]) {
    const P = X.P(), ep = X.epoch(), ok = ids.filter(id => ['video', 'image'].includes(P.media[id]?.kind)); if (!ok.length) { X.toast('A Split view takes videos and photos'); return }
    const L: Clip[] = []; for (const id of ok) { try { L.push(await X.clipOf(id)) } catch (e) { if (ep === X.epoch()) X.fail(e, P.media[id]?.name) } if (ep !== X.epoch() || X.P() !== P) return }
    if (!L.length || !P.clips.includes(c) || !seq(c) || X.lockMsg(c)) return; const out = putIn(c, L, i); if (ed && i !== null) ed.i = i; X.done();
    if (out) X.toast(`A Split view holds up to ${CELL_MAX} clips`);
  }
  function clear(c: Clip, i: number) { const Q = seq(c)!; Q.clips = Q.clips.filter(q => q.cell?.i !== i); X.done() }
  function trade(c: Clip, a: number, b: number) { const Q = seq(c)!; for (const q of Q.clips) if (q.cell!.i === a) q.cell!.i = b; else if (q.cell!.i === b) q.cell!.i = a; ed = { id: c.id, i: b }; X.done() }

  // ---------- criar ----------
  /** clipe novo, já com a timeline dele no projeto. Quem chama põe na pista */
  function fresh(k: string): Clip { const P = X.P(), c = mk('nest', { name: 'Split view', dur: 5, w: P.W, h: P.H }, P.W, P.H), id = uid(); P.nests[id] = { W: P.W, H: P.H, tracks: 1, atracks: 1, vt: [], at: [], clips: [], split: newSplit(k) } as Seq; c.nest = id; return c }
  function create(k: string, to?: any) { if (!X.room()) { X.toast('There is no room for another level of nests here'); return } X.add(fresh(k || bestLayout(2, X.P().W, X.P().H)), to) }
  const usable = (L: Clip[]) => L.filter(c => (c.type === 'video' || c.type === 'image') && c.media);
  /**
   * Junta os clipes num Split view, no lugar deles. Quem já aparecia ao mesmo tempo continua sincronizado (vira atraso); quem estava em sequência
   * passa a começar junto. Só muda o projeto. Texto: o motivo de não dar
   */
  function gather(sel: Clip[], k?: string): Clip | string {
    const P = X.P(), L = usable(sel).sort((a, b) => a.start - b.start || a.track - b.track); if (L.length < 2) return 'Select two or more videos or photos'; if (L.length > CELL_MAX) return `A Split view holds up to ${CELL_MAX} clips`;
    if (L.some(X.locked)) return 'That track is locked'; if (!X.room()) return 'There is no room for another level of nests here'; if (k && layoutOf(k)!.n < L.length) return `That layout has ${layoutOf(k)!.n} cells for ${L.length} clips`;
    const start = Math.min(...L.map(c => c.start)), end = Math.max(...L.map(c => c.start + c.dur)), together = Math.max(...L.map(c => c.start)) < Math.min(...L.map(c => c.start + c.dur)) - E, low = Math.min(...L.map(c => c.track)), gone = new Set(L.map(c => c.id));
    const c = fresh(k || bestLayout(L.length, P.W, P.H)), Q = seq(c)!; c.start = start; c.dur = +(together ? end - start : Math.max(...L.map(c => c.dur))).toFixed(6);
    Q.clips = L.map((q, i) => { const o = toCell(q, i); if (together) o.start = +(q.start - start).toFixed(6); return o });
    for (const o of P.clips) if (o.parent && gone.has(o.parent) && !gone.has(o.id)) X.reparent(o, null);
    P.clips = P.clips.filter(o => !gone.has(o.id)); c.track = low; if (X.overlap(low, c.start, c.dur, c.id)) c.track = X.topTrack(c); P.clips.push(c); X.closeGaps(); return c;
  }
  function fromSelection(k?: string) {
    if (X.playing()) X.pause(); const L = X.picks(), ramp = L.some(hasRamp), c = gather(L, k); if (typeof c === 'string') { X.toast(c); return } X.select(c.id); X.done();
    X.toast(ramp ? 'The speed ramp was left out: cells play at one speed' : 'Split view made. Drag the lines to resize, double-click a cell to edit it');
  }

  // ---------- soltar mídia na prévia ----------
  function under(x: number, y: number): { c: Clip; i: number } | null {
    const r = ov.getBoundingClientRect(); if (X.busy() || x < r.left || x > r.right || y < r.top || y > r.bottom) return null; return on(X.pt({ clientX: x, clientY: y }));
  }
  /** a célula de um Split view num ponto do quadro */
  function on(p: number[]): { c: Clip; i: number } | null {
    for (const c of X.hits(p[0], p[1])) { const Q = seq(c); if (!Q || X.locked(c)) continue; const i = cellOn(c, Q, p); if (i >= 0) return { c, i } } return null;
  }
  function cellOn(c: Clip, Q: SplitSeq, p: number[]) { const o = X.world(c); if (!o) return -1; const l = X.toLocal(o, p[0], p[1]); return cellAt(Q.split, dividersAt(Q.split, inner(c)), l[0] + Q.W / 2, l[1] + Q.H / 2, Q.W, Q.H) }
  /** acende a célula debaixo do que está sendo arrastado */
  function hover(x: number, y: number): boolean { const u = under(x, y), was = hot; hot = u && { id: u.c.id, i: u.i }; if (was?.id !== hot?.id || was?.i !== hot?.i) X.draw(); return !!hot }
  function cool() { if (hot) { hot = null; X.draw() } }

  // ---------- desenho por cima da prévia ----------
  function draw() {
    const n = now(); if (ed && !n && !dragging) ed = null; const one = X.one(), busy = X.busy(), quiet = X.playing(); let out = '';
    if (!busy) for (const c of X.vis()) {
      const Q = seq(c), o = Q && X.world(c); if (!Q || !o || o.H) continue; const S = Q.split, s = inner(c), d = dividersAt(S, s), L = layoutOf(S.k)!, k = Math.abs(o.scale) * X.ks(), sel = one === c && !X.locked(c);
      let h = ''; const at = (b: { x: number; y: number; w: number; h: number }) => `left:${pc((b.x - b.w / 2) / Q.W)};top:${pc((b.y - b.h / 2) / Q.H)};width:${pc(b.w / Q.W)};height:${pc(b.h / Q.H)}`;
      for (let i = 0; i < L.n; i++) {
        const b = cellBox(S, d, i, Q.W, Q.H), has = !!cellClip(Q, i), on = n?.c === c && n.i === i, drop = hot?.id === c.id && hot.i === i; if (has && !on && !drop) continue; if (quiet && !on && !drop) continue;
        h += `<div class="svc${has ? '' : ' none'}${on ? ' on' : ''}${drop ? ' hot' : ''}" style="${at(b)}">${has ? '' : `<span>${b.w * k > 110 && b.h * k > 34 ? X.tr('Drop a video or photo') : '+'}</span>`}</div>`;
      }
      if (sel && !quiet) {
        const X2 = crossings(L, d); L.div.forEach((v, i) => { const [a, z] = reach(L, d, i), mid = (a + z) / 2, off = X2.some(([p, q]) => (p === i && Math.abs(d[q] - mid) < .08) || (q === i && Math.abs(d[p] - mid) < .08)) ? ' off' : ''; h += v.ax === 'x' ? `<i class="svd x${off}" data-sd="${i}" style="left:${pc(d[i])};top:${pc(a)};height:${pc(z - a)}"></i>` : `<i class="svd y${off}" data-sd="${i}" style="top:${pc(d[i])};left:${pc(a)};width:${pc(z - a)}"></i>` });
        for (const [i, j] of X2) h += `<i class="svx" data-sd="${i},${j}" style="left:${pc(d[i])};top:${pc(d[j])}"></i>`;
      }
      if (h) out += `<div class="svb" style="left:${o.x * X.ks()}px;top:${o.y * X.ks()}px;width:${Q.W * k}px;height:${Q.H * k}px;transform:translate(-50%,-50%) rotate(${o.rot}deg)">${h}</div>`;
    }
    if (out !== html) { html = out; box.innerHTML = out } drawStrip();
  }
  /** a parte cortada aparece fraca em volta da célula enquanto o vídeo é arrastado dentro dela */
  function drawGhost(c: Clip, Q: SplitSeq, q: Clip, i: number) {
    const pic = X.picture(c.id + '-' + q.id), o = X.world(c); if (!pic || !o || o.H) { ghost.hidden = true; return } const v = view(Q, q, i, inner(c)), k = Math.abs(o.scale) * X.ks(), W = Q.W * k, H = Q.H * k, g = ghost.getContext('2d')!, P = v.place;
    ghost.hidden = false; const cw = Math.max(1, Math.round(W)), ch = Math.max(1, Math.round(H)); if (ghost.width !== cw || ghost.height !== ch) { ghost.width = cw; ghost.height = ch }
    ghost.style.cssText = `left:${o.x * X.ks()}px;top:${o.y * X.ks()}px;width:${W}px;height:${H}px;transform:translate(-50%,-50%) rotate(${o.rot}deg)`;
    const L = (v.b.x - v.b.w / 2) * k, T = (v.b.y - v.b.h / 2) * k, w = v.b.w * k, h = v.b.h * k; g.clearRect(0, 0, cw, ch); g.save(); g.beginPath(); g.rect(0, 0, cw, ch); g.rect(L, T, w, h); g.clip('evenodd');
    g.translate(L + w / 2, T + h / 2); g.scale(q.p.flipX ? -1 : 1, q.p.flipY ? -1 : 1); g.translate(-w / 2, -h / 2); try { g.drawImage(pic, P.x * k, P.y * k, P.w * k, P.h * k) } catch { /* quadro ainda não decodificado: fica sem a parte cortada */ } g.restore();
  }

  // ---------- mouse na prévia ----------
  function follow(e: PointerEvent, mv: (ev: PointerEvent) => void, up: (moved: boolean) => void) {
    e.preventDefault(); let moved = false; dragging = true; const m = (ev: PointerEvent) => { if (!moved && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 2) return; moved = true; mv(ev) };
    const end = () => { removeEventListener('pointermove', m); removeEventListener('pointerup', end); removeEventListener('pointercancel', end); dragging = false; up(moved) }; addEventListener('pointermove', m); addEventListener('pointerup', end); addEventListener('pointercancel', end);
  }
  function dragLines(e: PointerEvent, c: Clip, L: number[]) {
    if (X.playing()) X.pause(); const Q = seq(c)!, S = Q.split, o = X.world(c), s = inner(c), G = layoutOf(S.k)!, at = (ev: PointerEvent) => { const p = X.pt(ev), l = X.toLocal(o, p[0], p[1]); return { x: l[0] / Q.W + .5, y: l[1] / Q.H + .5 } }, p0 = at(e), d0 = [...dividersAt(S, s)];
    follow(e, ev => {
      const p = at(ev); for (const i of L) { const ax = G.div[i].ax, near = 7 / ((ax === 'x' ? Q.W : Q.H) * Math.abs(o.scale) * X.ks()); let v = d0[i] + p[ax] - p0[ax]; if (!ev.altKey) for (const g of [G.div[i].at, .5, 1 / 3, 2 / 3]) if (Math.abs(v - g) < near) { v = g; break } moveDivider(S, s, i, v, X.P().fps) }
      X.touch(c); X.draw(); sync();
    }, moved => { if (moved) { X.commit(); X.draw() } });
  }
  function dragPicture(e: PointerEvent, c: Clip, Q: SplitSeq, q: Clip, i: number) {
    if (X.playing()) X.pause(); const s = inner(c), v0 = view(Q, q, i, s), o = X.world(c), at = (ev: PointerEvent) => { const p = X.pt(ev); return X.toLocal(o, p[0], p[1]) }, p0 = at(e), z = v0.look[2], [W, H] = v0.win(z), fx = q.p.flipX ? -1 : 1, fy = q.p.flipY ? -1 : 1;
    follow(e, ev => { const p = at(ev); frame(q, s, v0.at(v0.look[0] - fx * (p[0] - p0[0]) / W, v0.look[1] - fy * (p[1] - p0[1]) / H, z)); X.touch(c); X.draw(); sync(); drawGhost(c, Q, q, i) }, moved => { ghost.hidden = true; if (moved) X.commit() });
  }
  /** clique na prévia. true: já foi tratado aqui */
  function down(e: PointerEvent): boolean {
    if (e.button || X.busy()) return false; const c = X.one(), Q = seq(c), line = (e.target as HTMLElement).dataset?.sd;
    if (c && Q && line !== undefined) { dragLines(e, c, line.split(',').map(Number)); return true }
    const n = now(); if (!n || !onNow(n.c)) return false; const p = X.pt(e), o = X.world(n.c), i = o ? cellOn(n.c, n.Q, p) : -1; if (i < 0) { leave(); e.preventDefault(); return true }
    if (i !== n.i) { ed!.i = i; X.insp(); X.draw() } const q = cellClip(n.Q, i); if (q && !X.lockMsg(n.c)) dragPicture(e, n.c, n.Q, q, i); return true;
  }
  /** clique duplo: entra na célula; dentro dela, volta o vídeo para o centro */
  function dbl(p: number[]): boolean {
    if (X.busy()) return false; const n = now(); if (n) { if (n.q && !X.lockMsg(n.c)) recenter(n.c, n.q); return true }
    const c = X.hits(p[0], p[1])[0], Q = seq(c); if (!c || !Q) return false; if (X.lockMsg(c)) return true; const i = cellOn(c, Q, p); if (i >= 0) enter(c, i); return true;
  }
  let wheelT = 0;
  ov.addEventListener('wheel', e => {
    const n = now(); if (!n?.q || X.busy() || X.locked(n.c) || !onNow(n.c)) return; const p = X.pt(e), o = X.world(n.c); if (!o || cellOn(n.c, n.Q, p) !== n.i) return; e.preventDefault(); if (X.playing()) X.pause();
    // o ponto debaixo do cursor fica parado
    const s = inner(n.c), v = view(n.Q, n.q, n.i, s), l = X.toLocal(o, p[0], p[1]), dx = (l[0] + n.Q.W / 2 - v.b.x) * (n.q.p.flipX ? -1 : 1), dy = (l[1] + n.Q.H / 2 - v.b.y) * (n.q.p.flipY ? -1 : 1), z = clamp(v.look[2] * Math.exp(-e.deltaY * (e.ctrlKey ? .01 : .002)), 1, ZOOM_MAX), A = v.win(v.look[2]), B = v.win(z);
    frame(n.q, s, v.at(v.look[0] + dx / A[0] - dx / B[0], v.look[1] + dy / A[1] - dy / B[1], z)); X.touch(n.c); X.draw(); sync(); clearTimeout(wheelT); wheelT = window.setTimeout(() => X.commit(), 350);
  }, { passive: false });

  // ---------- começo do vídeo: a tira embaixo da prévia ----------
  /** trecho do arquivo que a célula mostra neste corte do Split view, e o quadro de agora, em segundos do arquivo */
  function used(c: Clip, q: Clip) {
    const P = X.P(), r = rate(q), len = playable(q, P.media[q.media || ''], P.fps), a = c.srcIn || 0, off = Math.max(0, a - q.start), total = Math.max(0, a + c.dur - q.start), loop = q.cell?.end === 'loop'; let u = Math.max(0, inner(c) - q.start); if (loop && isFinite(len)) u %= len; u = Math.min(u, len - 1 / P.fps);
    return { r, off: off * r, from: q.srcIn + Math.min(off, len) * r, to: q.srcIn + Math.min(total, len) * r, at: q.srcIn + u * r, ends: total > len + E ? q.start + len - a : null, early: inner(c) < q.start - E };
  }
  const clock = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, '0')}`;
  let stripSig = '';
  function drawStrip() {
    const n = now(), m = n?.q ? X.P().media[n.q.media || ''] : null, on = !!n?.q && n.q.type === 'video' && !!m?.dur && !n.q.p.freeze; if (strip.hidden === on) { strip.hidden = !on; wrap.classList.toggle('sv', on); stripSig = '' } if (!on) return;
    const q = n!.q!, D = m!.dur!, U = used(n!.c, q), F = X.film(q.media!);
    if (!strip.firstChild) strip.innerHTML = `<div class="svt" tabindex="0" role="slider"><canvas></canvas><b class="sva"></b><b class="svz"></b><i class="svw"></i><i class="svnow"></i></div><div class="svl"><span></span><em></em><button type="button" data-svb="here"></button></div>`;
    const T = strip.querySelector('.svt') as HTMLElement, cv = T.querySelector('canvas')!, w = T.clientWidth, h = T.clientHeight, sig = [q.media, D, w, h, F?.n].join();
    if (sig !== stripSig && w && h) {
      stripSig = sig; const dpr = devicePixelRatio || 1; cv.width = w * dpr; cv.height = h * dpr; const g = cv.getContext('2d')!; g.scale(dpr, dpr);
      if (F) { const sw = F.im.naturalWidth / F.n, sh = F.im.naturalHeight, tw = sw * h / sh; for (let x = 0; x < w; x += tw) g.drawImage(F.im, clamp(Math.floor(x / w * D / F.step), 0, F.n - 1) * sw, 0, sw, sh, x, 0, tw + .5, h) }
    }
    const st = (s: string) => (T.querySelector(s) as HTMLElement).style; st('.sva').width = pc(U.from / D); st('.svz').left = pc(U.to / D); st('.svw').left = pc(U.from / D); st('.svw').width = pc(Math.max(0, U.to - U.from) / D); st('.svnow').left = pc(clamp(U.at / D, 0, 1));
    T.setAttribute('aria-label', X.tr('Where this video starts')); T.title = X.tr('Drag to choose the part of the video. Arrow keys move one frame, with ⇧ one second'); T.setAttribute('aria-valuemin', '0'); T.setAttribute('aria-valuemax', D.toFixed(2)); T.setAttribute('aria-valuenow', q.srcIn.toFixed(2));
    const say = (el: Element, s: string) => { const v = X.tr(s); if (el.textContent !== v) el.textContent = v };
    say(strip.querySelector('span')!, `Starts at ${clock(q.srcIn)} of ${clock(D)}`); say(strip.querySelector('em')!, U.ends !== null && U.ends > 0 ? `The video ends ${U.ends.toFixed(2)} s into the Split view` : ''); say(strip.querySelector('button')!, 'Set start here');
  }
  /** novo começo do vídeo, em segundos do arquivo, no quadro mais próximo */
  function begin(c: Clip, q: Clip, v: number) { const P = X.P(), m = P.media[q.media || '']; q.srcIn = clamp(Math.round(v * P.fps) / P.fps, 0, Math.max(0, Math.floor(((m?.dur || 0) - 1 / P.fps) * P.fps) / P.fps)); X.touch(c); X.draw(); sync() }
  /** o quadro que está na tela passa a ser o primeiro */
  function here() {
    const n = now(); if (!n?.q || X.lockMsg(n.c)) return; if (X.playing()) X.pause(); const U = used(n.c, n.q); if (U.early) { X.toast('This video has not started yet at the playhead'); return }
    begin(n.c, n.q, U.at - U.off); X.setTime(n.c.start + clamp(n.q.start - (n.c.srcIn || 0), 0, Math.max(0, n.c.dur - 1 / X.P().fps))); X.commit(); X.toast('The video now starts at that frame');
  }
  strip.addEventListener('pointerdown', e => {
    const n = now(), T = (e.target as HTMLElement).closest('.svt') as HTMLElement | null; if (e.button || !T || !n?.q) return; T.focus(); if (X.lockMsg(n.c)) return; if (X.playing()) X.pause(); const { c } = n, q = n.q, D = X.P().media[q.media!].dur!, r = T.getBoundingClientRect(), U = used(c, q), x = (e.clientX - r.left) / r.width * D; let from = q.srcIn;
    if (x < U.from || x > U.to) { from = x - U.off; begin(c, q, from); from = q.srcIn } // clique fora do trecho aceso: ele vem até aqui
    const jumped = x < U.from || x > U.to; follow(e, ev => begin(c, q, from + (ev.clientX - e.clientX) / r.width * D), moved => { if (moved || jumped) X.commit() });
  });
  strip.addEventListener('keydown', e => {
    const n = now(), d = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0; if (!d || !n?.q || !(e.target as HTMLElement).closest('.svt')) return; e.preventDefault(); e.stopPropagation(); if (X.lockMsg(n.c)) return; if (X.playing()) X.pause(); begin(n.c, n.q, n.q.srcIn + d * (e.shiftKey ? 1 : 1 / X.P().fps)); X.commit();
  });
  strip.addEventListener('click', e => { if ((e.target as HTMLElement).dataset.svb === 'here') here() });
  new ResizeObserver(() => { stripSig = ''; if (X.P()) drawStrip() }).observe(strip);

  // ---------- painel ----------
  const lab = (id: string, l: string) => `<label for="sv_${id}">${l}</label>`;
  const num = (id: string, l: string, a: number, b: number, st: number, key = '') => `<div class="f n${key ? '' : ' nk'}">${lab(id, l)}<input type="range" min="${a}" max="${b}" step="${st}" data-sv="${id}" aria-label="${l}"><input id="sv_${id}" type="number" step="${st}" data-sv="${id}">${key ? `<button class="kb" data-svk="${key}" aria-label="${l} keyframe" title="Keyframe"><i></i></button>` : ''}</div>`;
  const plain = (id: string, l: string, st: number) => `<div class="f w">${lab(id, l)}<input id="sv_${id}" type="number" min="0" step="${st}" data-sv="${id}"></div>`, chk = (id: string, l: string) => `<label class="f w"><span>${l}</span><input type="checkbox" data-sv="${id}"></label>`;
  const pickOne = (id: string, l: string, o: Record<string, string>) => `<div class="f w">${lab(id, l)}<select id="sv_${id}" data-sv="${id}">${Object.entries(o).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div>`;
  const layouts = (n: number, k: string) => { const P = X.P(); return `<div class="svly" role="group" aria-label="Split layout">${layoutsFor(n, P.H > P.W).map(q => `<button type="button" data-svl="${q}" aria-pressed="${q === k}" title="${layoutName(q)}" aria-label="${layoutName(q)}">${layoutIcon(q)}</button>`).join('')}</div>` };
  let shown = 0; // número de células escolhido no painel
  /** controles do Split view inteiro */
  function html1(c: Clip): string {
    const Q = seq(c); if (!Q) return ''; const S = Q.split, n = count(Q), left = spare(Q).length; const mine = c.id + n; if (shownOf !== mine) { shown = n; shownOf = mine }
    return `<div class="svp"><div class="acts sm svn" role="group" aria-label="Number of cells">${[2, 3, 4, 5, 6, 7, 8, 9].map(i => `<button type="button" data-svn="${i}" aria-pressed="${i === shown}">${i}</button>`).join('')}</div>${layouts(shown, S.k)}
    ${left ? `<p class="hint">${left} ${left > 1 ? 'clips do' : 'clip does'} not fit this layout. A layout with more cells brings ${left > 1 ? 'them' : 'it'} back.</p>` : ''}
    <div class="svcs">${Array.from({ length: n }, (_, i) => { const q = cellClip(Q, i); return `<button type="button" data-svc="${i}"><b>${i + 1}</b><span${q ? ' translate="no"' : ''}>${q ? X.esc(q.name) : 'Empty'}</span></button>` }).join('')}</div>
    <p class="hint">Drop videos and photos on the preview. Drag the lines to resize. Double-click a cell to frame it and choose where it starts.</p>
    ${num('gap', 'Gap', 0, 80, 1)}${num('pad', 'Border', 0, 120, 1)}${num('rad', 'Corners', 0, 200, 1)}${chk('back', 'Fill the gap')}${S.bg ? `<div class="f w">${lab('bg', 'Gap color')}<input id="sv_bg" type="color" data-sv="bg"></div>` : ''}
    <div class="f w"><span class="svfl">Lines</span><div class="svkf"><button class="kb" data-svk="lines" aria-label="Lines keyframe" title="Keyframe"><i></i></button><button type="button" data-svb="even">Even out</button></div></div></div>`;
  }
  let shownOf = '';
  /** controles de uma célula. Tomam o painel inteiro enquanto ela está aberta */
  function html2(): string {
    const n = now(); if (!n) return ''; const { q, i } = n, N = count(n.Q), head = `<h3>Cell ${i + 1} of ${N}</h3><div class="acts sm"><button type="button" data-svb="out">Back to the Split view</button></div>`;
    const swap = `<button type="button" data-svb="prev"${i ? '' : ' disabled'}>Swap with previous</button><button type="button" data-svb="next"${i < N - 1 ? '' : ' disabled'}>Swap with next</button>`;
    if (!q) return `${head}<p class="hint">This cell is empty. Drop a video or photo on it, or choose a file.</p><div class="acts"><button type="button" class="pri" data-svb="file">Choose file…</button></div>`;
    const vid = q.type === 'video';
    return `${head}<p class="svname" translate="no">${X.esc(q.name)}</p>
    <h3>Framing</h3>${pickOne('fit', 'Size', { cover: 'Fill the cell', contain: 'Show it all' })}${num('zoom', 'Zoom %', 100, 400, 1, 'pnZ')}${num('x', 'X %', 0, 100, .5, 'pnX')}${num('y', 'Y %', 0, 100, .5, 'pnY')}
    ${chk('flipX', 'Flip horizontally')}${chk('flipY', 'Flip vertically')}<div class="acts sm"><button type="button" data-svb="center">Recenter</button></div><p class="hint">Drag the picture in the preview, and scroll or pinch to zoom.</p>
    <h3>Time</h3>${vid ? plain('start', `Starts at (s)`, .1) + `<div class="acts sm"><button type="button" data-svb="here" title="The frame on screen becomes the first one">Set start here</button></div>` : ''}${plain('delay', 'Delay (s)', .1)}${pickOne('pre', 'Before it', { hold: vid ? 'First frame' : 'Show the photo', empty: 'Empty' })}${vid ? pickOne('end', 'When it ends', { freeze: 'Hold the last frame', loop: 'Loop', empty: 'Empty' }) : ''}
    ${vid ? `<h3>Audio</h3>${num('vol', 'Volume %', 0, 200, 1)}${chk('mute', 'Mute')}` : ''}
    <div class="acts">${swap}<button type="button" data-svb="file">Replace…</button><button type="button" data-svb="clear">Remove</button></div>`;
  }
  /** valor mostrado em cada campo */
  function read(k: string): any {
    const c = X.one(), Q = seq(c); if (!c || !Q) return ''; const S = Q.split; if (k === 'gap' || k === 'pad' || k === 'rad' || k === 'bg') return S[k]; if (k === 'back') return !!S.bg;
    const n = now(), q = n?.q; if (!n || !q) return ''; const s = inner(c); if (k === 'zoom') return Math.round(val(q, 'pnZ', s) * 1000) / 10; if (k === 'x' || k === 'y') return Math.round(view(Q, q, n.i, s).look[k === 'x' ? 0 : 1] * 1000) / 10;
    if (k === 'fit') return q.p.fit === 'contain' ? 'contain' : 'cover'; if (k === 'vol') return Math.round(q.p.vol * 100); if (k === 'start') return +q.srcIn.toFixed(3); if (k === 'delay') return +q.start.toFixed(3); if (k === 'pre' || k === 'end') return q.cell![k]; return q.p[k];
  }
  function write(k: string, v: any): boolean {
    const c = X.one(), Q = seq(c); if (!c || !Q) return false; const S = Q.split, P = X.P();
    if (k === 'gap' || k === 'pad') S[k] = clamp(v, 0, 400); else if (k === 'rad') S.rad = clamp(v, 0, 2000); else if (k === 'bg') S.bg = v; else if (k === 'back') S.bg = v ? '#000000' : '';
    else {
      const n = now(), q = n?.q; if (!n || !q) return false; const s = inner(c), w = view(Q, q, n.i, s);
      if (k === 'zoom') frame(q, s, w.at(w.look[0], w.look[1], clamp(v / 100, 1, ZOOM_MAX))); else if (k === 'x') put(q, 'pnX', r5(w.at(v / 100, .5, w.look[2])[0]), s); else if (k === 'y') put(q, 'pnY', r5(w.at(.5, v / 100, w.look[2])[1]), s);
      else if (k === 'fit') q.p.fit = v === 'contain' ? 'contain' : 'cover'; else if (k === 'vol') q.p.vol = clamp(v / 100, 0, 10); else if (k === 'start') { begin(c, q, v); return true } else if (k === 'delay') q.start = Math.round(clamp(v, 0, 36000) * P.fps) / P.fps;
      else if (k === 'pre' || k === 'end') (q.cell as Cell as any)[k] = v; else if (k === 'flipX' || k === 'flipY') { if (!!q.p[k] !== v) flipClip(q, k) } else q.p[k] = v;
    }
    X.touch(c); X.draw(); return true;
  }
  /** acerta os campos do painel com o instante de agora */
  function sync() {
    const c = X.one(), Q = seq(c); if (!c || !Q) return; const A = document.activeElement, n = now(), s = inner(c), on = X.t() >= c.start - E && X.t() <= c.start + c.dur + E;
    for (const el of document.querySelectorAll<HTMLInputElement>('#insp [data-sv]')) {
      const v = read(el.dataset.sv!); if (el.type === 'checkbox') { el.checked = !!v; continue } if (el !== A && el.value != String(v)) el.value = String(v);
      if (el.type === 'range') { const u = clamp((+el.value - +el.min) / (+el.max - +el.min), 0, 1); el.style.setProperty('--a', '7px'); el.style.setProperty('--b', `calc(7px + ${u.toFixed(4)} * (100% - 14px))`) }
    }
    for (const b of document.querySelectorAll<HTMLButtonElement>('#insp [data-svk]')) { const k = b.dataset.svk!, K = k === 'lines' ? Q.split.kf : n?.q?.kf[k]; b.classList.toggle('has', !!K?.length); b.classList.toggle('on', on && (k === 'lines' ? keyAt(Q.split, s, X.P().fps) >= 0 : !!(K as Key[] | undefined)?.some(z => Math.abs(z.t - s) < .5 / X.P().fps))); b.disabled = !on }
  }
  /** um campo do painel mudou. true: era daqui */
  function input(el: HTMLInputElement, end: boolean): boolean {
    const k = el.dataset.sv, c = X.one(); if (!k || !c) return false; if (X.locked(c)) { if (end) { X.lockMsg(c); sync() } return true }
    const v = el.type === 'checkbox' ? el.checked : el.type === 'number' || el.type === 'range' ? parseFloat(el.value) : el.value; if (typeof v === 'number' && !isFinite(v)) { if (end) sync(); return true }
    if (X.playing() && ['zoom', 'x', 'y', 'start'].includes(k)) X.pause(); write(k, v); if (end) { X.commit(); if (k === 'back') X.insp(); (document.activeElement as HTMLElement | null) === el && el.type !== 'number' && el.type !== 'range' ? sync() : (el.value = String(read(k)), sync()) } else sync(); return true;
  }
  function click(tg: HTMLElement): boolean {
    const b = tg.closest('[data-svn],[data-svl],[data-svc],[data-svk],[data-svb]') as HTMLElement | null, c = X.one(), Q = seq(c); if (!b || !c || !Q) return false; const D = b.dataset;
    if (D.svc) { if (!onNow(c)) X.setTime(c.start); enter(c, +D.svc); return true } if (D.svb === 'out') { leave(); return true } if (D.svn) { shown = +D.svn; X.insp(); return true } if (X.lockMsg(c)) return true;
    if (D.svl) { const n = relayout(Q, D.svl); X.done(); if (n) X.toast(`${n} ${n > 1 ? 'clips are' : 'clip is'} hidden: a layout with more cells brings ${n > 1 ? 'them' : 'it'} back`); return true }
    const n = now(), s = inner(c);
    if (D.svk) { if (D.svk === 'lines') toggleKey(Q.split, s, X.P().fps); else if (n?.q) flipKey(n.q, D.svk, s); X.touch(c); X.commit(); X.draw(); sync(); return true }
    if (D.svb === 'even') { setLayout(Q.split, Q.split.k); X.done() }
    else if (n) { if (D.svb === 'center' && n.q) recenter(c, n.q); else if (D.svb === 'here') here(); else if (D.svb === 'clear') clear(c, n.i); else if (D.svb === 'prev') trade(c, n.i, n.i - 1); else if (D.svb === 'next') trade(c, n.i, n.i + 1); else if (D.svb === 'file') void X.pick().then(ids => { if (ids.length) return fill(c, n.i, ids) }) }
    return true;
  }
  /** Delete com uma célula aberta tira só a mídia dela */
  function del(): boolean { const n = now(); if (!n) return false; if (n.q && !X.lockMsg(n.c)) clear(n.c, n.i); return true }

  return { is, seq, editing, enter, leave, putIn, relayout, fill, fresh, create, gather, fromSelection, usable, under, on, hover, cool, draw, down, dbl, html1, html2, sync, input, click, del };
}
export type SplitView = ReturnType<typeof makeSplitView>;
/** janelinha do botão Split view: a divisão, ou os clipes selecionados já dentro dela */
export function splitMenu(n: number): string {
  return `<h4>Split view</h4><p class="hint">Several videos and photos side by side in one clip. Click to add, or drag onto the timeline.</p>${n > 1 ? `<div class="acts"><button type="button" class="pri" data-svsel>Use the ${n} selected clips</button></div>` : ''}${[2, 3, 4, 5, 6, 7, 8, 9].map(i => `<div class="svr"><b>${i}</b><div class="svly">${layoutsFor(i).map(k => `<button type="button" data-svnew="${k}" title="${layoutName(k)}" aria-label="${layoutName(k)}">${layoutIcon(k)}</button>`).join('')}</div></div>`).join('')}`;
}
