// Janela de presets, favoritos, recentes e a busca. A cópia dos arquivos fica no processo principal.
import { AvantikError, note } from '../errors';
import { NEST_MAX, Project, Clip } from '../engine/model';
import { adoptPreset, nestDepth, packNest, PresetDoc } from '../library/place';
import { api, showError } from './faults';

type Tab = 'project' | 'favorites' | 'presets' | 'recent';
export interface LibCtx {
  P(): Project; whole(): Project; depth(): number; esc(s: any): string; toast(s: string): void;
  dialog(title: string, body: (Node | string)[], btns: [string, () => void, boolean?][]): void; closeDlg(): void;
  armClose(fn: (() => void) | null): void; addClip(c: Clip, to: any): void; loadMedia(id: string): void;
  drag(e: PointerEvent, label: string, dur: number, drop: (to: any, at: number[] | null, ev?: PointerEvent) => void, au?: boolean): void;
  showProject(): void; chrome(on: boolean): void;
  register(f: { path: string; name: string; kind: string }): Promise<string | null>;
  measure(f: { path: string; name: string; kind: string }): Promise<any>;
  useMedia(id: string, to?: any, at?: number[] | null): Promise<void> | void;
  warmLut(path: string, name: string): Promise<void>; fileUrl(p: string): string; reveal(p: string): Promise<any>;
  openMenu(x: number, y: number, items: any[]): void; prefs(): void; mmss(s: number): string;
  onFavChange?: () => void;
}
const TABS: [Tab, string][] = [['project', 'Project'], ['favorites', 'Favorites'], ['presets', 'Presets'], ['recent', 'Recent']];

export function makeAssets(X: LibCtx) {
  let tab: Tab = 'project', q = '', kind = 'all', presets: any[] = [], favs: any[] = [], recent: any[] = [], recentP: { id: string; name: string }[] = [];
  const h2 = () => document.querySelector('#poolh') as HTMLElement;
  const isProject = () => tab === 'project';
  const showBtns = () => {
    const fav = tab === 'favorites';
    for (const id of ['favadd', 'favclear']) { const b = document.querySelector('#' + id) as HTMLElement; if (b) b.hidden = !fav }
    const imp = document.querySelector('#pooli') as HTMLElement; if (imp) imp.hidden = tab !== 'project';
    if (h2()) h2().textContent = tab === 'project' ? 'Media' : tab === 'favorites' ? 'Favorites' : tab === 'presets' ? 'Presets' : 'Recent';
  };
  async function load() {
    try { [presets, favs, recent, recentP] = await Promise.all([api.presetList(), api.favList(), api.recentMedia(), api.recentPresets()]) }
    catch (e) { showError(e, 'APP-009') }
  }
  const query = () => ((document.querySelector('#poolq') as HTMLInputElement)?.value || q).toLowerCase();
  function card(o: { title: string; sub?: string; thumb?: string; img?: string; badge?: string; attrs: string; missing?: boolean }) {
    const pic = o.img ? `<img src="${X.esc(o.img)}" alt="" draggable="false">` : o.thumb ? o.thumb : '';
    return `<div class="mi" role="button" tabindex="0" ${o.attrs} title="${X.esc(o.title)}"><span class="th">${pic}${o.badge ? `<em>${X.esc(o.badge)}</em>` : ''}${o.missing ? '<u>missing</u>' : ''}</span><span class="mn">${X.esc(o.title)}</span>${o.sub ? `<span class="mn">${X.esc(o.sub)}</span>` : ''}</div>`;
  }
  function render() {
    if (isProject()) return; X.chrome(false); showBtns(); const box = document.querySelector('#pooll') as HTMLElement, bar = document.querySelector('#poolk') as HTMLElement; if (!box) return;
    const s = query();
    if (tab === 'favorites') {
      const kinds = [['all', 'All'], ['video', 'Video'], ['image', 'Photo'], ['audio', 'Audio']];
      bar.innerHTML = kinds.map(([k, l]) => `<button data-fk="${k}" aria-pressed="${k === kind}">${l}</button>`).join('');
      const L = favs.filter(f => (kind === 'all' || f.kind === kind) && f.name.toLowerCase().includes(s));
      box.innerHTML = L.map(f => card({ title: f.name, badge: f.dur ? X.mmss(f.dur) : f.kind, img: f.kind === 'image' && !f.missing ? X.fileUrl(f.path) : '', attrs: `data-fav="${X.esc(f.id)}"`, missing: f.missing })).join('') || `<p class="hint">${favs.length ? 'Nothing matches.' : 'Add files here to reuse them in any project. The copy stays in Avantik even if the original moves.'}</p>`;
    } else if (tab === 'presets') {
      const cats = ['all', ...new Set(presets.map(p => p.category).filter(Boolean))];
      bar.innerHTML = cats.map(c => `<button data-fk="${X.esc(c)}" aria-pressed="${c === kind}">${X.esc(c === 'all' ? 'All' : c)}</button>`).join('');
      const rec = recentP.filter(p => presets.some(x => x.id === p.id));
      const L = presets.filter(p => (kind === 'all' || p.category === kind) && (p.name + p.description + p.category).toLowerCase().includes(s));
      const head = rec.length && !s ? `<p class="hint" style="grid-column:1/-1">Recent: ${rec.map(p => X.esc(p.name)).join(', ')}</p>` : '';
      box.innerHTML = head + L.map(p => card({ title: p.name, sub: p.category || p.description || `${p.clips} clips`, thumb: typeof p.thumb === 'string' && p.thumb.startsWith('<svg') ? p.thumb : '', attrs: `data-pre="${X.esc(p.id)}"`, badge: String(p.clips) })).join('') || `<p class="hint">${presets.length ? 'Nothing matches.' : 'Right-click a nest on the timeline and choose Save as Preset.'}</p>`;
    } else {
      bar.innerHTML = [['all', 'All'], ['video', 'Video'], ['image', 'Photo'], ['audio', 'Audio']].map(([k, l]) => `<button data-fk="${k}" aria-pressed="${k === kind}">${l}</button>`).join('');
      const L = recent.filter(f => (kind === 'all' || f.kind === kind) && (f.name || '').toLowerCase().includes(s));
      box.innerHTML = L.map(f => card({ title: f.name || f.path, badge: f.kind, attrs: `data-rec="${X.esc(f.path)}"`, missing: f.missing })).join('') || '<p class="hint">Media you import shows up here, in every project.</p>';
    }
    const rm = document.querySelector('#poolx') as HTMLElement; if (rm) rm.hidden = true;
  }
  const markTabs = () => { for (const b of document.querySelectorAll<HTMLElement>('[data-libtab]')) b.setAttribute('aria-pressed', String(b.dataset.libtab === tab)) };
  async function go(id: string) { tab = id as Tab; kind = 'all'; showBtns(); markTabs(); X.prefs(); if (tab === 'project') { X.chrome(true); X.showProject() } else { X.chrome(false); await load(); render() } }
  function keep(): string[] {
    const W = X.whole(); return [...Object.values(W.media).map(m => m.path), ...Object.values(W.luts).map(l => l.path), ...W.fonts.map(f => f.path)].filter((p): p is string => !!p);
  }
  async function insertDoc(doc: PresetDoc, to: any) {
    if (X.depth() + nestDepth(doc) > NEST_MAX) { X.toast(`Nests can go ${NEST_MAX} levels deep at most`); return }
    for (const l of Object.values(doc.luts || {})) { try { await X.warmLut(l.path, l.name) } catch (e) { showError(e, 'IMP-001', l.name); return } }
    const r = adoptPreset(X.P(), doc);
    for (const f of X.P().fonts) if (f.path && !f.url) f.url = X.fileUrl(f.path);
    X.addClip(r.clip, to); for (const id of r.mediaIds) X.loadMedia(id);
    api.recentPresetTouch(doc.id).catch((e: unknown) => note(e, 'APP-004')); recentP = [{ id: doc.id, name: doc.name }, ...recentP.filter(p => p.id !== doc.id)].slice(0, 8);
  }
  async function insertId(id: string, to: any = null) {
    let doc: PresetDoc; try { doc = await api.presetGet(id) } catch (e) { showError(e, 'APP-010'); return } await insertDoc(doc, to);
  }
  async function placeFav(f: any, to: any, at: number[] | null) {
    if (f.missing) { X.toast('That favorite file is missing'); return }
    const id = await X.register({ path: f.path, name: f.name, kind: f.kind }); if (!id) return; await X.useMedia(id, to, at);
  }
  async function placeRecent(f: any, to: any, at: number[] | null) {
    if (f.missing) { X.toast('That file is no longer there'); return }
    const id = await X.register({ path: f.path, name: f.name, kind: f.kind }); if (!id) return; await X.useMedia(id, to, at);
  }
  async function addPaths(paths: string[], into: 'favorites' | 'project') {
    let L: any[] = []; try { L = await api.classify(paths) } catch (e) { showError(e, 'MED-003'); return }
    if (into === 'project') return L;
    let n = 0;
    for (const f of L) {
      if (f.fault_) { showError(AvantikError.of(f.fault_)); continue }
      if (!['image', 'video', 'audio'].includes(f.kind)) { showError('not a known media file', 'MED-002', f.name); continue }
      try { const m = await X.measure(f); await api.favAdd({ path: f.path, name: m.name || f.name, kind: f.kind, dur: m.dur, w: m.w, h: m.h }); n++ }
      catch (e) { showError(e, 'APP-009', f.name) }
    }
    if (n) { X.toast(`${n} ${n > 1 ? 'favorites' : 'favorite'} saved`); await load(); render(); X.onFavChange?.() }
    return null;
  }
  function askPreset(cur: string): Promise<{ name: string; description: string; category: string } | null> {
    return new Promise(res => {
      const box = document.createElement('div');
      box.innerHTML = `<label class="f w"><span>Name</span><input id="prname" maxlength="120"></label><label class="f w"><span>Description</span><input id="prdesc" maxlength="500"></label><label class="f w"><span>Category</span><input id="prcat" maxlength="60" placeholder="Optional"></label>`;
      const name = box.querySelector('#prname') as HTMLInputElement; name.value = cur; let done = false;
      const finish = (ok: boolean) => {
        if (done) return; const v = name.value.trim(); if (ok && !v) { X.toast('Type a preset name'); return }
        done = true; X.armClose(null); X.closeDlg();
        res(ok ? { name: v, description: (box.querySelector('#prdesc') as HTMLInputElement).value.trim(), category: (box.querySelector('#prcat') as HTMLInputElement).value.trim() } : null);
      };
      X.armClose(() => finish(false));
      X.dialog('Save as preset', [box, '<p class="hint">Avantik copies the media into its own folder, so the preset still works if this project moves.</p>'], [['Cancel', () => finish(false)], ['Save', () => finish(true), true]]);
      name.focus(); name.select();
    });
  }
  async function saveNest(c: Clip) {
    const packed = packNest(X.P(), X.whole(), c.id); if (typeof packed === 'string') { X.toast(packed); return }
    const form = await askPreset(packed.name); if (!form) return;
    try { await api.presetSave({ ...packed, ...form }); X.toast('Preset saved'); if (tab === 'presets') { await load(); render() } }
    catch (e) { showError(e, 'APP-009') }
  }
  function inspect(p: any) {
    const box = document.createElement('div');
    const thumb = typeof p.thumb === 'string' && p.thumb.startsWith('<svg') ? p.thumb : '';
    box.innerHTML = `${thumb}<p><b>${X.esc(p.name)}</b></p><p>${X.esc(p.description || 'No description.')}</p><p class="hint">${X.esc(p.category || 'No category')} · ${p.clips} clips · ${p.media} media file${p.media === 1 ? '' : 's'}</p>`;
    X.dialog(p.name, [box], [['Close', X.closeDlg], ['Insert', () => { X.closeDlg(); void insertId(p.id) }, true]]);
  }
  function confirmDelete(p: any) {
    X.dialog('Delete preset', ['<p>Are you sure you want to delete this preset?</p>', '<p class="hint">Media still used by another preset is kept.</p>'], [
      ['Cancel', X.closeDlg],
      ['Delete', async () => { X.closeDlg(); try { await api.presetDelete(p.id, keep()); X.toast('Preset deleted'); await load(); render() } catch (e) { showError(e, 'APP-009') } }, true],
    ]);
  }
  function confirmClear() {
    X.dialog('Clear favorites', ['<p>This deletes the copies stored in Favorite Media. Files outside that folder, including the originals, stay where they are.</p>'], [
      ['Cancel', X.closeDlg],
      ['Clear', async () => { X.closeDlg(); try { await api.favClear(); favs = []; X.toast('Favorites cleared'); render(); X.onFavChange?.() } catch (e) { showError(e, 'APP-009') } }, true],
    ]);
  }
  const favBy = (id: string) => favs.find(f => f.id === id);
  const preBy = (id: string) => presets.find(p => p.id === id);
  function onClick(e: Event): boolean {
    const g = e.target as HTMLElement;
    const tabB = g.closest('[data-libtab]') as HTMLElement | null;
    if (tabB) { void go(tabB.dataset.libtab!); return true }
    if (isProject()) return false;
    if (g.id === 'favadd') { void (async () => { const paths = await api.importMedia(); if (paths?.length) await addPaths(paths.map((f: any) => f.path).filter(Boolean), 'favorites') })(); return true }
    if (g.id === 'favclear') { confirmClear(); return true }
    const fk = g.closest('[data-fk]') as HTMLElement | null; if (fk) { kind = fk.dataset.fk!; render(); return true }
    const fav = g.closest('[data-fav]') as HTMLElement | null;
    if (fav) { const f = favBy(fav.dataset.fav!); if (f) void placeFav(f, null, null); return true }
    const pre = g.closest('[data-pre]') as HTMLElement | null;
    if (pre) { const p = preBy(pre.dataset.pre!); if (p) inspect(p); return true }
    const rec = g.closest('[data-rec]') as HTMLElement | null;
    if (rec) { const f = recent.find(x => x.path === rec.dataset.rec); if (f) void placeRecent(f, null, null); return true }
    return true;
  }
  document.querySelector('#pooll')?.addEventListener('pointerdown', (e: PointerEvent) => {
    if (isProject() || e.button) return; const g = e.target as HTMLElement;
    const fav = g.closest('[data-fav]') as HTMLElement | null;
    if (fav) { const f = favBy(fav.dataset.fav!); if (f && !f.missing) X.drag(e, f.name, f.kind === 'image' ? 4 : f.dur || 5, (to, at) => placeFav(f, to, at), f.kind === 'audio'); return }
    const pre = g.closest('[data-pre]') as HTMLElement | null;
    if (pre) { const p = preBy(pre.dataset.pre!); if (p) X.drag(e, p.name, 4, to => insertId(p.id, to)); return }
    const rec = g.closest('[data-rec]') as HTMLElement | null;
    if (rec) { const f = recent.find(x => x.path === rec.dataset.rec); if (f && !f.missing) X.drag(e, f.name, f.kind === 'image' ? 4 : f.dur || 5, (to, at) => placeRecent(f, to, at), f.kind === 'audio') }
  });
  document.querySelector('#pooll')?.addEventListener('contextmenu', (e: MouseEvent) => {
    if (isProject()) return; const g = e.target as HTMLElement;
    const fav = g.closest('[data-fav]') as HTMLElement | null;
    if (fav) {
      e.preventDefault(); const f = favBy(fav.dataset.fav!); if (!f) return;
      X.openMenu(e.clientX, e.clientY, [
        { label: 'Add to timeline', run: () => placeFav(f, null, null) },
        { label: 'Reveal stored file', run: () => { if (f.missing) X.toast('That copy is missing'); else void X.reveal(f.path) } },
        ...(f.original ? [{ label: 'Reveal original', run: () => { void X.reveal(f.original) } }] : []),
        'sep',
        { label: 'Remove from Favorites', run: () => { void api.favRemove(f.id).then(() => load()).then(() => { render(); X.onFavChange?.() }).catch((err: unknown) => showError(err, 'APP-009')) } },
      ]); return;
    }
    const pre = g.closest('[data-pre]') as HTMLElement | null;
    if (pre) {
      e.preventDefault(); const p = preBy(pre.dataset.pre!); if (!p) return;
      X.openMenu(e.clientX, e.clientY, [
        { label: 'Insert', run: () => insertId(p.id) },
        { label: 'Duplicate', run: () => { void api.presetDup(p.id).then(() => load()).then(render).catch((err: unknown) => showError(err, 'APP-009')) } },
        { label: 'Delete', run: () => confirmDelete(p) },
      ]); return;
    }
    const rec = g.closest('[data-rec]') as HTMLElement | null;
    if (rec) {
      e.preventDefault(); const f = recent.find(x => x.path === rec.dataset.rec); if (!f) return;
      X.openMenu(e.clientX, e.clientY, [
        { label: 'Add to timeline', run: () => placeRecent(f, null, null) },
        ...(f.missing ? [] : [{ label: api.isWin() ? 'Reveal in Explorer' : api.isMac() ? 'Reveal in Finder' : 'Reveal in Files', run: () => { void X.reveal(f.path) } }]),
        { label: 'Remove from Recent', run: () => { void api.recentMediaRemove(f.path).then(() => load()).then(render).catch((err: unknown) => note(err, 'APP-004')) } },
      ]);
    }
  });

  // ---------- busca ----------
  const find = document.querySelector('#find') as HTMLElement, findq = document.querySelector('#findq') as HTMLInputElement, findl = document.querySelector('#findl') as HTMLElement, findk = document.querySelector('#findk') as HTMLElement;
  let fk = 'all';
  const CATS = [['all', 'All'], ['project', 'Project'], ['favorites', 'Favorites'], ['presets', 'Presets'], ['recent', 'Recent']];
  function paintFind() {
    if (!findl) return; const s = (findq?.value || '').toLowerCase(), rows: string[] = [];
    const take = (cat: string, title: string, sub: string, attr: string) => { if (fk !== 'all' && fk !== cat) return; if (s && !(title + sub).toLowerCase().includes(s)) return; rows.push(`<button type="button" ${attr}><b>${X.esc(title)}</b><i>${X.esc(sub)}</i></button>`) };
    if (fk === 'all' || fk === 'project') for (const [id, m] of Object.entries(X.P().media)) take('project', m.name, 'Project · ' + m.kind, `data-go="m" data-id="${X.esc(id)}"`);
    if (fk === 'all' || fk === 'favorites') for (const f of favs) take('favorites', f.name, 'Favorite · ' + f.kind, `data-go="f" data-id="${X.esc(f.id)}"`);
    if (fk === 'all' || fk === 'presets') for (const p of presets) take('presets', p.name, 'Preset' + (p.category ? ' · ' + p.category : ''), `data-go="p" data-id="${X.esc(p.id)}"`);
    if (fk === 'all' || fk === 'recent') for (const f of recent) take('recent', f.name || f.path, 'Recent · ' + f.kind, `data-go="r" data-path="${X.esc(f.path)}"`);
    findk.innerHTML = CATS.map(([k, l]) => `<button type="button" data-findk="${k}" aria-pressed="${k === fk}">${l}</button>`).join('');
    findl.innerHTML = rows.slice(0, 80).join('') || '<p class="hint">Nothing matches.</p>';
  }
  async function openFind() { await load(); find.hidden = false; paintFind(); findq?.focus(); findq?.select() }
  const closeFind = () => { if (find) find.hidden = true };
  findq?.addEventListener('input', paintFind);
  find?.addEventListener('click', e => {
    const g = e.target as HTMLElement; if (g.id === 'find') { closeFind(); return }
    const k = g.closest('[data-findk]') as HTMLElement | null; if (k) { fk = k.dataset.findk!; paintFind(); return }
    const b = g.closest('[data-go]') as HTMLElement | null; if (!b) return; closeFind();
    if (b.dataset.go === 'm') void X.useMedia(b.dataset.id!);
    else if (b.dataset.go === 'f') { const f = favBy(b.dataset.id!); if (f) void placeFav(f, null, null) }
    else if (b.dataset.go === 'p') void insertId(b.dataset.id!);
    else if (b.dataset.go === 'r') { const f = recent.find(x => x.path === b.dataset.path); if (f) void placeRecent(f, null, null) }
  });
  document.querySelector('#bfind')?.addEventListener('click', () => { void openFind() });

  return {
    isProject, render, tab: () => tab,
    setTab(id: string) { if (TABS.some(t => t[0] === id)) void go(id) },
    show(id: Tab) { void go(id) },
    onClick, saveNest, addDropped: (paths: string[]) => addPaths(paths, 'favorites'),
    noteImport(f: { path: string; name: string; kind: string; dur?: number; w?: number; h?: number }) { api.recentMediaTouch(f).catch((e: unknown) => note(e, 'APP-004')) },
    search: openFind, closeSearch: closeFind, findOpen: () => find && !find.hidden,
    refresh() { if (!isProject()) void load().then(render); markTabs() },
  };
}
