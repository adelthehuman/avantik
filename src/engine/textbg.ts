// Fundo do texto: uma caixa por linha ou uma só no parágrafo inteiro, com cantos arredondados.
// Fica numa camada atrás das letras, com uma cópia invisível do texto para ter a largura de cada linha. Linhas que se encostam viram
// um contorno só, com os cantos de dentro também arredondados. A opacidade é da camada. As medidas são em em, e acompanham o tamanho da letra animado.
import { Clip, clamp } from './model';
import { textSplitMode, tokenizeWords } from './textanim';

/** altura de referência de uma linha, em em: com mais entrelinha as caixas se separam em vez de crescer */
const LINE = 1.2;
/** recuo de cima e de baixo e o arredondamento, em em. Negativo passa da linha para fora */
export function backBox(p: Record<string, any>) {
  const y = ((+p.lh || LINE) - LINE) / 2 - p.tbgY, h = Math.max(0, LINE + 2 * p.tbgY);
  return { x: -p.tbgX, y, r: clamp(+p.tbgR || 0, 0, 1) * h / 2 };
}
/** texto em caminho e texto com espessura 3D não têm linhas retas onde pôr a caixa */
export const hasBack = (c: Clip) => c.type === 'text' && !!c.p.tbg && !c.p.tPath && !(+c.p.th > 0);

export const BACK_CSS = `
.hf-root .tbg{position:absolute;inset:0;white-space:pre;line-height:1.2;letter-spacing:calc(var(--ls,0)*1px);pointer-events:none}
.hf-root .tbg+.txt{position:relative}
.hf-root .tbo{position:absolute;inset:0}
.hf-root .tbr{display:flex}
.hf-root .tbi{position:relative;flex:none;white-space:pre}
.hf-root .tbt{opacity:0}
.hf-root .bw{display:inline-block}
.hf-root .tbs{position:absolute;left:0;top:0;width:1em;height:1em;overflow:visible}
.hf-root .tbo.all::before{content:'';position:absolute;inset:calc(var(--tby)*1em) calc(var(--tbx)*1em);background:var(--tbc);border-radius:calc(var(--tbr)*1em)}
`;

/** preenche a cópia de uma linha com a mesma divisão em palavras e letras do texto: a largura tem de ser a mesma */
function copy(to: HTMLElement, s: string, split: string, single: boolean) {
  if (split === 'none') { to.textContent = s; return }
  for (const tok of tokenizeWords(s)) {
    if (tok.wordIdx < 0) { if (!single) to.append(tok.text); continue }
    const w = document.createElement('span'); w.className = 'bw';
    if (split === 'char') for (const ch of [...tok.text]) { const i = document.createElement('span'); i.className = 'bw'; i.textContent = ch; w.append(i) }
    else w.textContent = tok.text;
    to.append(w);
  }
}
/** refaz as linhas da camada (o contador muda de texto a cada quadro) */
export function fillBack(el: Element, c: Clip, s: string) {
  const o = el.firstElementChild as HTMLElement; if (c.p.tbg !== 'line' || o.dataset.s === s) return; o.dataset.s = s;
  const svg = o.querySelector('.tbs');
  const single = c.p.wdAnim === 'single' && !c.p.num, split = textSplitMode(c); o.replaceChildren(...(svg ? [svg] : []));
  for (const ln of single ? [s] : s.split('\n')) {
    const r = document.createElement('div'); r.className = 'tbr'; r.style.cssText = `min-height:${+c.p.lh || LINE}em;justify-content:${c.p.align === 'left' ? 'flex-start' : c.p.align === 'right' ? 'flex-end' : 'center'}`;
    if (ln.trim()) { const i = document.createElement('div'), t = document.createElement('div'); i.className = 'tbi'; t.className = 'tbt'; copy(t, ln, split, single); i.append(t); r.append(i) }
    o.append(r);
  }
}
/** a camada de fundo de um texto. V recebe quanto a caixa passa do texto, para o Wipe não cortar as bordas */
export function makeBack(c: Clip, s: string, V: HTMLElement): HTMLElement {
  const p = c.p, b = backBox(p), el = document.createElement('div'), o = document.createElement('div'); el.className = 'tbg'; o.className = 'tbo' + (p.tbg === 'box' ? ' all' : '');
  el.style.lineHeight = String(p.lh || LINE); if (p.num) el.style.fontVariantNumeric = 'tabular-nums';
  o.style.cssText = `--tbx:${b.x};--tby:${b.y};--tbr:${b.r};--tbc:${p.tbgC};opacity:${p.tbgA}`;
  V.style.setProperty('--wx', String(Math.max(0, -b.x))); V.style.setProperty('--wy', String(Math.max(0, -b.y)));
  if (p.tbg === 'line') o.innerHTML = `<svg class="tbs" viewBox="0 0 1 1"><path fill="${p.tbgC}"/></svg>`;
  el.append(o); fillBack(el, c, s); return el;
}
interface Box { x0: number; x1: number; y0: number; y1: number }
const n4 = (v: number) => String(+v.toFixed(4));
/** contorno da união das caixas (de cima para baixo, todas alinhadas do mesmo jeito), com raio r em todo canto, de fora e de dentro.
 *  Num degrau menor que dois raios, o raio diminui até caber */
export function outline(L: Box[], r: number): string {
  const E = 1e-3, G: Box[][] = []; let end = -Infinity;
  for (const b of L) { if (b.x1 - b.x0 < E || b.y1 - b.y0 < E) continue; if (b.y0 <= end + E) G[G.length - 1].push(b); else G.push([b]); end = Math.max(end, b.y1) }
  return G.map(g => {
    const ys = [...new Set(g.flatMap(b => [b.y0, b.y1]))].sort((a, b) => a - b), S: Box[] = [];
    for (let i = 0; i < ys.length - 1; i++) {
      const y0 = ys[i], y1 = ys[i + 1], on = g.filter(b => b.y0 < (y0 + y1) / 2 && b.y1 > (y0 + y1) / 2), last = S[S.length - 1]; if (y1 - y0 < E || !on.length) continue;
      const x0 = Math.min(...on.map(b => b.x0)), x1 = Math.max(...on.map(b => b.x1));
      if (last && Math.abs(last.x0 - x0) < E && Math.abs(last.x1 - x1) < E) last.y1 = y1; else S.push({ x0, x1, y0: last ? last.y1 : y0, y1 });
    }
    const all = [...S.flatMap(b => [[b.x1, b.y0], [b.x1, b.y1]]), ...[...S].reverse().flatMap(b => [[b.x0, b.y1], [b.x0, b.y0]])];
    // tira pontos repetidos e os do meio de um lado reto
    let V = all.filter((p, i) => { const q = all[(i + all.length - 1) % all.length]; return Math.hypot(p[0] - q[0], p[1] - q[1]) > E });
    V = V.filter((p, i) => { const a = V[(i + V.length - 1) % V.length], b = V[(i + 1) % V.length]; return Math.abs((p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0])) > 1e-9 });
    return V.map((p, i) => {
      const a = V[(i + V.length - 1) % V.length], b = V[(i + 1) % V.length], la = Math.hypot(p[0] - a[0], p[1] - a[1]), lb = Math.hypot(b[0] - p[0], b[1] - p[1]), k = Math.min(r, la / 2, lb / 2);
      const at = (q: number[], l: number) => `${n4(p[0] + (q[0] - p[0]) * k / l)} ${n4(p[1] + (q[1] - p[1]) * k / l)}`, out = (p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0]) > 0;
      return `${i ? 'L' : 'M'}${at(a, la)}${k > E ? `A${n4(k)} ${n4(k)} 0 0 ${out ? 1 : 0} ${at(b, lb)}` : ''}`;
    }).join('') + 'Z';
  }).join('');
}
/** o contorno do fundo, em em, a partir do canto de cima do texto. Usa a medida do layout, com fração de pixel e sem as transformações */
export function backPath(V: HTMLElement, p: Record<string, any>): string {
  const o = V.querySelector<HTMLElement>('.tbo'); if (!o) return ''; const px = (el: Element, k: 'width' | 'height') => parseFloat(getComputedStyle(el)[k]) || 0;
  const b = backBox(p), size = parseFloat(getComputedStyle(o).fontSize) || 1, W = px(o, 'width') / size, L: Box[] = [];
  const add = (x: number, y: number, w: number, h: number) => L.push({ x0: x + b.x, x1: x + w - b.x, y0: y + b.y, y1: y + h - b.y });
  if (p.tbg === 'box') add(0, 0, W, px(o, 'height') / size);
  else { let y = 0; for (const r of o.querySelectorAll('.tbr')) { const h = px(r, 'height') / size, i = r.firstElementChild; if (i) { const w = px(i, 'width') / size; if (w > 0) add(p.align === 'left' ? 0 : p.align === 'right' ? W - w : (W - w) / 2, y, w, h) } y += h } }
  return outline(L, b.r);
}
/** redesenha o contorno das linhas quando a largura de alguma muda: contador, espaçamento animado, uma palavra por vez, fonte que chegou */
export function drawBack(c: Clip, V: HTMLElement) {
  const q = V.querySelector('.tbs path'); if (!q) return; const d = backPath(V, c.p); if (q.getAttribute('d') !== d) q.setAttribute('d', d);
}
