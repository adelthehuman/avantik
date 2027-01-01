// Prévia numa janela à parte, para quem usa mais de um monitor. O #wrap de verdade muda de documento, com tudo o que há nele (imagem,
// alças, máscaras, caneta): não existe uma segunda prévia. O código continua todo nesta página; a outra janela só mostra e devolve os eventos.
import { note } from '../errors';
import { also } from './i18n';

interface Host { /** a prévia trocou de janela: refaz o desenho */ moved(): void; /** a janela mudou de tamanho ou de monitor */ resized(): void; save(): void; toast(s: string): void }
const PASS = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'click', 'keydown', 'keyup'], CLIP = ['copy', 'cut', 'paste', 'beforecopy', 'beforecut', 'beforepaste'];
export function makePopout(X: Host) {
  const wrap = document.querySelector<HTMLElement>('#wrap')!, off = document.querySelector<HTMLElement>('#wrapoff')!, btn = document.querySelector<HTMLElement>('#bpop')!;
  let win: Window | null = null, watch: MutationObserver[] = [], unhook = () => { };

  /** cores, classes e folhas de estilo (com as fontes do projeto) iguais às desta página, agora e quando mudarem */
  function mirror(d: Document) {
    const twin = new Map<Element, Element>();
    const look = () => { const a = document.documentElement, b = d.documentElement; b.lang = a.lang; if (a.dataset.look) b.dataset.look = a.dataset.look; else delete b.dataset.look; d.body.className = [...document.body.classList].filter(c => c !== 'side' && c !== 'popped' && !/on$/.test(c)).join(' ') + ' popwin' };
    const head = () => {
      const L = [...document.head.querySelectorAll<HTMLElement>('style,link[rel=stylesheet]')]; for (const [a, b] of twin) if (!L.includes(a as HTMLElement)) { b.remove(); twin.delete(a) }
      for (const a of L) {
        let b = twin.get(a) as any; if (!b) { b = d.createElement(a.tagName); if (a.tagName === 'LINK') b.rel = 'stylesheet'; twin.set(a, b); d.head.append(b) }
        if (a.tagName === 'LINK') { const h = (a as HTMLLinkElement).href; if (b.href !== h) b.href = h } else if (b.textContent !== a.textContent) b.textContent = a.textContent;
      }
    };
    look(); head(); const A = new MutationObserver(look), B = new MutationObserver(head);
    for (const e of [document.documentElement, document.body]) A.observe(e, { attributes: true, attributeFilter: ['class', 'data-look', 'lang'] }); B.observe(document.head, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['href'] }); watch = [A, B];
  }
  /** os eventos que sobem até a janela da prévia chegam aos atalhos e arrastos desta página, com o mesmo alvo e as mesmas coordenadas */
  function forward(w: Window) {
    const d = w.document, send = (e: Event, to: EventTarget, c: Event) => { Object.defineProperty(c, 'target', { value: e.target }); to.dispatchEvent(c); if (c.defaultPrevented) e.preventDefault() };
    for (const k of PASS) w.addEventListener(k, e => {
      if (/^key/.test(k) && (e.target as HTMLElement).closest?.('input,textarea,select')) return;
      send(e, window, new (e.constructor as any)(k, pick(e)));
    });
    for (const k of CLIP) d.addEventListener(k, e => { const c = new Event(k, { bubbles: true, cancelable: true }); Object.defineProperty(c, 'clipboardData', { value: (e as ClipboardEvent).clipboardData }); send(e, document, c) });
    // soltar um arquivo ali trocaria a página da janela pelo arquivo
    for (const k of ['dragover', 'drop']) w.addEventListener(k, e => { e.preventDefault(); if (k === 'drop') X.toast('Drop files in the main window') });
    // um campo que ficou com o foco na janela principal engoliria os atalhos
    w.addEventListener('focus', () => { (document.activeElement as HTMLElement | null)?.blur?.() });
  }
  const KEYS = ['clientX', 'clientY', 'screenX', 'screenY', 'button', 'buttons', 'detail', 'ctrlKey', 'shiftKey', 'altKey', 'metaKey', 'pointerId', 'pointerType', 'pressure', 'isPrimary', 'key', 'code', 'location', 'repeat', 'isComposing'];
  const pick = (e: any) => { const o: any = { bubbles: true, cancelable: true }; for (const k of KEYS) if (e[k] !== undefined) o[k] = e[k]; return o };

  function open() {
    if (win) { win.focus(); return } const w = window.open('about:blank', 'preview'); if (!w) { note('the preview window did not open', 'APP-001'); return X.toast('The preview window could not open') }
    win = w; const d = w.document; d.title = 'Avantik'; mirror(d); d.body.append(wrap); document.body.classList.add('popped'); off.hidden = false; forward(w);
    const size = () => { if (win === w) X.resized() }, gone = () => back(false), fonts = () => { if (win === w) X.resized() };
    w.addEventListener('resize', size); w.addEventListener('pagehide', gone); d.fonts.addEventListener('loadingdone', fonts); const un = also(d.body);
    unhook = () => { un(); w.removeEventListener('resize', size); w.removeEventListener('pagehide', gone); d.fonts.removeEventListener('loadingdone', fonts) };
    done();
  }
  /** traz a prévia de volta. close: a janela ainda está aberta */
  function back(close = true) { const w = win; if (!w) return; win = null; unhook(); for (const o of watch) o.disconnect(); off.before(wrap); off.hidden = true; document.body.classList.remove('popped'); if (close) w.close(); done() }
  function done() { btn.setAttribute('aria-pressed', String(!!win)); X.moved(); setTimeout(X.save, 300) } // com atraso: ao encerrar o app esta janela fecha junto, e isso não é pedir a prévia de volta
  const flip = () => win ? back() : open();
  btn.onclick = flip; off.querySelector<HTMLElement>('[data-pop=back]')!.onclick = () => back(); off.querySelector<HTMLElement>('[data-pop=show]')!.onclick = () => win?.focus(); wrap.querySelector<HTMLElement>('#popback')!.onclick = () => back();
  // esta página recarrega ou fecha: a outra janela vai junto, e volta sozinha ao abrir (a preferência não muda)
  addEventListener('pagehide', () => { const w = win; win = null; unhook(); w?.close() });
  return { flip, open, back, on: () => !!win, win: () => win };
}
