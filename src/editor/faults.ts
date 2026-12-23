// Erros na tela: diálogo com a dica de conserto, cópia dos detalhes e relato. O registro em arquivo fica no processo principal.
import { AvantikError, bridge, Code, CATALOG, Fault, note, privateWords, setSink } from '../errors';

export const api = bridge((window as any).api);
const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;
const el = (tag: string, text = '', cls = '') => { const e = document.createElement(tag); e.textContent = text; e.className = cls; return e }; // textContent: nome de arquivo nunca vira HTML
let project: () => any = () => null;
/** nomes e textos do projeto aberto, para o processo principal tirar do registro e do relato */
const words = () => { try { return privateWords(project()) } catch { return [] } }; // um projeto quebrado não pode impedir o registro do erro
setSink((e, level) => { api.log(e.toFault(), level, words()).catch((x: unknown) => console.error('log', x)) });

// ---------- diálogo ----------
let shown: AvantikError[] = [], back: HTMLElement | null = null;
const box = () => $('#err'), button = (label: string, f: (b: HTMLButtonElement) => unknown, pri = false) => { const b = el('button', label, pri ? 'pri' : '') as HTMLButtonElement; b.onclick = () => f(b); return b };
const open = () => { if (!box().classList.contains('on')) back = document.activeElement as HTMLElement; box().classList.add('on') };
export const errorOpen = () => box().classList.contains('on');
export function closeError() { box().classList.remove('on'); shown = []; back?.focus?.(); back = null }
/** mostra o erro com título, explicação e dica. Vários ao mesmo tempo (dez mídias que sumiram) viram um diálogo só */
export function showError(x: unknown, code: Code = 'APP-001', about?: string) {
  const e = AvantikError.from(x, code, about); note(e, code, 'error');
  if (shown.some(s => s.code === e.code && s.about === e.about && s.detail === e.detail)) return e;
  shown.push(e); draw(); return e;
}
function draw() {
  const by = new Map<Code, AvantikError[]>(); for (const e of shown) by.set(e.code, [...(by.get(e.code) || []), e]); const one = by.size === 1;
  $('#errT').textContent = one ? shown[0].title : `${by.size} problems found`; const B = $('#errB'); B.replaceChildren();
  for (const [code, L] of by) {
    const [title, text, hint] = CATALOG[code], d = el('section'); if (!one) d.append(el('h3', title)); d.append(el('p', text));
    const names = [...new Set(L.map(e => e.about).filter(Boolean))] as string[]; if (names.length) { const u = el('ul', '', 'errf'); for (const n of names.slice(0, 8)) u.append(el('li', n)); if (names.length > 8) u.append(el('li', `and ${names.length - 8} more`)); d.append(u) }
    d.append(el('p', hint, 'hintfix'), el('code', code)); B.append(d);
  }
  const L = shown.map(e => e.toFault());
  $('#errA').replaceChildren(button('Report bug', () => reportBug(L)), button('Copy details', async b => { if (await copy(await api.report(L, false, words()))) b.textContent = 'Copied' }), button('Close', closeError, true));
  open(); $<HTMLButtonElement>('#errA .pri').focus();
}
const copy = async (s: string) => { try { await api.copy(s); return true } catch (e) { note(e, 'APP-001'); return false } };

/** o relato inteiro aparece antes: a pessoa lê, copia e decide. Nada é enviado pelo app */
export async function reportBug(L: Fault[] = []) {
  shown = []; const text: string = await api.report(L, true, words()), pre = el('pre', text, 'capp'); pre.tabIndex = 0;
  $('#errT').textContent = 'Report a bug';
  const said = el('p', '', 'hintfix'); said.setAttribute('role', 'status');
  $('#errB').replaceChildren(el('p', 'This is the whole report. Media, file names and project content are not included, and nothing is sent until you post it.'), pre, said);
  const go = button('Copy and open GitHub', async () => {
    if (!await copy(text)) { said.textContent = `The report could not be copied. Select the text above and press ${api.isMac() ? 'Cmd+C' : 'Ctrl+C'}.`; return }
    try { await api.openIssue(L[0]?.code || ''); said.textContent = 'Report copied. Paste it in the page that opened.' } catch { said.textContent = 'Report copied, but the browser did not open.' } // já registrado pelo processo principal
  }, true);
  $('#errA').replaceChildren(button('Show log files', () => api.showLogs().catch((e: unknown) => showError(e, 'APP-007'))), button('Copy report', async b => { if (await copy(text)) b.textContent = 'Copied' }), button('Close', closeError), go);
  open(); go.focus();
}

// ---------- aviso rápido ----------
let hideT: ReturnType<typeof setTimeout>;
/** para o que não impede de continuar: aviso com o código e um botão para os detalhes */
export function tellError(x: unknown, code: Code = 'APP-001', about?: string) {
  const e = AvantikError.from(x, code, about); note(e, code, 'error'); if (errorOpen()) return e; const T = $('#errtoast');
  T.replaceChildren(el('span', `${e.title}${e.about ? ': ' + e.about : ''}`), button('Details', () => { T.classList.remove('on'); showError(e) })); T.classList.add('on'); clearTimeout(hideT); hideT = setTimeout(() => T.classList.remove('on'), 8000); return e;
}

/** liga os avisos do que ninguém tratou. `P`: o projeto aberto, só para saber o que esconder */
export function watch(P: () => any) {
  project = P;
  addEventListener('error', e => { if (/^ResizeObserver loop/.test(e.message)) return; tellError(e.error || e.message) }); // esse aviso do navegador é inofensivo
  addEventListener('unhandledrejection', e => { e.preventDefault(); tellError(e.reason) });
  addEventListener('keydown', e => {
    if (!errorOpen()) return; e.stopImmediatePropagation(); if (e.key === 'Escape') { e.preventDefault(); return closeError() }
    if (e.key === 'Tab') { const L = [...box().querySelectorAll<HTMLElement>('button,pre')], i = L.indexOf(document.activeElement as HTMLElement); e.preventDefault(); L[(i + (e.shiftKey ? -1 : 1) + L.length) % L.length].focus() }
  }, true);
  api.onFault((f: Fault) => tellError(AvantikError.of(f)));
  document.fonts.addEventListener('loadingerror', e => { for (const f of (e as FontFaceSetLoadEvent).fontfaces) { const n = f.family.replace(/"/g, ''); if (project()?.fonts?.some((x: any) => x.family === n)) tellError('font face failed to load', 'IMP-006', n) } });
}
