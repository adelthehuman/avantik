// Caminho direto da exportação: trechos em que o vídeo aparece como saiu da câmera vão do decodificador ao codificador,
// sem passar pela página. Por cima dele só podem estar elementos que não leem a imagem de baixo (texto, formas, fotos).
// Só contas. Tudo o que não está liberado aqui segue pela página: propriedade nova no modelo já nasce recusada.
import { BASE, Clip, FX_DEF, hasRamp, liveSpan, marked, Project, rate, TBG_DEF, TEXT_ANIM_DEF, transHold } from './model';

/** o que o arquivo de vídeo tem de ser, na mesma forma de `probe` */
export interface Src { w: number; h: number; sw: number; sh: number; rot: number; pix: string; matrix: string; full: boolean; hdr: string; alpha: boolean }
/** quadros [a, b) com o vídeo `base`; `items`: os elementos por cima dele */
export interface Run { a: number; b: number; base: Clip; items: string[] }

const SOUND = new Set(['vol', 'fi', 'fo', 'mute', 'chMode', 'vari', 'voice', ...Object.keys(FX_DEF)]);
/** campos do clipe que não mudam a imagem, ou que são conferidos à parte */
const FIELDS = new Set(['id', 'type', 'name', 'track', 'start', 'dur', 'p', 'kf', 'inA', 'outA', 'srcIn', 'media', 'parent', 'speed', 'ramp', 'trans', 'words', 'cam', 'tm']);
/** aparência que um elemento pode ter: nada aqui depende do que está atrás dele */
const LOOK = new Set(['x', 'y', 'w', 'h', 'rot', 'scale', 'op', 'ftype', 'fill', 'fill2', 'fill3', 'use3', 'ang', 'stroke', 'sw', 'rad', 'text', 'font', 'size', 'weight', 'ls', 'lh', 'align', 'ital', 'upper',
  'num', 'n0', 'n1', 'nAt', 'nDur', 'nWay', 'nDec', 'nDot', 'nThou', 'nPre', 'nSuf', 'nPad', 'nEase', 'nBz', 'nMode', 'nBase', 'nBack', 'nMs', 'nFmt', 'nStop', ...Object.keys(TEXT_ANIM_DEF), ...Object.keys(TBG_DEF),
  'blur', 'bright', 'contrast', 'sat', 'hue', 'gray', 'sepia', 'invert', 'shX', 'shY', 'shB', 'shC', 'shA', 'shN', 'fit', 'crL', 'crT', 'crR', 'crB', 'flipX', 'flipY', 'pvo', 'persp']);
const ITEMS = new Set(['text', 'rect', 'ellipse', 'tri', 'star', 'line', 'image']);

const empty = (v: any) => v === undefined || v === null || v === false || v === '' || (typeof v === 'object' && !Object.keys(v).length);
const sound = (k: string) => SOUND.has(k);
/** só propriedades liberadas fora do padrão, e keyframes só nelas */
const only = (c: Clip, ok: (k: string) => boolean) => Object.keys(c).every(k => FIELDS.has(k) || empty((c as any)[k]))
  && Object.keys(c.p).every(k => ok(k) || k === 'u' /* sem efeito nem animação, não desenha nada */ || c.p[k] === BASE[k] || (empty(c.p[k]) && empty(BASE[k]))) && Object.keys(c.kf || {}).every(k => ok(k) || !c.kf[k]?.length);

/** o arquivo entra sem conversão de cor: BT.709 de 8 bits, faixa de vídeo, sem giro */
export const plainSrc = (s: Src) => s.pix === 'yuv420p' && s.matrix === 'bt709' && !s.full && !s.hdr && !s.alpha && !s.rot && s.w === s.sw && s.h === s.sh && s.w % 2 === 0 && s.h % 2 === 0;
/** o vídeo ocupa o quadro inteiro, na velocidade normal e sem nada que mude a imagem. W e H são os da exportação */
export const plainClip = (P: Project, c: Clip, s: Src | null, W: number, H: number) => !!s && c.type === 'video' && !c.up && !c.parent && !hasRamp(c) && rate(c) === 1
  && c.p.x === P.W / 2 && c.p.y === P.H / 2 && c.p.w === P.W && c.p.h === P.H && (c.p.fit === 'cover' || c.p.fit === 'contain')
  && plainSrc(s) && s.w * P.H === s.h * P.W && s.w * H === s.h * W && s.w >= W // ampliar fica com a página: o filtro dela é outro
  && only(c, k => sound(k) || k === 'x' || k === 'y' || k === 'w' || k === 'h' || k === 'fit') && !['x', 'y', 'w', 'h', 'fit'].some(k => c.kf?.[k]?.length);
/** elemento que pode ser desenhado sozinho e posto por cima do vídeo depois */
export const looseItem = (c: Clip) => ITEMS.has(c.type) && !c.up && !c.parent && only(c, k => sound(k) || LOOK.has(k) || k === 'mb' || k === 'mbA');
/**
 * Com motion blur, só quando o elemento está parado: o rastro soma cópias com a imagem de baixo, e isso é da página.
 * Instantes [de, até] em que nenhum keyframe, entrada, saída ou animação de texto o move.
 */
export function restOf(c: Clip): [number, number][] {
  const end = c.start + c.dur; if (!c.p.mb) return [[c.start, end]]; if (c.p.txLoop || c.trans || c.kf?.mb?.length) return [];
  const a = c.inA?.k && c.inA.k !== 'none' ? c.start + c.inA.d : c.start, b = c.outA?.k && c.outA.k !== 'none' ? end - c.outA.d : end, K = Object.values(c.kf || {}).filter(L => L?.length);
  const T = [...new Set([a, b, ...K.flatMap(L => L.map(k => c.start + k.t))])].filter(t => t >= a && t <= b).sort((x, y) => x - y), out: [number, number][] = [];
  for (let i = 0; i + 1 < T.length; i++) {
    const m = (T[i] + T[i + 1]) / 2 - c.start; if (K.some(L => { const S = [...L].sort((x, y) => x.t - y.t), n = S.findIndex(k => k.t > m); return n > 0 && S[n].v !== S[n - 1].v })) continue;
    const l = out[out.length - 1]; if (l && l[1] === T[i]) l[1] = T[i + 1]; else out.push([T[i], T[i + 1]]);
  }
  return out;
}

/**
 * Trechos de pelo menos `min` quadros que podem ir pelo caminho direto, em ordem e sem se sobrepor.
 * `P` já passou por flat(). Conta o vídeo mais alto que cobre o quadro: o que está atrás dele não aparece.
 */
export function directRuns(P: Project, n0: number, n1: number, fps: number, W: number, H: number, src: (media: string) => Src | null, o: { min: number; items: boolean }): Run[] {
  if (P.css?.trim()) return []; // estilo escrito à mão pode mexer em qualquer coisa
  const at = (t: number) => Math.ceil((t - 1e-5) * fps - 1e-6), cuts = new Set([n0, n1]);
  const L = P.clips.filter(c => c.type !== 'audio' && c.type !== 'null' && !marked(P, c, 'off')).map(c => {
    const [s, e] = liveSpan(P, c), f0 = Math.max(n0, at(s)), f1 = Math.min(n1, at(e)); let in0 = 0, in1 = 0; if (f0 >= f1) return null;
    const base = plainClip(P, c, c.media ? src(c.media) : null, W, H);
    if (base) { // entradas, saídas e transições ficam com a página, com um quadro de folga
      const h = transHold(P, c), A = Math.max(c.start, h.pre > 1e-4 ? h.inAt + h.pre : 0, c.inA?.k && c.inA.k !== 'none' ? c.start + c.inA.d : 0), end = c.start + c.dur;
      const B = Math.min(end, h.post > 1e-4 ? h.outAt - h.post : 1e9, c.outA?.k && c.outA.k !== 'none' ? end - c.outA.d : 1e9);
      in0 = Math.max(f0, at(A) + (A > c.start + 1e-5 ? 1 : 0)); in1 = Math.min(f1, at(B) - (B < end - 1e-5 ? 1 : 0));
    }
    for (const f of base && in0 < in1 ? [f0, f1, in0, in1] : [f0, f1]) cuts.add(f);
    // o rastro alcança os quadros vizinhos: dois de folga, menos onde o clipe começa ou acaba parado
    const rest = looseItem(c) ? restOf(c).map(([x, y]) => [x > c.start ? Math.max(f0, at(x) + 2) : f0, y < c.start + c.dur ? Math.min(f1, at(y) - 2) : f1]).filter(([x, y]) => x < y) : []; for (const q of rest) for (const f of q) cuts.add(f);
    return { c, f0, f1, in0, in1, rest };
  }).filter(v => !!v).sort((a, b) => b.c.track - a.c.track || b.c.start - a.c.start);
  const S = [...cuts].sort((a, b) => a - b), out: Run[] = [];
  for (let i = 0; i + 1 < S.length; i++) {
    const a = S[i], b = S[i + 1], on = L.filter(v => v.f0 <= a && v.f1 >= b); const items: string[] = []; let base: Clip | null = null;
    if (on.some(v => v.c.p.tmTrack >= 0)) continue; // a pista usada como máscara some da tela
    for (const v of on) { if (v.in0 <= a && v.in1 >= b) { base = v.c; break } if (!o.items || !v.rest.some(q => q[0] <= a && q[1] >= b)) break; items.push(v.c.id) }
    if (!base) continue; const last = out[out.length - 1];
    if (last && last.b === a && last.base === base) { last.b = b; for (const id of items) if (!last.items.includes(id)) last.items.push(id) } else out.push({ a, b, base, items });
  }
  return out.filter(r => r.b - r.a >= o.min);
}
