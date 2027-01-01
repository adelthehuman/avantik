// Categorias do inspetor: a coluna de ícones à esquerda dos ajustes de um clipe. Cada seção mora numa só, sempre a mesma.
import { ANIM, BASE, Clip, hasRamp, isA, rate, usesFilter } from '../engine/model';
import { isGraded } from '../engine/grade';

export type Cat = 'text' | 'layout' | 'anim' | 'mask' | 'look' | 'color' | 'speed' | 'audio';
const svg = (d: string) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
/** na ordem em que aparecem */
export const CATS: [Cat, string, string][] = [
  ['text', 'Text', svg('<path d="M5 8V5h14v3M12 5v14M9 19h6"/>')],
  ['layout', 'Layout', svg('<path d="M7 3v14h14M3 7h14v14"/>')],
  ['anim', 'Animate', svg('<path d="m8 7 5 5-5 5-5-5zM14 7l5 5-5 5"/>')],
  ['mask', 'Mask', svg('<rect x="3.5" y="3.5" width="17" height="17" rx="3"/><circle cx="12" cy="12" r="4.5"/>')],
  ['look', 'Look', svg('<path d="M11 4l1.8 5.2L18 11l-5.2 1.8L11 18l-1.8-5.2L4 11l5.2-1.8zM18.5 16v5M16 18.5h5"/>')],
  ['color', 'Color', svg('<circle cx="12" cy="8.5" r="5"/><circle cx="8.5" cy="15" r="5"/><circle cx="15.5" cy="15" r="5"/>')],
  ['speed', 'Speed', svg('<path d="M4.5 18a9 9 0 1 1 15 0M12 14l4-5"/>')],
  ['audio', 'Audio', svg('<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11"/>')],
];
const OF: Record<Cat, string[]> = {
  text: ['Timer', 'Counter', 'Text', 'Text background', 'Text path'],
  layout: ['Transform', 'Area', 'Fit and blur', 'Media', 'Corner pin', '3D', 'Repeater', 'Multicam'],
  anim: ['Text animation', 'In and out animation', 'Transition', 'Motion blur', 'Shake', 'Procedural animation', 'Animation fps'],
  mask: ['Mask', 'Person', 'Track matte', 'Tracking'],
  look: ['Fill', 'Shadow', 'Layer effects', 'Film', 'Effects and filters', 'Extra CSS'],
  color: ['Color checker', 'Color wheels', 'Color and LUT', 'Chroma key'],
  speed: ['Speed ramp', 'Stabilization', 'Lock on'],
  audio: ['Audio', 'Voice', 'Equalizer', 'Compressor', 'Reverb', 'Distortion'],
};
const HOME: Record<string, Cat> = Object.fromEntries((Object.keys(OF) as Cat[]).flatMap(k => OF[k].map(s => [s, k])));
/** a categoria de uma seção. Num som, tudo fica junto */
export const catOf = (title: string, c: Clip): Cat => isA(c) ? 'audio' : HOME[title] || 'layout';
const ORDER = ['Speed ramp', ...Object.values(OF).flat().filter(s => s !== 'Speed ramp')];
/** a posição da seção dentro da categoria. Contador desligado vai depois do texto; ligado, ele é o conteúdo e vem primeiro */
export const secRank = (title: string, c: Clip) => Math.max(0, ORDER.indexOf(title === 'Counter' && !c.p.num ? 'Text path' : title));
/** as abas de antes, guardadas nas preferências */
export const oldTab = (v: unknown): Cat | null => CATS.some(k => k[0] === v) ? v as Cat : ({ ctl: 'layout', col: 'color', fx: 'look', au: 'audio' } as Record<string, Cat>)[String(v)] || null;

const off = (c: Clip, L: string[]) => L.some(k => c.p[k] !== BASE[k] || !!c.kf[k]?.length), keyed = (c: Clip, L: string[]) => L.some(k => !!c.kf[k]?.length);
const LOOKS = ['blend', 'css', 'flk', 'rgb', 'glow', 'vig', 'grain', 'sharp', 'post', 'scan', 'bars', 'ht', 'hal', 'fg', 'disp', 'rip', 'bulge', 'swirl', 'gDisp', 'mos', 'blX', 'blY', 'gm', 'edge', 'leak'];
/** tem algo mudado nesta categoria? É o ponto verde do ícone */
export function inUse(c: Clip, k: Cat): boolean {
  const p = c.p;
  if (k === 'text') return !!(p.num || p.tbg || p.tPath);
  if (k === 'layout') return off(c, ['rot', 'scale', 'rx', 'ry', 'z', 'th', 'crL', 'crT', 'crR', 'crB', 'flipX', 'flipY', 'repN', 'cpTLx', 'cpTLy', 'cpTRx', 'cpTRy', 'cpBLx', 'cpBLy', 'cpBRx', 'cpBRy']) || keyed(c, ANIM.filter(q => ['x', 'y', 'w', 'h', 'size'].includes(q)));
  if (k === 'anim') return c.inA.k !== 'none' || c.outA.k !== 'none' || !!c.trans || !!c.proc?.length || !!Object.keys(c.expr || {}).length || !!(p.mb || p.skOn || p.afps || p.txLoop || p.wdAnim);
  if (k === 'mask') return !!(p.mask || p.cut || p.tmTrack >= 0 && p.tmMode);
  if (k === 'look') return usesFilter(c) || off(c, ['op']) || off(c, LOOKS);
  if (k === 'color') return isGraded(c) || off(c, ['wLr', 'wLg', 'wLb', 'wLy', 'wMr', 'wMg', 'wMb', 'wMy', 'wHr', 'wHg', 'wHb', 'wHy']);
  if (k === 'speed') return rate(c) !== 1 || hasRamp(c) || p.stab > 0 || !!c.lockOn || !!p.freeze || !!p.optFlow;
  return off(c, ['vol', 'fi', 'fo', 'mute', 'chMode']) || !!(p.voice || p.eqOn || p.cOn || p.rvOn || p.dsOn);
}
