// Editor interativo de rampa de velocidade com curvas Bézier no inspetor.
// Usa escala logarítmica no eixo Y (0,1x–10x) para dar espaço igual à câmera lenta e à aceleração.
import { BEZ_PRESET, Bez, Clip, clamp, f3, hasRamp, Key, RAMP_PRESETS, RAMP_SPEED, rampSpeedAt, rate, setEase } from '../engine/model';
import { rampDurationFor } from './speed';
import { tr } from './i18n';

export interface RampCtx {
  cur(): Clip | null;
  t(): number;
  fps(): number;
  locked(c: Clip): boolean;
  toast(s: string): void;
  setTime(v: number): void;
  apply(c: Clip, normCurve: Key[] | null): void;
}

const LOG_MIN = Math.log2(RAMP_SPEED[0]);
const LOG_MAX = Math.log2(RAMP_SPEED[1]);
const PAD = { l: 34, r: 10, t: 12, b: 20 };
const WITH_HANDLE = new Set(['linear', 'smooth', 'in', 'out', 'bezier']);
const RAMP_EASES: Record<string, string> = { smooth: 'Smooth', linear: 'Linear', in: 'Ease in', out: 'Ease out', bezier: 'Bézier', hold: 'Hold' };
const GRID_MARKS = [0.25, 0.5, 1, 2, 4, 8];

const clone = <T,>(o: T): T => JSON.parse(JSON.stringify(o));
const r3 = (v: number) => +v.toFixed(3);
const r4 = (v: number) => +v.toFixed(4);
const clampV = (v: number) => clamp(isFinite(v) ? v : 1, RAMP_SPEED[0], RAMP_SPEED[1]);

/** converte a rampa do clipe (ou velocidade constante) para pontos normalizados em [0, 1] */
export function clipToNorm(c: Clip): Key[] {
  if (!hasRamp(c)) {
    const v = r3(clampV(rate(c)));
    return [{ t: 0, v, e: 'smooth' }, { t: 1, v, e: 'smooth' }];
  }
  const d = Math.max(1e-6, c.dur);
  const K = c.ramp!.map((k, i, a) => ({
    ...clone(k),
    t: i === 0 ? 0 : i === a.length - 1 ? 1 : r4(clamp(k.t / d, 0, 1)),
    v: r3(clampV(+k.v)),
  }));
  K.sort((a, b) => a.t - b.t);
  K[0].t = 0; K[K.length - 1].t = 1;
  return K;
}

/** identifica se a curva atual bate com algum preset pronto */
function matchPreset(c: Clip): string {
  if (!hasRamp(c)) return '';
  const K = clipToNorm(c);
  for (const [key, [, pts]] of Object.entries(RAMP_PRESETS)) {
    if (pts.length !== K.length) continue;
    let same = true;
    for (let i = 0; i < pts.length; i++) {
      if (Math.abs(pts[i][0] - K[i].t) > .015 || Math.abs(pts[i][1] - +K[i].v) > .02) { same = false; break }
      const wantE = pts[i][2] || 'smooth', gotE = K[i].e || 'smooth';
      if (i < pts.length - 1 && wantE !== gotE) { same = false; break }
    }
    if (same) return key;
  }
  return '__custom';
}

export function rampHTML(c: Clip): string {
  const on = hasRamp(c), preset = matchPreset(c);
  const opts = [
    `<option value=""${preset === '' ? ' selected' : ''}>Constant (off)</option>`,
    ...Object.entries(RAMP_PRESETS).map(([k, [l]]) => `<option value="${k}"${preset === k ? ' selected' : ''}>${l}</option>`),
    ...(preset === '__custom' ? ['<option value="__custom" selected>Custom</option>'] : []),
  ].join('');
  const easeOpts = Object.entries(RAMP_EASES).map(([k, l]) => `<option value="${k}">${l}</option>`).join('');
  return `<div class="f w"><label for="rmpp">Preset</label><select id="rmpp">${opts}</select></div>`
    + `<canvas id="rmpg" class="graph" style="height:160px" role="img" aria-label="Speed ramp curve"></canvas>`
    + `<p class="hint" id="rmph"></p>`
    + (on ? `<div class="f w"><label for="rmpv">Point speed (x)</label><input id="rmpv" type="number" step="0.05" min="${RAMP_SPEED[0]}" max="${RAMP_SPEED[1]}"></div>`
      + `<div class="f w"><label for="rmpe">Curve</label><select id="rmpe">${easeOpts}</select></div>` : '')
    + `<div class="acts sm"><button type="button" id="rmpadd">+ Add point</button>${on ? '<button type="button" id="rmpdel">Remove point</button><button type="button" id="rmpzero">Reset</button>' : ''}</div>`
    + `<p class="hint">Drag points or curve handles. Double-click to add a point; right-click a point to remove it. Clip length adjusts to keep the same end frame.</p>`;
}

export function makeRamp(X: RampCtx) {
  let clipId = '', selIdx = 0, hovIdx = -1;
  let draft: Key[] | null = null;
  let dragging: { kind: 'pt' | 'h'; idx: number; which?: 0 | 1 } | null = null;

  const cv = () => document.getElementById('rmpg') as HTMLCanvasElement | null;
  const handlesOf = (k: Key): Bez | null => {
    if (k.e === 'bezier' && k.bz) return k.bz;
    if (WITH_HANDLE.has(k.e || 'smooth') && k.e !== 'bezier') return BEZ_PRESET[k.e || 'smooth'] || null;
    if (!k.e || k.e === 'smooth') return BEZ_PRESET.smooth;
    return null;
  };
  const activeCurve = (c: Clip) => draft || clipToNorm(c);

  function map(w: number, h: number) {
    const iw = Math.max(1, w - PAD.l - PAD.r), ih = Math.max(1, h - PAD.t - PAD.b);
    return {
      x: (u: number) => PAD.l + clamp(u, 0, 1) * iw,
      y: (v: number) => PAD.t + (LOG_MAX - Math.log2(clampV(v))) / (LOG_MAX - LOG_MIN) * ih,
      u: (x: number) => clamp((x - PAD.l) / iw, 0, 1),
      v: (y: number) => clampV(2 ** (LOG_MAX - clamp((y - PAD.t) / ih, 0, 1) * (LOG_MAX - LOG_MIN))),
    };
  }

  /** posição visual das alças Bézier alinhada com a tangente real da curva de velocidade */
  function handlePos(a: Key, b: Key, which: 0 | 1, bz: Bez): [number, number] {
    const va = clampV(+a.v), vb = clampV(+b.v);
    const hx = which === 0 ? bz[0] : bz[2], hy = which === 0 ? bz[1] : bz[3];
    return [a.t + hx * (b.t - a.t), clampV(va + hy * (vb - va))];
  }

  function syncControls(c: Clip, K: Key[]) {
    if (selIdx >= K.length) selIdx = Math.max(0, K.length - 1);
    const pv = document.getElementById('rmpv') as HTMLInputElement | null;
    const pe = document.getElementById('rmpe') as HTMLSelectElement | null;
    const pd = document.getElementById('rmpdel') as HTMLButtonElement | null;
    const k = K[selIdx];
    if (pv && k && document.activeElement !== pv) pv.value = String(f3(+k.v));
    if (pe && k && document.activeElement !== pe) {
      const seg = selIdx < K.length - 1 ? k : K[Math.max(0, selIdx - 1)];
      const e = seg?.e || 'smooth';
      pe.value = RAMP_EASES[e] ? e : 'smooth';
    }
    if (pd) pd.disabled = K.length <= 2 || selIdx === 0 || selIdx === K.length - 1;
  }

  function draw() {
    const c = X.cur(), el = cv();
    if (!c || !el || !el.clientWidth) return;
    if (c.id !== clipId) { clipId = c.id; selIdx = 0; hovIdx = -1; draft = null; dragging = null }
    const dpr = devicePixelRatio || 1, w = el.clientWidth, h = el.clientHeight;
    if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) { el.width = Math.round(w * dpr); el.height = Math.round(h * dpr) }
    const g = el.getContext('2d')!; g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#171719'; g.fillRect(0, 0, w, h);

    const M = map(w, h), on = hasRamp(c) || !!draft, K = activeCurve(c);
    if (selIdx >= K.length) selIdx = K.length - 1;

    // grade logarítmica de velocidades
    g.font = '10.5px Inter,system-ui,sans-serif'; g.textAlign = 'right';
    for (const v of GRID_MARKS) {
      const y = M.y(v);
      g.strokeStyle = v === 1 ? 'rgba(255,255,255,.24)' : 'rgba(255,255,255,.08)';
      g.lineWidth = 1; g.beginPath(); g.moveTo(PAD.l, y); g.lineTo(w - PAD.r, y); g.stroke();
      g.fillStyle = v === 1 ? '#d4d4dc' : '#8e8e98';
      g.fillText(v + 'x', PAD.l - 5, y + 3.5);
    }
    g.fillStyle = '#8e8e98'; g.textAlign = 'left'; g.fillText('0s', PAD.l, h - 5);
    g.textAlign = 'right'; g.fillText(f3(c.dur) + 's', w - PAD.r, h - 5);

    // curva preenchida e traço
    const steps = 72;
    g.beginPath();
    for (let s = 0; s <= steps; s++) {
      const u = s / steps, sp = rampSpeedAt(K, u), x = M.x(u), y = M.y(sp);
      if (s === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    if (on) {
      g.strokeStyle = '#875bff'; g.lineWidth = 2; g.stroke();
      g.lineTo(M.x(1), h - PAD.b); g.lineTo(M.x(0), h - PAD.b); g.closePath();
      g.fillStyle = 'rgba(135,91,255,.16)'; g.fill();
    } else {
      g.setLineDash([4, 4]); g.strokeStyle = '#7b7b88'; g.lineWidth = 1.6; g.stroke(); g.setLineDash([]);
    }

    // alças Bézier entre os pontos (quando a rampa está ligada)
    if (on) {
      g.lineWidth = 1;
      for (let i = 0; i < K.length - 1; i++) {
        const a = K[i], b = K[i + 1], bz = handlesOf(a); if (!bz) continue;
        const p1 = handlePos(a, b, 0, bz), p2 = handlePos(a, b, 1, bz);
        g.strokeStyle = 'rgba(181,156,255,.45)'; g.beginPath();
        g.moveTo(M.x(a.t), M.y(+a.v)); g.lineTo(M.x(p1[0]), M.y(p1[1]));
        g.moveTo(M.x(b.t), M.y(+b.v)); g.lineTo(M.x(p2[0]), M.y(p2[1]));
        g.stroke();
        for (const [k, p] of [[0, p1], [1, p2]] as [0 | 1, [number, number]][]) {
          const act = dragging?.kind === 'h' && dragging.idx === i && dragging.which === k;
          g.fillStyle = act ? '#fff' : a.e === 'bezier' ? '#b59cff' : '#8f8f9c';
          g.beginPath(); g.arc(M.x(p[0]), M.y(p[1]), act ? 4.5 : 3.5, 0, 7); g.fill();
        }
      }
    }

    // linha da playhead dentro do clipe
    const lt = X.t() - c.start, uPlay = c.dur > 1e-6 ? lt / c.dur : 0;
    if (lt >= -1e-3 && lt <= c.dur + 1e-3) {
      const px = M.x(clamp(uPlay, 0, 1)), py = M.y(rampSpeedAt(K, clamp(uPlay, 0, 1)));
      g.strokeStyle = 'rgba(244,244,245,.55)'; g.lineWidth = 1; g.beginPath(); g.moveTo(px, PAD.t); g.lineTo(px, h - PAD.b); g.stroke();
      g.fillStyle = '#f4f4f5'; g.beginPath(); g.arc(px, py, 3, 0, 7); g.fill();
    }

    // pontos de controle
    for (let i = 0; i < K.length; i++) {
      const k = K[i], x = M.x(k.t), y = M.y(+k.v);
      const isSel = on && i === selIdx, isHov = i === hovIdx;
      g.fillStyle = isSel ? '#fff' : isHov ? '#b59cff' : on ? '#875bff' : '#7b7b88';
      g.strokeStyle = '#171719'; g.lineWidth = 1.5;
      g.beginPath(); g.arc(x, y, isSel || isHov ? 5.5 : 4.5, 0, 7); g.fill(); g.stroke();
    }

    // legenda ao vivo
    const H = document.getElementById('rmph');
    if (H) {
      const curSp = rampSpeedAt(K, clamp(uPlay, 0, 1));
      const est = rampDurationFor(c, K, X.fps());
      const msg = draft
        ? `${tr('Point')} ${selIdx + 1}: ${f3(+K[selIdx].v)}x · ${tr('Duration')}: ${f3(est)}s`
        : on
          ? `${tr('Now')}: ${f3(curSp)}x · ${tr('Duration')}: ${f3(c.dur)}s`
          : `${tr('Constant')}: ${f3(rate(c))}x`;
      if (H.textContent !== msg) H.textContent = msg;
    }
    syncControls(c, K);
  }

  function hitTest(c: Clip, el: HTMLCanvasElement, x: number, y: number) {
    const M = map(el.clientWidth, el.clientHeight), K = activeCurve(c), on = hasRamp(c) || !!draft;
    for (let i = 0; i < K.length; i++) {
      if (Math.hypot(M.x(K[i].t) - x, M.y(+K[i].v) - y) <= 10) return { kind: 'pt' as const, idx: i };
    }
    if (on) {
      for (let i = 0; i < K.length - 1; i++) {
        const a = K[i], b = K[i + 1], bz = handlesOf(a); if (!bz) continue;
        for (const which of [0, 1] as const) {
          const p = handlePos(a, b, which, bz);
          if (Math.hypot(M.x(p[0]) - x, M.y(p[1]) - y) <= 9) return { kind: 'h' as const, idx: i, which };
        }
      }
    }
    return null;
  }

  function addPointAt(c: Clip, u: number, v?: number) {
    if (X.locked(c)) { X.toast('That track is locked'); return }
    const K = clipToNorm(c);
    u = r4(clamp(u, .03, .97));
    // evita cair em cima de um ponto existente
    if (K.some(k => Math.abs(k.t - u) < .025)) {
      let best = 0, gap = 0;
      for (let i = 0; i < K.length - 1; i++) { const g = K[i + 1].t - K[i].t; if (g > gap) { gap = g; best = (K[i].t + K[i + 1].t) / 2 } }
      u = r4(best);
    }
    const nv = r3(clampV(v ?? rampSpeedAt(K, u)));
    const pt: Key = { t: u, v: nv, e: 'smooth' };
    K.push(pt); K.sort((a, b) => a.t - b.t);
    selIdx = K.indexOf(pt);
    X.apply(c, K);
    draw();
  }

  function removePoint(c: Clip, idx: number) {
    if (X.locked(c)) { X.toast('That track is locked'); return }
    const K = clipToNorm(c);
    if (K.length <= 2 || idx <= 0 || idx >= K.length - 1) return;
    K.splice(idx, 1);
    selIdx = Math.min(idx, K.length - 1);
    X.apply(c, K);
    draw();
  }

  const I = document.getElementById('insp')!;
  const xy = (e: MouseEvent, el: HTMLElement) => { const r = el.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] as [number, number] };

  I.addEventListener('pointerdown', e => {
    const el = e.target as HTMLElement, c = X.cur();
    if (el.id !== 'rmpg' || !c || e.button !== 0) return;
    const [x, y] = xy(e, el), h = hitTest(c, el as HTMLCanvasElement, x, y);
    if (!h) {
      const M = map(el.clientWidth, el.clientHeight);
      X.setTime(c.start + M.u(x) * c.dur);
      draw();
      return;
    }
    if (X.locked(c)) { X.toast('That track is locked'); return }
    e.preventDefault();
    draft = clipToNorm(c);
    dragging = h;
    if (h.kind === 'pt') selIdx = h.idx; else selIdx = h.idx;
    let moved = false;
    const mv = (ev: PointerEvent) => {
      if (!draft || !dragging) return;
      moved = true;
      const [px, py] = xy(ev, el), M = map(el.clientWidth, el.clientHeight);
      if (dragging.kind === 'pt') {
        const k = draft[dragging.idx];
        k.v = r3(M.v(py));
        if (dragging.idx > 0 && dragging.idx < draft.length - 1) {
          const lo = draft[dragging.idx - 1].t + .02, hi = draft[dragging.idx + 1].t - .02;
          k.t = r4(clamp(M.u(px), lo, hi));
        }
      } else {
        const a = draft[dragging.idx], b = draft[dragging.idx + 1], sp = b.t - a.t;
        if (sp > 1e-4) {
          const bz: Bez = a.e === 'bezier' && a.bz ? [...a.bz] as Bez : [...(handlesOf(a) || BEZ_PRESET.smooth)] as Bez;
          const va = clampV(+a.v), vb = clampV(+b.v), dv = vb - va;
          const nx = clamp((M.u(px) - a.t) / sp, 0, 1);
          const ny = Math.abs(dv) < 1e-4 ? bz[dragging.which ? 3 : 1] : clamp((M.v(py) - va) / dv, -1.5, 2.5);
          if (dragging.which === 0) { bz[0] = r3(nx); bz[1] = r3(ny) } else { bz[2] = r3(nx); bz[3] = r3(ny) }
          a.e = 'bezier'; a.bz = bz;
        }
      }
      draw();
    };
    const up = () => {
      removeEventListener('pointermove', mv); removeEventListener('pointerup', up);
      const out = draft; draft = null; dragging = null;
      if (moved && out) X.apply(c, out);
      draw();
    };
    addEventListener('pointermove', mv); addEventListener('pointerup', up);
    draw();
  });

  I.addEventListener('pointermove', e => {
    const el = e.target as HTMLElement, c = X.cur();
    if (el.id !== 'rmpg' || !c || dragging) { if (hovIdx >= 0 && !dragging) { hovIdx = -1; if (c) draw() } return }
    const [x, y] = xy(e, el), h = hitTest(c, el as HTMLCanvasElement, x, y);
    const next = h?.kind === 'pt' ? h.idx : -1;
    if (next !== hovIdx) { hovIdx = next; draw() }
  });

  I.addEventListener('dblclick', e => {
    const el = e.target as HTMLElement, c = X.cur();
    if (el.id !== 'rmpg' || !c) return;
    const [x, y] = xy(e, el), M = map(el.clientWidth, el.clientHeight);
    addPointAt(c, M.u(x), M.v(y));
  });

  I.addEventListener('contextmenu', e => {
    const el = e.target as HTMLElement, c = X.cur();
    if (el.id !== 'rmpg' || !c) return;
    const [x, y] = xy(e, el), h = hitTest(c, el as HTMLCanvasElement, x, y);
    if (h?.kind === 'pt' && h.idx > 0 && h.idx < activeCurve(c).length - 1) {
      e.preventDefault(); removePoint(c, h.idx);
    }
  });

  I.addEventListener('change', e => {
    const el = e.target as HTMLInputElement | HTMLSelectElement, c = X.cur();
    if (!c) return;
    if (el.id === 'rmpp') {
      if (X.locked(c)) { X.toast('That track is locked'); draw(); return }
      const k = el.value;
      if (!k) { X.apply(c, null); return }
      const p = RAMP_PRESETS[k]; if (!p) return;
      selIdx = 0;
      X.apply(c, p[1].map(([u, v, ez]) => ({ t: u, v, e: ez || 'smooth' })));
      return;
    }
    if (el.id === 'rmpv') {
      if (X.locked(c)) { X.toast('That track is locked'); draw(); return }
      const K = clipToNorm(c), v = parseFloat(el.value);
      if (!isFinite(v) || !K[selIdx]) return;
      K[selIdx].v = r3(clampV(v));
      X.apply(c, K);
      return;
    }
    if (el.id === 'rmpe') {
      if (X.locked(c)) { X.toast('That track is locked'); draw(); return }
      const K = clipToNorm(c), idx = selIdx < K.length - 1 ? selIdx : Math.max(0, selIdx - 1);
      if (!K[idx]) return;
      setEase(K[idx], el.value);
      X.apply(c, K);
    }
  });

  I.addEventListener('click', e => {
    const el = e.target as HTMLElement, c = X.cur();
    if (!c) return;
    if (el.id === 'rmpadd') {
      const lt = X.t() - c.start, u = c.dur > 1e-6 && lt > .02 * c.dur && lt < .98 * c.dur ? lt / c.dur : .5;
      addPointAt(c, u);
    } else if (el.id === 'rmpdel') {
      removePoint(c, selIdx);
    } else if (el.id === 'rmpzero') {
      if (X.locked(c)) { X.toast('That track is locked'); return }
      X.apply(c, null);
    }
  });

  return { draw };
}
