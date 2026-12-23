// Caminho do movimento na prévia: a linha por onde o clipe passa e um ponto em cada keyframe de posição, que dá para arrastar.
// Só edita os keyframes de x e y que já existem no modelo: o motor não sabe deste arquivo.
import { Clip, compose, inv, Key, kv, r2, Xf } from '../engine/model';

interface Ctx {
  t(): number; ks(): number; fps(): number; playing(): boolean; /** pai do clipe na tela, agora. H: em 3D, onde a conta plana não serve */ parent(c: Clip): (Xf & { H?: unknown }) | null; flat(c: Clip): boolean;
  locked(c: Clip): boolean; touch(c: Clip): void; commit(): void; go(t: number): void;
}
const NEAR = 1e-4;
/** instantes, dentro do clipe, em que há keyframe de posição */
export const pathTimes = (c: Clip) => [...(c.kf.x || []), ...(c.kf.y || [])].map(k => k.t).sort((a, b) => a - b).filter((v, i, L) => !i || v - L[i - 1] > NEAR);
/** leva o clipe para (x, y) no keyframe de `at`. Um eixo sem keyframe ali só ganha um quando muda, sem alterar o resto do caminho */
export function movePoint(c: Clip, at: number, x: number, y: number) {
  const T = pathTimes(c);
  for (const [p, v] of [['x', r2(x)], ['y', r2(y)]] as const) {
    let a = c.kf[p]; const k = a?.find(q => Math.abs(q.t - at) <= NEAR); if (k) { k.v = v; continue }
    if (Math.abs(kv(c, p, at) - v) < .01) continue;
    if (!a?.length) a = c.kf[p] = T.map((t): Key => ({ t, v: c.p[p], e: easeAt(c, t) })); else { a.push({ t: at, v: 0, e: easeAt(c, at) }); a.sort((q, w) => q.t - w.t) }
    a.find(q => Math.abs(q.t - at) <= NEAR)!.v = v;
  }
}
/** a curva do outro eixo no mesmo instante: os dois andam juntos */
const easeAt = (c: Clip, t: number) => { const k = [...(c.kf.x || []), ...(c.kf.y || [])].find(q => Math.abs(q.t - t) <= NEAR); return k && k.e !== 'bezier' ? k.e : 'smooth' };

export function makePath(X: Ctx) {
  let on = localStorage.getItem('motionPath') !== '0';
  const usable = (c: Clip | null): c is Clip => !!c && on && !X.playing() && X.t() >= c.start - 1e-6 && X.t() < c.start + c.dur - 1e-6 && X.flat(c) && pathTimes(c).length > 1;
  function points(c: Clip) { const par = X.parent(c); return pathTimes(c).map(at => { const o = compose(par, { x: kv(c, 'x', at), y: kv(c, 'y', at), rot: 0, scale: 1 }); return { at, x: o.x, y: o.y } }) }
  function svg(c: Clip | null): string {
    if (!usable(c)) return ''; const K = points(c), par = X.parent(c), a = K[0].at, b = K[K.length - 1].at, k = X.ks(), n = Math.min(400, Math.max(1, Math.round((b - a) * X.fps()))), now = X.t() - c.start;
    const at = (lt: number) => { const o = compose(par, { x: kv(c, 'x', lt), y: kv(c, 'y', lt), rot: 0, scale: 1 }); return [(o.x * k).toFixed(1), (o.y * k).toFixed(1)] }, L = Array.from({ length: n + 1 }, (_, i) => at(a + (b - a) * i / n)), line = L.map(q => q.join()).join(' ');
    // os pontinhos caem em intervalos iguais de tempo: juntos, o clipe anda devagar
    const step = Math.max(1, Math.ceil(n / 60)), dots = L.filter((_, i) => i % step === 0).map(q => `<circle cx="${q[0]}" cy="${q[1]}" r="1.6" fill="#fff"/>`).join('');
    return `<polyline points="${line}" fill="none" stroke="#000" stroke-opacity=".45" stroke-width="3.5"/><polyline points="${line}" fill="none" stroke="var(--acc)" stroke-width="1.6"/>${dots}`
      + K.map(q => `<rect class="mpk" x="${(q.x * k - 5).toFixed(1)}" y="${(q.y * k - 5).toFixed(1)}" width="10" height="10" rx="2" transform="rotate(45 ${(q.x * k).toFixed(1)} ${(q.y * k).toFixed(1)})" fill="${Math.abs(q.at - now) < .5 / X.fps() ? 'var(--acc)' : '#fff'}" stroke="${Math.abs(q.at - now) < .5 / X.fps() ? '#fff' : 'var(--acc)'}" stroke-width="2"/>`).join('');
  }
  const hit = (c: Clip | null, p: number[]) => { if (!usable(c)) return null; const k = X.ks(); return points(c).map(q => ({ q, d: Math.hypot(q.x - p[0], q.y - p[1]) * k })).filter(o => o.d < 11).sort((a, b) => a.d - b.d)[0]?.q || null };
  /** true: o clique era num ponto do caminho. Sem arrastar, leva o cursor até o keyframe; com ⇧, anda só na horizontal ou na vertical */
  function down(e: PointerEvent, c: Clip | null, p0: number[], pt: (e: PointerEvent) => number[]): boolean {
    const q = hit(c, p0); if (!q || !c) return false; e.preventDefault(); if (X.locked(c)) return true; const par = X.parent(c); let moved = false;
    const mv = (ev: PointerEvent) => {
      const p = pt(ev); let dx = p[0] - p0[0], dy = p[1] - p0[1]; if (!moved && Math.hypot(dx, dy) * X.ks() < 3) return; moved = true;
      if (ev.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0 } const v = inv(par, Math.round(q.x + dx), Math.round(q.y + dy)); movePoint(c, q.at, v[0], v[1]); X.touch(c);
    };
    const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); if (moved) X.commit(); else X.go(c.start + q.at) };
    addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', up); return true;
  }
  return { svg, hit, down, isOn: () => on, toggle() { on = !on; localStorage.setItem('motionPath', on ? '1' : '0') } };
}
