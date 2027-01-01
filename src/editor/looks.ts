// Presets dos painéis Look (filtros e sombra de um clipe) e Color (cor e rodas). São pontos de partida: cada um só escreve nos
// controles que já existem no painel. LUT, cartela de cor e chroma key do clipe ficam como estão.
import { BASE, Clip, FILTERS, GRADE_DEF, WHEEL_KEYS, WHEELS_DEF } from '../engine/model';

type Vals = Record<string, any>;
export type Group = [string, Record<string, [string, Vals]>];
export const COLOR_LOOKS: Group[] = [
  ['Everyday', {
    punch: ['Punchy', { gCon: .28, gSat: .18, gSh: .08, gHi: -.1 }], bright: ['Bright and airy', { gExp: .35, gCon: -.12, gSh: .35, gHi: -.15, gSat: .04, gTemp: .05 }],
    skin: ['Natural skin', { gTemp: .08, gSh: .15, gHi: -.15, gSat: -.04, wMr: .05, wMb: -.04 }], indoor: ['Fix warm indoor light', { gTemp: -.35, gTint: .05, gSat: -.03 }],
    shade: ['Fix blue shade', { gTemp: .32, gSh: .12 }], backlit: ['Lift a dark face', { gExp: .3, gSh: .6, gHi: -.35, gCon: .08 }],
  }],
  ['Cinema', {
    teal: ['Teal and orange', { gCon: .2, gSat: .06, wLr: -.16, wLg: .02, wLb: .18, wHr: .16, wHg: .01, wHb: -.15 }], block: ['Blockbuster', { gExp: -.1, gCon: .35, gSat: -.06, wLr: -.1, wLb: .14, wMr: .05, wMb: -.05, wHr: .1, wHb: -.1 }],
    bleach: ['Bleach bypass', { gCon: .5, gSat: -.5, gHi: .1 }], thriller: ['Cold thriller', { gExp: -.18, gCon: .25, gTemp: -.3, gTint: -.08, gSat: -.3 }],
    night: ['Day for night', { gExp: -1, gTemp: -.5, gSat: -.4, gHi: -.35, wLb: .16, wLr: -.06 }], desert: ['Desert', { gTemp: .4, gCon: .2, gSat: -.12, gHi: -.1, wMr: .06, wMb: -.1 }],
  }],
  ['Mood', {
    golden: ['Golden hour', { gTemp: .38, gExp: .1, gSat: .12, gSh: .12, wHr: .1, wHg: .02, wHb: -.12 }], moody: ['Moody', { gExp: -.2, gCon: .22, gSat: -.25, gHi: -.25, wLg: .05, wLb: .06, wLr: -.06 }],
    forest: ['Deep green', { gTint: -.14, gSat: -.12, gCon: .15, wLg: .08, wLr: -.06, wHr: .06, wHb: -.06 }], rose: ['Rose', { gTint: .18, gTemp: .08, gExp: .1, gSat: -.06, wMr: .06 }],
    winter: ['Winter', { gTemp: -.3, gExp: .15, gSat: -.2, gHi: .1 }],
  }],
  ['Film', {
    faded: ['Faded film', { gCon: -.25, gSat: -.15, gTemp: .06, wLy: .22, wLb: .05 }], print: ['Warm print', { gCon: .22, gTemp: .16, gSat: .05, gHi: -.15, wLy: .06, wLb: .06, wHr: .06, wHb: -.08 }],
    slide: ['Slide film', { gCon: .4, gSat: .3, gSh: -.05, gTemp: .04 }], cross: ['Cross process', { gCon: .3, gSat: .15, wLb: .22, wLr: -.06, wLg: -.06, wHr: .06, wHg: .14, wHb: -.2 }],
  }],
  ['Black and white', {
    mono: ['Black and white', { gSat: -1, gCon: .12 }], monoHard: ['High contrast', { gSat: -1, gCon: .65, gSh: -.15, gHi: .15 }], monoSoft: ['Soft gray', { gSat: -1, gCon: -.25, gExp: .1, wLy: .12 }],
  }],
];
export const CLIP_LOOKS: Group[] = [
  ['Filters', {
    pop: ['Pop', { contrast: 1.15, sat: 1.3, bright: 1.03 }], soft: ['Soft', { contrast: .88, bright: 1.07, sat: .94 }], matte: ['Matte', { contrast: .8, bright: 1.1, sat: .85 }], warm: ['Warm', { sepia: .28, sat: 1.15 }],
    dim: ['Dim background', { bright: .55, sat: .85 }], blurry: ['Blurred background', { blur: 22, bright: .8, sat: 1.1 }],
  }],
  ['Classic', { bw: ['Black and white', { gray: 1, contrast: 1.1 }], noir: ['Film noir', { gray: 1, contrast: 1.6, bright: .9 }], sepia: ['Sepia', { sepia: .9, contrast: 1.05 }], old: ['Old photo', { sepia: .55, contrast: .88, bright: 1.06, sat: .75 }] }],
  ['Creative', { negative: ['Negative', { invert: 1 }], xray: ['X-ray', { invert: 1, gray: 1, contrast: 1.35 }], alien: ['Alien colors', { hue: 120, sat: 1.35 }], acid: ['Acid', { hue: -50, sat: 2, contrast: 1.25 }], bulb: ['Faulty light bulb', { flk: .55, flkS: 11, bright: 1.05 }] }],
];
export const SHADOWS: Group[] = [
  ['Shadow', { float: ['Floating', { shA: .45, shX: 0, shY: 26, shB: 60, shN: 1, shC: '#000000' }], hard: ['Hard shadow', { shA: .9, shX: 14, shY: 14, shB: 0, shN: 1, shC: '#000000' }], halo: ['Neon halo', { shA: 1, shX: 0, shY: 0, shB: 38, shN: 3, shC: '#875bff' }] }],
];
const GRADES = [...Object.keys(GRADE_DEF).filter(k => k !== 'lut' && k !== 'lutMix'), ...WHEEL_KEYS], DEF: Vals = { ...GRADE_DEF, ...WHEELS_DEF };
const CLIPK = [...FILTERS, 'flk', 'flkS'], SHK = ['shA', 'shX', 'shY', 'shB', 'shN', 'shC'];
/** a camada de efeitos não tem os ajustes de cor da mídia: os mesmos looks saem das rodas e dos filtros dela */
const LAYK = [...WHEEL_KEYS, 'bright', 'contrast', 'sat', 'fTemp'];
const forLayer = (v: Vals): Vals => { const o: Vals = {}; for (const k in v) if (k[0] === 'w') o[k] = v[k]; const r = (x: number) => +x.toFixed(3);
  o.bright = r(2 ** ((v.gExp || 0) * .45)); o.contrast = r(1 + (v.gCon || 0) * .45); o.sat = r(1 + (v.gSat || 0)); o.fTemp = r((v.gTemp || 0) * 1.1); return o };

export type Where = 'color' | 'look' | 'shadow';
const list = (w: Where) => w === 'color' ? COLOR_LOOKS : w === 'shadow' ? SHADOWS : CLIP_LOOKS;
const keysOf = (c: Clip, w: Where) => w === 'look' ? CLIPK : w === 'shadow' ? SHK : c.type === 'fx' ? LAYK : GRADES;
const plain = (k: string) => k in DEF ? DEF[k] : BASE[k];
function full(c: Clip, w: Where, v: Vals): Vals { const s = w === 'color' && c.type === 'fx' ? forLayer(v) : v; return Object.fromEntries(keysOf(c, w).map(k => [k, s[k] ?? plain(k)])) }
/** escreve o preset no clipe. '' volta tudo ao normal. Keyframes desses controles saem, porque esconderiam o preset */
export function applyPreset(c: Clip, w: Where, id: string): boolean {
  const v = id ? list(w).map(g => g[1][id]).find(Boolean)?.[1] : {}; if (!v) return false;
  const V = full(c, w, v); for (const k in V) { delete c.kf[k]; c.p[k] = V[k] } return true;
}
/** o preset que está no clipe: '' nenhum ajuste, null ajustes próprios */
export function presetOf(c: Clip, w: Where): string | null {
  const K = keysOf(c, w); if (K.some(k => c.kf[k]?.length)) return null;
  const same = (v: Vals) => { const V = full(c, w, v); return K.every(k => typeof V[k] === 'number' ? Math.abs(V[k] - c.p[k]) < 1e-4 : V[k] === c.p[k]) };
  // sem sombra, a distância e a cor dela não contam
  if (same({}) || w === 'shadow' && !(c.p.shA > 0)) return '';
  for (const [, L] of list(w)) for (const id in L) if (same(L[id][1])) return id; return null;
}
export const nameOf = (w: Where, id: string) => list(w).map(g => g[1][id]).find(Boolean)?.[0] || '';
export function presetHTML(c: Clip, w: Where, esc: (s: string) => string): string {
  const on = presetOf(c, w), o = (v: string, l: string) => `<option value="${v}"${v === on ? ' selected' : ''}>${esc(l)}</option>`;
  return `<div class="f w"><label for="pre_${w}">Preset</label><select id="pre_${w}" data-preset="${w}">${on === null ? '<option value="*" selected disabled>Custom</option>' : ''}${o('', 'None')}${list(w).map(([g, L]) => { const s = Object.entries(L).map(([id, v]) => o(id, v[0])).join(''); return list(w).length > 1 ? `<optgroup label="${esc(g)}">${s}</optgroup>` : s }).join('')}</select></div>`;
}
