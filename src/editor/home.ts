// Painel de abertura: os últimos projetos, com miniatura, e o que dá para fazer com cada um sem abrir antes.
// Flutua sobre o editor vazio. Some quando um projeto abre ou quando algo muda na timeline. Sem projeto aberto não fecha: ou se cria um, com nome, ou se abre um.
import { showError } from './faults';

export interface HomeItem { path: string; name: string; dir: string; at: number; ok: boolean }
interface Ctx {
  api: any; esc(s: string): string; ago(at: number): string; size(bytes: number): string;
  /** o projeto aberto e os arquivos que ele usa */ using(): { file: string | null; paths: string[] }; /** arquivos do projeto aberto que ganharam cópia: caminho antigo e novo */ moved(m: Record<string, string>): void; toast(s: string): void; file(): string | null; /** não há projeto aberto: o painel não pode fechar */ locked(): boolean;
  dialog(title: string, body: (Node | string)[], btns: [string, () => void, boolean?][]): void; closeDlg(): void;
  /** true: abriu */ open(path: string): Promise<boolean>; choose(): Promise<void>; fresh(): Promise<void>; render(path: string): Promise<void>; pack(path: string): Promise<void>;
}
const icon = (d: string) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICONS = {
  copy: icon('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>'),
  render: icon('<path d="M12 15V4M8 8l4-4 4 4"/><path d="M4 14v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>'),
  pack: icon('<path d="m12 3 8 4.500v9L12 21l-8-4.500v-9z"/><path d="m4 7.500 8 4.500 8-4.500M12 12v9"/>'),
  trash: icon('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/>'),
};

export function makeHome(X: Ctx) {
  const el = document.getElementById('home')!, grid = el.querySelector<HTMLElement>('#homeg')!, shut = el.querySelector<HTMLElement>('#homex')!;
  let gen = 0, list: HomeItem[] = [], busy = false;
  const isOpen = () => !el.hidden;
  const hide = () => { if (el.hidden) return; el.hidden = true; gen++ };

  function card(r: HomeItem, i: number) {
    const now = r.path === X.file(), pkg = /\.avntk$/i.test(r.path), b = (k: string, label: string, ic: string, off = false) => `<button type="button" data-home="${k}" title="${label}" aria-label="${label}"${off ? ' disabled' : ''}>${ic}</button>`;
    return `<div class="hc${r.ok ? '' : ' gone'}" data-i="${i}"><button type="button" class="ho" data-home="open"${r.ok ? '' : ' disabled'} title="${X.esc(r.path)}"><span class="hth"></span><b translate="no">${X.esc(r.name)}</b><small>${now ? 'Open now' : r.ok ? X.ago(r.at) : 'Not found'}</small></button>`
      + `<div class="ha">${r.ok ? b('copy', 'Duplicate', ICONS.copy) + b('render', 'Render video', ICONS.render) + (pkg ? '' : b('pack', 'Package (.avntk)', ICONS.pack)) + b('trash', now ? 'Close this project before deleting it' : 'Delete', ICONS.trash, now) : b('forget', 'Remove from this list', ICONS.trash)}</div></div>`;
  }
  async function refresh() {
    const n = ++gen; let L: HomeItem[] = [];
    try { L = await X.api.recents() } catch (e) { showError(e, 'APP-004') }
    if (n !== gen || el.hidden) return; list = L;
    grid.innerHTML = L.length ? L.map(card).join('') : '<p class="hint">Projects you open or save will show up here.</p>';
    // uma miniatura por vez: as que já existem vêm na hora, as novas são desenhadas pelo motor da exportação
    for (let i = 0; i < L.length; i++) {
      if (!L[i].ok) continue; let f: string | null = null;
      try { f = await X.api.projectThumb(L[i].path) } catch { /* sem miniatura fica o fundo vazio; o processo principal já registrou o motivo */ }
      if (n !== gen || el.hidden) return;
      const h = grid.querySelector<HTMLElement>(`[data-i="${i}"] .hth`); if (!h) continue;
      if (f) { const im = document.createElement('img'); im.alt = ''; im.draggable = false; im.src = X.api.fileUrl(f); h.replaceChildren(im) } else h.classList.add('none');
    }
  }
  function show() { shut.style.display = X.locked() ? 'none' : ''; el.hidden = false; grid.innerHTML = ''; void refresh(); el.querySelector<HTMLElement>('#homenew')!.focus({ preventScroll: true }) }

  /** uma ação de cada vez: um segundo clique não abre dois projetos nem faz duas cópias */
  async function once(f: () => Promise<unknown>) { if (busy) return; busy = true; el.classList.add('busy'); try { await f() } finally { busy = false; el.classList.remove('busy') } }
  async function act(k: string, r: HomeItem) {
    if (k === 'open') { if (r.path === X.file() || await X.open(r.path)) hide(); return }
    if (k === 'render') return X.render(r.path);
    if (k === 'pack') { await X.pack(r.path); return refresh() }
    if (k === 'copy') { try { const f: string = await X.api.duplicateProject(r.path); X.toast('Duplicated as ' + f.split(/[\\/]/).pop()) } catch (e) { showError(e, 'PRJ-012', r.name) } return refresh() }
    if (k === 'forget') { try { await X.api.forgetProject(r.path) } catch (e) { showError(e, 'APP-004') } return refresh() }
    if (k === 'trash') {
      let plan: { dir: string | null; files: number; bytes: number; others: string[]; used: { name: string; files: string[] }[]; stuck: boolean }; try { plan = await X.api.trashPlan(r.path, X.using()) } catch (e) { showError(e, 'PRJ-013', r.name); return refresh() }
      if (plan.stuck) { X.toast('Save and close the open project first: it uses files from this folder'); return }
      const line = (s: string, keep = false) => { const p = document.createElement('p'); p.textContent = s; if (keep) p.setAttribute('translate', 'no'); return p }, D = plan.dir, body = [line(D ? D.replace(/^\/Users\/[^/]+/, '~') : r.name, true)];
      if (D) body.push(line(`The whole project folder goes to the Trash: ${plan.files} files, ${X.size(plan.bytes)}. That includes media and exported videos saved in it.`));
      else body.push(line(plan.others.length ? 'Only the project file goes to the Trash, because its folder also has other projects:' : 'Only the project file goes to the Trash, because its folder is not just for this project.'));
      if (plan.others.length) body.push(line(plan.others.slice(0, 8).join(', '), true));
      if (plan.used.length) { body.push(line('Other projects use files from this folder. Avantik gives each one its own copy first, so they keep working:')); for (const u of plan.used.slice(0, 6)) body.push(line(`${u.name}: ${u.files.slice(0, 4).join(', ')}${u.files.length > 4 ? ` +${u.files.length - 4}` : ''}`, true)); if (plan.used.length > 6) body.push(line(`+${plan.used.length - 6}`, true)) }
      X.dialog('Delete this project?', body, [['Cancel', X.closeDlg], ['Move to Trash', () => { X.closeDlg(); void once(async () => { try { X.moved(await X.api.trashProject(r.path, D, X.using())); X.toast(D ? 'Project folder moved to the Trash' : 'Project moved to the Trash') } catch (e) { showError(e, 'PRJ-013', r.name) } await refresh() }) }, true]]);
    }
  }
  el.addEventListener('click', e => {
    const tg = e.target as HTMLElement, b = tg.closest<HTMLElement>('[data-home]');
    if (tg === el || tg.closest('#homex')) { if (!busy && !X.locked()) hide(); return }
    if (tg.closest('#homenew')) { void once(X.fresh); return }
    if (tg.closest('#homeopen')) { void once(X.choose); return }
    if (!b) return; const r = list[+(b.closest<HTMLElement>('[data-i]')?.dataset.i ?? -1)]; if (r) void once(() => act(b.dataset.home!, r));
  });
  // com o painel aberto, as teclas são dele: Espaço e Delete não podem mexer na timeline escondida atrás
  addEventListener('keydown', e => {
    if (el.hidden || document.querySelector('#dlg.on, #err.on') || ((e.metaKey || e.ctrlKey) && !X.locked())) return; // sem projeto, nem ⌘V: não há onde pôr. Os atalhos do menu passam por onMenu
    e.stopImmediatePropagation(); if (e.key === 'Escape' && !busy && !X.locked()) { e.preventDefault(); hide() }
  }, true);
  return { show, hide, isOpen, refresh };
}
