// Histórico de versões do projeto aberto: a lista do que foi salvo, com miniatura, e a volta a uma delas.
import { api, showError } from './faults';

interface Ctx {
  file(): string | null; esc(s: string): string; ago(at: number): string; size(n: number): string; toast(s: string): void; mmss(s: number): string;
  dialog(title: string, body: (Node | string)[], btns: [string, () => void, boolean?][]): void; closeDlg(): void;
  /** guarda o estado de agora como favorito */ star(): Promise<boolean>;
  /** troca o conteúdo do projeto aberto, num passo do desfazer */ restore(text: string): Promise<boolean>; /** salva o que está aberto e abre outro projeto */ open(path: string): Promise<boolean>;
}
export async function openVersions(X: Ctx) {
  const file = X.file(); if (!file || !/\.json$/i.test(file)) { X.toast('Save the project first'); return }
  let L: Awaited<ReturnType<typeof api.versions>>; try { L = await api.versions(file) } catch (e) { showError(e, 'PRJ-017'); return }
  const star: [string, () => void] = ['Save favorite version', async () => { X.closeDlg(); if (await X.star()) void openVersions(X) }];
  const box = document.createElement('div'), sum = document.createElement('p'); box.className = 'vers'; sum.className = 'hint';
  const count = () => { sum.textContent = `${L.length} versions · ${X.size(L.reduce((n, v) => n + v.bytes, 0))}` };
  const when = (at: number) => new Date(at).toLocaleString(document.documentElement.lang || undefined, { dateStyle: 'medium', timeStyle: 'short' });
  /** a estrela, e o × desligado enquanto a versão é favorita, para não apagá-la sem querer */
  const mark = (r: HTMLElement, on: boolean) => {
    const f = r.querySelector<HTMLButtonElement>('[data-v=fav]')!, d = r.querySelector<HTMLButtonElement>('[data-v=del]')!, say = (b: HTMLElement, s: string) => { b.title = s; b.setAttribute('aria-label', s) };
    f.textContent = on ? '★' : '☆'; f.setAttribute('aria-pressed', String(on)); say(f, on ? 'Remove from Favorites' : 'Favorite: never deleted automatically'); d.disabled = on; say(d, on ? 'Remove it from Favorites to delete it' : 'Delete this version');
  };
  if (!L.length) { X.dialog('Version history', ['<p>No versions yet. Avantik keeps one as you work and each time you save.</p>'], [star, ['Close', X.closeDlg, true]]); return }
  for (const v of L) {
    const r = document.createElement('div'); r.className = 'ver'; r.dataset.id = v.id;
    r.innerHTML = `<span class="vth"></span><div><b>${X.esc(when(v.at))}</b><small><span>${X.ago(v.at)}</span> · <span>${v.clips} clips</span> · ${X.mmss(v.dur)}</small></div><button type="button" class="ib" data-v="fav"></button><button type="button" data-v="go">Restore</button><button type="button" class="ib" data-v="del">×</button>`; mark(r, v.fav); box.append(r);
  }
  box.onclick = async e => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-v]'), r = b?.closest<HTMLElement>('.ver'), id = r?.dataset.id; if (!b || !r || !id) return;
    try {
      if (b.dataset.v === 'del') { await api.dropVersion(file, id); L = L.filter(v => v.id !== id); r.remove(); count(); return }
      if (b.dataset.v === 'fav') {
        const v = L.find(q => q.id === id), on = !v?.fav; if (!v || (b as HTMLButtonElement).disabled) return; (b as HTMLButtonElement).disabled = true;
        try { v.id = r.dataset.id = await api.favVersion(file, id, on); v.fav = on; mark(r, on) } finally { (b as HTMLButtonElement).disabled = false } return;
      }
      const v = L.find(q => q.id === id)!, line = document.createElement('p'); line.textContent = when(v.at); X.closeDlg();
      const run = (f: () => Promise<void>) => () => { X.closeDlg(); f().catch(err => showError(err, 'PRJ-017')) };
      X.dialog('Restore this version?', [line, '<p>Replace the current project, or create a copy to open this version as a separate project. The copy uses the same media files: nothing is duplicated.</p>', '<p class="hint">If you replace it, the project as it is now stays in the version history.</p>'], [
        ['Cancel', () => { X.closeDlg(); void openVersions(X) }],
        ['Create a copy', run(async () => { let to = ''; try { to = await api.duplicateProject(file, id) } catch (err) { showError(err, 'PRJ-012'); return } if (await X.open(to)) X.toast('Version opened as a copy') })],
        ['Replace current project', run(async () => { const text = await api.readVersion(file, id); if (X.file() === file && await X.restore(text)) X.toast('Version restored. Undo to go back') }), true]]);
    } catch (err) { showError(err, 'PRJ-017') }
  };
  count(); X.dialog('Version history', [sum, box, '<p class="hint">Avantik keeps a version every 10 minutes of work and each time you save: the last 20, then one per day. Favorites are never deleted automatically. Only the project is kept, not the media, so versions take very little space.</p>'], [star, ['Close', X.closeDlg, true]]);
  for (const v of L) { // uma miniatura por vez, enquanto a janela estiver aberta
    const h = box.querySelector<HTMLElement>(`[data-id="${v.id}"] .vth`); if (!box.isConnected) return; if (!h) continue;
    try { const f = await api.versionThumb(file, v.id), im = document.createElement('img'); im.alt = ''; im.src = api.fileUrl(f); h.replaceChildren(im) } catch { /* sem miniatura fica o fundo vazio; o processo principal já registrou */ }
  }
}
