// Capa: uma tela própria dentro do Avantik. A prévia vira a folha da capa, a timeline sai e este painel traz o que se usa para montá-la:
// fundo (quadro do vídeo ou foto), textos prontos, fotos, formas, efeitos e camadas. Os clipes são os de sempre, dentro de nests.cover:
// inspetor, alças, máscaras, desfazer e exportação são os do app. Entrar e sair fica em app.ts (openCover e closeCover).
import { AvantikError } from '../errors';
import { Cover, COVER_BG, COVER_DUR, COVER_ID, coverBack, swapLayers } from '../engine/cover';
import { googleFontsHref } from '../engine/engine';
import { clamp, Clip, isA, mk, Project, srcAt, total } from '../engine/model';
import { api, showError } from './faults';

interface Host {
  /** a composição da capa, quando ela está aberta */ P(): Project; root(): Project; whole(): Project; on(): boolean; file(): string | null; busy(): string; epoch(): number;
  film(id: string): { im: HTMLImageElement; n: number; step: number } | undefined; pic(id: string): string | undefined;
  addMedia(f: { path: string; name: string; w: number; h: number }): string; photo(): Promise<string | null>; useMedia(id: string): Promise<void>; used(id: string): boolean;
  add(c: Clip): void; effect(k: string): Clip | null; shape(b: HTMLElement): void; insertBottom(): void;
  select(id: string | null): void; sel(id: string): boolean; /** mostra o vídeo neste instante na prévia; null volta à capa */ live(at: number | null): void;
  /** redesenha e fecha um passo do desfazer */ done(): void; close(): void; remove(): void; toast(s: string): void; esc(s: string): string;
  shapesHTML: string; effectsHTML: string;
}
const GEN = 'Cover frame', svg = (d: string) => `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const EYE = svg('<path d="M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12z"/><circle cx="12" cy="12" r="2.800"/>'), SHUT = svg('<path d="M4 4l16 16M9 6a9 9 0 0 1 3-.5c6 0 9.500 6.500 9.500 6.500a17 17 0 0 1-3 3.600M6 7.500A17 17 0 0 0 2.500 12S6 18.500 12 18.500a9 9 0 0 0 4-1"/>'), UP = svg('<path d="m6 14 6-6 6 6"/>'), DOWN = svg('<path d="m6 10 6 6 6-6"/>');
const TABS: [string, string][] = [['back', 'Background'], ['text', 'Text'], ['pics', 'Photos'], ['shapes', 'Shapes'], ['fx', 'Effects']];
/** textos prontos: [nome, amostra, ajustes]. Tamanhos em partes do lado menor do quadro */
export const TITLES: Record<string, [string, (s: number) => Record<string, any>]> = {
  title: ['Big title', s => ({ font: 'Anton', size: s * .15, upper: true, shA: .55, shX: 0, shY: s * .006, shB: s * .035 })],
  yellow: ['Yellow impact', s => ({ font: 'Anton', size: s * .14, upper: true, fill: '#ffd60a', sw: s * .012, stroke: '#000000' })],
  box: ['Label', s => ({ font: 'Inter', weight: 800, size: s * .075, fill: '#111111', tbg: 'line', tbgC: '#ffffff', tbgR: .25 })],
  red: ['Headline strip', s => ({ font: 'Anton', size: s * .1, upper: true, tbg: 'line', tbgC: '#e11d2e', tbgR: 0 })],
  outline: ['Outline', s => ({ font: 'Archivo Black', size: s * .11, upper: true, fill: '#ffffff', sw: s * .014, stroke: '#000000' })],
  neon: ['Neon sign', s => ({ font: 'Montserrat', weight: 800, size: s * .1, fill: '#ffffff', shA: 1, shX: 0, shY: 0, shB: s * .05, shN: 3, shC: '#b13bff' })],
  serif: ['Magazine', s => ({ font: 'Playfair Display', weight: 800, size: s * .11, shA: .4, shX: 0, shY: s * .004, shB: s * .03 })],
  hand: ['Handwritten', s => ({ font: 'Caveat', weight: 700, size: s * .14, shA: .5, shX: 0, shY: s * .004, shB: s * .02 })],
  sub: ['Subtitle', s => ({ font: 'Inter', weight: 600, size: s * .05, shA: .6, shX: 0, shY: s * .002, shB: s * .02 })],
  pill: ['Pill', s => ({ font: 'Poppins', weight: 700, size: s * .05, tbg: 'box', tbgC: '#875bff', tbgR: 1, tbgX: .7, tbgY: .3 })],
};
export function makeCover(X: Host) {
  const q = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>('#cover ' + s)!, body = q('#cvl'); let tab = 'back', working = false, sheet: { im: HTMLCanvasElement; key: string } | null = null, at = 0, holding = false, sig = '';
  const sample = (k: string) => { const p = TITLES[k][1](100), n = (v: number) => (v * 1.9).toFixed(1) + 'px'; return `font-family:'${p.font}',Inter,sans-serif;font-weight:${p.weight || 400};color:${p.fill || '#fff'};${p.upper ? 'text-transform:uppercase;' : ''}${p.sw ? `-webkit-text-stroke:3px ${p.stroke};paint-order:stroke fill;` : ''}${p.tbg ? `background:${p.tbgC};padding:2px 8px;border-radius:${p.tbgR >= 1 ? 20 : p.tbgR * 12}px;` : ''}${p.shA && !p.tbg ? `text-shadow:0 0 ${n(p.shB)} ${p.shC || '#000'};` : ''}` };
  body.innerHTML = `<label class="sck"><input type="checkbox" id="cvshow"><span>Show in timeline</span></label><p class="hint">Puts the cover on frame 1, in the preview and in the exported video.</p>
<div class="cvtabs" role="tablist" aria-label="Cover tools">${TABS.map(([k, l]) => `<button type="button" role="tab" data-cvt="${k}">${l}</button>`).join('')}</div>
<div id="cvpane">
<div data-cvp="back"><p class="hint">Drag along the video to choose the frame. The preview follows, and it becomes the background when you let go.</p><canvas id="cvs" tabindex="0" role="slider" aria-label="Frame for the cover" aria-valuemin="0"></canvas><p id="cvwait" role="status"></p><div class="acts sm"><button type="button" data-cv="photo">Use a photo as the background…</button></div></div>
<div data-cvp="text"><p class="hint">Click a style to add it. Change the words, font and colors on the right.</p><div class="cvtx">${Object.keys(TITLES).map(k => `<button type="button" data-cvx="${k}"><span class="s" aria-hidden="true" translate="no"><b style="${sample(k).replace(/"/g, '&quot;')}">Aa Bb</b></span><span>${TITLES[k][0]}</span></button>`).join('')}</div></div>
<div data-cvp="pics"><div class="acts sm"><button type="button" class="pri" data-cv="import">Import a photo…</button></div><div id="cvpics"></div></div>
<div data-cvp="shapes">${X.shapesHTML}</div>
<div data-cvp="fx"><p class="hint">An effect goes above the pictures and below the text. Change its place in Layers.</p>${X.effectsHTML}</div>
</div><h3>Layers</h3><div id="cvlay" role="listbox" aria-label="Layers"></div>
<label class="sck" id="cvgl"><input type="checkbox" id="cvguide"><span>Show the 3:4 profile grid cut</span></label>
<div class="acts sm"><button type="button" data-cv="save">Save as image</button><button type="button" data-cv="rm">Remove cover</button></div>`;
  const cv = q<HTMLCanvasElement>('#cvs'), fps = () => X.root().fps || 30, end = () => Math.max(0, total(X.root()) - 1 / fps()), meta = (): Cover => X.root().cover || {};
  let guide = localStorage.getItem('coverGuide') !== '0';

  /** tira do vídeo inteiro: a mídia mais na frente em cada instante */
  function film() {
    const P = X.root(), w = cv.clientWidth, h = cv.clientHeight, d = devicePixelRatio || 1; if (!w) return; const vis = P.clips.filter(c => !isA(c) && !P.vt[c.track]?.off && c.type === 'video' && c.media).sort((a, b) => b.track - a.track);
    const key = JSON.stringify([w, d, P.W, P.H, total(P), vis.map(c => [c.media, c.start, c.dur, c.srcIn, c.track, !!X.film(c.media!)])]);
    if (sheet?.key !== key) {
      const im = document.createElement('canvas'); im.width = w * d; im.height = h * d; const g = im.getContext('2d')!; g.scale(d, d); const tw = Math.max(18, Math.min(w / 4, h * P.W / P.H));
      for (let x = 0; x < w; x += tw) {
        const t = clamp((x + tw / 2) / w, 0, 1) * end(), c = vis.find(c => t >= c.start && t < c.start + c.dur), F = c && X.film(c.media!); if (!F) continue; g.save(); g.beginPath(); g.rect(x, 0, tw, h); g.clip();
        const sw = F.im.naturalWidth / F.n, sh = F.im.naturalHeight, s = Math.max(tw / sw, h / sh), i = clamp(Math.floor(srcAt(c!, t - c!.start) / F.step), 0, F.n - 1); g.drawImage(F.im, i * sw, 0, sw, sh, x + (tw - sw * s) / 2, (h - sh * s) / 2, sw * s, sh * s); g.restore();
      }
      sheet = { im, key };
    }
    const x = clamp(end() ? at / end() : 0, 0, 1) * (w - 4); cv.width = w * d; cv.height = h * d; const g = cv.getContext('2d')!; g.drawImage(sheet.im, 0, 0); g.scale(d, d);
    g.fillStyle = 'rgba(0,0,0,.6)'; g.fillRect(x - 1, 0, 6, h); g.fillStyle = '#fff'; g.fillRect(x, 0, 4, h); cv.setAttribute('aria-valuemax', end().toFixed(2)); cv.setAttribute('aria-valuenow', at.toFixed(2));
  }
  /** as fontes das amostras, só quando a aba Text é aberta */
  function fonts() { if (document.getElementById('cvfonts')) return; const l = document.createElement('link'); l.id = 'cvfonts'; l.rel = 'stylesheet'; l.href = googleFontsHref(Object.values(TITLES).map(t => t[1](100).font)); document.head.append(l) }
  const layers = () => X.P().clips.filter(c => !isA(c)).sort((a, b) => b.track - a.track);
  function render() {
    if (!X.on()) return; const P = X.P(), v = meta(); if (!holding && !working) at = v.at ?? at;
    q<HTMLInputElement>('#cvshow').checked = !!v.show; for (const b of body.querySelectorAll<HTMLElement>('[data-cvt]')) { const on = b.dataset.cvt === tab; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1 } for (const p of body.querySelectorAll<HTMLElement>('[data-cvp]')) p.hidden = p.dataset.cvp !== tab;
    if (tab === 'text') fonts();
    const tall = P.H / P.W > 1.4; q('#cvgl').hidden = !tall; q<HTMLInputElement>('#cvguide').checked = guide; for (const d of [document, document.querySelector('#cvgrid') ? null : cvDoc()]) { const g = d?.querySelector<HTMLElement>('#cvgrid'); if (g) { g.hidden = !tall || !guide; g.style.inset = `${(1 - P.W * 4 / 3 / P.H) * 50}% 0` } }
    q('#cvwait').textContent = working ? 'Getting the frame…' : ''; for (const b of body.querySelectorAll<HTMLButtonElement>('[data-cv=save],[data-cv=photo]')) b.disabled = working;
    const L = layers(), s = JSON.stringify([L.map(c => [c.id, c.type, c.type === 'text' ? c.p.text : c.name, c.track, !!P.vt[c.track]?.off, X.sel(c.id)]), tab, Object.keys(P.media).map(k => !!X.pic(k))]); if (s === sig) { if (tab === 'back') film(); return } sig = s;
    q('#cvlay').innerHTML = L.map((c, i) => { const off = !!P.vt[c.track]?.off, own = c.type === 'text' ? String(c.p.text || '').replace(/\s+/g, ' ').slice(0, 60) || c.name : c.name;
      return `<div class="cvr${X.sel(c.id) ? ' on' : ''}${off ? ' off' : ''}"><button type="button" role="option" aria-selected="${X.sel(c.id)}" data-cvl="${X.esc(c.id)}"${c.id === COVER_BG || c.type === 'fx' ? '' : ' translate="no"'}>${X.esc(own)}</button><button type="button" class="ib" data-cvm="up" data-i="${i}" title="Bring forward" aria-label="Bring forward"${i ? '' : ' disabled'}>${UP}</button><button type="button" class="ib" data-cvm="down" data-i="${i}" title="Send backward" aria-label="Send backward"${i < L.length - 1 ? '' : ' disabled'}>${DOWN}</button><button type="button" class="ib" data-cvm="eye" data-i="${i}" title="${off ? 'Show' : 'Hide'}" aria-label="${off ? 'Show' : 'Hide'}" aria-pressed="${!off}">${off ? SHUT : EYE}</button></div>` }).join('') || '<p class="hint">Nothing here yet. Start with a background.</p>';
    if (tab === 'pics') q('#cvpics').innerHTML = Object.entries(P.media).filter(([k, m]) => m.kind === 'image' && !m.lib && X.pic(k)).map(([k, m]) => `<button type="button" data-cvi="${X.esc(k)}" title="${X.esc(m.name)}" aria-label="${X.esc(m.name)}" translate="no"><img src="${X.esc(X.pic(k)!)}" alt=""></button>`).join('') || '<p class="hint">Photos you import into the project show up here. You can also drop photos on the preview.</p>';
    if (tab === 'back') film();
  }
  /** a guia 3:4 mora na prévia, que pode estar em outra janela */
  let cvDoc: () => Document | null = () => null;

  /** põe a imagem no fundo, no lugar da que estava. Efeitos e ajustes do fundo continuam */
  function setBack(id: string, from?: number) {
    const P = X.P(), b = coverBack(id, P.media[id], P.W, P.H), old = P.clips.find(c => c.id === COVER_BG), was = old?.media;
    if (old) { old.media = id; old.kf = {}; Object.assign(old.p, { x: b.p.x, y: b.p.y, w: b.p.w, h: b.p.h, scale: 1, rot: 0 }) } else { if (P.clips.length) X.insertBottom(); b.track = 0; P.clips.push(b) }
    const v = meta(); if (from === undefined) delete v.at; else v.at = from;
    if (was && was !== id && P.media[was]?.name.startsWith(GEN) && !X.used(was)) delete P.media[was]; // o quadro que a capa antiga gerou
    X.done();
  }
  /** desenha um quadro num PNG, na pasta do projeto */
  async function still(J: Project, t: number, name: string) {
    const e = X.epoch(); working = true; render();
    try { const r = await api.extractFrame(JSON.stringify({ ...J, open: undefined }), t, X.file(), name); return X.epoch() === e && X.on() ? r as { path: string; name: string; w: number; h: number } : null }
    catch (x) { showError(AvantikError.from(x, 'EXP-003')); return null } finally { working = false }
  }
  /** o quadro do vídeo neste instante vira o fundo */
  async function take(t: number) {
    at = t; const no = X.busy(); if (no) { X.live(null); render(); return X.toast(no) }
    const r = await still({ ...X.whole(), cover: undefined }, t, GEN); holding = false; if (r) setBack(X.addMedia(r), t); X.live(null); render();
  }
  /** acima das fotos e abaixo dos textos e formas */
  function effect(k: string) {
    const c = X.effect(k); if (!c) return; const P = X.P(); for (; ;) { const below = layers().find(o => o.track < c.track); if (!below || !['text', 'rect', 'ellipse', 'tri', 'star', 'line', 'poly', 'path'].includes(below.type)) break; swapLayers(P, c.track, below.track) } X.done(); render();
  }
  q('#cvd').onclick = () => X.close();
  body.addEventListener('click', async e => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('button'); if (!b) return; const D = b.dataset, P = X.P();
    if (D.cvt) { tab = D.cvt; return render() }
    if (D.cvl) return X.select(D.cvl);
    if (D.cvm) {
      const L = layers(), i = +D.i!, c = L[i]; if (!c) return;
      if (D.cvm === 'eye') { while (P.vt.length <= c.track) P.vt.push({}); P.vt[c.track].off = !P.vt[c.track].off } else { const o = L[i + (D.cvm === 'up' ? -1 : 1)]; if (!o) return; swapLayers(P, c.track, o.track) } X.done(); return render();
    }
    if (D.cvx) { const c = mk('text', { text: TITLES[D.cvx][0], name: TITLES[D.cvx][0], align: 'center', dur: COVER_DUR, w: P.W * .88, x: P.W / 2, y: P.H * (.3 + .1 * (P.clips.filter(c => c.type === 'text').length % 5)), ...TITLES[D.cvx][1](Math.min(P.W, P.H)) }, P.W, P.H); return X.add(c) }
    if (D.cvi) return void X.useMedia(D.cvi);
    if (D.lay) return effect(D.lay);
    if (D.fxc !== undefined) { for (const o of body.querySelectorAll<HTMLElement>('[data-fxc]')) o.setAttribute('aria-pressed', String(o === b)); for (const s of body.querySelectorAll<HTMLElement>('[data-fxg]')) s.hidden = !!D.fxc && s.dataset.fxg !== D.fxc; return }
    if (D.add || D.lib || D.shape) return X.shape(b);
    if (D.cv === 'rm') return X.remove();
    if (D.cv === 'photo') { const id = await X.photo(); if (id && X.on()) { setBack(id); X.select(COVER_BG) } return render() }
    if (D.cv === 'import') { const id = await X.photo(); if (id && X.on()) await X.useMedia(id); return render() }
    if (D.cv === 'save' && !working) { const no = X.busy(); if (no) return X.toast(no); const W = X.whole(), r = await still({ ...W, cover: { ...W.cover, show: true } }, 0, 'Cover'); render(); if (r) { X.toast(`Cover saved: ${r.name}`); api.reveal(r.path) } }
  });
  body.addEventListener('keydown', e => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-cvt]'), d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (!b || !d) return; e.preventDefault(); e.stopPropagation(); tab = TABS[(TABS.findIndex(t => t[0] === tab) + d + TABS.length) % TABS.length][0]; render(); q(`[data-cvt=${tab}]`).focus() });
  q<HTMLInputElement>('#cvshow').onchange = e => { const v = X.root().cover; if (v) { if ((e.target as HTMLInputElement).checked) v.show = true; else delete v.show; X.done() } };
  q<HTMLInputElement>('#cvguide').onchange = e => { guide = (e.target as HTMLInputElement).checked; localStorage.setItem('coverGuide', guide ? '1' : '0'); render() };
  // tira do vídeo: a prévia mostra o vídeo enquanto arrasta, e ao soltar o quadro vira o fundo
  const go = (x: number) => { const r = cv.getBoundingClientRect(), f = fps(); at = Math.round(clamp((x - r.left) / r.width, 0, 1) * end() * f) / f; X.live(at); film() };
  cv.onpointerdown = e => { if (e.button || working) return; holding = true; X.select(null); cv.setPointerCapture(e.pointerId); go(e.clientX); cv.onpointermove = ev => go(ev.clientX) };
  cv.onlostpointercapture = () => { cv.onpointermove = null; if (holding && X.on()) void take(at) };
  let T: ReturnType<typeof setTimeout>; cv.onkeydown = e => { const d = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0; if (!d || working) return; e.preventDefault(); e.stopPropagation(); holding = true; at = clamp(at + d * (e.shiftKey ? 10 : 1) / fps(), 0, end()); X.live(at); film(); clearTimeout(T); T = setTimeout(() => { if (holding && X.on()) void take(at) }, 600) };
  new ResizeObserver(() => { if (X.on() && tab === 'back') film() }).observe(body);
  return {
    render, take, where: (f: () => Document | null) => { cvDoc = f }, /** saiu da capa no meio de um arrasto */ stop() { holding = false; clearTimeout(T); X.live(null) },
    /** a capa acabou de abrir. fresh: ainda não tem nada, e começa com o quadro em que a pessoa estava */ opened(fresh: boolean, t: number) { tab = 'back'; sig = ''; sheet = null; at = meta().at ?? t; render(); if (fresh && X.root().clips.some(c => !isA(c))) { X.live(t); void take(t) } },
  };
}
export { COVER_ID };
