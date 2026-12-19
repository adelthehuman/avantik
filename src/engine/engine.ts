// Compositor: transforma o Project em DOM e anima os elementos com o motor de anim.ts.
// O mesmo código roda na prévia do editor e no renderizador de vídeo,
// então o que aparece no editor é exatamente o que sai no arquivo.
import { note } from '../errors';
import { Node, Reel, Pose, Ease, flip, powIn, powOut, steps } from './anim';
import {
  Clip, Project, Xf, EF, easeFn, XF, FILTERS, SHAPES, raw, compose, rgba, usesFilter, polyClip, fillText,
  set3D, topOf, Hom, flat, span, marked,
  BASE, MASKK, isMedia, isA, trackMeta, shapePath, byId, FONTS_GOOGLE, FONTQ, rate, srcAt,
  cropRect, cropPlace, liveSpan, transHold, transOff, holdLt,
} from './model';
import { pathD } from './path';
import { fadeAt, fxOn, gain, gainHold, Rig } from './audio';
import { isGraded } from './grade';
import { POSE, usesMask, usesBlur, needsPose, blur, makeMask, drawMask, resetMotion, copyGhosts, FXCHAIN } from './motion';
import { canShake, clipShake, countText, hasLayerShake } from './count';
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
.hf-root .frm{position:absolute;inset:0;overflow:hidden}
.hf-root .media{position:absolute;left:0;top:0;display:block}
.hf-root .trn{position:absolute;left:0;top:0;width:0;height:0;transform-origin:0 0}
.hf-root .trn.d3{transform-style:preserve-3d}
.hf-root .lay{position:absolute;inset:0;pointer-events:none;border-radius:inherit}
.hf-root .vig{background:radial-gradient(ellipse 75% 75%,transparent 35%,#000 135%);opacity:var(--vig)}
.hf-root .grn{opacity:var(--grn);background-position:calc(var(--gx,0)*137px) calc(var(--gx,0)*91px)}
.hf-root .fx{filter:${FXCHAIN}}
.hf-root .aux{position:absolute;left:0;top:0;pointer-events:none}
.hf-root .mbg{position:absolute;inset:0;isolation:isolate;pointer-events:none}
.hf-root .gh{position:absolute;inset:0;mix-blend-mode:plus-lighter}
.hf-root .mbon>:not(.mbg):not(.aux){opacity:0}
`;

// propriedade do modelo -> propriedade animada (CSS vars para cor, filtros e cantos)
const G: Record<string, string> = {
  x: 'x', y: 'y', w: 'width', h: 'height', rot: 'rotation', scale: 'scale', op: 'opacity', size: 'fontSize',
  rad: '--rad', fill: '--c1', fill2: '--c2', fill3: '--c3', ang: '--ang', ls: '--ls',
  rx: 'rotationX', ry: 'rotationY', z: 'z', persp: '--pp',
  blur: '--blur', bright: '--bri', contrast: '--con', sat: '--sat', hue: '--hue', gray: '--gry', vig: '--vig', grain: '--grn',
};
const CSSF: Record<string, string> = { blur: 'blur(calc(var(--blur)*1px))', bright: 'brightness(var(--bri))', contrast: 'contrast(var(--con))', sat: 'saturate(var(--sat))', hue: 'hue-rotate(calc(var(--hue)*1deg))', gray: 'grayscale(var(--gry))' };
/** efeitos feitos com filtro SVG: peças do filtro e os atributos para cada valor (sempre lineares, para os keyframes) */
const SVGF: Record<string, { body: string; set: (v: number) => [string, Record<string, any>][] }> = {
  fTemp: { body: '<feColorMatrix class="q0" in="IN" result="OUT"/>', set: v => [['.q0', { values: `${1 + .22 * v} 0 0 0 0 0 1 0 0 0 0 0 ${1 - .3 * v} 0 0 0 0 0 1 0` }]] },
  glow: { body: '<feColorMatrix class="q0" in="IN"/><feGaussianBlur stdDeviation="28" edgeMode="duplicate" result="g1"/><feBlend in="IN" in2="g1" mode="screen" result="OUT"/>', set: v => [['.q0', { values: `${1.5 * v} 0 0 0 ${-.5 * v} 0 ${1.5 * v} 0 0 ${-.5 * v} 0 0 ${1.5 * v} 0 ${-.5 * v} 0 0 0 1 0` }]] },
  rgb: { body: '<feOffset class="q0" in="IN" dy="0" result="s1"/><feMerge><feMergeNode in="IN"/><feMergeNode in="s1"/></feMerge><feColorMatrix values="1 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0" result="c1"/><feColorMatrix in="IN" values="0 0 0 0 0 0 1 0 0 0 0 0 0 0 0 0 0 0 1 0" result="c2"/><feOffset class="q1" in="IN" dy="0" result="s2"/><feMerge><feMergeNode in="IN"/><feMergeNode in="s2"/></feMerge><feColorMatrix values="0 0 0 0 0 0 0 0 0 0 0 0 1 0 0 0 0 0 1 0" result="c3"/><feBlend in="c1" in2="c2" mode="screen"/><feBlend in2="c3" mode="screen" result="OUT"/>', set: v => [['.q0', { dx: v }], ['.q1', { dx: -v }]] },
};
/** ruído fixo: o mesmo na prévia e na exportação */
let noiseUrl = '';
function noise() {
  if (noiseUrl) return noiseUrl; const n = 384, cv = document.createElement('canvas'); cv.width = cv.height = n; const x = cv.getContext('2d')!, d = x.createImageData(n, n); let s = 12345;
  for (let i = 0; i < n * n; i++) { s = s * 48271 % 2147483647; const v = s / 2147483647 * 2 - 1; d.data[i * 4] = d.data[i * 4 + 1] = d.data[i * 4 + 2] = v > 0 ? 255 : 0; d.data[i * 4 + 3] = Math.abs(v) * 150 }
  x.putImageData(d, 0, 0); return noiseUrl = cv.toDataURL();
}

export type Entry = { c: Clip; V: HTMLElement; G?: HTMLElement; /** animações do clipe */ sub: Reel; media?: HTMLMediaElement; cv?: HTMLCanvasElement; img?: HTMLImageElement; kids: boolean;
  /** recorte: a caixa que esconde a mídia. transição: o invólucro que desliza, sem mexer no x/y do clipe */ frm?: HTMLElement; trn?: HTMLElement;
  /** 3D: pv = câmera da árvore (só no clipe do topo), K = escala em profundidade, X = camadas da espessura */ pv?: HTMLElement; K?: HTMLElement; X?: HTMLElement;
  /** posição do clipe em qualquer instante, para motion blur e máscaras */ pt?: Pose;
  /** motion blur: amostras, ou filtro quando não dá para copiar */ gh?: { g: HTMLElement; L: HTMLElement[] }; bf?: { el: HTMLElement; was: string };
  /** peças da máscara */ mk?: { m: Element; bg: Element; bl: Element; sh: Element; f: Element; sig: string };
  /** som à parte do quadro: vídeo que toca num elemento de vídeo (com transparência) e tem a voz separada */ snd?: HTMLMediaElement };

export interface EngineOpts { mediaUrl: (id: string) => string | null; row?: number; editor?: boolean;
  /** prévia em tempo real: vídeos e fotos com ajuste de cor vão para canvas */ video?: VideoHost;
  /** processador de som da prévia */ rig?: Rig;
  /** imagem mostrada enquanto o vídeo não está pronto */ poster?: (id: string) => string | null;
  /** som com a voz separada (só a voz, ou sem ela), quando o arquivo já está pronto */ voiceUrl?: (c: Clip) => string | null;
  /** na exportação o vídeo é um canvas que recebe os quadros do arquivo original */ canvas?: boolean }

function googleFontsHref(families: string[]) {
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
  private styleEl: HTMLStyleElement;

  constructor(root: HTMLElement, opts: EngineOpts) {
    this.root = root; this.opts = opts;
    root.classList.add('hf-root');
    this.styleEl = document.createElement('style');
    this.styleEl.textContent = ENGINE_CSS;
    document.head.append(this.styleEl);
  }

  /** solta os elementos de mídia antes de trocar de projeto; clipes diferentes podem reutilizar os mesmos IDs */
  release() {
    for (const e of this.els.values()) {
      for (const m of [e.media, e.snd]) if (m) { m.pause(); m.removeAttribute('src'); m.load(); this.opts.rig?.drop(m) }
      if (e.img) { e.img.onload = null; e.img.removeAttribute('src') }
      if (e.cv) { e.cv.width = 0; e.cv.height = 0 }
    }
    this.root.replaceChildren(); this.els.clear(); this.d3.clear(); this.late = []; this.nodes = new WeakMap();
    this.src = this.P = undefined as any; this.sig = ''; this.playing = false; this.pose = false;
  }

  /** reconstrói tudo (carregar, desfazer, mudança de estrutura) */
  build(src: Project) {
    this.src = src; const P = this.P = flat(src);
    for (const e of this.els.values()) { e.media?.pause(); e.snd?.pause() }
    const oldMedia = new Map([...this.els.values()].filter(e => e.media).map(e => [e.c.id, e.media!])), oldSnd = new Map([...this.els.values()].filter(e => e.snd).map(e => [e.c.id, e.snd!]));
    const oldCv = new Map([...this.els.values()].filter(e => e.cv).map(e => [e.c.id, e]));
    this.els.clear(); this.d3 = set3D(P); this.sig = this.sig3(P); this.pose = needsPose(P);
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
      const d3 = this.d3.has(c.id), ext = d3 && c.p.th > 0 && c.type !== 'null'; let pv: HTMLElement | undefined, K: HTMLElement | undefined, X: HTMLElement | undefined, Q: HTMLElement | undefined;
      if (d3 && !byId(P, c.parent)) into = pv = div('hf-cam', into);
      // a transição mexe neste invólucro. O x e o y do clipe continuam só com os keyframes
      const trn = c.type === 'audio' ? null : div(d3 ? 'trn d3' : 'trn', into), host = trn || into;
      if (kids.length || ext) {
        Gr = div(d3 ? 'hf-sp' : 'grp', host); Gr.id = 'g_' + c.id;
        if (d3) { K = div('hf-sp hf-sz', Gr); if (ext) X = div('hf-sp', K); K.append(V); if (kids.length) { Q = div('hf-sp', K); if (ext) Q.style.transform = `translateZ(${c.p.th / 2}px)` } } else Gr.append(V);
      } else host.append(V);
      const e: Entry = { c, V, G: Gr, sub: new Reel(), kids: kids.length > 0, pv, K, X, trn: trn || undefined };
      if (c.type === 'video' || c.type === 'audio') { e.media = oldMedia.get(c.id); e.snd = oldSnd.get(c.id) }
      const was = oldCv.get(c.id); if (was && isMedia(c)) { e.cv = was.cv; e.img = was.img }
      this.els.set(c.id, e);
      this.style(e);
      for (const k of kids) add(k, Q || Gr!);
      if (c.type === 'nest') for (const k of P.clips.filter(k => k.up === c && !byId(P, k.parent)).sort(ord)) add(k, V.firstElementChild as HTMLElement);
    };
    for (const c of P.clips.filter(c => !c.up && !byId(P, c.parent)).sort(ord)) add(c, this.root);
    this.arm();
    if (this.opts.rig) { for (const [id, m] of oldMedia) if (this.els.get(id)?.media !== m) this.opts.rig.drop(m); for (const [id, m] of oldSnd) if (this.els.get(id)?.snd !== m) this.opts.rig.drop(m) }
    this.render(this.t);
  }
  /** o que muda a estrutura 3D e exige reconstruir */
  private sig3(P: Project) { return [...set3D(P)].join() + '|' + P.clips.filter(c => c.p.th > 0).map(c => c.id + c.p.th).join() + needsPose(P) }
  /** clipes com motion blur ou máscara, desenhados depois de todas as animações */
  private arm() { this.late = this.pose ? [...this.els.values()].filter(e => usesBlur(e.c) || usesMask(e.c)) : [] }
  private finish(t: number) {
    const get = (id: string) => this.els.get(id);
    for (const e of this.late) { const [a, b] = liveSpan(this.P, e.c); if (t < a - 1e-6 || t >= b || marked(this.P, e.c, 'off')) continue; if (e.mk) drawMask(this.P, e, t); if (usesBlur(e.c)) blur(this.P, get, this.d3, e, t) }
  }
  /** valor atual de uma propriedade de um elemento */
  private val(el: Element, k: string) { return this.nodes.get(el)?.num(k) ?? (k === 'scale' || k === 'opacity' ? 1 : 0) }
  /** tremor neste quadro. A seleção acompanha; o x gravado no clipe não muda */
  private jitter(c: Clip) { return clipShake(this.P, c, isFinite(this.t) ? this.t : 0) }
  /** o quadro do vídeo mudou: atualiza as amostras do motion blur */
  painted(id: string) { const e = this.els.get(id); if (e) copyGhosts(e) }

  /** atualiza um clipe sem reconstruir o resto (usado ao arrastar e editar) */
  touch(c: Clip) {
    const e = this.els.get(c.id);
    const kids = this.src.clips.some(o => o.parent === c.id);
    if (!e || e.c !== c || e.kids !== kids || (e.c.parent || null) !== (c.parent || null) || e.V.tagName === 'SPAN' !== (c.type === 'audio') || this.sig !== this.sig3(this.P)) return this.build(this.src);
    this.style(e); this.arm();
    this.render(this.t);
  }

  private style(e: Entry) {
    const { c, V } = e, p = c.p, P = this.P, r0 = raw(c, 0);
    e.sub = new Reel(); e.pt = undefined; resetMotion(e); for (const q of [V, e.G, e.pv, e.K]) if (q) this.nodes.delete(q);
    const tx = c.type === 'text', [FW, FH] = c.fr || [P.W, P.H];
    const d3 = this.d3.has(c.id), th = e.X ? +p.th : 0, own = p.pvo !== 'comp';
    // com espessura, opacidade, filtros e sombra valem para o volume inteiro, não só para a face da frente
    const E: HTMLElement = e.X && e.pv && !e.kids ? e.pv : V, fx = usesFilter(c) && c.type !== 'null' && c.type !== 'fx';
    V.className = 'clip' + (fx && E === V ? ' fx' : ''); if (e.pv) { e.pv.className = 'hf-cam' + (fx && E === e.pv ? ' fx' : ''); e.pv.style.cssText = '' }
    V.style.cssText = '';
    // conteúdo
    if (SHAPES.has(c.type)) {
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
    } else if (c.type === 'nest') { // os clipes de dentro são postos pelo build
      let N = V.firstElementChild as HTMLElement | null; if (!N?.classList.contains('nst')) { V.innerHTML = ''; N = document.createElement('div'); N.className = 'nst'; V.append(N) }
      N.style.cssText = `width:${p.w}px;height:${p.h}px`;
    } else if (tx) {
      // contador ligado: o número toma o lugar do texto. A máquina de escrever e o {{coluna}} ficam de fora até desligar
      const typed = !p.num && (c.inA.k === 'type' || c.outA.k === 'type');
      const lt0 = Math.max(0, (isFinite(this.t) ? this.t : 0) - c.start);
      const s = p.num ? countText(c, lt0) : fillText(P, String(p.text), this.opts.row);
      const span = document.createElement('span'); span.className = 'txt';
      if (typed) for (const ch of [...s]) { if (ch === '\n') span.append('\n'); else { const i = document.createElement('i'); i.className = 'ch'; i.style.fontStyle = 'inherit'; i.textContent = ch; span.append(i) } }
      else span.textContent = s;
      if (p.num) span.style.fontVariantNumeric = 'tabular-nums';
      span.style.textAlign = p.align || 'center'; if (p.lh !== 1.2) span.style.lineHeight = String(p.lh);
      if (p.ftype !== 'solid') { span.style.background = 'var(--bgi)'; span.style.webkitBackgroundClip = 'text'; (span.style as any).backgroundClip = 'text'; span.style.color = 'transparent' }
      else span.style.color = 'var(--c1)';
      if (p.sw) { (span.style as any).webkitTextStroke = `${p.sw}px ${p.stroke}`; (span.style as any).paintOrder = 'stroke fill' }
      V.innerHTML = ''; V.append(span);
      V.style.fontFamily = `"${p.font}", system-ui, sans-serif`; V.style.fontWeight = String(p.weight); V.style.fontStyle = p.ital ? 'italic' : ''; V.style.textTransform = p.upper ? 'uppercase' : '';
    } else if (isMedia(c) || c.type === 'audio') {
      const url = this.opts.mediaUrl(c.media || ''), vurl = this.opts.voiceUrl?.(c) || null;
      const load = (m: HTMLMediaElement, u: string | null) => { if (u ? m.getAttribute('src') !== u : m.hasAttribute('src')) { if (u) m.src = u; else { m.removeAttribute('src'); m.load() } } };
      // foto com cor, ou com recorte de pessoa, vai para o canvas. Sem isso a máscara não tem onde furar
      const host = this.opts.video, gi = c.type === 'image' && (isGraded(c) || !!c.p.cut) && (host || this.opts.canvas);
      // a mídia inteira fica maior que a caixa quando há recorte; .frm esconde o que passa. A sombra continua no clipe
      const frame = () => { let f = e.frm; if (!f) { f = e.frm = document.createElement('div'); f.className = 'frm' } if (V.firstChild !== f) V.replaceChildren(f); return f };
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
      const on = (k: string) => p[k] !== (BASE as any)[k] || !!c.kf[k]?.length, S = Object.keys(SVGF).filter(on);
      let n = 0, prev = 'SourceGraphic', body = ''; for (const k of S) { const out = 'o' + n++; body += SVGF[k].body.replace(/class="q/g, `data-f="${k}" class="q`).replace(/"IN"/g, `"${prev}"`).replace(/"OUT"/g, `"${out}"`); prev = out }
      V.innerHTML = (S.length ? `<svg width="0" height="0" style="position:absolute"><filter id="fx_${c.id}" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB">${body}</filter></svg>` : '') + (on('vig') ? '<i class="lay vig"></i>' : '') + (on('grain') ? '<i class="lay grn"></i>' : '');
      const gr = V.querySelector<HTMLElement>('.grn'); if (gr) gr.style.backgroundImage = `url(${noise()})`;
      V.style.backdropFilter = [...Object.keys(CSSF).filter(k => on(k) || k === 'blur' && (c.inA.k === 'blurIn' || c.outA.k === 'blurIn')).map(k => CSSF[k]), ...(S.length ? [`url(#fx_${c.id})`] : [])].join(' ') || 'none';
      V.style.borderRadius = p.area === 'ellipse' ? '50%' : 'calc(var(--rad,0)*1px)'; V.style.overflow = 'hidden';
    } else V.innerHTML = '';
    if (c.type === 'audio') { V.style.display = 'none'; return }
    if (usesMask(c)) makeMask(e);
    // estilos estáticos
    (e.pv || V).style.mixBlendMode = p.blend !== 'normal' ? p.blend : '';
    E.style.setProperty('--shadow', p.shA > 0 ? `drop-shadow(${p.shX}px ${p.shY}px ${p.shB}px ${rgba(p.shC, p.shA)})` + ` drop-shadow(0 0 ${p.shB}px ${rgba(p.shC, p.shA)})`.repeat(Math.max(0, Math.min(3, Math.round(p.shN || 1)) - 1)) : '');
    const stops = p.use3 ? 'var(--c1),var(--c3),var(--c2)' : 'var(--c1),var(--c2)';
    V.style.setProperty('--bgi', p.ftype === 'linear' ? `linear-gradient(calc(var(--ang)*1deg),${stops})` : p.ftype === 'radial' ? `radial-gradient(circle,${stops})` : p.ftype === 'conic' ? `conic-gradient(from calc(var(--ang)*1deg),${stops},var(--c1))` : 'var(--c1)');
    if (p.css) V.style.cssText += ';' + p.css;
    // valores iniciais (t local 0)
    const node = (el: Element, mid = false) => { const n = new Node(el, mid); this.nodes.set(el, n); return n };
    const L = e.X ? this.layers(e, th) : [], nV = node(V, true), S = [nV, ...L.map(l => node(l, true))]; // S: frente e camadas
    const nG = e.G && node(e.G), nP = e.pv && node(e.pv), nK = e.K && node(e.K), TS = nG || nV, OP = E !== V ? [nP!] : S, FL = E !== V ? nP! : nV;
    const vars: any = { '--c1': r0.fill, '--c2': r0.fill2, '--c3': r0.fill3, '--ang': r0.ang, '--rad': r0.rad, '--ls': r0.ls }, evars: any = { opacity: r0.op };
    for (const f of FILTERS) evars[G[f]] = r0[f];
    if (c.type === 'fx') { vars['--vig'] = r0.vig; vars['--grn'] = r0.grain }
    const xf: any = { x: r0.x, y: r0.y, rotation: r0.rot, scale: r0.scale };
    if (d3) Object.assign(xf, { z: r0.z - th / 2, rotationX: r0.rx, rotationY: r0.ry });
    nK?.set({ '--s3': r0.scale });
    nP?.set({ '--pp': r0.persp, '--ox': own ? r0.x : FW / 2, '--oy': own ? r0.y : FH / 2 });
    for (const n of S) { (n.el as HTMLElement).style.transformOrigin = '50% 50%'; n.set({ x: 0, y: 0, ...(tx ? { fontSize: r0.size } : { width: r0.w, height: r0.h }), ...vars }) }
    if (th) S.forEach((n, i) => n.set({ z: i ? -th / 2 + th * (i - 1) / L.length : th / 2 }));
    if (e.G) e.G.style.transformOrigin = '0px 0px'; TS.set(xf);
    for (const n of OP) n.set(evars);
    const off = !!trackMeta(P, c).off, [la, lb] = liveSpan(P, c), aL = Math.round(la * 1e7) / 1e7, bL = Math.round(lb * 1e7) / 1e7;
    for (const n of S) n.set({ visibility: 'hidden' });
    // animações do clipe. A transição alarga a visibilidade sem mudar o começo nem a duração na timeline
    const R = e.sub; if (!off) R.step(aL, bL, t => { const v = t >= aL - 1e-4 && t < bL ? 'inherit' : 'hidden'; for (const n of S) n.put('visibility', v) });
    this.armTrans(e, R);
    const o: Record<string, number> = { ...xf, z: r0.z - th / 2, rotationX: r0.rx, rotationY: r0.ry, width: r0.w, height: r0.h, fontSize: r0.size, '--pp': r0.persp }; for (const k of MASKK) o[k] = r0[k];
    const pt = this.pose ? new Pose(o) : undefined; e.pt = pt;
    const tw = (N: Node[], k: string, v0: any, v1: any, d: number, f: Ease, at: number) => { for (const n of N) R.add(n, k, v0, v1, at, d, f); if (pt && POSE.has(k)) pt.add(k, v0, v1, at, d, f) };
    // a posição e o tamanho também movem o ponto de fuga e a escala em profundidade
    const twx = (k: string, v0: number, v1: number, d: number, f: Ease, at: number) => {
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
      const A = isIn ? c.inA : c.outA; if (A.k === 'none') continue;
      const d = Math.min(A.d, c.dur), at = isIn ? c.start : c.start + c.dur - d, r = raw(c, isIn ? 0 : c.dur);
      if (A.k === 'type') { // letra a letra: aparecem na ordem e somem de trás para a frente
        if (!tx) continue;
        for (const { el } of S) {
          const C = [...el.querySelectorAll<HTMLElement>('.ch')], n = C.length; if (!n) continue; let was = -1;
          R.step(at, at + d + .01, t => { if (isIn ? c.outA.k === 'type' && t >= c.start + c.dur - Math.min(c.outA.d, c.dur) : t < at && c.inA.k === 'type') { was = -1; return } const k = isIn ? t < at ? 0 : Math.min(n, Math.ceil((t - at) / d * n - 1e-6)) : t < at ? n : Math.max(0, n - Math.ceil((t - at) / d * n - 1e-6)); if (k !== was) { was = k; C.forEach((q, i) => { q.style.opacity = i < k ? '1' : '0' }) } });
        }
        continue;
      }
      if (A.k === 'wipe') { for (const n of S) R.add(n, 'wipe', isIn ? 100 : 0, isIn ? 0 : 100, at, d, isIn ? powOut(3) : powIn(3)); continue }
      const soft = powOut(4), F = ({
        fade: [{ opacity: 0 }, EF.linear], pop: [{ scale: 0 }, EF.back], zoom: [{ scale: r.scale * .6, opacity: 0 }, soft],
        blurIn: [{ '--blur': 24, opacity: 0 }, powOut(3)],
        slideL: [{ x: r.x - W * .25, opacity: 0 }, soft], slideR: [{ x: r.x + W * .25, opacity: 0 }, soft],
        slideU: [{ y: r.y + H * .25, opacity: 0 }, soft], slideD: [{ y: r.y - H * .25, opacity: 0 }, soft],
        bounce: [{ y: r.y - H * .3 }, EF.bounce], spin: [{ rotation: r.rot - 180, scale: 0 }, soft],
        flipY: [{ rotationY: r.ry - 100, opacity: 0 }, soft], flipX: [{ rotationX: r.rx + 100, opacity: 0 }, soft],
        depth: [{ z: r.z - 2400, opacity: 0 }, soft],
      } as Record<string, [Record<string, number>, Ease]>)[A.k];
      if (!F) continue;
      const RV: any = { opacity: r.op, scale: r.scale, x: r.x, y: r.y, rotation: r.rot, '--blur': r.blur, rotationX: r.rx, rotationY: r.ry, z: r.z }, f = isIn ? F[1] : flip(F[1]);
      for (const [q, v] of Object.entries(F[0])) {
        const v0 = isIn ? v : RV[q], v1 = isIn ? RV[q] : v, flat = q === 'opacity' || q === '--blur';
        if (!flat) twx(q, v0, v1, d, f, at); else if (c.type !== 'null') tw(tgtOf(q), q, v0, v1, d, f, at);
      }
    }
    // o número vale o clipe inteiro: antes e depois da janela ele fica parado no começo ou no fim
    if (tx && p.num) R.step(aL, bL, t => {
      const s = countText(c, t - c.start);
      const put = (root: ParentNode) => { const sp = root.querySelector(':scope > .txt'); if (sp && sp.textContent !== s) sp.textContent = s };
      put(V); if (e.X) for (const n of e.X.children) put(n);
    });
    // o tremor soma no mesmo transform de x, y e rotação. O do clipe é o dele; o da camada de efeito vem das pistas de cima
    if ((c.type !== 'fx' && p.skOn && canShake(c.type)) || hasLayerShake(P, c)) R.step(aL, bL, t => {
      const s = clipShake(P, c, t);
      TS.nudge(s ? s.x : 0, s ? s.y : 0, s ? s.r : 0); TS.flush();
    });
  }

  /** espessura: cópias da silhueta empilhadas atrás da face, na cor da lateral */
  private layers(e: Entry, th: number): HTMLElement[] {
    const { V, c } = e, n = Math.max(1, Math.min(100, Math.ceil(th))), col = /^#[0-9a-f]{3,8}$/i.test(c.p.thC) ? c.p.thC : '#333';
    const L = V.cloneNode(c.type !== 'video') as HTMLElement; L.removeAttribute('id'); L.className = 'clip';
    for (const k of Object.keys(L.dataset)) delete L.dataset[k];
    Object.assign(L.style, { filter: 'none', mixBlendMode: '', boxShadow: 'none', transform: '' });
    if (c.type === 'video') L.style.background = col;
    L.querySelectorAll('defs').forEach(d => d.remove());
    for (const f of L.querySelectorAll<HTMLElement>('.fill')) { f.style.background = col; if (f.style.border) f.style.borderColor = col }
    for (const f of L.querySelectorAll('.ps path')) f.setAttribute('stroke', col);
    for (const f of L.querySelectorAll<HTMLElement>('.txt')) { f.style.background = 'none'; f.style.color = col; if (c.p.sw) (f.style as any).webkitTextStrokeColor = col }
    for (const f of L.querySelectorAll<HTMLElement>('img')) f.style.filter = 'brightness(.4)'; // a lateral usa as cores da própria borda
    const out = Array.from({ length: n }, (_, i) => i ? L.cloneNode(true) as HTMLElement : L);
    e.X!.replaceChildren(...out); return out;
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
  }

  /** posiciona tudo no tempo t */
  render(t: number) {
    this.t = t;
    for (const e of this.els.values()) e.sub.seek(t);
    for (const e of this.els.values()) if (isMedia(e.c)) this.place(e);
    this.finish(t);
    const host = this.opts.video; if (!host) return; const L: VItem[] = [];
    for (const e of this.els.values()) {
      const c = e.c; if (!e.cv || !(c.type === 'video' || (c.type === 'image' && (isGraded(c) || c.p.cut))) || marked(this.P, c, 'off')) continue;
      const [a, b] = liveSpan(this.P, c), show = t >= a && t < b; if (!show && !(this.playing && a < b && t < a && t > a - .6)) continue; // abre o próximo clipe um pouco antes
      const o = show ? this.world(c) : null, lt = holdLt(c, Math.max(t, a)); let s = Math.abs(o?.scale || 1); for (let u = show ? c.up : undefined; u; u = u.up) s *= Math.abs(this.world(u)?.scale || 1);
      L.push({ c, cv: e.cv, media: e.media, img: c.type === 'image' ? e.img : undefined, t: srcAt(c, lt), lt, show, w: (o?.w || c.p.w) * s, h: (o?.h || c.p.h) * s, after: () => copyGhosts(e) });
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
    const c = e.c, w = Math.max(1, this.val(e.V, 'width')), h = Math.max(1, this.val(e.V, 'height')), src = this.srcSize(e);
    const box = cropPlace(c.p.fit || 'cover', w, h, src.w, src.h, cropRect(c.p));
    const roots = [e.V, ...(e.X ? [...e.X.children] as HTMLElement[] : [])];
    for (const root of roots) {
      const el = root.querySelector(':scope > .frm > .media') as HTMLElement | null; if (!el) continue;
      el.style.width = box.w + 'px'; el.style.height = box.h + 'px'; el.style.left = box.x + 'px'; el.style.top = box.y + 'px';
    }
  }
  /** a transição escreve no invólucro depois do flush, para não brigar com os keyframes de x, y e escala */
  private armTrans(e: Entry, R: Reel) {
    const tr = e.trn, c = e.c; if (!tr || isA(c)) return;
    const h = transHold(this.P, c); if (h.pre < 1e-4 && h.post < 1e-4) { tr.style.transform = ''; tr.style.opacity = ''; return }
    const [W, H] = c.fr || [this.P.W, this.P.H], end = c.start + c.dur, a = c.start - h.pre, b = end + h.post;
    R.step(a - 1e-4, b + 1e-4, t => {
      let dx = 0, dy = 0, s = 1, op = 1, on = false;
      if (h.pre > 0 && h.inK && t >= c.start - h.pre && t < c.start + h.pre) { const o = transOff(h.inK, (t - (c.start - h.pre)) / (2 * h.pre), true, W, H); dx += o.dx; dy += o.dy; s *= o.s; op *= o.op; on = true }
      if (h.post > 0 && h.outK && t >= end - h.post && t < end + h.post) { const o = transOff(h.outK, (t - (end - h.post)) / (2 * h.post), false, W, H); dx += o.dx; dy += o.dy; s *= o.s; op *= o.op; on = true }
      if (!on || (Math.abs(dx) < .05 && Math.abs(dy) < .05 && Math.abs(s - 1) < 1e-3 && op > .999)) { tr.style.transform = ''; tr.style.opacity = ''; return }
      const TS = e.G || e.V, x = this.val(TS, 'x'), y = this.val(TS, 'y');
      tr.style.transform = `translate(${(x + dx).toFixed(3)}px,${(y + dy).toFixed(3)}px) scale(${s.toFixed(4)}) translate(${(-x).toFixed(3)}px,${(-y).toFixed(3)}px)`;
      tr.style.opacity = op < .999 ? op.toFixed(4) : '';
    });
  }

  /** transformação no mundo (já com o pai) para seleção e arrasto no palco */
  world(c: Clip, dep = 0): (Xf & { w: number; h: number; op: number; H?: Hom }) | null {
    const e = this.els.get(c.id); if (!e) return null;
    const tx0 = c.type === 'text', sz = () => ({ w: tx0 ? e.V.offsetWidth : this.val(e.V, 'width'), h: tx0 ? e.V.offsetHeight : this.val(e.V, 'height'), op: this.val(e.X && e.pv && !e.kids ? e.pv : e.V, 'opacity') });
    if (this.d3.has(c.id)) {
      const M = this.face(c), H = this.hom(c, M), w = H[8] > 1e-3 ? H[8] : 1e-3;
      let rot = 0, scale = 1; for (let o: Clip | undefined = c, d = 0; o && d < 64; o = byId(this.P, o.parent), d++) { const x = this.els.get(o.id)!, T = x.G || x.V; rot += this.val(T, 'rotation') + (this.jitter(o)?.r || 0); scale *= this.val(T, 'scale') }
      return { x: H[2] / w, y: H[5] / w, rot, scale, ...sz(), H };
    }
    const TS = e.G || e.V, gp = (el: Element, p: string) => this.val(el, p), j = this.jitter(c);
    const loc: Xf = { x: gp(TS, 'x') + (j?.x || 0), y: gp(TS, 'y') + (j?.y || 0), rot: gp(TS, 'rotation') + (j?.r || 0), scale: gp(TS, 'scale') };
    const par = c.parent && byId(this.P, c.parent);
    const P = par && dep < 16 ? this.world(par, dep + 1) : null;
    const o = compose(P, loc);
    const tx = c.type === 'text';
    return { ...o, w: tx ? e.V.offsetWidth : gp(e.V, 'width'), h: tx ? e.V.offsetHeight : gp(e.V, 'height'), op: gp(e.V, 'opacity') };
  }
  /** matriz 3D da face da frente de um clipe, no espaço da composição (sem a perspectiva) */
  face(c: Clip, dep = 0): DOMMatrix {
    const e = this.els.get(c.id)!, T = e.G || e.V, g = (p: string) => this.val(T, p), par = byId(this.P, c.parent), th = e.X ? +c.p.th : 0, s = g('scale') || 1e-4, j = this.jitter(c);
    return (par && dep < 64 ? this.face(par, dep + 1) : new DOMMatrix()).translate(g('x') + (j?.x || 0), g('y') + (j?.y || 0), g('z'))
      .rotateAxisAngle(0, 0, 1, g('rotation') + (j?.r || 0)).rotateAxisAngle(0, 1, 0, g('rotationY')).rotateAxisAngle(1, 0, 0, g('rotationX')).scale(s, s, s).translate(0, 0, th / 2);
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
    if (!this.d3.has(c.id)) return null; const par = byId(this.P, c.parent), e = this.els.get(c.id)!;
    if (!par && c.p.pvo !== 'comp') return null;
    return this.hom(c, (par ? this.face(par) : new DOMMatrix()).translate(0, 0, this.val(e.G || e.V, 'z') + (e.X ? c.p.th / 2 : 0)));
  }
  parentWorld(c: Clip) { const p = c.parent && byId(this.P, c.parent); return p ? this.world(p) : null }

  /** sincroniza vídeo e áudio com o tempo (prévia) */
  syncMedia(t: number, playing: boolean) {
    this.playing = playing;
    for (const e of this.els.values()) {
      // com o som à parte, o elemento de vídeo só acompanha o tempo, mudo
      if (e.snd && e.media) { this.drive(e, e.media, t, playing, true); this.drive(e, e.snd, t, playing, false) }
      else if (e.media) this.drive(e, e.media, t, playing, false);
    }
  }
  private drive(e: Entry, m: HTMLMediaElement, t: number, playing: boolean, quiet: boolean) {
    const c = e.c, [a, b] = span(c), on = t >= a && t < b, rv = fxOn(c.p).rv, muted = marked(this.P, c, 'mute');
    if (!on) {
      if (!m.paused) m.pause();
      // o clipe acabou, mas a sala continua: o elemento entra em silêncio e o ganho de saída fica no volume, sem o fade.
      // um salto grande esvazia a sala; atravessar o fim do clipe, quadro a quadro, não
      if (rv && !quiet) this.opts.rig?.sync(m, c, muted || !playing ? 0 : Math.max(0, gainHold(c, Math.max(t, a))), playing, 0, playing && Math.abs(t - this.t) > .35);
      return;
    }
    const target = srcAt(c, t - c.start), sp = rate(c) * (playing ? this.playAt : 1); if (m.playbackRate !== sp) m.playbackRate = sp; m.preservesPitch = !c.p.vari;
    const vol = muted ? 0 : Math.max(0, rv ? gainHold(c, t) : gain(c, t)), pre = rv ? fadeAt(c, t - c.start) : 1, off = !vol;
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
    return [...this.els.values()].filter(e => e.cv && (e.c.type === 'video' || (e.c.type === 'image' && (isGraded(e.c) || e.c.p.cut))) && t >= liveSpan(this.P, e.c)[0] - 1e-6 && t < liveSpan(this.P, e.c)[1] - 1e-6 && !marked(this.P, e.c, 'off')).map(e => ({ c: e.c, cv: e.cv!, img: e.c.type === 'image' ? e.img : undefined }));
  }
  /** imagens que o export precisa esperar carregar */
  images() { return [...this.els.values()].flatMap(e => e.img ? [e.img] : []) }
}
