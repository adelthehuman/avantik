// Formas livres no editor: caneta, edição de pontos, biblioteca e importação de SVG.
import type { Code } from '../errors';
import { Clip, Project, kv, mk, mkPath, shapePath, r2, uid } from '../engine/model';
import { Sub, Node6, LIB, bez, mapPath, normPath, parsePath, pathBox, pathD, segs, splitSeg } from '../engine/path';

export interface Ctx {
  P(): Project; t(): number; ks(): number;
  world(c: Clip): any; toLocal(o: any, x: number, y: number): number[]; toWorld(o: any, x: number, y: number): number[];
  add(clips: Clip[]): void; touch(c: Clip): void; commit(): void; refresh(): void; toast(s: string): void; fail(e: unknown, code: Code, about?: string): void; select(id: string | null): void;
  /** caixa da máscara do clipe no mundo */ maskWorld(c: Clip): any;
}

export function makeShapes(X: Ctx, svg: SVGElement) {
  /* ---------- caneta ---------- */
  let pen: { sub: Sub; hover: number[] | null; done?: (s: Sub) => void; openOk?: boolean } | null = null;
  let edit: { id: string; s: number; i: number; mask?: boolean; tpath?: boolean } | null = null;
  /** o caminho em edição: o da própria forma, o da máscara ou o do texto em caminho */
  const path = (c: Clip): Sub[] => edit?.mask ? c.p.mPath : edit?.tpath ? c.p.tPathData : c.p.path;
  const world = (c: Clip) => {
    if (edit?.mask) return X.maskWorld(c);
    const o = X.world(c); if (!o || !edit?.tpath) return o;
    return { ...o, w: Math.max(40, +c.p.tPathW || 720), h: Math.max(40, +c.p.tPathH || 320) };
  };
  const px = (v: number) => v * X.ks();
  const near = (a: number[], b: number[], d = 10) => Math.hypot(a[0] - b[0], a[1] - b[1]) * X.ks() < d;

  function draw() {
    const S = (p: Sub[]) => pathD(mapPath(p, (x, y) => [px(x), px(y)]));
    if (pen) {
      const q = pen.sub.p, l = q[q.length - 1], h = pen.hover;
      svg.innerHTML = `<path d="${S([pen.sub])}" class="pl"/>` + (l && h ? `<path class="pl dim" d="${S([{ c: false, p: [l, [h[0], h[1], h[0], h[1], h[0], h[1]]] }])}"/>` : '')
        + (l ? handle(l) : '') + q.map((n, i) => `<rect class="pn${i ? '' : ' first'}" x="${px(n[0]) - 5}" y="${px(n[1]) - 5}" width="10" height="10"/>`).join('');
      return;
    }
    const c = editing(); if (!c) { svg.innerHTML = ''; return }
    const o = world(c); if (!o) { svg.innerHTML = ''; return }
    const W = worldPath(c, o);
    svg.innerHTML = `<path d="${S(W)}" class="pl"/>` + W.map((s, si) => s.p.map((n, i) => (edit!.s === si && edit!.i === i ? handle(n, true) : '') + `<rect class="pn${edit!.s === si && edit!.i === i ? ' on' : ''}" data-s="${si}" data-i="${i}" x="${px(n[0]) - 5}" y="${px(n[1]) - 5}" width="10" height="10"/>`).join('')).join('');
  }
  const handle = (n: Node6, live = false) => [2, 4].map(k => Math.hypot(n[k] - n[0], n[k + 1] - n[1]) < 1e-3 ? '' :
    `<line class="ph" x1="${px(n[0])}" y1="${px(n[1])}" x2="${px(n[k])}" y2="${px(n[k + 1])}"/><circle class="pc"${live ? ` data-k="${k}"` : ''} cx="${px(n[k])}" cy="${px(n[k + 1])}" r="5"/>`).join('');
  const worldPath = (c: Clip, o: any) => mapPath(path(c), (u, v) => X.toWorld(o, (u - .5) * o.w, (v - .5) * o.h));
  const editing = () => edit ? X.P().clips.find(c => c.id === edit!.id && (edit!.mask ? c.p.mask === 'path' && c.p.mPath : edit!.tpath ? c.type === 'text' && c.p.tPath === 'custom' && c.p.tPathData : c.type === 'path')) || null : null;

  function drag(mv: (p: number[], e: PointerEvent) => void, up: () => void, pt: (e: PointerEvent) => number[]) {
    const m = (e: PointerEvent) => mv(pt(e), e), u = () => { removeEventListener('pointermove', m); removeEventListener('pointerup', u); up() };
    addEventListener('pointermove', m); addEventListener('pointerup', u);
  }
  function startPen(done?: (s: Sub) => void, openOk = false) { stop(); if (!done) X.select(null); pen = { sub: { c: false, p: [] }, hover: null, done, openOk }; document.body.classList.add('pen'); X.toast('Click to add points, drag to curve them. Close on the first point or press Enter.'); draw() }
  function finishPen(close: boolean) {
    const s = pen!.sub, done = pen!.done, openOk = !!pen!.openOk;
    s.c = close || (!!done && !openOk);
    stop();
    if (done) {
      if (s.p.length >= (openOk ? 2 : 3)) done(s);
      else X.toast(openOk ? 'The path needs at least two points' : 'The mask needs at least three points');
      return;
    }
    if (s.p.length < 2 || (close && s.p.length < 3 && !s.p.some(n => n[0] !== n[4] || n[1] !== n[5]))) return;
    const P = X.P();
    X.add([mkPath([s], { name: close ? 'Drawn shape' : 'Stroke', ...(close ? {} : { sw: 12, stroke: '#ff4d2e' }) }, P.W, P.H)]);
  }
  function stop() { pen = null; edit = null; document.body.classList.remove('pen', 'nodes'); draw() }

  /** devolve true quando o clique foi usado pela caneta ou pela edição de pontos */
  function down(e: PointerEvent, p: number[], pt: (e: PointerEvent) => number[]): boolean {
    if (pen) {
      const q = pen.sub.p;
      if (q.length > 1 && near(q[0], p)) { // fecha; arrastar curva o fechamento
        const n = q[0]; drag(m => { n[2] = 2 * n[0] - m[0]; n[3] = 2 * n[1] - m[1]; pen && draw() }, () => finishPen(true), pt); pen.sub.c = true; draw(); return true;
      }
      const n: Node6 = [p[0], p[1], p[0], p[1], p[0], p[1]]; q.push(n); draw();
      drag(m => { if (!near(m, n, 4)) { n[4] = m[0]; n[5] = m[1]; n[2] = 2 * n[0] - m[0]; n[3] = 2 * n[1] - m[1]; if (pen) { pen.hover = null; draw() } } }, () => { }, pt);
      return true;
    }
    const c = editing(); if (!c) return false;
    const tg = e.target as SVGElement, o = world(c); if (!o) { stop(); return false }
    const loc = (m: number[]) => { const w = world(c), l = X.toLocal(w, m[0], m[1]); return [l[0] / w.w + .5, l[1] / w.h + .5] };
    let moved = false;
    const end = () => { if (moved) { X.commit(); X.refresh() } draw() };
    if (tg.dataset.k) {
      const k = +tg.dataset.k, j = 6 - k;
      drag((m, ev) => {
        moved = true; const n = path(c)[edit!.s].p[edit!.i], l = loc(m); n[k] = l[0]; n[k + 1] = l[1];
        if (!ev.altKey) { n[j] = 2 * n[0] - l[0]; n[j + 1] = 2 * n[1] - l[1] }
        rebox(c); draw();
      }, end, pt); return true;
    }
    if (tg.dataset.i) {
      edit!.s = +tg.dataset.s!; edit!.i = +tg.dataset.i; draw();
      drag(m => { moved = true; const n = path(c)[edit!.s].p[edit!.i], l = loc(m), dx = l[0] - n[0], dy = l[1] - n[1]; for (const a of [0, 2, 4]) { n[a] += dx; n[a + 1] += dy } rebox(c); draw() }, end, pt);
      return true;
    }
    const l = X.toLocal(o, p[0], p[1]); if (Math.abs(l[0]) <= o.w / 2 + 14 && Math.abs(l[1]) <= o.h / 2 + 14) return true;
    stop(); return false;
  }
  const hover = (p: number[]) => { if (pen) { pen.hover = p; draw() } };

  /** depois de mexer nos pontos, ajusta a caixa do clipe sem deslocar o desenho */
  function rebox(c: Clip) {
    if (edit?.mask) return reboxMask(c);
    if (edit?.tpath) { X.touch(c); return }
    const lt = X.t() - c.start, w = kv(c, 'w', lt), h = kv(c, 'h', lt), { path, box } = normPath(c.p.path);
    if (Math.abs(box.x) + Math.abs(box.y) + Math.abs(box.w - 1) + Math.abs(box.h - 1) < 1e-7) { X.touch(c); return }
    const ox = (box.x + box.w / 2 - .5) * w, oy = (box.y + box.h / 2 - .5) * h, a = kv(c, 'rot', lt) * Math.PI / 180, s = kv(c, 'scale', lt);
    const dx = s * (ox * Math.cos(a) - oy * Math.sin(a)), dy = s * (ox * Math.sin(a) + oy * Math.cos(a));
    const each = (o: Clip, p: string, f: (v: number) => number) => { o.p[p] = f(o.p[p]); for (const q of o.kf[p] || []) q.v = f(q.v) };
    c.p.path = path; each(c, 'w', v => v * box.w); each(c, 'h', v => v * box.h); each(c, 'x', v => v + dx); each(c, 'y', v => v + dy);
    X.touch(c);
    for (const k of X.P().clips) if (k.parent === c.id) { each(k, 'x', v => v - ox); each(k, 'y', v => v - oy); X.touch(k) }
  }

  function reboxMask(c: Clip) {
    const o = X.maskWorld(c), lt = X.t() - c.start, { path, box } = normPath(c.p.mPath), mw = kv(c, 'mW', lt) || 1, mh = kv(c, 'mH', lt) || 1, pw = o.w / mw, ph = o.h / mh; // pixels por 1%
    const ox = (box.x + box.w / 2 - .5) * o.w, oy = (box.y + box.h / 2 - .5) * o.h, a = kv(c, 'mRot', lt) * Math.PI / 180, dx = (ox * Math.cos(a) - oy * Math.sin(a)) / pw, dy = (ox * Math.sin(a) + oy * Math.cos(a)) / ph;
    const each = (p: string, f: (v: number) => number) => { c.p[p] = f(c.p[p]); for (const q of c.kf[p] || []) q.v = f(q.v) };
    c.p.mPath = path; each('mW', v => v * box.w); each('mH', v => v * box.h); each('mX', v => v + dx); each('mY', v => v + dy); X.touch(c);
  }
  /** mostra os pontos da máscara livre */
  function editMask(c: Clip) { pen = null; edit = { id: c.id, s: 0, i: 0, mask: true }; document.body.classList.add('nodes'); X.refresh(); draw() }
  /** mostra os pontos do caminho personalizado de um texto */
  function editTextPath(c: Clip) { pen = null; edit = { id: c.id, s: 0, i: 0, tpath: true }; document.body.classList.add('nodes'); X.refresh(); draw() }

  /** entra na edição de pontos; formas básicas viram caminho editável */
  function editNodes(c: Clip) {
    if (c.type !== 'path') {
      const lt = X.t() - c.start; c.p.path = shapePath(c, kv(c, 'w', lt), kv(c, 'h', lt)); c.type = 'path'; c.p.rad = 0; delete c.kf.rad;
      X.touch(c); X.commit();
    }
    pen = null; edit = { id: c.id, s: 0, i: 0 }; document.body.classList.add('nodes'); X.refresh(); draw();
  }
  function dbl(p: number[]): boolean {
    if (pen) { pen.sub.p.pop(); finishPen(false); return true }
    const c = editing(); if (!c) return false;
    let at: [number, number] | null = null;
    worldPath(c, world(c)).forEach((s, si) => s.p.forEach((n, i) => { if (near(n, p)) at = [si, i] }));
    if (at) { // alterna canto e curva
      const s: Sub = path(c)[at[0]], i: number = at[1], n = s.p[i], N = s.p.length;
      if (Math.hypot(n[4] - n[0], n[5] - n[1]) + Math.hypot(n[2] - n[0], n[3] - n[1]) > 1e-4) { n[2] = n[4] = n[0]; n[3] = n[5] = n[1] }
      else { const a = s.p[s.c ? (i - 1 + N) % N : Math.max(0, i - 1)], b = s.p[s.c ? (i + 1) % N : Math.min(N - 1, i + 1)], dx = (b[0] - a[0]) / 6, dy = (b[1] - a[1]) / 6; n[4] = n[0] + dx; n[5] = n[1] + dy; n[2] = n[0] - dx; n[3] = n[1] - dy }
      rebox(c); X.commit(); draw(); return true;
    }
    // perto de um trecho: cria um ponto ali
    const W = worldPath(c, world(c)); let B = { d: 14 / X.ks(), s: -1, i: 0, u: 0 };
    W.forEach((s, si) => segs(s).forEach(([i, j]) => { for (let u = .02; u < 1; u += .02) { const q = bez(s.p[i], s.p[j], u), d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d < B.d) B = { d, s: si, i, u } } }));
    if (B.s >= 0) { edit = { id: c.id, s: B.s, i: splitSeg(path(c)[B.s], B.i, B.u), mask: edit!.mask, tpath: edit!.tpath }; X.touch(c); X.commit(); draw() } else stop();
    return true;
  }
  /** teclas; true = usada */
  function key(k: string): boolean {
    if (pen) {
      if (k === 'Enter') finishPen(false); else if (k === 'Escape') stop(); else if (k === 'Backspace' || k === 'Delete') { pen.sub.p.pop(); draw() } else return false;
      return true;
    }
    const c = editing(); if (!c) return false;
    if (k === 'Enter' || k === 'Escape') { stop(); return true }
    if (k === 'Backspace' || k === 'Delete') {
      const s: Sub = path(c)[edit!.s]; if (s.p.length <= (s.c ? 3 : 2)) { X.toast('The shape needs at least ' + (s.c ? 'three' : 'two') + ' points'); return true }
      s.p.splice(edit!.i, 1); edit!.i = Math.max(0, edit!.i - 1); rebox(c); X.commit(); draw(); return true;
    }
    return false;
  }

  /* ---------- biblioteca ---------- */
  function libClip(i: number) {
    const [name, d] = LIB[i], P = X.P(), k = Math.min(P.W, P.H) * .38 / 100;
    const subs = mapPath(parsePath(d), (x, y) => [P.W / 2 + (x - 50) * k, P.H / 2 + (y - 50) * k]);
    const c = mkPath(subs, { name, rule: i === RING ? 'evenodd' : undefined }, P.W, P.H); c.p.x = P.W / 2; c.p.y = P.H / 2; return c;
  }

  /* ---------- SVG ---------- */
  function importSVG(text: string, name: string) {
    const doc = new DOMParser().parseFromString(text, 'image/svg+xml'), src = doc.documentElement;
    if (src.nodeName.toLowerCase() !== 'svg') { X.fail('the root is not svg', 'IMP-003', name); return }
    src.querySelectorAll('script,foreignObject,image,animate,animateTransform,set').forEach(e => e.remove());
    const host = document.createElement('div'); host.style.cssText = 'position:fixed;left:-99999px;top:0;width:1000px;height:1000px;visibility:hidden'; document.body.append(host);
    const el = document.importNode(src, true) as any as SVGSVGElement; host.append(el);
    const n = (e: Element, a: string) => parseFloat(e.getAttribute(a) || '0') || 0;
    const hex = (v: string) => { const m = /rgba?\(([\d.]+)[, ]+([\d.]+)[, ]+([\d.]+)/.exec(v); return m ? '#' + [1, 2, 3].map(i => Math.round(+m[i]).toString(16).padStart(2, '0')).join('') : null };
    const items: { subs: Sub[]; o: any }[] = [];
    const inv = el.getScreenCTM()?.inverse();
    for (const e of el.querySelectorAll('path,rect,circle,ellipse,polygon,polyline,line') as any as SVGGraphicsElement[]) {
      if (e.closest('defs,clipPath,mask,symbol,pattern,marker')) continue;
      const T = e.tagName.toLowerCase(), cs = getComputedStyle(e); if (cs.display === 'none') continue;
      let d = '';
      if (T === 'path') d = e.getAttribute('d') || '';
      else if (T === 'rect') { const w = n(e, 'width'), h = n(e, 'height'), x = n(e, 'x'), y = n(e, 'y'), r = Math.min(n(e, 'rx') || n(e, 'ry'), w / 2, h / 2); d = r ? `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${2 * r - w}a${r} ${r} 0 0 1 ${-r} ${-r}v${2 * r - h}a${r} ${r} 0 0 1 ${r} ${-r}z` : `M${x} ${y}h${w}v${h}h${-w}z` }
      else if (T === 'circle' || T === 'ellipse') { const x = n(e, 'cx'), y = n(e, 'cy'), a = T === 'circle' ? n(e, 'r') : n(e, 'rx'), b = T === 'circle' ? a : n(e, 'ry'); d = `M${x} ${y - b}A${a} ${b} 0 0 1 ${x + a} ${y}A${a} ${b} 0 0 1 ${x} ${y + b}A${a} ${b} 0 0 1 ${x - a} ${y}A${a} ${b} 0 0 1 ${x} ${y - b}Z` }
      else if (T === 'line') d = `M${n(e, 'x1')} ${n(e, 'y1')}L${n(e, 'x2')} ${n(e, 'y2')}`;
      else d = 'M' + (e.getAttribute('points') || '') + (T === 'polygon' ? 'Z' : '');
      let subs = parsePath(d); if (!subs.length) continue;
      const M = inv && e.getScreenCTM() ? inv.multiply(e.getScreenCTM()!) : null;
      if (M) subs = mapPath(subs, (x, y) => [M.a * x + M.c * y + M.e, M.b * x + M.d * y + M.f]);
      const o: any = { op: Math.min(1, (+cs.opacity || 0) * (+cs.fillOpacity || 1)), rule: cs.fillRule === 'evenodd' ? 'evenodd' : undefined };
      const ref = /url\(["']?#([^"')]+)/.exec(cs.fill), g = ref && el.querySelector('#' + CSS.escape(ref[1]));
      const st = g ? [...g.querySelectorAll('stop')].map(q => hex(getComputedStyle(q).stopColor)) : [];
      if (st.length) { o.ftype = g!.tagName.toLowerCase() === 'radialgradient' ? 'radial' : 'linear'; o.fill = st[0]; o.fill2 = st[st.length - 1]; if (st.length > 2) { o.use3 = true; o.fill3 = st[st.length >> 1] } }
      else if (cs.fill !== 'none') { o.fill = hex(cs.fill) || '#000000'; subs = subs.map(s => ({ c: true, p: s.p })) } // no SVG, preencher fecha o traço
      else subs = subs.map(s => s);
      const hasStroke = cs.stroke !== 'none';
      if (cs.fill === 'none') { if (!hasStroke) continue; o.nofill = true }
      if (hasStroke) { o.stroke = hex(cs.stroke) || '#000000'; o.sw = (parseFloat(cs.strokeWidth) || 1) * (M ? Math.sqrt(Math.abs(M.a * M.d - M.b * M.c)) : 1) }
      items.push({ subs, o: { ...o, name: e.id || `${name} ${items.length + 1}` } });
      if (items.length >= 60) { X.toast('Large SVG: only the first 60 shapes were imported'); break }
    }
    host.remove();
    if (!items.length) { X.fail('no shapes', 'IMP-004', name); return }
    const P = X.P(), b = pathBox(items.flatMap(i => i.subs)), k = Math.min(P.W * .6 / b.w, P.H * .6 / b.h), cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    const multi = items.length > 1, out: Clip[] = [];
    const nul = multi ? mk('null', { name: name + ' (group)' }, P.W, P.H) : null; if (nul) out.push(nul);
    for (const { subs, o } of items) { // com grupo, as posições são relativas ao centro dele
      const off = multi ? [0, 0] : [P.W / 2, P.H / 2];
      const c = mkPath(mapPath(subs, (x, y) => [(x - cx) * k + off[0], (y - cy) * k + off[1]]), { ...o, sw: o.sw ? r2(o.sw * k) : 0 }, P.W, P.H);
      if (nul) c.parent = nul.id; out.push(c);
    }
    X.add(out); X.toast(`${items.length} ${items.length > 1 ? 'shapes imported' : 'shape imported'}`);
  }

  return { draw, editMask, editTextPath, startPen, stop, down, dbl, hover, key, editNodes, libClip, importSVG, active: () => !!pen || !!edit, editingId: () => edit?.id || null, uid };
}
const RING = LIB.findIndex(l => l[0] === 'Ring');
export const libIcon = (d: string) => `<svg viewBox="-4 -4 108 108"><path d="${d}" fill="currentColor" fill-rule="evenodd"/></svg>`;
export { LIB };
