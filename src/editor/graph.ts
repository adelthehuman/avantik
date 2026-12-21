// Editor de curvas. Desenha e edita os mesmos keyframes do clipe: não há um segundo motor.
import { tint } from './theme';
import { ANIM, BEZ_PRESET, Bez, Clip, COLOR, EASES, Key, easeFn, f3, setEase } from '../engine/model';

const NUM = ANIM.filter(p => !COLOR.has(p));
const NAME: Record<string, string> = { skI: 'Shake', skS: 'Shake speed', skX: 'Shake X', skY: 'Shake Y', skR: 'Shake rotation' };
const WITH_HANDLE = new Set(['linear', 'smooth', 'in', 'out', 'bezier']);
const PAD = { l: 46, r: 14, t: 14, b: 24 };

export interface GraphCtx {
  cur(): Clip | null; t(): number; fps(): number; locked(c: Clip): boolean; toast(s: string): void;
  touch(c: Clip): void; commit(): void; refresh(): void; setTime(v: number): void; prefs(): void;
}

export function makeGraph(X: GraphCtx) {
  const root = document.querySelector('#graph') as HTMLElement, cv = document.querySelector('#gcv') as HTMLCanvasElement;
  const propEl = document.querySelector('#gprop') as HTMLSelectElement, easeEl = document.querySelector('#gease') as HTMLSelectElement;
  const stat = document.querySelector('#gstat') as HTMLElement, btn = document.querySelector('#bgraph') as HTMLButtonElement;
  const zxEl = document.querySelector('#gzx') as HTMLInputElement, zyEl = document.querySelector('#gzy') as HTMLInputElement;
  let on = false, prop = '', zx = 1, zy = 1, clipId = '', sel: Key[] = [], lock: { t0: number; t1: number; v0: number; v1: number } | null = null;
  const memory: Record<string, string> = {};
  if (easeEl) easeEl.innerHTML = Object.entries(EASES).map(([k, l]) => `<option value="${k}">${l}</option>`).join('');

  const keysOf = (c: Clip | null) => (c && prop && Array.isArray(c.kf[prop]) ? c.kf[prop].filter(k => typeof k.v === 'number' && isFinite(k.v)) : []);
  const usable = (c: Clip) => NUM.filter(p => c.kf[p]?.some(k => typeof k.v === 'number' && isFinite(k.v)));
  function fillProps() {
    const c = X.cur(), list = c ? usable(c) : []; if (prop && c && !list.includes(prop) && NUM.includes(prop)) list.unshift(prop);
    const sig = list.join(','); if (propEl.dataset.sig !== sig) {
      propEl.dataset.sig = sig; propEl.innerHTML = list.map(p => `<option value="${p}">${NAME[p] || p}</option>`).join('') || '<option value="">No curve</option>';
    }
    if (prop && list.includes(prop)) propEl.value = prop; else if (list[0]) { prop = list[0]; propEl.value = prop }
  }
  function view(c: Clip, keys: Key[]) {
    let t0 = 0, t1 = Math.max(c.dur, 1 / X.fps()); let v0 = Infinity, v1 = -Infinity;
    for (const k of keys) { if (k.v < v0) v0 = k.v; if (k.v > v1) v1 = k.v }
    if (!isFinite(v0)) { const v = +c.p[prop] || 0; v0 = v - 1; v1 = v + 1 }
    if (v1 - v0 < 1e-4) { v0 -= 1; v1 += 1 }
    const pv = (v1 - v0) * .18; v0 -= pv; v1 += pv;
    const tc = (t0 + t1) / 2, vc = (v0 + v1) / 2, ts = (t1 - t0) / zx, vs = (v1 - v0) / zy;
    return { t0: tc - ts / 2, t1: tc + ts / 2, v0: vc - vs / 2, v1: vc + vs / 2 };
  }
  function map(w: number, h: number, V: ReturnType<typeof view>) {
    const iw = Math.max(1, w - PAD.l - PAD.r), ih = Math.max(1, h - PAD.t - PAD.b);
    return {
      x: (t: number) => PAD.l + (t - V.t0) / (V.t1 - V.t0) * iw,
      y: (v: number) => PAD.t + (V.v1 - v) / (V.v1 - V.v0) * ih,
      t: (x: number) => V.t0 + (x - PAD.l) / iw * (V.t1 - V.t0),
      v: (y: number) => V.v1 - (y - PAD.t) / ih * (V.v1 - V.v0),
    };
  }
  const handles = (k: Key): Bez | null => {
    if (k.e === 'bezier' && k.bz) return k.bz;
    if (WITH_HANDLE.has(k.e || 'smooth') && k.e !== 'bezier') return BEZ_PRESET[k.e || 'smooth'] || null;
    if (!k.e || k.e === 'smooth') return BEZ_PRESET.smooth;
    return null;
  };
  function draw() {
    if (!on || !cv) return; const c = X.cur(), dpr = devicePixelRatio || 1;
    const w = cv.clientWidth || 300, h = cv.clientHeight || 140; if (cv.width !== Math.floor(w * dpr) || cv.height !== Math.floor(h * dpr)) { cv.width = Math.floor(w * dpr); cv.height = Math.floor(h * dpr) }
    const g = cv.getContext('2d')!; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h); g.fillStyle = tint('--bg'); g.fillRect(0, 0, w, h);
    if (!c || !prop) { stat.textContent = 'Select a clip'; return }
    const keys = keysOf(c), V = lock || view(c, keys), M = map(w, h, V);
    g.strokeStyle = tint('--line'); g.lineWidth = 1; g.beginPath();
    for (let i = 0; i < 5; i++) { const y = PAD.t + (h - PAD.t - PAD.b) * i / 4; g.moveTo(PAD.l, y); g.lineTo(w - PAD.r, y) }
    g.stroke(); g.fillStyle = tint('--mut'); g.font = '11px Inter, sans-serif'; g.textAlign = 'right';
    g.fillText(String(f3(V.v1)), PAD.l - 6, PAD.t + 4); g.fillText(String(f3(V.v0)), PAD.l - 6, h - PAD.b);
    g.textAlign = 'left'; g.fillText('0', M.x(0), h - 6); g.fillText(f3(c.dur) + 's', Math.min(w - 36, M.x(c.dur)), h - 6);
    if (keys.length >= 2) {
      g.beginPath(); g.strokeStyle = tint('--acc'); g.lineWidth = 2;
      for (let i = 0; i < keys.length - 1; i++) {
        const a = keys[i], b = keys[i + 1], ez = easeFn(a);
        for (let s = 0; s <= 32; s++) { const u = s / 32, x = a.t + (b.t - a.t) * u, y = a.v + (b.v - a.v) * ez(u); if (s === 0 && i === 0) g.moveTo(M.x(x), M.y(y)); else g.lineTo(M.x(x), M.y(y)) }
      }
      g.stroke();
      g.lineWidth = 1;
      for (let i = 0; i < keys.length - 1; i++) {
        const a = keys[i], b = keys[i + 1], bz = handles(a); if (!bz) continue;
        const p1 = [a.t + bz[0] * (b.t - a.t), a.v + bz[1] * (b.v - a.v)], p2 = [a.t + bz[2] * (b.t - a.t), a.v + bz[3] * (b.v - a.v)];
        g.strokeStyle = '#6a6a78'; g.beginPath(); g.moveTo(M.x(a.t), M.y(a.v)); g.lineTo(M.x(p1[0]), M.y(p1[1])); g.moveTo(M.x(b.t), M.y(b.v)); g.lineTo(M.x(p2[0]), M.y(p2[1])); g.stroke();
        for (const p of [p1, p2]) { g.fillStyle = a.e === 'bezier' ? tint('--acc2') : tint('--mut'); g.beginPath(); g.arc(M.x(p[0]), M.y(p[1]), 4, 0, 7); g.fill() }
      }
    } else if (keys.length === 1) { g.strokeStyle = tint('--acc'); g.beginPath(); g.moveTo(M.x(0), M.y(keys[0].v)); g.lineTo(M.x(c.dur), M.y(keys[0].v)); g.stroke() }
    else { const v = +c.p[prop] || 0; g.strokeStyle = '#6a6a78'; g.setLineDash([4, 4]); g.beginPath(); g.moveTo(M.x(0), M.y(v)); g.lineTo(M.x(c.dur), M.y(v)); g.stroke(); g.setLineDash([]) }
    for (const k of keys) { g.fillStyle = sel.includes(k) ? tint('--ink') : tint('--acc'); g.strokeStyle = tint('--bg'); g.lineWidth = 1; g.beginPath(); g.rect(M.x(k.t) - 4.5, M.y(k.v) - 4.5, 9, 9); g.fill(); g.stroke() }
    const lt = X.t() - c.start; if (lt >= -1e-3 && lt <= c.dur + 1e-3) { g.strokeStyle = tint('--ink'); g.beginPath(); g.moveTo(M.x(lt), PAD.t); g.lineTo(M.x(lt), h - PAD.b); g.stroke() }
    const kind = !keys.length ? 'no keyframes' : keys.every(k => (k.e || 'smooth') === (keys[0].e || 'smooth')) ? (EASES[keys[0].e || 'smooth'] || keys[0].e) : 'Mixed';
    stat.textContent = `${NAME[prop] || prop} · ${kind} · ${keys.length} key${keys.length === 1 ? '' : 's'}`;
    const e0 = sel[0]?.e || keys.find(k => sel.includes(k))?.e || (sel.length ? sel[0].e : keys[0]?.e) || 'smooth';
    if (easeEl && document.activeElement !== easeEl) easeEl.value = EASES[e0] ? e0 : 'smooth';
    (cv as any).__hit = { c, keys, V, M, w, h };
  }
  function hit(ev: PointerEvent) {
    const H = (cv as any).__hit; if (!H) return null; const r = cv.getBoundingClientRect(), x = ev.clientX - r.left, y = ev.clientY - r.top, { keys, M } = H;
    for (let i = 0; i < keys.length - 1; i++) {
      const a = keys[i], b = keys[i + 1], bz = handles(a); if (!bz) continue;
      const pts = [[a.t + bz[0] * (b.t - a.t), a.v + bz[1] * (b.v - a.v), 0], [a.t + bz[2] * (b.t - a.t), a.v + bz[3] * (b.v - a.v), 1]] as [number, number, number][];
      for (const p of pts) if (Math.hypot(M.x(p[0]) - x, M.y(p[1]) - y) < 8) return { kind: 'handle' as const, key: a as Key, next: b as Key, which: p[2] };
    }
    for (const k of keys) if (Math.hypot(M.x(k.t) - x, M.y(k.v) - y) < 8) return { kind: 'key' as const, key: k as Key };
    return { kind: 'empty' as const, x, y };
  }
  function settle(c: Clip, keys: Key[]) {
    const fps = X.fps(), frame = 1 / fps;
    for (const k of keys) { k.t = Math.max(0, Math.min(c.dur, Math.round(k.t * fps) / fps)); k.t = +k.t.toFixed(6); if (typeof k.v === 'number') k.v = +k.v.toFixed(3) }
    keys.sort((a, b) => a.t - b.t);
    for (let i = 1; i < keys.length; i++) if (keys[i].t < keys[i - 1].t + frame - 1e-6) keys[i].t = +Math.min(c.dur, keys[i - 1].t + frame).toFixed(6);
    if (keys.length && keys[keys.length - 1].t > c.dur) keys[keys.length - 1].t = +c.dur.toFixed(6);
    for (let i = keys.length - 2; i >= 0; i--) if (keys[i].t > keys[i + 1].t - frame + 1e-6) keys[i].t = +Math.max(0, keys[i + 1].t - frame).toFixed(6);
    c.kf[prop] = keys;
  }
  cv?.addEventListener('pointerdown', e => {
    if (e.button) return; const c = X.cur(); if (!c || !prop) return; if (X.locked(c)) { X.toast('That track is locked'); return }
    const h = hit(e); const keys = keysOf(c); let mode: 'keys' | 'handle' | 'marq' = 'marq', which = 0, next: Key | null = null, anchor: Key | null = null;
    const t0 = new Map<Key, number>(), v0 = new Map<Key, number>();
    if (h && h.kind === 'key') {
      mode = 'keys'; anchor = h.key; if (e.shiftKey) sel = sel.includes(h.key) ? sel.filter(k => k !== h.key) : [...sel, h.key]; else if (!sel.includes(h.key)) sel = [h.key];
      for (const k of sel) { t0.set(k, k.t); v0.set(k, k.v) }
    } else if (h && h.kind === 'handle') { mode = 'handle'; anchor = h.key; next = h.next; which = h.which; sel = [h.key] }
    else { if (!e.shiftKey) sel = []; mode = 'marq' }
    const x0 = e.clientX, y0 = e.clientY, r0 = cv.getBoundingClientRect(), M0 = (cv as any).__hit?.M; let moved = false;
    if (M0) lock = (cv as any).__hit.V;
    const mv = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 3) return; moved = true; if (!M0) return;
      if (mode === 'keys') {
        const dt = M0.t(ev.clientX - r0.left) - M0.t(x0 - r0.left), dv = M0.v(ev.clientY - r0.top) - M0.v(y0 - r0.top);
        for (const k of sel) { k.t = Math.max(0, Math.min(c.dur, (t0.get(k) || 0) + dt)); k.v = (v0.get(k) || 0) + dv }
        X.touch(c); if (anchor) X.setTime(c.start + anchor.t); X.refresh(); draw();
      } else if (mode === 'handle' && anchor && next) {
        const span = next.t - anchor.t, dv = next.v - anchor.v; if (!(span > 0)) return;
        const bz: Bez = anchor.e === 'bezier' && anchor.bz ? [...anchor.bz] as Bez : [...(handles(anchor) || BEZ_PRESET.smooth)] as Bez;
        const mx = M0.t(ev.clientX - r0.left), my = M0.v(ev.clientY - r0.top);
        const x = Math.max(0, Math.min(1, (mx - anchor.t) / span)), y = dv === 0 ? bz[which ? 3 : 1] : Math.max(-1.5, Math.min(2.5, (my - anchor.v) / dv));
        if (which === 0) { bz[0] = x; bz[1] = y } else { bz[2] = x; bz[3] = y }
        anchor.e = 'bezier'; anchor.bz = bz; X.touch(c); X.refresh(); draw();
      } else {
        const x1 = Math.min(x0, ev.clientX) - r0.left, x2 = Math.max(x0, ev.clientX) - r0.left, y1 = Math.min(y0, ev.clientY) - r0.top, y2 = Math.max(y0, ev.clientY) - r0.top;
        sel = keys.filter(k => { const px = M0.x(k.t), py = M0.y(k.v); return px >= x1 && px <= x2 && py >= y1 && py <= y2 }); draw();
      }
    };
    const up = () => {
      removeEventListener('pointermove', mv); removeEventListener('pointerup', up);
      lock = null; if (moved && (mode === 'keys' || mode === 'handle')) { if (mode === 'keys') settle(c, keysOf(c)); X.commit(); X.refresh() } draw();
    };
    addEventListener('pointermove', mv); addEventListener('pointerup', up); draw();
  });
  cv?.addEventListener('wheel', e => { e.preventDefault(); const z = e.deltaY < 0 ? 1.12 : 1 / 1.12; if (e.shiftKey) { zy = Math.max(.25, Math.min(8, zy * z)); zyEl.value = String(zy) } else { zx = Math.max(.25, Math.min(8, zx * z)); zxEl.value = String(zx) } draw() }, { passive: false });
  propEl?.addEventListener('change', () => { prop = propEl.value; if (clipId) memory[clipId] = prop; sel = []; draw() });
  easeEl?.addEventListener('change', () => {
    const c = X.cur(); if (!c) return; if (X.locked(c)) { X.toast('That track is locked'); draw(); return }
    const keys = keysOf(c), target = sel.length ? sel : keys; if (!target.length) { X.toast('This property has no keyframes'); return }
    for (const k of target) setEase(k, easeEl.value); X.touch(c); X.commit(); X.refresh(); draw();
  });
  document.querySelector('#greset')?.addEventListener('click', () => {
    const c = X.cur(); if (!c) return; if (X.locked(c)) { X.toast('That track is locked'); return }
    const keys = keysOf(c); if (!keys.length) return; for (const k of keys) setEase(k, 'smooth'); X.touch(c); X.commit(); X.refresh(); draw(); X.toast('Curve reset to smooth');
  });
  document.querySelector('#gfit')?.addEventListener('click', () => { zx = zy = 1; if (zxEl) zxEl.value = '1'; if (zyEl) zyEl.value = '1'; draw() });
  zxEl?.addEventListener('input', () => { zx = +zxEl.value || 1; draw() });
  zyEl?.addEventListener('input', () => { zy = +zyEl.value || 1; draw() });
  const apply = () => { document.body.classList.toggle('graphon', on); btn?.setAttribute('aria-pressed', String(on)); if (on) requestAnimationFrame(draw) };
  function setOpen(v: boolean) { on = v; apply(); X.prefs() }
  btn?.addEventListener('click', () => setOpen(!on));
  new ResizeObserver(() => { if (on) draw() }).observe(root || document.body);
  return {
    sync() {
      if (!on) return; const c = X.cur();
      if (!c) { clipId = ''; prop = ''; fillProps(); draw(); return }
      if (c.id !== clipId) { clipId = c.id; sel = []; prop = memory[c.id] && (usable(c).includes(memory[c.id]) || NUM.includes(memory[c.id])) ? memory[c.id] : (usable(c)[0] || '') }
      else sel = sel.filter(k => keysOf(c).includes(k));
      fillProps(); if (prop) memory[c.id] = prop; draw();
    },
    toggle() { setOpen(!on) }, setOpen, isOpen: () => on, pulse: () => { if (on) draw() },
    open(p?: string) { const c = X.cur(); if (p && c && NUM.includes(p)) { prop = p; memory[c.id] = p } setOpen(true); this.sync() },
  };
}
