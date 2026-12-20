// Fontes instaladas no Mac e o seletor de fontes: busca, lista com cada nome na própria fonte e os pesos que existem.
import { note } from '../errors';
import { FONTS_GOOGLE, FONTQ } from '../engine/model';

interface Fam { w: number[]; ital: boolean }
export const system = new Map<string, Fam>();
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' } as any)[c]);
const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
function weight(style: string) {
  const s = style.toLowerCase().replace(/[\s-]/g, ''), n = /^w(\d)$/.exec(s); if (n) return Math.max(100, +n[1] * 100);
  for (const [r, w] of [[/thin|hairline/, 100], [/(extra|ultra)light/, 200], [/light/, 300], [/medium/, 500], [/(semi|demi)(bold)?/, 600], [/(extra|ultra)bold|heavy/, 800], [/black|ultra/, 900], [/bold/, 700]] as const) if (r.test(s)) return w;
  return 400;
}
/** lê as fontes do sistema. O Chromium só libera com um clique ou pelo processo principal. */
export async function load() {
  const q = (window as any).queryLocalFonts; if (!q) return; let L: any[] = []; try { L = await q() } catch (e) { note(e, 'APP-006'); return }
  system.clear();
  for (const f of L) {
    if (f.family.startsWith('.')) continue; let m = system.get(f.family); if (!m) system.set(f.family, m = { w: [], ital: false });
    if (/italic|oblique/i.test(f.style)) m.ital = true; const w = weight(f.style); if (!m.w.includes(w)) m.w.push(w);
  }
  for (const m of system.values()) m.w.sort((a, b) => a - b);
}
const NAMES: Record<number, string> = { 100: 'Thin', 200: 'Extra light', 300: 'Light', 400: 'Regular', 500: 'Medium', 600: 'Semibold', 700: 'Bold', 800: 'Extra bold', 900: 'Black' };
/** pesos para o seletor: só os que a fonte tem, quando dá para saber */
export function weights(family: string, cur: number): Record<string, string> {
  const g = FONTS_GOOGLE.includes(family) ? (FONTQ[family] || '400;700').split(';').map(Number) : null, w = [...(system.get(family)?.w || g || [100, 200, 300, 400, 500, 600, 700, 800, 900])];
  if (!w.includes(cur)) w.push(cur); w.sort((a, b) => a - b);
  return Object.fromEntries(w.map(n => [' ' + n, `${n} ${NAMES[n] || ''}`])); // o espaço mantém a ordem e some na conversão para número
}

let box: HTMLElement | null = null, close = () => { };
/** abre a lista perto do botão; chama pick ao escolher e peek ao passar pelos nomes com as setas */
export function open(at: HTMLElement, cur: string, project: string[], pick: (f: string) => void) {
  if (box) { close(); return }
  const el = box = document.createElement('div'); el.id = 'fontpop'; el.innerHTML = '<input type="search" placeholder="Search fonts…" aria-label="Search fonts"><div class="fl" role="listbox" aria-label="Fonts"></div>';
  document.body.append(el); const inp = el.querySelector('input')!, list = el.querySelector<HTMLElement>('.fl')!;
  const r = at.getBoundingClientRect(), H = Math.min(440, innerHeight - 24); el.style.width = Math.max(280, r.width) + 'px'; el.style.height = H + 'px'; el.style.left = Math.max(8, Math.min(r.left, innerWidth - Math.max(280, r.width) - 8)) + 'px'; el.style.top = Math.max(12, Math.min(r.bottom + 4, innerHeight - H - 12)) + 'px';
  let hi = 0;
  const items = () => [...list.querySelectorAll<HTMLElement>('[data-f]')];
  const mark = (i: number, scroll = true) => { const L = items(); if (!L.length) return; hi = (i + L.length) % L.length; L.forEach((x, k) => x.classList.toggle('hi', k === hi)); if (scroll) L[hi].scrollIntoView({ block: 'nearest' }) };
  const draw = () => {
    const q = plain(inp.value.trim()), grp = (t: string, L: string[]) => { const M = L.filter(f => plain(f).includes(q)); return M.length ? `<h4>${t}</h4>` + M.map(f => `<button role="option" data-f="${esc(f)}"${f === cur ? ' class="on" aria-selected="true"' : ''} style="font-family:'${esc(f.replace(/['\\]/g, '\\$&'))}',system-ui">${esc(f)}</button>`).join('') : '' };
    const sys = [...system.keys()].sort((a, b) => a.localeCompare(b, 'pt-BR'));
    const sysLbl = (window as any).api?.isWin?.() ? `Installed on this PC (${sys.length})` : `Installed on this Mac (${sys.length})`;
    list.innerHTML = grp('In this project', [...new Set(project)]) + grp(sysLbl, sys) + grp('Google Fonts', FONTS_GOOGLE.filter(f => !system.has(f))) || '<p class="hint">No fonts with that name.</p>';
  };
  const out = (e: PointerEvent) => { if (!el.contains(e.target as Node) && !at.contains(e.target as Node)) close() };
  close = () => { removeEventListener('pointerdown', out, true); el.remove(); box = null; at.focus?.() };
  addEventListener('pointerdown', out, true);
  list.onclick = e => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-f]'); if (b) { close(); pick(b.dataset.f!) } };
  inp.oninput = () => { draw(); mark(0) };
  inp.onkeydown = e => { e.stopPropagation(); if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); mark(hi + (e.key === 'ArrowDown' ? 1 : -1)) } else if (e.key === 'Enter') { const b = items()[hi]; if (b) { close(); pick(b.dataset.f!) } } else if (e.key === 'Escape') close() };
  draw(); const L = items(), i = L.findIndex(x => x.dataset.f === cur); mark(Math.max(0, i), false); if (i > 0) L[i].scrollIntoView({ block: 'center' }); inp.focus();
  load().then(() => { if (box !== el) return; const s = list.scrollTop; draw(); list.scrollTop = s; mark(Math.max(0, items().findIndex(x => x.dataset.f === cur)), false) }); // fontes instaladas depois de abrir o app
}
