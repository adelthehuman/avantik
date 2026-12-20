// Uma escrita só de keyframes, usada por set_keyframes, add_clips, batch_edit e animate.
// Planeja tudo antes de mudar o clipe, para um pedido inválido não deixar curva pela metade.
import { ANIM, Clip, EASES, Key, Bez, f3, kv } from '../engine/model';
import { checkProp, rulesFor } from './spec';

export interface InKey { t: number; v: any; ease?: string; bezier?: number[] }
const E = 1e-4, r6 = (v: number) => +v.toFixed(6);

export function readBez(raw: number[] | undefined, ease: string, no: (s: string) => never): Bez | undefined {
  if (raw !== undefined && ease !== 'bezier') no('Bezier handles only apply when the easing is "bezier".');
  if (ease !== 'bezier') return;
  if (!Array.isArray(raw) || raw.length !== 4 || raw.some(n => typeof n !== 'number' || !isFinite(n))) no('Bezier needs four numbers [x1, y1, x2, y2].');
  if (raw[0] < 0 || raw[0] > 1 || raw[2] < 0 || raw[2] > 1) no('Bezier x handles must be between 0 and 1.');
  if (raw[1] < -1.5 || raw[1] > 2.5 || raw[3] < -1.5 || raw[3] > 2.5) no('Bezier y handles must be between -1.5 and 2.5.');
  return [raw[0], raw[1], raw[2], raw[3]];
}

/** a curva nova, ou null para apagar. Não escreve no clipe */
export function planCurve(c: Clip, prop: string, incoming: InKey[], mode: string | undefined, fps: number, no: (s: string) => never): Key[] | null {
  if (!(prop in rulesFor(c.type))) checkProp(c.type, prop, null);
  if (!ANIM.includes(prop)) no(`"${prop}" cannot be keyframed. Call describe_properties to see animatable (*) properties.`);
  const snap = (v: number) => r6(Math.round(v * fps) / fps), near = (x: number, y: number) => Math.abs(x - y) < .5 / fps;
  const keys: Key[] = incoming.map(k => {
    if (typeof k.t !== 'number' || k.t < -E || k.t > c.dur + E) no(`Keyframe at ${k.t} s is outside clip ${c.id}, which lasts ${f3(c.dur)} s. Times start at the clip, not at the timeline.`);
    const ease = k.ease || (k.bezier ? 'bezier' : 'smooth');
    if (!(ease in EASES)) no(`Unknown easing "${ease}". Use: ${Object.keys(EASES).join(', ')}.`);
    const bz = readBez(k.bezier, ease, no), v = checkProp(c.type, prop, k.v)[1];
    const o: Key = { t: r6(Math.min(c.dur, Math.max(0, snap(k.t)))), v, e: ease }; if (bz) o.bz = bz; return o;
  });
  keys.forEach((k, i) => { if (keys.some((q, j) => j < i && near(q.t, k.t))) no(`Two keyframes of ${prop} fall on the same frame (${k.t} s).`) });
  const old = mode === 'merge' ? (c.kf[prop] || []).filter(q => !keys.some(k => near(k.t, q.t))) : [];
  const all = [...old, ...keys].sort((x, y) => x.t - y.t); return all.length ? all : null;
}

export function writeCurve(c: Clip, prop: string, all: Key[] | null) {
  if (all?.length) c.kf[prop] = all;
  else { if (c.kf[prop]?.length) c.p[prop] = kv(c, prop, 0); delete c.kf[prop] }
}

export interface BatchEdit { id: string; props?: Record<string, any>; keyframes?: { prop: string; keys: InKey[]; mode?: string }[] }
interface Ctx { clip(id: string): Clip; open(c: Clip): Clip; fps: number; no(s: string): never; lutOk(id: string): boolean }

const lut = (p: string, v: any, ok: (id: string) => boolean, no: (s: string) => never) => {
  if (p === 'lut' && v && !ok(v)) no(`There is no LUT "${v}". get_project lists the LUTs; import_media adds .cube files.`);
};

/** propriedades e curvas de vários clipes. Confere tudo, depois grava. Keyframes vencem a propriedade do mesmo nome */
export function applyBatch(edits: BatchEdit[], ctx: Ctx): string[] {
  const props: { c: Clip; p: string; v: any }[] = [], curves: { c: Clip; prop: string; all: Key[] | null }[] = [];
  for (const e of edits) {
    const c = ctx.open(ctx.clip(e.id)), soon = new Set((e.keyframes || []).map(k => k.prop));
    if (e.props) for (const k in e.props) {
      const [p, v] = checkProp(c.type, k, e.props[k]);
      if (c.kf[p]?.length && !soon.has(p)) ctx.no(`"${p}" of clip ${c.id} has keyframes. Change it with set_keyframes.`);
      lut(p, v, ctx.lutOk, ctx.no); props.push({ c, p, v });
    }
    for (const curve of e.keyframes || []) curves.push({ c, prop: curve.prop, all: planCurve(c, curve.prop, curve.keys || [], curve.mode, ctx.fps, ctx.no) });
  }
  for (const p of props) if (!curves.some(q => q.c === p.c && q.prop === p.p && q.all?.length)) p.c.p[p.p] = p.v;
  for (const q of curves) {
    if (!q.all?.length && props.some(p => p.c === q.c && p.p === q.prop)) { delete q.c.kf[q.prop]; continue }
    writeCurve(q.c, q.prop, q.all);
  }
  return edits.map(e => e.id);
}

/** os mesmos efeitos em vários clipes. Um nome que não cabe, ou que já tem keyframe, recusa o pedido inteiro */
export function applyEffects(ids: string[], effects: Record<string, any>, ctx: Ctx): string[] {
  const plans: { c: Clip; p: string; v: any }[] = [];
  for (const id of ids) {
    const c = ctx.open(ctx.clip(id));
    for (const k in effects) {
      const [p, v] = checkProp(c.type, k, effects[k]);
      if (c.kf[p]?.length) ctx.no(`"${p}" of clip ${c.id} has keyframes. Change it with set_keyframes.`);
      lut(p, v, ctx.lutOk, ctx.no); plans.push({ c, p, v });
    }
  }
  for (const q of plans) q.c.p[q.p] = q.v; return ids;
}
