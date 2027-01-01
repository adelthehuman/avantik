// Compositor: transforma o Project em DOM e anima os elementos com o motor de anim.ts.
// O mesmo código roda na prévia do editor e no renderizador de vídeo,
// então o que aparece no editor é exatamente o que sai no arquivo.
import { AvantikError, note } from '../errors';
import { Node, Reel, Pose, Ease, flip, powIn, powOut, steps } from './anim';
import {
  Clip, Project, Xf, EF, easeFn, XF, FILTERS, SHAPES, raw, compose, rgba, usesFilter, polyClip, fillText,
  set3D, topOf, Hom, flat, span, marked, kv, WHEEL_KEYS, PIN_KEYS,
  BASE, MASKK, isMedia, isA, trackMeta, shapePath, byId, FONTS_GOOGLE, FONTQ, clamp, speedAt, srcAt,
  cropRect, cropPlace, lookAt, flipAt, liveSpan, transHold, transAt, holdLt, heldT, halftoneParams, textPathD, repeaterSteps,
} from './model';
import { pathD } from './path';
import { bulgeDispMap, cornerPinCSS, hasPin, mosaicDispMap, rippleDispMap, swirlDispMap, turbDispMap } from './pin';
import { evalExpr, evalProc } from './proc';
import { audioCrossfades, crossfadeGain, fadeAt, fxOn, gain, gainHold, Rig } from './audio';
import { hasWheels, isGraded, wheelsFrom, wheelTable } from './grade';
import { POSE, usesMask, usesBlur, hasTrans, needsPose, blur, makeMask, drawMask, resetMotion, copyGhosts, stopBlur, FXCHAIN } from './motion';
import { FILM_BODY, filmParams, grainUrl } from './film';
import { leakCss, toneTables } from './tones';
import { HL_BODY, halationParams } from './halation';
import { canShake, clipShake, countText, flickerBright, hasLayerShake, hasShakeBlur, shakeBlurAt } from './count';
import {
  charLoopAt, hasTextAnim, quickPopEase, TEXT_CHAR_IO, TEXT_CHAR_LOOPS, TEXT_ONLY_PRESETS, TEXT_WHOLE_IO, TEXT_WORD_IO,
  textLoopAt, textSplitMode, tokenizeWords, unitIO, wholeIO, wordPoseAt, wordTimings,
} from './textanim';
import { Extrude3D } from './extrude3d';
import { BACK_CSS, backPath, drawBack, fillBack, hasBack, makeBack } from './textbg';
import type { VideoHost, VItem } from '../editor/player';

export const ENGINE_CSS = `
.hf-root{position:relative;overflow:hidden;isolation:isolate}
.hf-root .clip{position:absolute;left:0;top:0;box-sizing:border-box}
.hf-root .nst{position:absolute;left:0;top:0;clip-path:inset(0)}
.hf-root .grp{position:absolute;left:0;top:0;width:0;height:0}
.hf-root .hf-cam{position:absolute;left:0;top:0;width:100%;height:100%;perspective:calc(max(var(--pp),60)*1px);perspective-origin:calc(var(--ox)*1px) calc(var(--oy)*1px)}
.hf-root .hf-sp{position:absolute;left:0;top:0;width:0;height:0;transform-style:preserve-3d}
.hf-root .hf-sz{transform:scaleZ(var(--s3,1))}
.hf-root .fill{position:absolute;inset:0;background:var(--bgi);border-radius:calc(var(--rad,0)*1px)}
.hf-root .ps{position:absolute;inset:0;width:100%;height:100%;overflow:visible;pointer-events:none}
.hf-root .txt{display:block;white-space:pre;line-height:1.2;letter-spacing:calc(var(--ls,0)*1px)}
.hf-root .wd,.hf-root .ch{display:inline-block;font-style:inherit;transform-origin:50% 60%}
.hf-root .txt.grad .wd,.hf-root .txt.grad .ch{background:var(--bgi);-webkit-background-clip:text;background-clip:text;color:transparent}
.hf-root .txt.single .ws{display:none}
.hf-root .frm{position:absolute;inset:0;overflow:hidden;border-radius:calc(var(--rad,0)*1px)}
.hf-root .frm.has-sw::after{content:'';position:absolute;inset:0;border-radius:inherit;border:var(--sw) solid var(--stc);box-sizing:border-box;pointer-events:none;z-index:2}
.hf-root .media{position:absolute;left:0;top:0;display:block}
.hf-root .trn{position:absolute;left:0;top:0;width:0;height:0;transform-origin:0 0}
.hf-root .trn.d3{transform-style:preserve-3d}
.hf-root .lay{position:absolute;inset:0;pointer-events:none;border-radius:inherit}
.hf-root .vig{background:radial-gradient(ellipse 75% 75%,transparent 35%,#000 135%);opacity:var(--vig)}
.hf-root .grn{opacity:var(--grn);background-size:calc(var(--u,1)*384px);background-position:calc(var(--gx,0)*var(--u,1)*137px) calc(var(--gx,0)*var(--u,1)*91px)}
.hf-root .scn{background:repeating-linear-gradient(0deg,rgba(0,0,0,.55) 0 calc(var(--scs,5)*.4px),transparent calc(var(--scs,5)*.4px) calc(var(--scs,5)*1px));opacity:var(--scn,0)}
.hf-root .bar{background:linear-gradient(to bottom,#000 0 calc(var(--bar,0)*18%),transparent calc(var(--bar,0)*18%) calc(100% - var(--bar,0)*18%),#000 calc(100% - var(--bar,0)*18%) 100%)}
.hf-root .fx{filter:${FXCHAIN}}
.hf-root .aux{position:absolute;left:0;top:0;pointer-events:none}
.hf-root .mbg{position:absolute;inset:0;isolation:isolate;pointer-events:none}
.hf-root .gh{position:absolute;inset:0;mix-blend-mode:plus-lighter}
.hf-root .gp{isolation:isolate}
.hf-root .mbon>:not(.mbg):not(.aux){opacity:0}
.hf-root .x3d{position:absolute;left:0;top:0;pointer-events:none}
.hf-root .x3d-src{visibility:hidden!important;pointer-events:none}
.hf-root .cpin{position:relative;width:100%;height:100%;transform-origin:0 0}
.hf-root .rep-i{position:absolute;inset:0;transform-origin:50% 50%;pointer-events:none}
.hf-root .tp-svg{display:block;overflow:visible;pointer-events:none}
.hf-root .tm-wrap{position:absolute;left:0;top:0;pointer-events:none}
.hf-root .tm-src{visibility:hidden!important;pointer-events:none}
${BACK_CSS}`;

// propriedade do modelo -> propriedade animada (CSS vars para cor, filtros e cantos)
const G: Record<string, string> = {
  x: 'x', y: 'y', w: 'width', h: 'height', rot: 'rotation', scale: 'scale', op: 'opacity', size: 'fontSize',
  rad: '--rad', fill: '--c1', fill2: '--c2', fill3: '--c3', ang: '--ang', ls: '--ls',
  rx: 'rotationX', ry: 'rotationY', z: 'z', persp: '--pp',
  blur: '--blur', bright: '--bri', contrast: '--con', sat: '--sat', hue: '--hue', gray: '--gry', sepia: '--sep', invert: '--inv', vig: '--vig', grain: '--grn', scan: '--scn', scanS: '--scs', bars: '--bar',
};
const CSSF: Record<string, string> = { blur: 'blur(calc(var(--blur)*1px))', bright: 'brightness(var(--bri))', flk: 'brightness(var(--flk,1))', contrast: 'contrast(var(--con))', sat: 'saturate(var(--sat))', hue: 'hue-rotate(calc(var(--hue)*1deg))', gray: 'grayscale(var(--gry))', sepia: 'sepia(var(--sep,0))', invert: 'invert(var(--inv,0))' };
/** efeitos feitos com filtro SVG: peças do filtro e os atributos para cada valor (sempre lineares, para os keyframes) */
/** duração do trecho de som a cada movimento do cursor, em segundos */
const SNIP = .08;
const SVGF: Record<string, { body: string; set: (v: number) => [string, Record<string, any>][] }> = {
  fTemp: { body: '<feColorMatrix class="q0" in="IN" result="OUT"/>', set: v => [['.q0', { values: `${1 + .22 * v} 0 0 0 0 0 1 0 0 0 0 0 ${1 - .3 * v} 0 0 0 0 0 1 0` }]] },
  glow: { body: '<feColorMatrix class="q0" in="IN"/><feGaussianBlur stdDeviation="28" edgeMode="duplicate" result="g1"/><feBlend in="IN" in2="g1" mode="screen" result="OUT"/>', set: v => [['.q0', { values: `${1.5 * v} 0 0 0 ${-.5 * v} 0 ${1.5 * v} 0 0 ${-.5 * v} 0 0 ${1.5 * v} 0 ${-.5 * v} 0 0 0 1 0` }]] },
  rgb: { body: '<feOffset class="q0" in="IN" dy="0" result="s1"/><feMerge><feMergeNode in="IN"/><feMergeNode in="s1"/></feMerge><feColorMatrix values="1 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0" result="c1"/><feColorMatrix in="IN" values="0 0 0 0 0 0 1 0 0 0 0 0 0 0 0 0 0 0 1 0" result="c2"/><feOffset class="q1" in="IN" dy="0" result="s2"/><feMerge><feMergeNode in="IN"/><feMergeNode in="s2"/></feMerge><feColorMatrix values="0 0 0 0 0 0 0 0 0 0 0 0 1 0 0 0 0 0 1 0" result="c3"/><feBlend in="c1" in2="c2" mode="screen"/><feBlend in2="c3" mode="screen" result="OUT"/>', set: v => [['.q0', { dx: v }], ['.q1', { dx: -v }]] },
  sharp: { body: '<feConvolveMatrix class="q0" in="IN" order="3" kernelMatrix="0 0 0 0 1 0 0 0 0" preserveAlpha="true" edgeMode="duplicate" result="OUT"/>', set: v => { const k = Math.max(0, v) * .6; return [['.q0', { kernelMatrix: `0 ${-k} 0 ${-k} ${1 + 4 * k} ${-k} 0 ${-k} 0` }]] } },
  post: {
    body: '<feComponentTransfer in="IN" result="OUT"><feFuncR class="q0" type="table" tableValues="0 1"/><feFuncG class="q1" type="table" tableValues="0 1"/><feFuncB class="q2" type="table" tableValues="0 1"/></feComponentTransfer>',
    set: v => {
      if (v <= .005) return [['.q0', { type: 'table', tableValues: '0 1' }], ['.q1', { type: 'table', tableValues: '0 1' }], ['.q2', { type: 'table', tableValues: '0 1' }]];
      const n = Math.max(2, Math.round(16 - Math.min(1, v) * 14)), tv = Array.from({ length: n }, (_, i) => (i / (n - 1)).toFixed(4)).join(' ');
      return [['.q0', { type: 'discrete', tableValues: tv }], ['.q1', { type: 'discrete', tableValues: tv }], ['.q2', { type: 'discrete', tableValues: tv }]];
    },
  },
};
Object.assign(SVGF, {
  blX: { body: '<feGaussianBlur class="q0" in="IN" stdDeviation="0 0" edgeMode="duplicate" result="OUT"/>', set: (v: number) => [['.q0', { stdDeviation: `${Math.max(0, v)} 0` }]] },
  blY: { body: '<feGaussianBlur class="q0" in="IN" stdDeviation="0 0" edgeMode="duplicate" result="OUT"/>', set: (v: number) => [['.q0', { stdDeviation: `0 ${Math.max(0, v)}` }]] },
  // contorno: a diferença entre a imagem e ela mesma borrada, e não uma convolução, que mudaria com a resolução da tela
  edge: { body: '<feGaussianBlur in="IN" stdDeviation="2.2" edgeMode="duplicate" result="e1"/><feBlend in="IN" in2="e1" mode="difference" result="e2"/><feColorMatrix in="e2" values="EDGE" result="e3"/><feComposite class="q0" in="e3" in2="IN" operator="arithmetic" k1="0" k2="0" k3="1" k4="0" result="OUT"/>', set: (v: number) => [['.q0', { k2: v, k3: 1 - v }]] },
  gm: { body: '<feColorMatrix in="IN" values=".2126 .7152 .0722 0 0 .2126 .7152 .0722 0 0 .2126 .7152 .0722 0 0 0 0 0 1 0" result="m1"/><feComponentTransfer in="m1" result="m2"><feFuncR type="table" tableValues="TONE_R"/><feFuncG type="table" tableValues="TONE_G"/><feFuncB type="table" tableValues="TONE_B"/></feComponentTransfer><feComposite class="q0" in="m2" in2="IN" operator="arithmetic" k1="0" k2="0" k3="1" k4="0" result="OUT"/>', set: (v: number) => [['.q0', { k2: v, k3: 1 - v }]] },
} as typeof SVGF);
const EDGE_MAT: Record<string, string> = { neon: '7 0 0 0 -.12 0 7 0 0 -.12 0 0 7 0 -.12 0 0 0 1 0', ink: '-3 -4.5 -1.5 0 1.12 -3 -4.5 -1.5 0 1.11 -3 -4.5 -1.5 0 1.06 0 0 0 1 0' };
/** ruído fixo: o mesmo na prévia e na exportação */
let noiseUrl = '';
function noise() {
  if (noiseUrl) return noiseUrl; const n = 384, cv = document.createElement('canvas'); cv.width = cv.height = n; const x = cv.getContext('2d')!, d = x.createImageData(n, n); let s = 12345;
  for (let i = 0; i < n * n; i++) { s = s * 48271 % 2147483647; const v = s / 2147483647 * 2 - 1; d.data[i * 4] = d.data[i * 4 + 1] = d.data[i * 4 + 2] = v > 0 ? 255 : 0; d.data[i * 4 + 3] = Math.abs(v) * 150 }
  x.putImageData(d, 0, 0); return noiseUrl = cv.toDataURL();
}
/** ladrilho da retícula halftone a 45°: função cosseno clássica P(u,v) = 0,5 + 0,5·cos(2πu)·cos(2πv), sem costura */
const htTiles = new Map<number, string>();
function halftoneTile(D: number): string {
  const hit = htTiles.get(D); if (hit) return hit;
  const cv = document.createElement('canvas'); cv.width = cv.height = D;
  const x = cv.getContext('2d')!, d = x.createImageData(D, D);
  for (let y = 0; y < D; y++) {
    const cy = Math.cos(2 * Math.PI * (y + .5) / D);
    for (let i = 0; i < D; i++) {
      const p = 0.5 + 0.5 * Math.cos(2 * Math.PI * (i + .5) / D) * cy;
      const v = Math.max(0, Math.min(255, Math.round(p * 255))), k = (y * D + i) * 4;
      d.data[k] = d.data[k + 1] = d.data[k + 2] = v; d.data[k + 3] = 255;
    }
  }
  x.putImageData(d, 0, 0); const u = cv.toDataURL(); htTiles.set(D, u); return u;
}
/** trecho de filtro SVG das rodas de cor (Lift/Gamma/Gain por canal, exatamente a mesma curva do shader) */
const WH_BODY = `<feComponentTransfer in="IN" result="OUT"><feFuncR class="whR" type="table" tableValues="0 1"/><feFuncG class="whG" type="table" tableValues="0 1"/><feFuncB class="whB" type="table" tableValues="0 1"/></feComponentTransfer>`;
/** trecho de filtro SVG do halftone: luminância suavizada + retícula 45° -> limiar anti-serrilhado -> cor/mistura */
const HT_BODY = `<feColorMatrix in="IN" type="matrix" values="0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0 0 0 1 0" result="htL0"/><feGaussianBlur class="htB" in="htL0" stdDeviation="2.6" edgeMode="duplicate" result="htL"/><feImage class="htP" x="0" y="0" width="17" height="17" preserveAspectRatio="none" result="htPat"/><feTile in="htPat" result="htT"/><feComposite in="htL" in2="htT" operator="arithmetic" k1="0" k2="0.5" k3="0.5" k4="0" result="htSum"/><feComponentTransfer in="htSum" result="htM"><feFuncR class="htR" type="linear" slope="22" intercept="-10.5"/><feFuncG class="htG" type="linear" slope="22" intercept="-10.5"/><feFuncB class="htF" type="linear" slope="22" intercept="-10.5"/></feComponentTransfer><feComposite class="htC" in="IN" in2="htM" operator="arithmetic" k1="0" k2="0" k3="1" k4="0" result="htCol"/><feComposite class="htO" in="htCol" in2="IN" operator="arithmetic" k1="0" k2="0" k3="1" k4="0" result="OUT"/>`;
/** filtros SVG baseados em mapas de deslocamento gerados (pin.ts) */
const DP_BODY = `<feImage class="dpI" x="0" y="0" width="96" height="96" preserveAspectRatio="none" result="dp0"/><feTile in="dp0" result="dp1"/><feDisplacementMap class="dpM" in="IN" in2="dp1" scale="0" xChannelSelector="R" yChannelSelector="G" result="OUT"/>`;
const RP_BODY = `<feImage class="rpI" x="0" y="0" width="64" height="64" preserveAspectRatio="none" result="rp0"/><feTile in="rp0" result="rp1"/><feDisplacementMap class="rpM" in="IN" in2="rp1" scale="0" xChannelSelector="R" yChannelSelector="G" result="OUT"/>`;
const BG_BODY = `<feImage class="bgI" x="0" y="0" width="1920" height="1080" preserveAspectRatio="none" result="bg0"/><feDisplacementMap class="bgM" in="IN" in2="bg0" scale="0" xChannelSelector="R" yChannelSelector="G" result="OUT"/>`;
const SW_BODY = `<feImage class="swI" x="0" y="0" width="1920" height="1080" preserveAspectRatio="none" result="sw0"/><feDisplacementMap class="swM" in="IN" in2="sw0" scale="0" xChannelSelector="R" yChannelSelector="G" result="OUT"/>`;
const GD_BODY = `<feTurbulence class="gdT" type="fractalNoise" baseFrequency="0.00015 0.014" numOctaves="1" seed="1" result="gd0"/><feComponentTransfer in="gd0" result="gd1"><feFuncR type="discrete" tableValues="0 0.06 0.5 0.5 0.18 0.5 0.5 0.82 0.5 0.5 0.94 1"/><feFuncG type="table" tableValues="0.5 0.5"/><feFuncA type="table" tableValues="1 1"/></feComponentTransfer><feDisplacementMap class="gdM" in="IN" in2="gd1" scale="0" xChannelSelector="R" yChannelSelector="G" result="OUT"/>`;
/** mosaico: borra para a cor média e leva cada ponto ao centro do quadradinho dele */
const MZ_BODY = `<feGaussianBlur class="mzB" in="IN" stdDeviation="0" edgeMode="duplicate" result="mz0"/><feImage class="mzI" x="0" y="0" width="32" height="32" preserveAspectRatio="none" result="mz1"/><feTile in="mz1" result="mz2"/><feDisplacementMap class="mzM" in="mz0" in2="mz2" scale="0" xChannelSelector="R" yChannelSelector="G" result="OUT"/>`;

const SVG_NS = 'http://www.w3.org/2000/svg';
const XLINK_NS = 'http://www.w3.org/1999/xlink';
function setHref(el: Element, url: string) { el.setAttribute('href', url); el.setAttributeNS(XLINK_NS, 'xlink:href', url) }
const escXml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export type Entry = { c: Clip; V: HTMLElement; G?: HTMLElement; /** animações do clipe */ sub: Reel; media?: HTMLMediaElement; cv?: HTMLCanvasElement; img?: HTMLImageElement; kids: boolean;
  /** recorte: a caixa que esconde a mídia. transição: o invólucro que desliza, sem mexer no x/y do clipe */ frm?: HTMLElement; trn?: HTMLElement; pin?: HTMLElement; placeSig?: string;
  /** 3D: pv = câmera da árvore (só no clipe do topo), K = escala em profundidade, Q = contêiner de filhos, x3d = canvas WebGL2 da extrusão */ pv?: HTMLElement; K?: HTMLElement; Q?: HTMLElement; x3d?: HTMLCanvasElement;
  /** track matte: invólucro de máscara no espaço da composição e o SVG vivo */ tmWrap?: HTMLElement; tm?: { bg: Element; g: Element; defs: Element; fEl?: Element; cv?: HTMLCanvasElement; sig: string };
  /** posição do clipe em qualquer instante, para motion blur e máscaras */ pt?: Pose;
  /** motion blur: amostras, ou filtro quando não dá para copiar */ gh?: { g: HTMLElement; L: HTMLElement[]; /** cópia de cada lugar da árvore */ S: HTMLElement[]; /** pares */ N: Map<string, HTMLElement> }; bf?: { el: HTMLElement; was: string };
  /** peças da máscara */ mk?: { m: Element; bg: Element; bl: Element; sh: Element; f: Element; sig: string };
  /** som à parte do quadro: vídeo que toca num elemento de vídeo (com transparência) e tem a voz separada */ snd?: HTMLMediaElement };

export interface EngineOpts { mediaUrl: (id: string) => string | null; row?: number; editor?: boolean;
  /** prévia em tempo real: vídeos e fotos com ajuste de cor vão para canvas */ video?: VideoHost;
  /** processador de som da prévia */ rig?: Rig;
  /** imagem mostrada enquanto o vídeo não está pronto */ poster?: (id: string) => string | null;
  /** som com a voz separada (só a voz, ou sem ela), quando o arquivo já está pronto */ voiceUrl?: (c: Clip) => string | null;
  /** na exportação o vídeo é um canvas que recebe os quadros do arquivo original */ canvas?: boolean }

export function googleFontsHref(families: string[]) {
  const g = [...new Set(families)].filter(f => FONTS_GOOGLE.includes(f));
  return g.length ? `https://fonts.googleapis.com/css2?${g.map(f => 'family=' + f.replace(/ /g, '+') + ':wght@' + (FONTQ[f] || '400;700')).join('&')}&display=swap` : '';
}

const FV = new Set(FILTERS.map(f => G[f]));

export class Engine {
  /** o projeto com os aninhados abertos (flat) e o projeto como veio */ P!: Project; src!: Project;
  root: HTMLElement;
  els = new Map<string, Entry>();
  opts: EngineOpts;
  t = 0;
  /** velocidade da prévia (1 ou 2). A exportação desenha quadro a quadro e não usa isto */ playAt = 1;
  d3 = new Set<string>();
  private sig = ''; private playing = false;
  private pose = false; private late: Entry[] = [];
  private nodes = new WeakMap<Element, Node>();
  private byIdMap = new Map<string, Clip>();
  private spanMap = new Map<string, [number, number]>();
  private tmTracks = new Set<string>();
  private styleEl: HTMLStyleElement;
  private ext3d: Extrude3D | null = null;
  private fontRev = 0;

  constructor(root: HTMLElement, opts: EngineOpts) {
    this.root = root; this.opts = opts;
    root.classList.add('hf-root');
    this.styleEl = document.createElement('style');
    this.styleEl.textContent = ENGINE_CSS;
    document.head.append(this.styleEl);
    document.fonts?.addEventListener?.('loadingdone', () => {
      this.fontRev++;
      if (this.P && [...this.els.values()].some(e => e.c.type === 'text' && (e.x3d || hasBack(e.c)))) this.render(this.t);
    });
  }

  /** solta os elementos de mídia antes de trocar de projeto; clipes diferentes podem reutilizar os mesmos IDs */
  release() {
    for (const e of this.els.values()) {
      for (const m of [e.media, e.snd]) if (m) { m.pause(); m.removeAttribute('src'); m.load(); this.opts.rig?.drop(m) }
      if (e.img) { e.img.onload = null; e.img.removeAttribute('src') }
      if (e.cv) { e.cv.width = 0; e.cv.height = 0 }
      if (e.x3d) { e.x3d.width = 0; e.x3d.height = 0 }
    }
    this.ext3d?.drop();
    this.root.replaceChildren(); this.els.clear(); this.d3.clear(); this.late = []; this.nodes = new WeakMap();
    this.byIdMap.clear(); this.spanMap.clear(); this.tmTracks.clear();
    this.src = this.P = undefined as any; this.sig = ''; this.playing = false; this.pose = false;
  }

  /** reconstrói tudo (carregar, desfazer, mudança de estrutura) */
  build(src: Project) {
    this.src = src; const P = this.P = flat(src);
    for (const e of this.els.values()) { e.media?.pause(); e.snd?.pause() }
    const oldIds = new Set(this.els.keys());
    const oldMedia = new Map([...this.els.values()].filter(e => e.media).map(e => [e.c.id, e.media!])), oldSnd = new Map([...this.els.values()].filter(e => e.snd).map(e => [e.c.id, e.snd!]));
    const oldCv = new Map([...this.els.values()].filter(e => e.cv).map(e => [e.c.id, e]));
    this.els.clear(); this.d3 = set3D(P); this.sig = this.sig3(P); this.pose = needsPose(P);
    this.rebuildCaches();
    this.root.innerHTML = '';
    this.root.style.width = P.W + 'px'; this.root.style.height = P.H + 'px'; this.root.style.background = P.bg;
    this.applyFonts();
    const ord = (a: Clip, b: Clip) => a.track - b.track || a.start - b.start;
    const kidsOf = (id: string) => P.clips.filter(o => o.parent === id && byId(P, o.parent)).sort(ord);
    const add = (c: Clip, into: HTMLElement) => {
      const kids = kidsOf(c.id);
      const V = document.createElement(c.type === 'audio' ? 'span' : 'div');
      V.id = 'c_' + c.id;
      let Gr: HTMLElement | undefined;
      const div = (cls: string, par: HTMLElement) => { const d = document.createElement('div'); d.className = cls; par.append(d); return d };
      const d3 = this.d3.has(c.id), ext = d3 && c.p.th > 0 && c.type !== 'null' && c.type !== 'nest' && c.type !== 'fx' && c.type !== 'audio';
      let pv: HTMLElement | undefined, K: HTMLElement | undefined, Q: HTMLElement | undefined, x3d: HTMLCanvasElement | undefined;
      let tmWrap: HTMLElement | undefined, tm: Entry['tm'];
      const hasPar = !!byId(P, c.parent);
      const [FW, FH] = c.fr || [P.W, P.H];
      const useTm = c.type !== 'audio' && c.p.tmTrack >= 0 && c.p.tmTrack !== c.track && !!c.p.tmMode;
      if (useTm) {
        tmWrap = div('tm-wrap', into);
        tmWrap.style.width = FW + 'px'; tmWrap.style.height = FH + 'px';
        const mode = c.p.tmMode;
        const mat = mode === 'alpha' ? '0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 1 0'
          : mode === 'alphaInv' ? '0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0'
          : mode === 'lumaInv' ? '-1 0 0 0 1 0 -1 0 0 1 0 0 -1 0 1 0 0 0 1 0' : '';
        const svg = document.createElementNS(SVG_NS, 'svg');
        svg.setAttribute('class', 'aux'); svg.setAttribute('width', '0'); svg.setAttribute('height', '0');
        svg.innerHTML = `<defs class="tm-defs">${mat ? `<filter id="tmf_${c.id}" color-interpolation-filters="sRGB"><feColorMatrix class="tm-cm" type="matrix" values="${mat}"/></filter>` : ''}<mask id="tm_${c.id}" maskUnits="userSpaceOnUse" x="0" y="0" width="${FW}" height="${FH}"><rect class="tm-bg" x="0" y="0" width="${FW}" height="${FH}" fill="${mode === 'alphaInv' || mode === 'lumaInv' ? '#ffffff' : '#000000'}"/><g class="tm-g"${mat ? ` filter="url(#tmf_${c.id})"` : ''}></g></mask></defs>`;
        tmWrap.append(svg);
        tmWrap.style.mask = `url(#tm_${c.id})`; (tmWrap.style as any).webkitMask = `url(#tm_${c.id})`;
        tm = { bg: svg.querySelector('.tm-bg')!, g: svg.querySelector('.tm-g')!, defs: svg.querySelector('.tm-defs')!, fEl: svg.querySelector('.tm-cm') || undefined, sig: '' };
        into = tmWrap;
      }
      if (d3 && !hasPar) into = pv = div('hf-cam', into);
      // a transição mexe neste invólucro. O x e o y do clipe continuam só com os keyframes
      const trn = c.type === 'audio' ? null : div(d3 ? 'trn d3' : 'trn', into), host = trn || into;
      if (ext) {
        x3d = document.createElement('canvas'); x3d.className = 'x3d';
        const xHost = hasPar ? (this.els.get(topOf(P, c).id)?.pv || host) : host;
        xHost.append(x3d);
      }
      if (kids.length || ext) {
        Gr = div(d3 ? 'hf-sp' : 'grp', host); Gr.id = 'g_' + c.id;
        if (d3) { K = div('hf-sp hf-sz', Gr); K.append(V); if (kids.length) { Q = div('hf-sp', K); if (ext) Q.style.transform = `translateZ(${c.p.th / 2}px)` } } else Gr.append(V);
      } else host.append(V);
      const e: Entry = { c, V, G: Gr, sub: new Reel(), kids: kids.length > 0, pv, K, Q, x3d, trn: trn || undefined, tmWrap, tm };
      if (c.type === 'video' || c.type === 'audio') { e.media = oldMedia.get(c.id); e.snd = oldSnd.get(c.id) }
      const was = oldCv.get(c.id); if (was && isMedia(c)) { e.cv = was.cv; e.img = was.img }
      this.els.set(c.id, e);
      this.style(e);
      for (const k of kids) add(k, Q || Gr!);
      if (c.type === 'nest') for (const k of P.clips.filter(k => k.up === c && !byId(P, k.parent)).sort(ord)) add(k, V.querySelector('.nst') as HTMLElement);
    };
    for (const c of P.clips.filter(c => !c.up && !byId(P, c.parent)).sort(ord)) add(c, this.root);
    if (this.ext3d) for (const id of oldIds) if (!this.els.get(id)?.x3d) this.ext3d.drop(id);
    this.arm();
    if (this.opts.rig) { for (const [id, m] of oldMedia) if (this.els.get(id)?.media !== m) this.opts.rig.drop(m); for (const [id, m] of oldSnd) if (this.els.get(id)?.snd !== m) this.opts.rig.drop(m) }
    this.render(this.t);
  }
  /** pré-calcula mapas de consulta rápida (id -> clipe, liveSpan e pistas usadas como track matte) para evitar varreduras O(N²) a cada quadro */
  private rebuildCaches() {
    this.byIdMap.clear(); this.spanMap.clear(); this.tmTracks.clear();
    if (!this.P) return;
    for (const c of this.P.clips) this.byIdMap.set(c.id, c);
    for (const c of this.P.clips) {
      this.spanMap.set(c.id, liveSpan(this.P, c));
      if (!isA(c) && c.p.tmTrack >= 0 && c.p.tmTrack !== c.track && c.p.tmMode) this.tmTracks.add(`${c.up?.id || ''}:${c.p.tmTrack}`);
    }
  }
  private isTmSource(c: Clip) { return !isA(c) && this.tmTracks.has(`${c.up?.id || ''}:${c.track}`) }
  /** instante da animação de um clipe quando a timeline está em t. Na entrada adiantada de uma transição, não volta para antes dela */
  private held(c: Clip, t: number) { const h = heldT(c, t); if (h === t) return t; const a = this.spanOf(c)[0]; return t >= a ? Math.max(h, a) : h }
  private clipById(id: string | null | undefined) { return id ? this.byIdMap.get(id) : undefined }
  private spanOf(c: Clip): [number, number] { return this.spanMap.get(c.id) || liveSpan(this.P, c) }
  /** o que muda a estrutura 3D, pose, camadas de tremor ou track mattes e exige reconstruir */
  private sig3(P: Project) {
    return [...set3D(P)].join() + '|' + P.clips.filter(c => c.p.th > 0).map(c => c.id).join() + '|' +
      P.clips.filter(c => c.type === 'fx' && c.p.skOn).map(c => c.id + (c.p.skMb ? 'm' : '')).join() + '|' +
      P.clips.filter(c => !isA(c) && c.p.tmTrack >= 0 && c.p.tmMode).map(c => `${c.id}:${c.p.tmTrack}:${c.p.tmMode}`).join() + '|' + needsPose(P);
  }
  /** textos com fundo: o contorno das linhas depende da largura que elas têm neste quadro */
  private backs: Entry[] = [];
  /** clipes com motion blur, máscara, transição ou tremor com motion blur, desenhados depois de todas as animações */
  private arm() { this.backs = [...this.els.values()].filter(e => hasBack(e.c)); this.late = this.pose ? [...this.els.values()].filter(e => usesBlur(e.c) || usesMask(e.c) || hasTrans(this.P, e.c) || hasShakeBlur(this.P, e.c)) : [] }
  private finish(t: number) {
    const get = (id: string) => this.els.get(id);
    for (const e of this.backs) { const [a, b] = this.spanOf(e.c); if (t >= a - 1e-5 && t < b - 1e-5) drawBack(e.c, e.V) } // antes do motion blur, que copia o contorno
    for (const e of this.late) {
      const [a, b] = this.spanOf(e.c);
      if (t < a - 1e-5 || t >= b - 1e-5 || marked(this.P, e.c, 'off')) { if (e.V.classList.contains('mbon') || e.bf) stopBlur(e); continue }
      if (e.mk) drawMask(this.P, e, t);
      if (usesBlur(e.c) || (hasTrans(this.P, e.c) && transAt(this.P, e.c, t).mb) || shakeBlurAt(this.P, e.c, t)) blur(this.P, get, this.d3, e, t);
      else if (e.V.classList.contains('mbon') || e.bf) stopBlur(e);
    }
  }
  /** valor atual de uma propriedade de um elemento */
  private val(el: Element, k: string) { return this.nodes.get(el)?.num(k) ?? (k === 'scale' || k === 'opacity' ? 1 : 0) }
  private str(el: Element, k: string, def: string) { const v = this.nodes.get(el)?.v[k]; return v !== undefined ? String(v) : def }
  /** tremor neste quadro. A seleção acompanha; o x gravado no clipe não muda */
  private jitter(c: Clip) { return clipShake(this.P, c, isFinite(this.t) ? this.t : 0) }
  /** o quadro do vídeo mudou: atualiza as amostras do motion blur, a extrusão 3D e eventuais track mattes que usam a pista deste clipe */
  painted(id: string) {
    const e = this.els.get(id);
    if (e) { copyGhosts(e); if (e.x3d) this.draw3D(e) }
    if (e && this.isTmSource(e.c)) {
      const up = e.c.up?.id || '', tr = e.c.track;
      for (const o of this.els.values()) if (o.tm && o.c.p.tmTrack === tr && (o.c.up?.id || '') === up) this.drawTrackMatte(o, this.t, true);
    }
  }

  /**
   * Um Split view mudou por dentro (linhas, enquadramento, começo de um vídeo): refaz só as células dele. Se mudou quais
   * pedaços existem, reconstrói tudo
   */
  resplit() {
    const N = flat(this.src).clips, O = this.P.clips; if (N.length !== O.length || N.some((c, i) => c.id !== O[i].id || c.media !== O[i].media || c.type !== O[i].type)) return this.build(this.src);
    const L: Entry[] = []; N.forEach((c, i) => { const o = O[i]; if (!o.up || !this.src.nests[o.up.nest || '']?.split) return; const up = o.up; Object.assign(o, c); o.up = up; const e = this.els.get(o.id); if (e) L.push(e) });
    this.rebuildCaches(); for (const e of L) { e.placeSig = ''; this.style(e) } this.arm(); this.render(this.t);
  }
  /** atualiza um clipe sem reconstruir o resto (usado ao arrastar e editar) */
  touch(c: Clip) {
    const e = this.els.get(c.id);
    const kids = this.src.clips.some(o => o.parent === c.id);
    if (!e || e.c !== c || e.kids !== kids || (e.c.parent || null) !== (c.parent || null) || e.V.tagName === 'SPAN' !== (c.type === 'audio') || this.sig !== this.sig3(this.P)) return this.build(this.src);
    this.rebuildCaches(); e.placeSig = '';
    this.style(e); this.arm();
    if (c.nest && this.src.nests[c.nest]?.split) this.resplit(); else this.render(this.t);
    // camada de efeito com tremor ligada: atualiza ao vivo o deslocamento (e o motion blur) dos clipes abaixo dela mesmo com o tempo parado
    if (c.type === 'fx') { this.nudgeAll(this.t); this.finish(this.t) }
  }
  /** reaplica o tremor nos clipes afetados por camadas de efeito no instante t */
  private nudgeAll(t: number) {
    for (const o of this.els.values()) {
      if (o.c.type === 'fx' || o.c.type === 'audio') continue;
      const TS = this.nodes.get(o.G || o.V); if (!TS) continue;
      const s = clipShake(this.P, o.c, t);
      TS.nudge(s ? s.x : 0, s ? s.y : 0, s ? s.r : 0); TS.flush();
      if (o.x3d) this.draw3D(o);
    }
  }

  private style(e: Entry) {
    const { c, V } = e, p = c.p, P = this.P, r0 = raw(c, 0);
    e.sub = new Reel(); e.pt = undefined; resetMotion(e); for (const q of [V, e.G, e.pv, e.K, e.x3d]) if (q) this.nodes.delete(q);
    const tx = c.type === 'text', [FW, FH] = c.fr || [P.W, P.H];
    const d3 = this.d3.has(c.id), th = e.x3d ? +p.th : 0, own = p.pvo !== 'comp';
    if (e.Q) e.Q.style.transform = th ? `translateZ(${th / 2}px)` : '';
    // desempacota o invólucro de corner pin antes de reconstruir o conteúdo de V (preserva filhos de aninhados)
    if (e.pin) { while (e.pin.firstChild) V.append(e.pin.firstChild); e.pin.remove(); e.pin = undefined }
    // com espessura, opacidade, filtros e sombra valem para o volume 3D inteiro (pv quando raiz sem filhos, senão o canvas x3d)
    const E: HTMLElement = e.x3d ? (e.pv && !e.kids ? e.pv : e.x3d) : V, fx = usesFilter(c) && c.type !== 'null' && c.type !== 'fx';
    const isTmSrc = this.isTmSource(c);
    V.className = 'clip' + (e.x3d ? ' x3d-src' : '') + (isTmSrc ? ' tm-src' : '') + (fx && E === V ? ' fx' : '');
    if (e.pv) { e.pv.className = 'hf-cam' + (fx && E === e.pv ? ' fx' : ''); e.pv.style.cssText = '' }
    if (e.x3d) { e.x3d.className = 'x3d' + (isTmSrc ? ' tm-src' : '') + (fx && E === e.x3d ? ' fx' : ''); e.x3d.style.cssText = `width:${FW}px;height:${FH}px;visibility:hidden` }
    V.style.cssText = '';
    // conteúdo
    if (SHAPES.has(c.type)) {
      for (const r of [...V.querySelectorAll('.rep-i')]) r.remove();
      let F = V.firstElementChild as HTMLElement | null;
      if (!F || !F.classList.contains('fill')) { V.innerHTML = ''; F = document.createElement('div'); F.className = 'fill'; V.append(F) }
      const free = c.type === 'path', pc = polyClip(c), closed = free && !p.nofill ? (p.path || []).filter((s: any) => s.c) : [];
      V.querySelector('.ps')?.remove();
      if (free || (p.sw && pc)) {
        // formas livres: recorte em objectBoundingBox (acompanha largura e altura animadas) e contorno por cima
        const d = pathD(shapePath(c)), id = 'cp_' + c.id, rule = p.rule === 'evenodd' ? 'evenodd' : 'nonzero';
        V.insertAdjacentHTML('beforeend', `<svg class="ps" viewBox="0 0 1 1" preserveAspectRatio="none">${closed.length ? `<defs><clipPath id="${id}" clipPathUnits="objectBoundingBox"><path clip-rule="${rule}" d="${pathD(closed)}"/></clipPath></defs>` : ''}${p.sw ? `<path d="${d}" fill="none" stroke="${/^#[0-9a-f]{3,8}$/i.test(p.stroke) ? p.stroke : '#fff'}" stroke-width="${+p.sw || 0}" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>` : ''}</svg>`);
      }
      F.style.display = free && !closed.length ? 'none' : '';
      F.style.clipPath = free ? (closed.length ? `url(#cp_${c.id})` : '') : pc;
      F.style.borderRadius = c.type === 'ellipse' ? '50%' : '';
      F.style.border = p.sw && !pc && !free ? `${p.sw}px solid ${p.stroke}` : '';
      // repetidor de formas: clona o desenho (repN - 1) vezes dentro de V, atrás ou na frente da forma original
      const repN = clamp(Math.round(+p.repN || 1), 1, 40), front = p.repOrder === 'front';
      const psEl = V.querySelector<HTMLElement>('.ps');
      F.style.zIndex = repN > 1 ? String(front ? 0 : repN) : '';
      if (psEl) psEl.style.zIndex = repN > 1 ? String(front ? 0 : repN) : '';
      if (repN > 1) {
        for (let i = 1; i < repN; i++) {
          const item = document.createElement('div'); item.className = 'rep-i';
          item.style.zIndex = String(front ? i : repN - i);
          const fc = F.cloneNode(true) as HTMLElement; fc.style.zIndex = '';
          item.append(fc);
          if (psEl) {
            const pc2 = psEl.cloneNode(true) as SVGSVGElement;
            pc2.querySelector('defs')?.remove(); // mantém o id do clipPath único no documento
            (pc2 as unknown as HTMLElement).style.zIndex = '';
            item.append(pc2);
          }
          V.append(item);
        }
      }
    } else if (c.type === 'nest') { // os clipes de dentro são postos pelo build
      let N = V.firstElementChild as HTMLElement | null; if (!N?.classList.contains('nst')) { V.innerHTML = ''; N = document.createElement('div'); N.className = 'nst'; V.append(N) }
      N.style.cssText = `width:${p.w}px;height:${p.h}px`;
    } else if (tx && p.tPath) {
      // texto seguindo caminho (arco, círculo, onda ou curva personalizada)
      const pw = Math.max(40, +p.tPathW || 720), ph = Math.max(40, +p.tPathH || 320);
      const lt0 = Math.max(0, this.held(c, isFinite(this.t) ? this.t : 0) - c.start);
      const rawT = p.num ? countText(c, lt0) : fillText(P, String(p.text), this.opts.row);
      const txtStr = p.upper ? rawT.toUpperCase() : rawT;
      const dStr = textPathD(p.tPath, pw, ph, +r0.tPathBend || 0, !!p.tPathFlip, p.tPathData);
      const pid = `tp_${c.id}`, gid = `tpg_${c.id}`;
      let gradDef = '', fillAttr = r0.fill;
      if (p.ftype !== 'solid') {
        const stops = p.use3
          ? `<stop offset="0%" stop-color="${r0.fill}"/><stop offset="50%" stop-color="${r0.fill3}"/><stop offset="100%" stop-color="${r0.fill2}"/>`
          : `<stop offset="0%" stop-color="${r0.fill}"/><stop offset="100%" stop-color="${r0.fill2}"/>`;
        if (p.ftype === 'radial') gradDef = `<radialGradient id="${gid}" cx="50%" cy="50%" r="50%">${stops}</radialGradient>`;
        else {
          const radA = ((+r0.ang || 90) - 90) * Math.PI / 180, dx = Math.cos(radA) * 50, dy = Math.sin(radA) * 50;
          gradDef = `<linearGradient id="${gid}" x1="${(50 - dx).toFixed(1)}%" y1="${(50 - dy).toFixed(1)}%" x2="${(50 + dx).toFixed(1)}%" y2="${(50 + dy).toFixed(1)}%">${stops}</linearGradient>`;
        }
        fillAttr = `url(#${gid})`;
      }
      const sw = +p.sw || 0, stc = /^#[0-9a-f]{3,8}$/i.test(p.stroke) ? p.stroke : '#ffffff';
      const anchor = p.align === 'left' ? 'start' : p.align === 'right' ? 'end' : 'middle';
      const baseOff = p.align === 'left' ? 0 : p.align === 'right' ? 100 : 50;
      V.innerHTML = `<svg class="tp-svg" width="${pw}" height="${ph}" viewBox="0 0 ${pw} ${ph}" overflow="visible"><defs><path id="${pid}" class="tp-path" d="${dStr}"/>${gradDef}</defs><text class="tp-txt" fill="${fillAttr}"${sw > 0 ? ` stroke="${stc}" stroke-width="${sw}" paint-order="stroke fill"` : ''} text-anchor="${anchor}" dominant-baseline="central" font-size="${r0.size}" letter-spacing="${r0.ls || 0}"><textPath class="tp-tp" href="#${pid}" startOffset="${(baseOff + (+r0.tPathOff || 0)).toFixed(2)}%">${escXml(txtStr.replace(/\n+/g, ' '))}</textPath></text></svg>`;
      V.style.fontFamily = `"${p.font}", system-ui, sans-serif`; V.style.fontWeight = String(p.weight); V.style.fontStyle = p.ital ? 'italic' : ''; V.style.textTransform = p.upper ? 'uppercase' : '';
    } else if (tx) {
      // contador ligado: o número toma o lugar do texto. As animações por letra/palavra e o {{coluna}} ficam de fora até desligar
      const split = textSplitMode(c);
      const lt0 = Math.max(0, this.held(c, isFinite(this.t) ? this.t : 0) - c.start);
      const s = p.num ? countText(c, lt0) : fillText(P, String(p.text), this.opts.row);
      const span = document.createElement('span'); span.className = 'txt' + (p.ftype !== 'solid' ? ' grad' : '') + (p.wdAnim === 'single' ? ' single' : '');
      if (split !== 'none') {
        for (const tok of tokenizeWords(s)) {
          if (tok.wordIdx < 0) {
            if (p.wdAnim === 'single') { const ws = document.createElement('span'); ws.className = 'ws'; ws.textContent = tok.text; span.append(ws) }
            else span.append(tok.text);
          } else {
            const wd = document.createElement('span'); wd.className = 'wd'; wd.dataset.wi = String(tok.wordIdx);
            if (split === 'char') {
              for (const ch of [...tok.text]) { const i = document.createElement('i'); i.className = 'ch'; i.textContent = ch; wd.append(i) }
            } else wd.textContent = tok.text;
            span.append(wd);
          }
        }
      } else span.textContent = s;
      if (p.num) span.style.fontVariantNumeric = 'tabular-nums';
      span.style.textAlign = p.align || 'center'; if (p.lh !== 1.2) span.style.lineHeight = String(p.lh);
      if (p.ftype !== 'solid') { span.style.background = 'var(--bgi)'; span.style.webkitBackgroundClip = 'text'; (span.style as any).backgroundClip = 'text'; span.style.color = 'transparent' }
      else span.style.color = 'var(--c1)';
      if (p.sw) { (span.style as any).webkitTextStroke = `${p.sw}px ${p.stroke}`; (span.style as any).paintOrder = 'stroke fill' }
      V.innerHTML = ''; if (hasBack(c)) V.append(makeBack(c, s, V)); V.append(span);
      V.style.fontFamily = `"${p.font}", system-ui, sans-serif`; V.style.fontWeight = String(p.weight); V.style.fontStyle = p.ital ? 'italic' : ''; V.style.textTransform = p.upper ? 'uppercase' : '';
    } else if (isMedia(c) || c.type === 'audio') {
      const url = this.opts.mediaUrl(c.media || ''), vurl = this.opts.voiceUrl?.(c) || null;
      const load = (m: HTMLMediaElement, u: string | null) => { if (u ? m.getAttribute('src') !== u : m.hasAttribute('src')) { if (u) m.src = u; else { m.removeAttribute('src'); m.load() } } };
      // foto com cor, ou com recorte de pessoa, vai para o canvas. Sem isso a máscara não tem onde furar
      const host = this.opts.video, gi = c.type === 'image' && (isGraded(c) || !!c.p.cut) && (host || this.opts.canvas);
      // a mídia inteira fica maior que a caixa quando há recorte; .frm esconde o que passa. A sombra continua no clipe
      const frame = () => {
        let f = e.frm; if (!f) { f = e.frm = document.createElement('div'); f.className = 'frm' }
        const sw = +p.sw || 0;
        f.classList.toggle('has-sw', sw > 0);
        if (sw > 0) { f.style.setProperty('--sw', sw + 'px'); f.style.setProperty('--stc', /^#[0-9a-f]{3,8}$/i.test(p.stroke) ? p.stroke : '#ffffff') }
        else { f.style.removeProperty('--sw'); f.style.removeProperty('--stc') }
        if (V.firstChild !== f) V.replaceChildren(f); return f;
      };
      const canvas = () => { if (!e.cv) { e.cv = document.createElement('canvas'); e.cv.className = 'media' } const f = frame(); if (e.cv.parentElement !== f) f.replaceChildren(e.cv); return e.cv };
      if (gi) {
        canvas(); if (!e.img) { e.img = new Image(); e.img.onload = () => { if (this.els.get(c.id)) this.render(this.t) } }
        if (url && e.img.getAttribute('src') !== url) e.img.src = url;
      } else if (host && c.type === 'video') {
        const cv = canvas(), tag = host.rt(c.media) || !url ? 'AUDIO' : 'VIDEO';
        if (e.media && e.media.tagName !== tag) { e.media.pause(); this.opts.rig?.drop(e.media); e.media = undefined }
        if (!e.media) { e.media = document.createElement(tag) as HTMLMediaElement; e.media.preload = 'auto' }
        // com o quadro vindo da placa, o elemento só toca som e recebe direto o arquivo da voz. No elemento de vídeo, o som vai num elemento à parte
        load(e.media, tag === 'AUDIO' && vurl || url);
        const own = tag === 'VIDEO' && vurl;
        if (own && !e.snd) { e.snd = document.createElement('audio'); e.snd.preload = 'auto' }
        if (!own && e.snd) { e.snd.pause(); this.opts.rig?.drop(e.snd); e.snd = undefined }
        if (e.snd) load(e.snd, vurl);
        const ps = this.opts.poster?.(c.media || ''); if (ps && !cv.dataset.on) cv.style.background = `url("${ps}") 0 0 / 100% 100% no-repeat`;
      } else if (c.type === 'image') {
        const f = frame(); let im = f.querySelector('img');
        if (!im) { im = document.createElement('img'); im.className = 'media'; im.alt = ''; f.replaceChildren(im); im.onload = () => { if (this.els.get(c.id)) this.render(this.t) } }
        if (url && im.getAttribute('src') !== url) im.src = url;
      } else if (this.opts.canvas && c.type === 'video') {
        canvas();
      } else if (this.opts.canvas) { /* o som da exportação é mixado pelo ffmpeg */
      } else {
        if (!e.media) { e.media = document.createElement('audio'); e.media.preload = 'auto' }
        load(e.media, vurl || url);
        if (e.media.parentElement !== V) { V.innerHTML = ''; V.append(e.media) }
      }
    } else if (c.type === 'fx') {
      const on = (k: string) => p[k] !== (BASE as any)[k] || !!c.kf[k]?.length, S = Object.keys(SVGF).filter(on), htOn = on('ht'), whOn = hasWheels(c);
      const dpOn = on('disp'), rpOn = on('rip'), bgOn = on('bulge'), swOn = on('swirl'), gdOn = on('gDisp'), mzOn = on('mos'), hlOn = on('hal'), fgOn = on('fg') || on('fgW');
      const anySvg = S.length > 0 || htOn || whOn || dpOn || rpOn || bgOn || swOn || gdOn || mzOn || hlOn || fgOn;
      let n = 0, prev = 'SourceGraphic', body = ''; for (const k of S) { const out = 'o' + n++; body += SVGF[k].body.replace(/class="q/g, `data-f="${k}" class="q`).replace(/"IN"/g, `"${prev}"`).replace(/"OUT"/g, `"${out}"`); prev = out }
      const U = p.u || 1; if (U !== 1) body = body.replace('stdDeviation="28"', `stdDeviation="${28 * U}"`).replace('stdDeviation="2.2"', `stdDeviation="${2.2 * U}"`);
      if (S.includes('gm')) { const T = toneTables(p.gmK); body = body.replace('TONE_R', T[0]).replace('TONE_G', T[1]).replace('TONE_B', T[2]) }
      if (S.includes('edge')) body = body.replace('EDGE', EDGE_MAT[p.edK] || EDGE_MAT.neon);
      if (whOn) { const out = 'o' + n++; body += WH_BODY.replace(/"IN"/g, `"${prev}"`).replace(/"OUT"/g, `"${out}"`); prev = out }
      if (hlOn) { const out = 'o' + n++; body += HL_BODY.replace(/"IN"/g, `"${prev}"`).replace(/"OUT"/g, `"${out}"`); prev = out }
      if (dpOn) { const out = 'o' + n++; body += DP_BODY.replace(/"IN"/g, `"${prev}"`).replace(/"OUT"/g, `"${out}"`); prev = out }
      if (rpOn) { const out = 'o' + n++; body += RP_BODY.replace(/"IN"/g, `"${prev}"`).replace(/"OUT"/g, `"${out}"`); prev = out }
      if (bgOn) { const out = 'o' + n++; body += BG_BODY.replace(/"IN"/g, `"${prev}"`).replace(/"OUT"/g, `"${out}"`); prev = out }
      if (swOn) { const out = 'o' + n++; body += SW_BODY.replace(/"IN"/g, `"${prev}"`).replace(/"OUT"/g, `"${out}"`); prev = out }
      if (gdOn) { const out = 'o' + n++; body += GD_BODY.replace(/"IN"/g, `"${prev}"`).replace(/"OUT"/g, `"${out}"`); prev = out }
      if (mzOn) { const out = 'o' + n++; body += MZ_BODY.replace(/"IN"/g, `"${prev}"`).replace(/"OUT"/g, `"${out}"`); prev = out }
      if (htOn) { const out = 'o' + n++; body += HT_BODY.replace(/"IN"/g, `"${prev}"`).replace(/"OUT"/g, `"${out}"`); prev = out }
      if (fgOn) { const out = 'o' + n++; body += FILM_BODY.replace(/"IN"/g, `"${prev}"`).replace(/"OUT"/g, `"${out}"`); prev = out }
      V.innerHTML = (anySvg ? `<svg width="0" height="0" style="position:absolute"><filter id="fx_${c.id}" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB">${body}</filter></svg>` : '') + (on('leak') ? '<i class="lay lek"></i>' : '') + (on('vig') ? '<i class="lay vig"></i>' : '') + (on('grain') ? '<i class="lay grn"></i>' : '') + (on('scan') ? '<i class="lay scn"></i>' : '') + (on('bars') ? '<i class="lay bar"></i>' : '');
      const gr = V.querySelector<HTMLElement>('.grn'); if (gr) gr.style.backgroundImage = `url(${noise()})`; if (U !== 1) V.style.setProperty('--u', String(U)); else V.style.removeProperty('--u');
      V.style.backdropFilter = [...Object.keys(CSSF).filter(k => on(k) || k === 'blur' && (c.inA.k === 'blurIn' || c.outA.k === 'blurIn')).map(k => CSSF[k]), ...(anySvg ? [`url(#fx_${c.id})`] : [])].join(' ') || 'none';
      V.style.borderRadius = p.area === 'ellipse' ? '50%' : 'calc(var(--rad,0)*1px)'; V.style.overflow = 'hidden';
    } else V.innerHTML = '';
    if (c.type === 'audio') { V.style.display = 'none'; return }
    // corner pin: envolve o conteúdo visual do clipe numa div com transform-origin 0 0 antes da máscara
    const pinOn = c.type !== 'null' && c.type !== 'fx' && hasPin(c);
    if (pinOn) {
      const pin = e.pin = document.createElement('div'); pin.className = 'cpin';
      while (V.firstChild) pin.append(V.firstChild);
      V.append(pin);
    }
    if (usesMask(c)) makeMask(e);
    // estilos estáticos
    (e.x3d ? E : (e.pv || V)).style.mixBlendMode = p.blend !== 'normal' ? p.blend : '';
    E.style.setProperty('--shadow', p.shA > 0 ? `drop-shadow(${p.shX}px ${p.shY}px ${p.shB}px ${rgba(p.shC, p.shA)})` + ` drop-shadow(0 0 ${p.shB}px ${rgba(p.shC, p.shA)})`.repeat(Math.max(0, Math.min(3, Math.round(p.shN || 1)) - 1)) : '');
    const stops = p.use3 ? 'var(--c1),var(--c3),var(--c2)' : 'var(--c1),var(--c2)';
    V.style.setProperty('--bgi', p.ftype === 'linear' ? `linear-gradient(calc(var(--ang)*1deg),${stops})` : p.ftype === 'radial' ? `radial-gradient(circle,${stops})` : p.ftype === 'conic' ? `conic-gradient(from calc(var(--ang)*1deg),${stops},var(--c1))` : 'var(--c1)');
    if (p.css) V.style.cssText += ';' + p.css;
    // valores iniciais (t local 0)
    const node = (el: Element, mid = false) => { const n = new Node(el, mid); this.nodes.set(el, n); return n };
    const nV = node(V, true), S = [nV];
    const nG = e.G && node(e.G), nP = e.pv && node(e.pv), nK = e.K && node(e.K), TS = nG || nV;
    const nE = E === V ? nV : E === e.pv ? nP! : node(e.x3d!);
    const OP = E !== V ? [nE] : S, FL = E !== V ? nE : nV;
    const vars: any = { '--c1': r0.fill, '--c2': r0.fill2, '--c3': r0.fill3, '--ang': r0.ang, '--rad': r0.rad, '--ls': r0.ls }, evars: any = { opacity: r0.op };
    for (const f of FILTERS) evars[G[f]] = r0[f];
    if (c.type === 'fx') { vars['--vig'] = r0.vig; vars['--grn'] = r0.grain; vars['--scn'] = r0.scan; vars['--scs'] = r0.scanS; vars['--bar'] = r0.bars }
    const xf: any = { x: r0.x, y: r0.y, rotation: r0.rot, scale: r0.scale };
    if (d3) Object.assign(xf, { z: r0.z - th / 2, rotationX: r0.rx, rotationY: r0.ry });
    nK?.set({ '--s3': r0.scale });
    nP?.set({ '--pp': r0.persp, '--ox': own ? r0.x : FW / 2, '--oy': own ? r0.y : FH / 2 });
    for (const n of S) { (n.el as HTMLElement).style.transformOrigin = '50% 50%'; n.set({ x: 0, y: 0, ...(tx ? { fontSize: r0.size } : { width: r0.w, height: r0.h }), ...vars }) }
    if (th) nV.set({ z: th / 2 });
    if (e.G) e.G.style.transformOrigin = '0px 0px'; TS.set(xf);
    for (const n of OP) n.set(evars);
    const off = !!trackMeta(P, c).off, [la, lb] = liveSpan(P, c), aL = Math.round(la * 1e7) / 1e7, bL = Math.round(lb * 1e7) / 1e7;
    for (const n of S) n.set({ visibility: 'hidden' });
    // animações do clipe. A transição alarga a visibilidade sem mudar o começo nem a duração na timeline; mesma tolerância (1e-5) que prévia e exportação
    const R = e.sub; if (!off) R.stepLive(aL - 1e-4, bL + 1e-4, t => { const v = t >= aL - 1e-5 && t < bL - 1e-5 ? 'inherit' : 'hidden'; for (const n of S) n.put('visibility', v) });
    this.armTrans(e, R);
    const o: Record<string, number> = { ...xf, z: r0.z - th / 2, rotationX: r0.rx, rotationY: r0.ry, width: r0.w, height: r0.h, fontSize: r0.size, '--pp': r0.persp }; for (const k of MASKK) o[k] = r0[k];
    const pt = this.pose ? new Pose(o) : undefined; e.pt = pt;
    const tracked = new Set<string>();
    const tw = (N: Node[], k: string, v0: any, v1: any, d: number, f: Ease, at: number) => { tracked.add(k); for (const n of N) R.add(n, k, v0, v1, at, d, f); if (pt && POSE.has(k)) pt.add(k, v0, v1, at, d, f) };
    // a posição e o tamanho também movem o ponto de fuga e a escala em profundidade
    const twx = (k: string, v0: number, v1: number, d: number, f: Ease, at: number) => {
      tracked.add(k);
      if (k === 'z') { v0 -= th / 2; v1 -= th / 2 } tw([TS], k, v0, v1, d, f, at);
      if (nK && k === 'scale') R.add(nK, '--s3', v0, v1, at, d, f);
      if (nP && own && (k === 'x' || k === 'y')) R.add(nP, k === 'x' ? '--ox' : '--oy', v0, v1, at, d, f);
    };
    /** trechos entre os keyframes de uma propriedade */
    const keys = (a: any[], f: (v0: any, v1: any, d: number, ez: Ease, at: number) => void) => { for (let i = 0; i < a.length - 1; i++) { const d = a[i + 1].t - a[i].t, at = c.start + a[i].t; if (d > 0) f(a[i].v, a[i + 1].v, d, easeFn(a[i]), at) } };
    if (c.type === 'fx') {
      for (const k of Object.keys(SVGF)) SVGF[k].set(0).forEach(([q], i) => {
        const el = V.querySelector(`[data-f="${k}"]${q}`); if (!el) return;
        const n = new Node(el, false, { v: v => { const A = SVGF[k].set(+v)[i][1]; for (const a in A) el.setAttribute(a, String(A[a])) } }); n.set({ v: r0[k] });
        keys(c.kf[k] || [], (v0, v1, d, f, at) => R.add(n, 'v', v0, v1, at, d, f));
      });
      if (V.querySelector('.htP')) {
        const htB = V.querySelector('.htB')!, htP = V.querySelector('.htP')!, htC = V.querySelector('.htC')!, htO = V.querySelector('.htO')!;
        const htF = [V.querySelector('.htR')!, V.querySelector('.htG')!, V.querySelector('.htF')!];
        const st = { ht: +r0.ht || 0, htS: +r0.htS || 12, htCol: +r0.htCol || 0 }; let lastD = -1;
        const applyHt = () => {
          const q = halftoneParams(st.ht, st.htS, st.htCol, c.p.u);
          htB.setAttribute('stdDeviation', String(q.blur));
          if (q.tile !== lastD) {
            lastD = q.tile; const url = halftoneTile(Math.max(4, Math.round(q.tile)));
            htP.setAttribute('href', url); htP.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', url);
            htP.setAttribute('width', String(q.tile)); htP.setAttribute('height', String(q.tile));
          }
          for (const fn of htF) { fn.setAttribute('slope', String(q.slope)); fn.setAttribute('intercept', String(q.intercept)) }
          htC.setAttribute('k1', String(q.col)); htC.setAttribute('k3', String(+(1 - q.col).toFixed(4)));
          htO.setAttribute('k2', String(q.mix)); htO.setAttribute('k3', String(+(1 - q.mix).toFixed(4)));
        };
        const htN = new Node(htP, false, {
          ht: v => { st.ht = +v; applyHt() },
          htS: v => { st.htS = +v; applyHt() },
          htCol: v => { st.htCol = +v; applyHt() },
        });
        htN.set({ ht: st.ht, htS: st.htS, htCol: st.htCol }); applyHt();
        for (const k of ['ht', 'htS', 'htCol'] as const) keys(c.kf[k] || [], (v0, v1, d, f, at) => R.add(htN, k, v0, v1, at, d, f));
      }
      if (V.querySelector('.whR')) {
        const whF = [V.querySelector('.whR')!, V.querySelector('.whG')!, V.querySelector('.whB')!];
        const applyWh = (src: Record<string, any>) => {
          const wh = wheelsFrom(src);
          for (let i = 0; i < 3; i++) whF[i].setAttribute('tableValues', wh.active ? wheelTable(wh.lift[i], wh.gamma[i], wh.gain[i]) : '0 1');
        };
        applyWh(r0);
        if (WHEEL_KEYS.some(k => c.kf[k]?.length)) {
          let lastSig = '';
          R.step(aL - 1e-4, bL + 1e-4, t => {
            const lt = clamp(t - c.start, 0, c.dur), wp: Record<string, number> = {};
            let sig = '';
            for (const k of WHEEL_KEYS) { const v = +kv(c, k, lt) || 0; wp[k] = v; sig += v.toFixed(4) + ',' }
            if (sig === lastSig) return;
            lastSig = sig; applyWh(wp);
          });
        }
      }
      const hlT = V.querySelector('.hlT');
      if (hlT) {
        const [hlB, hlS, hlW, hlN] = ['.hlB', '.hlS', '.hlW', '.hlN'].map(q => V.querySelector(q)!); let was = '';
        const applyHl = (t: number) => {
          const lt = clamp(t - c.start, 0, c.dur), v = ['hal', 'halS', 'halT', 'halH'].map(k => +kv(c, k, lt)), sig = v.join(); if (sig === was) return; was = sig;
          const q = halationParams(v[0], v[1], v[2], v[3], c.p.u); hlT.setAttribute('tableValues', q.table);
          hlB.setAttribute('stdDeviation', String(q.wide)); hlS.setAttribute('stdDeviation', String(q.tight)); hlW.setAttribute('values', q.wideC); hlN.setAttribute('values', q.tightC);
        };
        applyHl(c.start); if (['hal', 'halS', 'halT', 'halH'].some(k => c.kf[k]?.length)) R.step(aL - 1e-4, bL + 1e-4, applyHl);
      }
      const fgA = V.querySelector('.fgA');
      if (fgA) {
        const I = [fgA, V.querySelector('.fgB')!], [fgO, fgC, fgX] = ['.fgO', '.fgC', '.fgX'].map(q => V.querySelector(q)!), live = ['fg', 'fgS', 'fgC', 'fgW'].some(k => c.kf[k]?.length); let was = '', tile = '';
        const least = (k: string) => Math.min(+p[k], ...(c.kf[k] || []).map(q => +q.v)), side = Math.max(1, Math.min(least('w'), least('h'))), top = Math.max(+p.fgS, ...(c.kf.fgS || []).map(q => +q.v));
        const applyFilm = (t: number) => {
          const lt = clamp(t - c.start, 0, c.dur), v = (k: string) => live ? +kv(c, k, lt) : +p[k], q = filmParams({ gauge: p.fgK, amount: v('fg'), size: v('fgS'), color: v('fgC'), fps: this.P.fps, weave: v('fgW'), top }, lt, Math.min(FW, FH) / 1080, side);
          const sig = live ? JSON.stringify(q) : String(q.f); if (sig === was) return; was = sig;
          const k = q.tile + '|' + q.at[0].n; if (k !== tile) { tile = k; I.forEach((el, i) => setHref(el, grainUrl(i, q.at[i].n, q.tile))) }
          q.at.forEach((a, i) => { const el = I[i]; el.setAttribute('x', String(a.x)); el.setAttribute('y', String(a.y)); el.setAttribute('width', String(a.w)); el.setAttribute('height', String(a.w)) });
          fgO.setAttribute('dx', String(q.dx)); fgO.setAttribute('dy', String(q.dy)); fgC.setAttribute('values', q.color); fgX.setAttribute('k3', String(q.amp)); fgX.setAttribute('k4', String(-q.amp / 2));
        };
        applyFilm(c.start); R.step(aL - 1e-4, bL + 1e-4, applyFilm);
      }
      const lek = V.querySelector<HTMLElement>('.lek');
      if (lek) { const applyLeak = (t: number) => { const lt = clamp(t - c.start, 0, c.dur); lek.style.background = leakCss(+kv(c, 'leak', lt) || 0, +kv(c, 'leakS', lt) || 0, lt) }; applyLeak(c.start); R.step(aL - 1e-4, bL + 1e-4, applyLeak) }
      // mapas de deslocamento gerados: turbulência, ondas, lente fisheye, vórtice e glitch em faixas
      const dpI = V.querySelector('.dpI'), dpM = V.querySelector('.dpM');
      const rpI = V.querySelector('.rpI'), rpM = V.querySelector('.rpM');
      const bgI = V.querySelector('.bgI'), bgM = V.querySelector('.bgM');
      const swI = V.querySelector('.swI'), swM = V.querySelector('.swM');
      const gdT = V.querySelector('.gdT'), gdM = V.querySelector('.gdM');
      const mzB = V.querySelector('.mzB'), mzI = V.querySelector('.mzI'), mzM = V.querySelector('.mzM');
      if (mzI) setHref(mzI, mosaicDispMap());
      if (dpI) setHref(dpI, turbDispMap(128));
      if (rpI) setHref(rpI, rippleDispMap(96));
      if (bgI) setHref(bgI, bulgeDispMap());
      if (swI) setHref(swI, swirlDispMap());
      if (dpM || rpM || bgM || swM || gdM || mzM) {
        let lastD = '';
        const U = c.p.u || 1, applyDisp = (t: number) => {
          const lt = clamp(t - c.start, 0, c.dur);
          const w = Math.max(1, this.val(V, 'width') || p.w), h = Math.max(1, this.val(V, 'height') || p.h), ref = Math.min(w, h);
          let sig = '';
          if (dpM && dpI) {
            const sc = Math.max(0, +kv(c, 'disp', lt) || 0), sz = clamp(+kv(c, 'dispS', lt) || 96, 16 * Math.min(1, U), 400 * Math.max(1, U)), sp = Math.max(0, +kv(c, 'dispSp', lt) || 0);
            const ox = ((lt * sp * sz * 0.35) % sz + sz) % sz, oy = ((lt * sp * sz * 0.21) % sz + sz) % sz;
            sig += `d:${sc.toFixed(2)},${sz.toFixed(1)},${ox.toFixed(1)},${oy.toFixed(1)}|`;
            dpM.setAttribute('scale', sc.toFixed(2));
            dpI.setAttribute('width', sz.toFixed(1)); dpI.setAttribute('height', sz.toFixed(1));
            dpI.setAttribute('x', ox.toFixed(1)); dpI.setAttribute('y', oy.toFixed(1));
          }
          if (rpM && rpI) {
            const sc = Math.max(0, +kv(c, 'rip', lt) || 0), sz = clamp(+kv(c, 'ripS', lt) || 64, 16 * Math.min(1, U), 256 * Math.max(1, U)), sp = Math.max(0, +kv(c, 'ripSp', lt) || 0);
            const ox = ((lt * sp * sz * 0.45) % sz + sz) % sz, oy = ((lt * sp * sz * 0.72) % sz + sz) % sz;
            sig += `r:${sc.toFixed(2)},${sz.toFixed(1)},${ox.toFixed(1)},${oy.toFixed(1)}|`;
            rpM.setAttribute('scale', sc.toFixed(2));
            rpI.setAttribute('width', sz.toFixed(1)); rpI.setAttribute('height', sz.toFixed(1));
            rpI.setAttribute('x', ox.toFixed(1)); rpI.setAttribute('y', oy.toFixed(1));
          }
          if (bgM && bgI) {
            const b = clamp(+kv(c, 'bulge', lt) || 0, -1, 1);
            const sc = b * ref * 0.48;
            sig += `b:${sc.toFixed(2)},${w.toFixed(0)}x${h.toFixed(0)}|`;
            bgI.setAttribute('width', w.toFixed(1)); bgI.setAttribute('height', h.toFixed(1));
            bgM.setAttribute('scale', sc.toFixed(2));
          }
          if (swM && swI) {
            const s = clamp(+kv(c, 'swirl', lt) || 0, -1, 1);
            const sc = s * ref * 0.72;
            sig += `s:${sc.toFixed(2)},${w.toFixed(0)}x${h.toFixed(0)}|`;
            swI.setAttribute('width', w.toFixed(1)); swI.setAttribute('height', h.toFixed(1));
            swM.setAttribute('scale', sc.toFixed(2));
          }
          if (gdM && gdT) {
            const sc = Math.max(0, +kv(c, 'gDisp', lt) || 0), rate = clamp(+kv(c, 'gDispS', lt) || 12, 1, 30);
            const seed = 1 + (Math.floor(lt * rate) % 997);
            const f0 = (16 / h * U).toFixed(5), fy = U === 1 ? f0 : String(+f0 / U); // o mesmo sorteio de faixas em qualquer tamanho
            sig += `g:${sc.toFixed(2)},${seed},${fy}|`;
            gdT.setAttribute('baseFrequency', `${0.00015 / U} ${fy}`);
            gdT.setAttribute('seed', String(seed));
            gdM.setAttribute('scale', (sc * 2).toFixed(2));
          }
          if (mzM && mzI && mzB) {
            const v = +kv(c, 'mos', lt) || 0, sz = Math.max(2, v), k = v >= 2 ? 1 : 0; // abaixo de 2 px não há o que ver
            mzB.setAttribute('stdDeviation', (sz * .3 * k).toFixed(2));
            mzI.setAttribute('width', sz.toFixed(2)); mzI.setAttribute('height', sz.toFixed(2));
            mzM.setAttribute('scale', (sz * k).toFixed(2));
          }
          lastD = sig; void lastD;
        };
        applyDisp(c.start);
        R.step(aL - 1e-4, bL + 1e-4, applyDisp);
      }
      if (V.querySelector('.grn')) { const n = Math.max(1, Math.round(c.dur * 24)); R.add(nV, '--gx', 0, n, c.start, c.dur, steps(n)) } // o grão troca 24 vezes por segundo
    }
    const tgtOf = (q: string) => q === '--pp' ? (nP ? [nP] : []) : q === 'opacity' ? OP : FV.has(q) ? [FL] : S;
    if (pt) for (const pp of MASKK) keys(c.kf[pp] || [], (v0, v1, d, f, at) => pt.add(pp, v0, v1, at, d, f));
    for (const [pp, a] of Object.entries(c.kf)) {
      if (!a.length || !G[pp] || (c.type === 'null' && !XF.has(pp)) || ((tx || c.type === 'nest') && (pp === 'w' || pp === 'h')) || (!tx && pp === 'size')) continue;
      const T = tgtOf(G[pp]); if (T.length) keys(a, (v0, v1, d, f, at) => XF.has(pp) ? twx(G[pp], v0, v1, d, f, at) : tw(T, G[pp], v0, v1, d, f, at));
    }
    // presets de entrada e saída
    const W = FW, H = FH;
    for (const isIn of [true, false]) {
      const A = isIn ? c.inA : c.outA; if (A.k === 'none' || TEXT_ONLY_PRESETS.has(A.k)) continue;
      const d = Math.min(A.d, c.dur), at = isIn ? c.start : c.start + c.dur - d, r = raw(c, isIn ? 0 : c.dur);
      if (A.k === 'wipe') { for (const n of S) R.add(n, 'wipe', isIn ? 100 : 0, isIn ? 0 : 100, at, d, isIn ? powOut(3) : powIn(3)); continue }
      const soft = powOut(4), F = ({
        fade: [{ opacity: 0 }, EF.linear], pop: [{ scale: 0 }, EF.back], quickPop: [{ scale: r.scale * .72 }, quickPopEase], zoom: [{ scale: r.scale * .6, opacity: 0 }, soft],
        blurIn: [{ '--blur': 24 * (c.p.u || 1), opacity: 0 }, powOut(3)],
        slideL: [{ x: r.x - W * .25, opacity: 0 }, soft], slideR: [{ x: r.x + W * .25, opacity: 0 }, soft],
        slideU: [{ y: r.y + H * .25, opacity: 0 }, soft], slideD: [{ y: r.y - H * .25, opacity: 0 }, soft],
        bounce: [{ y: r.y - H * .3 }, EF.bounce], spin: [{ rotation: r.rot - 180, scale: 0 }, soft],
        flipY: [{ rotationY: r.ry - 100, opacity: 0 }, soft], flipX: [{ rotationX: r.rx + 100, opacity: 0 }, soft],
        depth: [{ z: r.z - 2400 * (c.p.u || 1), opacity: 0 }, soft],
      } as Record<string, [Record<string, number>, Ease]>)[A.k];
      if (!F) continue;
      const RV: any = { opacity: r.op, scale: r.scale, x: r.x, y: r.y, rotation: r.rot, '--blur': r.blur, rotationX: r.rx, rotationY: r.ry, z: r.z }, f = isIn ? F[1] : flip(F[1]);
      for (const [q, v] of Object.entries(F[0])) {
        const v0 = isIn ? v : RV[q], v1 = isIn ? RV[q] : v, flat = q === 'opacity' || q === '--blur';
        if (!flat) twx(q, v0, v1, d, f, at); else if (c.type !== 'null') tw(tgtOf(q), q, v0, v1, d, f, at);
      }
    }
    // animações exclusivas de texto: entrada/saída por letra ou palavra, loop contínuo e ritmo por palavra
    if (tx && hasTextAnim(c)) {
      const U = c.p.u || 1, split = textSplitMode(c), inK = c.inA.k, outK = c.outA.k;
      const inD = Math.min(c.inA.d, c.dur), outD = Math.min(c.outA.d, c.dur);
      const inWhole = TEXT_WHOLE_IO.has(inK), outWhole = TEXT_WHOLE_IO.has(outK);
      const inWord = TEXT_WORD_IO.has(inK), outWord = TEXT_WORD_IO.has(outK);
      const inChar = TEXT_CHAR_IO.has(inK), outChar = TEXT_CHAR_IO.has(outK);
      const loopK = p.txLoop || '', charLoop = TEXT_CHAR_LOOPS.has(loopK), wdK = p.wdAnim || '';
      const layers = S.map(({ el }, li) => ({
        front: li === 0,
        txt: el.querySelector<HTMLElement>('.txt'),
        bg: el.querySelector<HTMLElement>('.tbo'),
        bws: wdK === 'single' ? [...el.querySelectorAll<HTMLElement>('.tbt > .bw')] : [],
        wds: [...el.querySelectorAll<HTMLElement>('.wd')],
        chs: [...el.querySelectorAll<HTMLElement>('.ch')],
      }));
      const wordTexts = layers[0]?.wds.map(w => w.textContent || '') || [];
      const timings = wdK && wordTexts.length ? wordTimings(c, wordTexts) : [];
      const wdCol = p.wdCol || '#ffd23f', wdBg = p.wdBg || '#875bff', wdS = +p.wdS || 1;
      const loopS = +p.txLoopS || 1, loopA = +(p.txLoopA ?? 1), neonCol = p.fill || '#ffffff';
      R.step(aL - 1e-4, bL + 1e-4, t => {
        const lt = clamp(t - c.start, 0, c.dur);
        const inU = inD > 1e-6 && lt < inD ? lt / inD : 1;
        const outStart = Math.max(0, c.dur - outD);
        const outU = outD > 1e-6 && lt > outStart ? (lt - outStart) / outD : 0;
        const lp = loopK && !charLoop ? textLoopAt(loopK, lt, loopS, loopA) : null;
        const wi = inWhole && inU < 1 ? wholeIO(inK, inU, true) : null;
        const wo = outWhole && outU > 0 ? wholeIO(outK, outU, false) : null;

        for (const L of layers) {
          if (L.txt && (lp || inWhole || outWhole)) {
            const dx = ((lp?.dx || 0) + (wi?.dx || 0) + (wo?.dx || 0)) * U;
            const dy = (lp?.dy || 0) * U, sc = lp?.s ?? 1, rot = lp?.rot || 0, skew = (wi?.skew || 0) + (wo?.skew || 0);
            const op = (lp?.op ?? 1) * (wi?.op ?? 1) * (wo?.op ?? 1);
            const lsEm = (wi?.lsEm || 0) + (wo?.lsEm || 0);
            const bl = ((wi?.blur || 0) + (wo?.blur || 0)) * U;
            const trs: string[] = [];
            if (Math.abs(dx) > .02 || Math.abs(dy) > .02) trs.push(`translate(${dx.toFixed(2)}px,${dy.toFixed(2)}px)`);
            if (Math.abs(rot) > .02) trs.push(`rotate(${rot.toFixed(2)}deg)`);
            if (Math.abs(skew) > .02) trs.push(`skewX(${skew.toFixed(2)}deg)`);
            if (Math.abs(sc - 1) > 1e-3) trs.push(`scale(${sc.toFixed(4)})`);
            L.txt.style.transform = trs.join(' ');
            L.txt.style.opacity = op < .999 ? op.toFixed(4) : '';
            L.txt.style.letterSpacing = Math.abs(lsEm) > 1e-3 ? `calc(var(--ls,0)*1px + ${lsEm.toFixed(4)}em)` : '';
            const fs: string[] = [];
            if (bl > .05) fs.push(`blur(${bl.toFixed(2)}px)`);
            if (L.front && lp && lp.glow > .2) fs.push(`drop-shadow(0 0 ${(lp.glow * U).toFixed(1)}px ${neonCol})`);
            if (L.front && lp && Math.abs(lp.hue) > .1) fs.push(`hue-rotate(${lp.hue.toFixed(1)}deg)`);
            L.txt.style.filter = fs.join(' ');
            if (L.bg) { L.bg.style.transform = L.txt.style.transform; L.bg.style.letterSpacing = L.txt.style.letterSpacing; L.bg.style.filter = bl > .05 ? `blur(${bl.toFixed(2)}px)` : '' }
          }
          if (L.bg) { // letras e palavras entram uma a uma: a caixa aparece e some depressa junto com elas, em vez de ficar vazia
            let op = p.tbgA * (lp?.op ?? 1) * (wi?.op ?? 1) * (wo?.op ?? 1);
            if ((inWord || inChar) && inU < 1) op *= clamp(lt / Math.min(inD, .15), 0, 1);
            if ((outWord || outChar) && outU > 0) op *= clamp((c.dur - lt) / Math.min(outD, .15), 0, 1);
            if (wdK === 'single' && !timings.some(q => wordPoseAt(wdK, lt, q[0], q[1], wdS, wdCol, wdBg)?.show)) op = 0;
            L.bg.style.opacity = op.toFixed(4);
          }
          if (L.wds.length && (inWord || outWord || wdK)) {
            const n = L.wds.length;
            for (let i = 0; i < n; i++) {
              const el = L.wds[i];
              const pi = inWord && inU < 1 ? unitIO(inK, inU, true, i, n) : null;
              const po = outWord && outU > 0 ? unitIO(outK, outU, false, i, n) : null;
              const wp = wdK && timings[i] ? wordPoseAt(wdK, lt, timings[i][0], timings[i][1], wdS, wdCol, wdBg) : null;
              if (wdK === 'single') { el.style.display = wp?.show ? 'inline-block' : 'none'; if (L.bws[i]) L.bws[i].style.display = el.style.display }
              const op = (pi?.op ?? 1) * (po?.op ?? 1) * (wp?.op ?? 1);
              const dy = (pi?.dy || 0) + (po?.dy || 0) + (wp?.dy || 0);
              const sc = (pi?.s ?? 1) * (po?.s ?? 1) * (wp?.s ?? 1);
              const rot = (pi?.rot || 0) + (po?.rot || 0);
              const bl = ((pi?.blur || 0) + (po?.blur || 0)) * U;
              const trs: string[] = [];
              if (Math.abs(dy) > 1e-3) trs.push(`translateY(${dy.toFixed(4)}em)`);
              if (Math.abs(rot) > .02) trs.push(`rotate(${rot.toFixed(2)}deg)`);
              if (Math.abs(sc - 1) > 1e-3) trs.push(`scale(${sc.toFixed(4)})`);
              el.style.transform = trs.join(' ');
              el.style.opacity = op < .999 ? op.toFixed(4) : '';
              el.style.filter = bl > .05 ? `blur(${bl.toFixed(2)}px)` : '';
              if (L.front && wp) {
                el.style.color = wp.color || '';
                (el.style as any).webkitTextFillColor = wp.color || '';
                el.style.background = wp.bg || '';
                el.style.borderRadius = wp.bg ? '.14em' : '';
                el.style.boxShadow = wp.bg ? `0 0 0 .14em ${wp.bg}` : wp.underline ? `inset 0 -.11em 0 0 ${wp.underline}` : '';
                el.style.textShadow = (wp.glow && U !== 1 ? wp.glow.replace(/(\d+)px/g, (_, n) => +n * U + 'px') : wp.glow) || '';
              }
            }
          }
          if (split === 'char' && L.chs.length && (inChar || outChar || charLoop)) {
            const n = L.chs.length;
            for (let i = 0; i < n; i++) {
              const el = L.chs[i];
              const pi = inChar && inU < 1 ? unitIO(inK, inU, true, i, n) : null;
              const po = outChar && outU > 0 ? unitIO(outK, outU, false, i, n) : null;
              const cl = charLoop ? charLoopAt(loopK, lt, loopS, loopA, i) : null;
              const op = (pi?.op ?? 1) * (po?.op ?? 1);
              const dy = (pi?.dy || 0) + (po?.dy || 0) + (cl?.dy || 0);
              const sc = (pi?.s ?? 1) * (po?.s ?? 1) * (cl?.s ?? 1);
              const rot = (pi?.rot || 0) + (po?.rot || 0) + (cl?.rot || 0);
              const bl = ((pi?.blur || 0) + (po?.blur || 0)) * U;
              const trs: string[] = [];
              if (Math.abs(dy) > 1e-3) trs.push(`translateY(${dy.toFixed(4)}em)`);
              if (Math.abs(rot) > .02) trs.push(`rotate(${rot.toFixed(2)}deg)`);
              if (Math.abs(sc - 1) > 1e-3) trs.push(`scale(${sc.toFixed(4)})`);
              el.style.transform = trs.join(' ');
              el.style.opacity = op < .999 ? op.toFixed(4) : '';
              el.style.filter = bl > .05 ? `blur(${bl.toFixed(2)}px)` : '';
            }
          }
        }
      });
    }
    // o número vale o clipe inteiro: antes e depois da janela ele fica parado no começo ou no fim
    if (tx && p.num) R.step(aL, bL, t => {
      const s = countText(c, t - c.start);
      const sp = V.querySelector('.txt'); if (sp && sp.textContent !== s) { sp.textContent = s; const b = V.querySelector('.tbg'); if (b) fillBack(b, c, s) }
    });
    // cintilação de luminância: determinística pelo instante local, sem brigar com o controle de brilho
    if ((p.flk > 0 || c.kf.flk?.length) && c.type !== 'null') {
      FL.set({ '--flk': flickerBright(c, 0) });
      R.step(aL, bL, t => FL.put('--flk', flickerBright(c, t - c.start)));
    } else FL.set({ '--flk': 1 });
    // o tremor soma no mesmo transform de x, y e rotação. O do clipe é o dele; o da camada de efeito vem das pistas de cima
    if ((c.type !== 'fx' && p.skOn && canShake(c.type)) || hasLayerShake(P, c)) R.stepLive(aL, bL, t => {
      const s = clipShake(P, c, t);
      TS.nudge(s ? s.x : 0, s ? s.y : 0, s ? s.r : 0); TS.flush();
    });
    // texto em caminho: atualiza deslocamento, curvatura, tamanho, cor e contador ao longo do tempo
    if (tx && p.tPath) {
      const tpPath = V.querySelector('.tp-path'), tpTxt = V.querySelector('.tp-txt'), tpTp = V.querySelector('.tp-tp');
      const pw = Math.max(40, +p.tPathW || 720), ph = Math.max(40, +p.tPathH || 320);
      const baseOff = p.align === 'left' ? 0 : p.align === 'right' ? 100 : 50;
      let lastTp = '';
      if (tpPath && tpTxt && tpTp) {
        const applyTp = (t: number) => {
          const lt = clamp(t - c.start, 0, c.dur);
          const off = +kv(c, 'tPathOff', lt) || 0, bend = +kv(c, 'tPathBend', lt) || 0;
          const sz = Math.max(1, this.val(V, 'fontSize') || p.size), ls = this.val(V, '--ls') || 0;
          const col1 = this.str(V, '--c1', p.fill);
          const txtStr = p.num ? countText(c, lt) : '';
          const sig = `${off.toFixed(2)}|${bend.toFixed(2)}|${sz.toFixed(2)}|${ls.toFixed(2)}|${p.ftype === 'solid' ? col1 : ''}|${txtStr}`;
          if (sig === lastTp) return;
          lastTp = sig;
          tpTp.setAttribute('startOffset', `${(baseOff + off).toFixed(2)}%`);
          if (p.tPath === 'arc' || p.tPath === 'wave') tpPath.setAttribute('d', textPathD(p.tPath, pw, ph, bend, !!p.tPathFlip, p.tPathData));
          tpTxt.setAttribute('font-size', sz.toFixed(2));
          tpTxt.setAttribute('letter-spacing', ls.toFixed(2));
          if (p.ftype === 'solid') tpTxt.setAttribute('fill', col1);
          if (p.num) tpTp.textContent = p.upper ? txtStr.toUpperCase() : txtStr;
        };
        applyTp(c.start);
        R.step(aL - 1e-4, bL + 1e-4, applyTp);
      }
    }
    // repetidor de formas: aplica as matrizes cumulativas e opacidade nas cópias .rep-i
    if (SHAPES.has(c.type) && (+p.repN || 1) > 1) {
      const items = [...V.querySelectorAll<HTMLElement>('.rep-i')];
      if (items.length) {
        let lastRep = '';
        const applyRep = (t: number) => {
          const lt = clamp(t - c.start, 0, c.dur);
          const rx = +kv(c, 'repX', lt) || 0, ry = +kv(c, 'repY', lt) || 0, rr = +kv(c, 'repRot', lt) || 0;
          const rs = clamp(+kv(c, 'repSc', lt) || 1, 0.1, 3), ro = clamp(+(kv(c, 'repOp', lt) ?? 1), 0, 1);
          const sig = `${rx.toFixed(2)},${ry.toFixed(2)},${rr.toFixed(2)},${rs.toFixed(4)},${ro.toFixed(4)}`;
          if (sig === lastRep) return;
          lastRep = sig;
          const steps2 = repeaterSteps(items.length + 1, rx, ry, rr, rs, ro);
          for (let i = 0; i < items.length; i++) {
            const st = steps2[i]; if (!st) continue;
            items[i].style.transform = `matrix(${st.m.map(v => +v.toFixed(5)).join(',')})`;
            items[i].style.opacity = st.op.toFixed(4);
          }
        };
        applyRep(c.start);
        R.step(aL - 1e-4, bL + 1e-4, applyRep);
      }
    }
    // animação procedural (comportamentos empilháveis + expressões matemáticas seguras, 100% determinístico)
    const hasProc = !!c.proc?.some(i => i.on !== false);
    const exprEnt = c.expr ? Object.entries(c.expr).filter(([, s]) => !!s.trim()) : [];
    if (hasProc || exprEnt.length) {
      const fps = P.fps || 30;
      const baseOf = (prop: string, g: string, n: Node, lt: number) => tracked.has(g) ? n.num(g) : (+kv(c, prop, lt) || 0);
      R.step(aL - 1e-4, bL + 1e-4, t => {
        const lt = clamp(t - c.start, 0, c.dur);
        const pd = hasProc ? evalProc(c.proc, lt) : { dx: 0, dy: 0, drot: 0, scaleMul: 1, opMul: 1 };
        let x = baseOf('x', 'x', TS, lt) + pd.dx;
        let y = baseOf('y', 'y', TS, lt) + pd.dy;
        let rot = baseOf('rot', 'rotation', TS, lt) + pd.drot;
        let sc = Math.max(0.001, baseOf('scale', 'scale', TS, lt) * pd.scaleMul);
        let op = clamp(baseOf('op', 'opacity', OP[0], lt) * pd.opMul, 0, 1);
        let rx = d3 ? baseOf('rx', 'rotationX', TS, lt) : 0;
        let ry = d3 ? baseOf('ry', 'rotationY', TS, lt) : 0;
        let z = d3 ? baseOf('z', 'z', TS, lt) + th / 2 : 0;
        let bl = baseOf('blur', '--blur', FL, lt);
        const env = { t: lt, T: t, dur: c.dur, fps, val: 0, p: c.dur > 1e-6 ? lt / c.dur : 0, w: FW, h: FH };
        for (const [k, src] of exprEnt) {
          if (k === 'x') { env.val = x; x = evalExpr(src, env) }
          else if (k === 'y') { env.val = y; y = evalExpr(src, env) }
          else if (k === 'rot') { env.val = rot; rot = evalExpr(src, env) }
          else if (k === 'scale') { env.val = sc; sc = Math.max(0.001, evalExpr(src, env)) }
          else if (k === 'op') { env.val = op; op = clamp(evalExpr(src, env), 0, 1) }
          else if (k === 'rx' && d3) { env.val = rx; rx = evalExpr(src, env) }
          else if (k === 'ry' && d3) { env.val = ry; ry = evalExpr(src, env) }
          else if (k === 'z' && d3) { env.val = z; z = evalExpr(src, env) }
          else if (k === 'blur') { env.val = bl; bl = Math.max(0, evalExpr(src, env)) }
        }
        TS.put('x', x); TS.put('y', y); TS.put('rotation', rot); TS.put('scale', sc);
        if (d3) { TS.put('rotationX', rx); TS.put('rotationY', ry); TS.put('z', z - th / 2) }
        TS.flush();
        if (nK) nK.put('--s3', sc);
        if (nP && own) { nP.put('--ox', x); nP.put('--oy', y) }
        for (const n of OP) n.put('opacity', op);
        if (c.expr?.blur) FL.put('--blur', bl);
      });
    }
    // corner pin: aplica homografia projetiva de 4 cantos em .cpin (animável via keyframes)
    if (e.pin) {
      const pinEl = e.pin; let lastPin = '';
      const applyPin = (t: number) => {
        const lt = clamp(t - c.start, 0, c.dur);
        const w = Math.max(1, tx ? (V.offsetWidth || p.size) : this.val(V, 'width'));
        const h = Math.max(1, tx ? (V.offsetHeight || p.size * (p.lh || 1.2)) : this.val(V, 'height'));
        const pv: Record<string, number> = {};
        for (const k of PIN_KEYS) pv[k] = +kv(c, k, lt) || 0;
        const css = cornerPinCSS(w, h, pv);
        if (css !== lastPin) { lastPin = css; pinEl.style.transform = css }
      };
      applyPin(c.start);
      R.step(aL - 1e-4, bL + 1e-4, applyPin);
    }
  }

  /** atualiza o SVG <mask> do track matte de um clipe a partir dos clipes ativos na pista de vídeo fonte */
  private drawTrackMatte(e: Entry, t: number, force = false) {
    const tm = e.tm; if (!tm) return;
    const c = e.c, tr = c.p.tmTrack, up = c.up?.id || '';
    const mode = c.p.tmMode || '', inv = mode === 'alphaInv' || mode === 'lumaInv';
    tm.bg.setAttribute('fill', inv ? '#ffffff' : '#000000');
    if (!(tr >= 0) || tr === c.track) { tm.g.innerHTML = ''; tm.sig = ''; return }
    const srcs: { src: Clip; srcE: Entry }[] = [];
    for (const o of this.P.clips) {
      if (o.id === c.id || isA(o) || o.track !== tr || (o.up?.id || '') !== up || o.type === 'null' || o.type === 'fx') continue;
      if (marked(this.P, o, 'off')) continue;
      const [sa, sb] = this.spanOf(o);
      if (t < sa - 1e-5 || t >= sb - 1e-5) continue;
      const oe = this.els.get(o.id); if (oe) srcs.push({ src: o, srcE: oe });
    }
    if (!srcs.length) {
      if (tm.sig !== 'off:' + mode) { tm.g.innerHTML = ''; tm.sig = 'off:' + mode }
      return;
    }
    const defsParts: string[] = [], bodyParts: string[] = [], sigParts: string[] = [mode];
    let hasCv = false;
    for (let idx = 0; idx < srcs.length; idx++) {
      const { src, srcE } = srcs[idx];
      const wSrc = this.world(src); if (!wSrc) continue;
      const w = Math.max(1, wSrc.w), h = Math.max(1, wSrc.h), op = clamp(wSrc.op, 0, 1);
      const xf = `translate(${wSrc.x.toFixed(2)} ${wSrc.y.toFixed(2)}) rotate(${wSrc.rot.toFixed(3)}) scale(${wSrc.scale.toFixed(4)})`;
      const sp = src.p, c1 = this.str(srcE.V, '--c1', sp.fill), c2 = this.str(srcE.V, '--c2', sp.fill2), c3 = this.str(srcE.V, '--c3', sp.fill3);
      const ang = this.val(srcE.V, '--ang') || sp.ang || 0;
      const gid = `tmg_${c.id}_${idx}`, cid = `tmc_${c.id}_${idx}`;
      const mkGrad = () => {
        if (sp.ftype === 'solid') return { def: '', fill: c1 };
        const stops = sp.use3
          ? `<stop offset="0%" stop-color="${c1}"/><stop offset="50%" stop-color="${c3}"/><stop offset="100%" stop-color="${c2}"/>`
          : `<stop offset="0%" stop-color="${c1}"/><stop offset="100%" stop-color="${c2}"/>`;
        if (sp.ftype === 'radial') return { def: `<radialGradient id="${gid}" cx="50%" cy="50%" r="50%">${stops}</radialGradient>`, fill: `url(#${gid})` };
        const radA = (ang - 90) * Math.PI / 180, dx = Math.cos(radA) * 50, dy = Math.sin(radA) * 50;
        return { def: `<linearGradient id="${gid}" x1="${(50 - dx).toFixed(1)}%" y1="${(50 - dy).toFixed(1)}%" x2="${(50 + dx).toFixed(1)}%" y2="${(50 + dy).toFixed(1)}%">${stops}</linearGradient>`, fill: `url(#${gid})` };
      };
      if (SHAPES.has(src.type)) {
        const d = pathD(shapePath(src, w, h)), grad = mkGrad();
        const sw = +sp.sw || 0, stc = /^#[0-9a-f]{3,8}$/i.test(sp.stroke) ? sp.stroke : '#ffffff';
        sigParts.push(`sh|${src.id}|${xf}|${w.toFixed(1)},${h.toFixed(1)}|${op.toFixed(3)}|${d}|${grad.def}|${grad.fill}|${sw}|${stc}|${sp.nofill ? 1 : 0}`);
        if (grad.def) defsParts.push(grad.def);
        const nofill = src.type === 'path' && sp.nofill;
        bodyParts.push(`<g transform="${xf} translate(${(-w / 2).toFixed(2)} ${(-h / 2).toFixed(2)})" opacity="${op.toFixed(4)}"><path d="${d}" transform="scale(${w.toFixed(2)} ${h.toFixed(2)})" fill="${nofill ? 'none' : grad.fill}"${sw > 0 ? ` stroke="${stc}" stroke-width="${sw}" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"` : ''}/></g>`);
      } else if (src.type === 'text') {
        const rawT = sp.num ? countText(src, this.held(src, t) - src.start) : fillText(this.P, String(sp.text), this.opts.row);
        const text = sp.upper ? rawT.toUpperCase() : rawT;
        const sz = Math.max(1, this.val(srcE.V, 'fontSize') || sp.size), lh = sp.lh || 1.2, ls = this.val(srcE.V, '--ls') || 0;
        const grad = mkGrad(), lines = text.split('\n'), anchor = sp.align === 'left' ? 'start' : sp.align === 'right' ? 'end' : 'middle';
        const ax = sp.align === 'left' ? -w / 2 : sp.align === 'right' ? w / 2 : 0;
        const sw = +sp.sw || 0, stc = /^#[0-9a-f]{3,8}$/i.test(sp.stroke) ? sp.stroke : '#ffffff';
        const back = hasBack(src) ? `<g opacity="${(+srcE.V.querySelector<HTMLElement>('.tbo')!.style.opacity).toFixed(4)}" fill="${sp.tbgC}"><path transform="translate(${(-w / 2).toFixed(2)} ${(-h / 2).toFixed(2)}) scale(${sz.toFixed(3)})" d="${backPath(srcE.V, sp)}"/></g>` : '';
        sigParts.push(`tx|${src.id}|${xf}|${w.toFixed(1)},${h.toFixed(1)}|${op.toFixed(3)}|${text}|${sp.font}|${sp.weight}|${sp.ital}|${sz.toFixed(1)}|${lh}|${ls.toFixed(1)}|${grad.def}|${grad.fill}|${sw}|${stc}|${back}`);
        if (grad.def) defsParts.push(grad.def);
        const lineH = sz * lh, y0 = -((lines.length - 1) * lineH) / 2;
        const tspans = lines.map((ln, i) => `<tspan x="${ax.toFixed(1)}" y="${(y0 + i * lineH).toFixed(1)}" dominant-baseline="central">${escXml(ln || ' ')}</tspan>`).join('');
        bodyParts.push(`<g transform="${xf}" opacity="${op.toFixed(4)}">${back}<text font-family="${escXml(sp.font)}, system-ui, sans-serif" font-weight="${sp.weight}"${sp.ital ? ' font-style="italic"' : ''} font-size="${sz.toFixed(2)}" letter-spacing="${ls.toFixed(2)}" text-anchor="${anchor}" fill="${grad.fill}"${sw > 0 ? ` stroke="${stc}" stroke-width="${sw}" paint-order="stroke fill"` : ''}>${tspans}</text></g>`);
      } else if (isMedia(src)) {
        const sz = this.srcSize(srcE), box = cropPlace(sp.fit || 'cover', w, h, sz.w, sz.h, cropRect(sp), lookAt(src, this.held(src, t) - src.start)), fl = flipAt(sp, box);
        const rad = Math.max(0, this.val(srcE.V, '--rad') || sp.rad || 0);
        let href = '';
        if (srcE.cv && srcE.cv.width > 0 && srcE.cv.height > 0) {
          hasCv = true;
          const maxD = this.opts.canvas ? Math.max(srcE.cv.width, srcE.cv.height) : 640;
          const sc = Math.min(1, maxD / Math.max(srcE.cv.width, srcE.cv.height));
          const cw = Math.max(1, Math.round(srcE.cv.width * sc)), ch = Math.max(1, Math.round(srcE.cv.height * sc));
          if (!tm.cv) tm.cv = document.createElement('canvas');
          if (tm.cv.width !== cw || tm.cv.height !== ch) { tm.cv.width = cw; tm.cv.height = ch }
          const ctx = tm.cv.getContext('2d');
          if (ctx) { ctx.clearRect(0, 0, cw, ch); ctx.drawImage(srcE.cv, 0, 0, cw, ch); href = tm.cv.toDataURL('image/png') }
        } else {
          const im = (srcE.img || srcE.V.querySelector('img')) as HTMLImageElement | null;
          if (im?.src) href = im.src;
        }
        if (!href) continue;
        sigParts.push(`md|${src.id}|${xf}|${w.toFixed(1)},${h.toFixed(1)}|${op.toFixed(3)}|${rad.toFixed(1)}|${box.x.toFixed(1)},${box.y.toFixed(1)},${box.w.toFixed(1)},${box.h.toFixed(1)}|${sp.flipX},${sp.flipY}|${srcE.cv ? 'cv' : href}`);
        defsParts.push(`<clipPath id="${cid}"><rect x="0" y="0" width="${w.toFixed(2)}" height="${h.toFixed(2)}" rx="${rad.toFixed(2)}"/></clipPath>`);
        bodyParts.push(`<g transform="${xf} translate(${(-w / 2).toFixed(2)} ${(-h / 2).toFixed(2)})" opacity="${op.toFixed(4)}" clip-path="url(#${cid})"><image href="${escXml(href)}" x="${box.x.toFixed(2)}" y="${box.y.toFixed(2)}" width="${box.w.toFixed(2)}" height="${box.h.toFixed(2)}"${fl ? ` transform="matrix(${fl.join(' ')})"` : ''} preserveAspectRatio="none"/></g>`);
      }
    }
    const sig = sigParts.join('||');
    if (!force && !hasCv && tm.sig === sig) return;
    tm.sig = sig;
    for (const el of [...tm.defs.querySelectorAll(`[id^="tmg_${c.id}_"], [id^="tmc_${c.id}_"]`)]) el.remove();
    if (defsParts.length) tm.defs.insertAdjacentHTML('beforeend', defsParts.join(''));
    tm.g.innerHTML = bodyParts.join('');
  }

  /** desenha o volume 3D extrudado de um clipe no seu canvas WebGL2 compartilhado */
  private draw3D(e: Entry) {
    const x3d = e.x3d; if (!x3d) return;
    const c = e.c, [a, b] = this.spanOf(c);
    const show = !marked(this.P, c, 'off') && this.t >= a - 1e-5 && this.t < b - 1e-5;
    x3d.style.visibility = show ? 'inherit' : 'hidden';
    if (!show) return;
    const [FW, FH] = c.fr || [this.P.W, this.P.H];
    const pv = this.els.get(topOf(this.P, c).id)?.pv;
    const v = (p: string, d: number) => { const n = pv ? this.val(pv, p) : d; return isFinite(n) ? n : d };
    const cam = { FW, FH, pp: Math.max(60, v('--pp', 1400)), ox: v('--ox', FW / 2), oy: v('--oy', FH / 2) };
    const tx = c.type === 'text';
    const w = Math.max(1, tx ? (e.V.offsetWidth || c.p.size) : this.val(e.V, 'width'));
    const h = Math.max(1, tx ? (e.V.offsetHeight || c.p.size * (c.p.lh || 1.2)) : this.val(e.V, 'height'));
    let text: string | undefined;
    if (tx) {
      if (c.p.num) text = countText(c, this.held(c, this.t) - c.start);
      else if (c.p.wdAnim === 'single') text = [...e.V.querySelectorAll<HTMLElement>('.wd')].filter(el => el.style.display !== 'none').map(el => el.textContent || '').join(' ');
      else text = fillText(this.P, String(c.p.text), this.opts.row);
    }
    let mediaSrc: HTMLCanvasElement | HTMLImageElement | null = null, srcW = 0, srcH = 0;
    if (isMedia(c)) {
      const sz = this.srcSize(e); srcW = sz.w; srcH = sz.h;
      mediaSrc = e.cv || e.img || (e.V.querySelector('img') as HTMLImageElement | null);
    }
    this.ext3d ||= new Extrude3D();
    this.ext3d.draw({
      c, target: x3d, w, h, mCenter: this.center3D(c), cam,
      live: {
        fill: this.str(e.V, '--c1', c.p.fill),
        fill2: this.str(e.V, '--c2', c.p.fill2),
        fill3: this.str(e.V, '--c3', c.p.fill3),
        ang: this.val(e.V, '--ang'),
        rad: this.val(e.V, '--rad'),
        ls: this.val(e.V, '--ls'),
        size: tx ? (this.val(e.V, 'fontSize') || c.p.size) : c.p.size,
        wipe: this.val(e.V, 'wipe'),
      },
      text, mediaSrc, srcW, srcH, fontRev: this.fontRev,
    });
  }

  applyFonts() {
    const P = this.P;
    const fams = P.clips.filter(c => c.type === 'text').map(c => c.p.font);
    const href = googleFontsHref(fams);
    let link = document.getElementById('hf-gfonts') as HTMLLinkElement | null;
    if (href) { if (!link) { link = document.createElement('link'); link.id = 'hf-gfonts'; link.rel = 'stylesheet'; document.head.append(link) } if (link.href !== href) link.href = href }
    let st = document.getElementById('hf-fonts') as HTMLStyleElement | null;
    if (!st) { st = document.createElement('style'); st.id = 'hf-fonts'; document.head.append(st) }
    st.textContent = (P.fonts || []).map(f => `@font-face{font-family:"${f.family.replace(/"/g, '')}";src:url("${(f.url || '').replace(/"/g, '%22')}")}`).join('\n') + '\n' + (P.css || '');
    document.fonts?.ready?.then(() => {
      this.fontRev++;
      if (this.P && [...this.els.values()].some(e => e.c.type === 'text' && (e.x3d || hasBack(e.c)))) this.render(this.t);
    });
  }

  /** espera as fontes dos textos antes do primeiro quadro da exportação. `document.fonts.ready` sozinho não serve: ele responde antes de a folha do Google chegar,
   * e uma fonte só é pedida quando um texto que a usa aparece. Devolve o que não carregou; sem internet, o texto sai com a fonte de reserva */
  async loadFonts(limit = 15000): Promise<string[]> {
    const end = performance.now() + limit, bad = new Set<string>(), LATE = Symbol();
    const cap = <T>(p: Promise<T>) => { let h: any; return Promise.race([p, new Promise<typeof LATE>(r => { h = setTimeout(() => r(LATE), Math.max(0, end - performance.now())) })]).finally(() => clearTimeout(h)) };
    const link = document.getElementById('hf-gfonts') as HTMLLinkElement | null;
    if (link && !link.sheet) {
      const got = await cap(new Promise<boolean>(r => { link.addEventListener('load', () => r(true), { once: true }); link.addEventListener('error', () => r(false), { once: true }) }));
      if (got !== true) bad.add('Google Fonts');
    }
    const want = new Map<string, Set<string>>();
    for (const c of this.P.clips) {
      if (c.type !== 'text') continue;
      const k = `${c.p.ital ? 'italic ' : ''}${c.p.weight || 400} 40px "${String(c.p.font).replace(/["\\]/g, '')}"`, s = String(c.p.text || '');
      const T = want.get(k) || new Set('0123456789.,:%-+ '); want.set(k, T); for (const ch of s + s.toUpperCase()) T.add(ch); // os contadores trocam os algarismos a cada quadro
    }
    await Promise.all([...want].map(async ([k, T]) => { if (await cap(document.fonts.load(k, [...T].join('')).catch(() => LATE)) === LATE) bad.add(k) }));
    if (await cap(document.fonts.ready) === LATE) bad.add('fonts');
    this.fontRev++; this.render(this.t); // o fundo do texto e o 3D são medidos com a fonte certa
    return [...bad];
  }

  /** posiciona tudo no tempo t */
  render(t: number) {
    this.t = t;
    for (const e of this.els.values()) e.sub.seek(this.held(e.c, t), t);
    for (const e of this.els.values()) {
      if (!isMedia(e.c)) continue;
      const [a, b] = this.spanOf(e.c);
      if (t >= a - 1e-5 && t < b - 1e-5) this.place(e);
    }
    this.finish(t);
    for (const e of this.els.values()) if (e.x3d) this.draw3D(e);
    for (const e of this.els.values()) if (e.tm) this.drawTrackMatte(e, t);
    const host = this.opts.video; if (!host) return; const L: VItem[] = [];
    for (const e of this.els.values()) {
      const c = e.c; if (!e.cv || !(c.type === 'video' || (c.type === 'image' && (isGraded(c) || c.p.cut))) || marked(this.P, c, 'off')) continue;
      const [a, b] = this.spanOf(c), show = t >= a - 1e-5 && t < b - 1e-5; if (!show && !(this.playing && a < b && t < a && t > a - .8)) continue; // abre o próximo clipe um pouco antes
      const o = show ? this.world(c) : null, lt = holdLt(c, Math.max(t, a), this.P.fps); let s = Math.abs(o?.scale || 1); for (let u = show ? c.up : undefined; u; u = u.up) s *= Math.abs(this.world(u)?.scale || 1); s *= lookAt(c, lt)?.[2] || 1;
      L.push({ c, cv: e.cv, media: e.media, img: c.type === 'image' ? e.img : undefined, t: srcAt(c, lt), lt, show, w: (o?.w || c.p.w) * s, h: (o?.h || c.p.h) * s, after: () => { copyGhosts(e); if (e.x3d) this.draw3D(e); if (this.isTmSource(c)) { const up = c.up?.id || ''; for (const o2 of this.els.values()) if (o2.tm && o2.c.p.tmTrack === c.track && (o2.c.up?.id || '') === up) this.drawTrackMatte(o2, this.t, true) } } });
    }
    host.sync(L, this.playing);
  }
  /** tamanho da fonte para o encaixe. Sem medida, usa a caixa do clipe */
  private srcSize(e: Entry) {
    const c = e.c, m = this.P.media[c.media || '']; if (m?.w && m?.h) return { w: m.w, h: m.h };
    const im = (e.img || e.V.querySelector('img')) as HTMLImageElement | null; if (im?.naturalWidth) return { w: im.naturalWidth, h: im.naturalHeight };
    const v = e.media as HTMLVideoElement | undefined; if (v?.videoWidth) return { w: v.videoWidth, h: v.videoHeight };
    if (e.cv && e.cv.width > 1 && e.cv.height > 1) return { w: e.cv.width, h: e.cv.height };
    return { w: Math.max(1, c.p.w), h: Math.max(1, c.p.h) };
  }
  /** põe a mídia inteira dentro da caixa, do mesmo jeito na prévia e na exportação */
  private place(e: Entry) {
    const c = e.c, w = Math.max(1, this.val(e.V, 'width')), h = Math.max(1, this.val(e.V, 'height')), src = this.srcSize(e), look = lookAt(c, this.held(c, isFinite(this.t) ? this.t : 0) - c.start);
    const sig = `${look}|${w}|${h}|${src.w}|${src.h}|${c.p.fit}|${c.p.crL},${c.p.crT},${c.p.crR},${c.p.crB}|${c.p.flipX},${c.p.flipY}`;
    if (e.placeSig === sig) return;
    const el = e.frm?.querySelector('.media') as HTMLElement | null; if (!el) return;
    e.placeSig = sig;
    const box = cropPlace(c.p.fit || 'cover', w, h, src.w, src.h, cropRect(c.p), look);
    el.style.width = box.w + 'px'; el.style.height = box.h + 'px'; el.style.left = box.x + 'px'; el.style.top = box.y + 'px'; el.style.transform = c.p.flipX || c.p.flipY ? `scale(${c.p.flipX ? -1 : 1},${c.p.flipY ? -1 : 1})` : '';
  }
  /** a transição escreve no invólucro depois do flush, para não brigar com os keyframes de x, y e escala */
  private armTrans(e: Entry, R: Reel) {
    const tr = e.trn, c = e.c; if (!tr || isA(c)) return;
    const clear = () => { tr.style.transform = ''; tr.style.opacity = ''; tr.style.filter = ''; tr.style.clipPath = ''; tr.style.width = ''; tr.style.height = '' };
    const h = transHold(this.P, c); if (h.pre < 1e-4 && h.post < 1e-4) { clear(); return }
    const [W, H] = c.fr || [this.P.W, this.P.H], a = h.pre > 0 ? Math.min(c.start, h.inAt - h.pre) : c.start, b = h.post > 0 ? Math.max(c.start + c.dur, h.outAt + h.post) : c.start + c.dur;
    R.step(a - 1e-4, b + 1e-4, t => {
      const o = transAt(this.P, c, t);
      const flat = Math.abs(o.dx) < .05 && Math.abs(o.dy) < .05 && Math.abs(o.s - 1) < 1e-3 && Math.abs(o.rot) < .02;
      const plain = flat && o.op > .999 && o.blur < .05 && Math.abs(o.bright - 1) < 1e-3 && Math.abs(o.sat - 1) < 1e-3 && Math.abs(o.hue) < .1 && !o.clip;
      if (!o.on || plain) { clear(); return }
      if (flat) tr.style.transform = '';
      else {
        const TS = e.G || e.V, x = this.val(TS, 'x'), y = this.val(TS, 'y');
        tr.style.transform = `translate(${(x + o.dx).toFixed(3)}px,${(y + o.dy).toFixed(3)}px)${Math.abs(o.rot) >= .02 ? ` rotate(${o.rot.toFixed(3)}deg)` : ''} scale(${o.s.toFixed(4)}) translate(${(-x).toFixed(3)}px,${(-y).toFixed(3)}px)`;
      }
      tr.style.opacity = o.op < .999 ? o.op.toFixed(4) : '';
      const f: string[] = [];
      if (o.blur >= .05) f.push(`blur(${o.blur.toFixed(2)}px)`);
      if (Math.abs(o.bright - 1) >= 1e-3) f.push(`brightness(${o.bright.toFixed(3)})`);
      if (Math.abs(o.sat - 1) >= 1e-3) f.push(`saturate(${o.sat.toFixed(3)})`);
      if (Math.abs(o.hue) >= .1) f.push(`hue-rotate(${o.hue.toFixed(1)}deg)`);
      tr.style.filter = f.join(' ');
      if (o.clip) { tr.style.width = W + 'px'; tr.style.height = H + 'px'; tr.style.clipPath = o.clip } else { tr.style.width = ''; tr.style.height = ''; tr.style.clipPath = '' }
    });
  }

  /** transformação no mundo (já com o pai) para seleção e arrasto no palco */
  world(c: Clip, dep = 0): (Xf & { w: number; h: number; op: number; H?: Hom }) | null {
    const e = this.els.get(c.id); if (!e) return null;
    const opEl = e.x3d ? (e.pv && !e.kids ? e.pv : e.x3d) : e.V;
    const tx0 = c.type === 'text', sz = () => ({ w: tx0 ? e.V.offsetWidth : this.val(e.V, 'width'), h: tx0 ? e.V.offsetHeight : this.val(e.V, 'height'), op: this.val(opEl, 'opacity') });
    if (this.d3.has(c.id)) {
      const M = this.face(c), H = this.hom(c, M), w = H[8] > 1e-3 ? H[8] : 1e-3;
      let rot = 0, scale = 1; for (let o: Clip | undefined = c, d = 0; o && d < 64; o = this.clipById(o.parent), d++) { const x = this.els.get(o.id)!, T = x.G || x.V; rot += this.val(T, 'rotation') + (this.jitter(o)?.r || 0); scale *= this.val(T, 'scale') }
      return { x: H[2] / w, y: H[5] / w, rot, scale, ...sz(), H };
    }
    const TS = e.G || e.V, gp = (el: Element, p: string) => this.val(el, p), j = this.jitter(c);
    const loc: Xf = { x: gp(TS, 'x') + (j?.x || 0), y: gp(TS, 'y') + (j?.y || 0), rot: gp(TS, 'rotation') + (j?.r || 0), scale: gp(TS, 'scale') };
    const par = this.clipById(c.parent);
    const P = par && dep < 16 ? this.world(par, dep + 1) : null;
    const o = compose(P, loc);
    const tx = c.type === 'text';
    return { ...o, w: tx ? e.V.offsetWidth : gp(e.V, 'width'), h: tx ? e.V.offsetHeight : gp(e.V, 'height'), op: gp(e.V, 'opacity') };
  }
  /** matriz 3D do centro do volume de um clipe (sem o deslocamento +th/2 da face da frente) */
  private center3D(c: Clip, dep = 0): DOMMatrix {
    const e = this.els.get(c.id)!, T = e.G || e.V, g = (p: string) => this.val(T, p), par = this.clipById(c.parent), s = g('scale') || 1e-4, j = this.jitter(c);
    return (par && dep < 64 ? this.face(par, dep + 1) : new DOMMatrix()).translate(g('x') + (j?.x || 0), g('y') + (j?.y || 0), g('z'))
      .rotateAxisAngle(0, 0, 1, g('rotation') + (j?.r || 0)).rotateAxisAngle(0, 1, 0, g('rotationY')).rotateAxisAngle(1, 0, 0, g('rotationX')).scale(s, s, s);
  }
  /** matriz 3D da face da frente de um clipe, no espaço da composição (sem a perspectiva) */
  face(c: Clip, dep = 0): DOMMatrix {
    const e = this.els.get(c.id)!, th = e.x3d ? +c.p.th : 0;
    return this.center3D(c, dep).translate(0, 0, th / 2);
  }
  /** homografia do plano M visto pela câmera da árvore do clipe */
  hom(c: Clip, M: DOMMatrix): Hom {
    const pv = this.els.get(topOf(this.P, c).id)?.pv, v = (p: string, d: number) => { const n = pv ? this.val(pv, p) : d; return isFinite(n) ? n : d };
    const q = Math.max(60, v('--pp', 1400)), ox = v('--ox', 0), oy = v('--oy', 0);
    const V = new DOMMatrix().translate(ox, oy).multiply(new DOMMatrix([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, -1 / q, 0, 0, 0, 1])).translate(-ox, -oy).multiply(M);
    return [V.m11, V.m21, V.m41, V.m12, V.m22, V.m42, V.m14, V.m24, V.m44];
  }
  /** plano em que o clipe se move (o do pai, ou a tela). null: o arrasto em pixels da tela já serve */
  plane(c: Clip): Hom | null {
    if (!this.d3.has(c.id)) return null; const par = this.clipById(c.parent), e = this.els.get(c.id)!;
    if (!par && c.p.pvo !== 'comp') return null;
    return this.hom(c, (par ? this.face(par) : new DOMMatrix()).translate(0, 0, this.val(e.G || e.V, 'z') + (e.x3d ? c.p.th / 2 : 0)));
  }
  parentWorld(c: Clip) { const p = this.clipById(c.parent); return p ? this.world(p) : null }

  private dead = new WeakMap<HTMLMediaElement, number>();
  /** um erro de leitura (um salto para o fim de um FLAC, por exemplo) mata o elemento, que nunca mais toca sozinho: aqui o arquivo é aberto de novo.
   * false: acabou de falhar, e a próxima tentativa espera um pouco */
  private revive(m: HTMLMediaElement, at: number): boolean {
    if (!m.error) return true;
    const now = performance.now(), was = this.dead.get(m); if (was !== undefined && now - was < 400) return false;
    if (was === undefined) note(new AvantikError('AUD-004', `player reopened: ${m.error.message || 'code ' + m.error.code}`));
    this.dead.set(m, now); m.load(); m.currentTime = at; return true;
  }
  /** sincroniza vídeo e áudio com o tempo (prévia) */
  syncMedia(t: number, playing: boolean) {
    this.playing = playing;
    for (const e of this.els.values()) {
      // com o som à parte, o elemento de vídeo só acompanha o tempo, mudo
      if (e.snd && e.media) { this.drive(e, e.media, t, playing, true); this.drive(e, e.snd, t, playing, false) }
      else if (e.media) this.drive(e, e.media, t, playing, false);
    }
  }
  /** até onde, no arquivo, vai o trecho curto que cada som está tocando no scrub */
  private snips = new Map<HTMLMediaElement, number>();
  /** para os trechos do scrub que já tocaram o bastante. Devolve se ainda há algum tocando */
  trimScrub(): boolean {
    for (const [m, end] of this.snips) if (m.paused || (!m.seeking && m.currentTime >= end)) { if (!m.paused && !this.playing) m.pause(); this.snips.delete(m) }
    return this.snips.size > 0;
  }
  /** toca um trecho curto (SNIP) a partir do instante t durante o scrub */
  scrubAudio(t: number) {
    for (const e of this.els.values()) {
      const c = e.c, [a, b] = span(c), on = t >= a && t < b;
      // se o vídeo está separado do som (voz isolada), mantém o quadro do elemento <video> atualizado mudo
      if (e.snd && e.media) {
        if (!e.media.paused) e.media.pause();
        e.media.muted = true;
        if (on && e.media.tagName === 'VIDEO') {
          const vt = srcAt(c, t - c.start);
          if (Math.abs(e.media.currentTime - vt) > 0.04) e.media.currentTime = vt;
        }
      }
      const m = e.snd || e.media;
      if (!m) continue;
      const muted = marked(this.P, c, 'mute') || !!c.p.freeze;
      if (!on || muted) {
        if (!m.paused) m.pause();
        if (on && !e.snd && m.tagName === 'VIDEO') {
          m.muted = true;
          const vt = srcAt(c, t - c.start);
          if (Math.abs(m.currentTime - vt) > 0.04) m.currentTime = vt;
        }
        continue;
      }
      const lt = t - c.start, target = srcAt(c, lt);
      if (!this.revive(m, target)) continue;
      const sp = clamp(speedAt(c, lt), .25, 4);
      if (Math.abs(m.playbackRate - sp) > 1e-3) m.playbackRate = sp;
      m.preservesPitch = !c.p.vari;
      const cf = audioCrossfades(this.P, c), cfg = crossfadeGain(cf, lt, c.dur);
      const vol = Math.max(0, gain(c, t) * cfg);
      if (!this.opts.rig?.sync(m, c, vol, true, 1, false)) { m.muted = !vol; m.volume = Math.min(1, vol) }
      if (vol <= 0) { if (!m.paused) m.pause(); continue }
      // enquanto já toca, só reposiciona se o cursor saltou longe; o trecho acaba pouco depois do cursor, e não segue sozinho
      this.snips.set(m, target + SNIP * sp);
      if (m.paused) {
        if (Math.abs(m.currentTime - target) > 0.025) m.currentTime = target;
        m.play().catch(err => { if (err.name !== 'AbortError') note(err, 'AUD-004') });
      } else if (Math.abs(m.currentTime - target) > 0.1) {
        m.currentTime = target;
      }
    }
  }
  /** silencia imediatamente o áudio do scrub quando o usuário para de arrastar */
  stopScrubAudio() {
    this.snips.clear(); if (this.playing) return;
    for (const e of this.els.values()) {
      if (e.snd && !e.snd.paused) e.snd.pause();
      if (e.media && !e.media.paused) e.media.pause();
    }
  }
  private drive(e: Entry, m: HTMLMediaElement, t: number, playing: boolean, quiet: boolean) {
    const c = e.c, [a, b] = span(c), on = t >= a && t < b, rv = fxOn(c.p).rv, muted = marked(this.P, c, 'mute') || !!c.p.freeze;
    if (!on) {
      if (!m.paused) m.pause();
      // vídeo em proxy durante a transição (antes do começo ou depois do fim): segura o primeiro/último quadro no elemento <video>, mudo
      if (m.tagName === 'VIDEO') {
        const [la, lb] = this.spanOf(c);
        if (t >= la - 1e-5 && t < lb - 1e-5) {
          m.muted = true;
          const holdT = srcAt(c, holdLt(c, t, this.P.fps));
          if (Math.abs(m.currentTime - holdT) > .03) m.currentTime = holdT;
        }
      }
      // o clipe acabou, mas a sala continua: o elemento entra em silêncio e o ganho de saída fica no volume, sem o fade.
      // um salto grande esvazia a sala; atravessar o fim do clipe, quadro a quadro, não
      if (rv && !quiet) this.opts.rig?.sync(m, c, muted || !playing ? 0 : Math.max(0, gainHold(c, Math.max(t, a))), playing, 0, playing && Math.abs(t - this.t) > .35);
      return;
    }
    const lt = t - c.start, target = srcAt(c, lt);
    if (!this.revive(m, target)) return;
    if (c.p.freeze) {
      if (!m.paused) m.pause();
      m.muted = true;
      if (m.tagName === 'VIDEO' && Math.abs(m.currentTime - target) > .03) m.currentTime = target;
      return;
    }
    const sp = clamp(speedAt(c, lt) * (playing ? this.playAt : 1), .0625, 16); if (Math.abs(m.playbackRate - sp) > 1e-3) m.playbackRate = sp; m.preservesPitch = !c.p.vari;
    const cf = audioCrossfades(this.P, c), cfg = crossfadeGain(cf, lt, c.dur);
    const vol = muted ? 0 : Math.max(0, (rv ? gainHold(c, t) : gain(c, t) * cfg)), pre = rv ? fadeAt(c, t - c.start) * cfg : 1, off = !vol;
    const jump = playing && !m.paused && Math.abs(m.currentTime - target) > .3 * Math.max(1, sp);
    // false: o elemento ainda toca sozinho, com o volume limitado a 1. true: o ganho do grafo é o dono do volume
    if (quiet) m.muted = true;
    else if (!this.opts.rig?.sync(m, c, vol, playing, pre, jump)) { m.muted = off; m.volume = Math.min(1, vol) }
    if (playing) {
      if (m.paused) { m.currentTime = target; m.play().catch(e => { if (e.name !== 'AbortError') note(e, 'AUD-004') }) } // AbortError: pausou antes de começar
      else if (Math.abs(m.currentTime - target) > .25 * Math.max(1, sp)) m.currentTime = target; // sp já inclui a velocidade da prévia
    } else { if (!m.paused) m.pause(); if (Math.abs(m.currentTime - target) > .03) m.currentTime = target }
  }
  /** clipes desenhados em canvas no tempo t (exportação) */
  canvases(t: number) {
    return [...this.els.values()].filter(e => e.cv && (e.c.type === 'video' || (e.c.type === 'image' && (isGraded(e.c) || e.c.p.cut))) && t >= this.spanOf(e.c)[0] - 1e-5 && t < this.spanOf(e.c)[1] - 1e-5 && !marked(this.P, e.c, 'off')).map(e => ({ c: e.c, cv: e.cv!, img: e.c.type === 'image' ? e.img : undefined }));
  }
  /** imagens que o export precisa esperar carregar */
  images() { return [...this.els.values()].flatMap(e => e.img ? [e.img] : []) }
}
