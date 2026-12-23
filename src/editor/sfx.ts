// Painel de efeitos sonoros (Sounds): busca online/offline, pré-escuta local,
// salvamento offline em SfxLibrary/ e arrasto direto para pistas de áudio.
import type { SfxCategory, SfxItem, SfxSearchResult } from '../main/sfx';
import { api, showError } from './faults';

export interface SfxHost {
  esc(s: any): string;
  toast(s: string): void;
  fileUrl(p: string): string;
  reveal(p: string): Promise<any>;
  openMenu(x: number, y: number, items: any[]): void;
  openSettings(): void;
  /** arrasta um clipe de áudio para a timeline (mesmo fluxo da janela de mídia) */
  drag(e: PointerEvent, label: string, dur: number, drop: (to: any, at: number[] | null, ev?: PointerEvent) => void, au?: boolean): void;
  /** registra o arquivo de áudio no projeto e o coloca na pista/instante pedido */
  placeAudio(path: string, name: string, to: any): Promise<void>;
  /** avisa a biblioteca quando um áudio favoritado é removido pelo painel de sons */
  onFavChange?: () => void;
}

const SRC_TABS: [string, string][] = [
  ['all', 'All'],
  ['offline', 'Offline'],
  ['curated', 'Starter'],
  ['commons', 'Commons'],
  ['archive', 'Archive'],
  ['freesound', 'Freesound'],
];

const SRC_LABEL: Record<string, string> = {
  curated: 'Starter',
  commons: 'Commons',
  archive: 'Archive',
  freesound: 'Freesound',
  favorites: 'Favorites',
};

const CATS: [SfxCategory, string][] = [
  ['', 'All categories'],
  ['whoosh', 'Whoosh'],
  ['impact', 'Impact'],
  ['ui', 'UI'],
  ['riser', 'Riser'],
  ['glitch', 'Glitch'],
  ['foley', 'Foley'],
  ['ambience', 'Ambience'],
  ['cartoon', 'Cartoon'],
];

const ICON_PLAY = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13l11-6.5z"/></svg>';
const ICON_STOP = '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="1.5"/></svg>';
const ICON_SAVE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12m0 0-4-4m4 4 4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg>';
const ICON_SAVED = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>';
const ICON_ADD = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>';

const fmtDur = (s: number) => {
  if (!(s > 0)) return '—';
  if (s < 10) return s.toFixed(1) + 's';
  const m = Math.floor(s / 60), r = Math.floor(s % 60);
  return m ? `${m}:${String(r).padStart(2, '0')}` : `${Math.round(s)}s`;
};

export function makeSfxPanel(X: SfxHost) {
  const box = document.getElementById('sfx')!;
  const tabsEl = document.getElementById('sfxtabs')!;
  const qInp = document.getElementById('sfxq') as HTMLInputElement;
  const catSel = document.getElementById('sfxcat') as HTMLSelectElement;
  const cc0Chk = document.getElementById('sfxcc0') as HTMLInputElement;
  const warnEl = document.getElementById('sfxwarn')!;
  const listEl = document.getElementById('sfxl')!;
  const keyBtn = document.getElementById('sfxkey') as HTMLButtonElement | null;

  let source = 'all';
  let category: SfxCategory = '';
  let cc0Only = true;
  let page = 1;
  let items: SfxItem[] = [];
  let warnings: string[] = [];
  let hasFsKey = false;
  let loading = false;
  let reqSeq = 0;
  let debounce: any = null;
  let booted = false;

  // pré-escuta única: tocar um som para automaticamente o anterior
  const audio = new Audio();
  let playingId = '';
  let loadingPlayId = '';
  const busySave = new Set<string>();
  const busyAdd = new Set<string>();

  audio.addEventListener('ended', () => { playingId = ''; syncPlayBtns() });
  audio.addEventListener('pause', () => { if (audio.ended || !audio.src) { playingId = ''; syncPlayBtns() } });
  audio.addEventListener('error', () => { if (playingId) { playingId = ''; syncPlayBtns(); X.toast('Could not play that sound') } });

  function stopAudio() {
    playingId = '';
    loadingPlayId = '';
    try { audio.pause(); audio.currentTime = 0 } catch { /* sem mídia carregada */ }
    syncPlayBtns();
  }

  function syncPlayBtns() {
    for (const row of listEl.querySelectorAll<HTMLElement>('[data-sfx]')) {
      const id = row.dataset.sfx!;
      const btn = row.querySelector<HTMLButtonElement>('.sfx-play');
      if (!btn) continue;
      const isPlaying = playingId === id;
      const isLoading = loadingPlayId === id;
      btn.setAttribute('aria-pressed', String(isPlaying));
      btn.classList.toggle('busy', isLoading);
      btn.innerHTML = isPlaying ? ICON_STOP : ICON_PLAY;
      btn.title = isPlaying ? 'Stop' : 'Preview sound';
    }
  }

  // monta abas e seletor de categoria
  tabsEl.innerHTML = SRC_TABS.map(([k, l]) => `<button type="button" data-sfxs="${k}" aria-pressed="${k === source}">${X.esc(l)}</button>`).join('');
  catSel.innerHTML = CATS.map(([k, l]) => `<option value="${k}">${X.esc(l)}</option>`).join('');

  const byId = (id: string) => items.find(it => it.id === id);

  function render() {
    for (const b of tabsEl.querySelectorAll<HTMLElement>('[data-sfxs]')) {
      b.setAttribute('aria-pressed', String(b.dataset.sfxs === source));
    }
    if (keyBtn) keyBtn.title = hasFsKey ? 'Freesound connected (Settings)' : 'Add optional Freesound API key in Settings';

    // avisos ou convite discreto para chave do Freesound
    if (warnings.length) {
      const needKey = source === 'freesound' && !hasFsKey;
      warnEl.hidden = false;
      warnEl.innerHTML = `<span>${X.esc(warnings.join(' · '))}</span>` + (needKey ? '<button type="button" id="sfxopenkey">Settings…</button>' : '');
    } else {
      warnEl.hidden = true;
      warnEl.innerHTML = '';
    }

    if (loading && !items.length) {
      listEl.innerHTML = '<p class="hint">Searching sound effects…</p>';
      return;
    }

    if (!items.length) {
      const msg = source === 'offline'
        ? 'No offline sounds saved yet. Click the download icon on any sound to keep it offline.'
        : source === 'freesound' && !hasFsKey
          ? 'Add a free Freesound API key in Settings to browse 600,000+ community sound effects.'
          : 'No sound effects matched your search.';
      listEl.innerHTML = `<p class="hint">${X.esc(msg)}</p>`;
      return;
    }

    const rows = items.map(it => {
      const isPlay = playingId === it.id;
      const isLoad = loadingPlayId === it.id;
      const isSaved = !!it.offline;
      const srcTag = SRC_LABEL[it.source] || it.source;
      const tip = `${it.title} — ${it.author} (${it.license})`;
      return `<div class="sfx-it${isSaved ? ' off' : ''}" data-sfx="${X.esc(it.id)}" title="${X.esc(tip)}">`
        + `<button type="button" class="ib sfx-play${isLoad ? ' busy' : ''}" aria-pressed="${isPlay}" title="${isPlay ? 'Stop' : 'Preview sound'}" aria-label="Preview sound">${isPlay ? ICON_STOP : ICON_PLAY}</button>`
        + `<div class="sfx-m"><span class="sfx-t">${X.esc(it.title)}</span><span class="sfx-sub"><em>${X.esc(fmtDur(it.dur))}</em> · <b>${X.esc(srcTag)}</b> · <u class="${it.cc0 ? 'cc0' : ''}">${X.esc(it.license)}</u></span></div>`
        + `<button type="button" class="ib sfx-save" aria-pressed="${isSaved}"${busySave.has(it.id) ? ' disabled' : ''} title="${it.source === 'favorites' ? 'Favorite audio (click to remove from Favorites)' : isSaved ? 'Saved offline (click to remove)' : 'Save for offline use'}" aria-label="${it.source === 'favorites' ? 'Remove from Favorites' : isSaved ? 'Remove from offline library' : 'Save for offline use'}">${isSaved ? ICON_SAVED : ICON_SAVE}</button>`
        + `<button type="button" class="ib sfx-add"${busyAdd.has(it.id) ? ' disabled' : ''} title="Add to audio track at playhead" aria-label="Add to audio track">${ICON_ADD}</button>`
        + `</div>`;
    }).join('');

    const canMore = source !== 'offline' && source !== 'curated' && items.length >= 6 && (source !== 'freesound' || hasFsKey);
    listEl.innerHTML = rows + (canMore ? `<button type="button" id="sfxmore"${loading ? ' disabled' : ''}>${loading ? 'Loading…' : 'Load more'}</button>` : '');
  }

  async function runSearch(resetPage = true) {
    if (resetPage) page = 1;
    const mySeq = ++reqSeq;
    loading = true;
    if (resetPage) { items = []; warnings = [] }
    render();
    try {
      const res: SfxSearchResult = await api.sfxSearch({
        query: qInp.value.trim(),
        source,
        category,
        cc0Only,
        page,
      });
      if (mySeq !== reqSeq) return;
      hasFsKey = !!res.hasFreesoundKey;
      warnings = res.warnings || [];
      if (resetPage) {
        items = res.items || [];
      } else {
        const seen = new Set(items.map(i => i.id));
        for (const it of res.items || []) if (!seen.has(it.id)) { seen.add(it.id); items.push(it) }
      }
    } catch (e) {
      if (mySeq !== reqSeq) return;
      showError(e, 'AUD-008');
    } finally {
      if (mySeq === reqSeq) { loading = false; render() }
    }
  }

  async function togglePreview(it: SfxItem) {
    if (playingId === it.id) { stopAudio(); return }
    stopAudio();
    loadingPlayId = it.id;
    syncPlayBtns();
    try {
      const f: { path: string; name: string } = it.offline && it.localPath
        ? { path: it.localPath, name: it.title }
        : await api.sfxPrepare(it);
      if (loadingPlayId !== it.id) return; // outro som foi clicado enquanto baixava
      loadingPlayId = '';
      playingId = it.id;
      audio.src = X.fileUrl(f.path);
      syncPlayBtns();
      await audio.play();
    } catch (e) {
      loadingPlayId = '';
      playingId = '';
      syncPlayBtns();
      showError(e, 'AUD-008', it.title);
    }
  }

  async function toggleOffline(it: SfxItem) {
    if (busySave.has(it.id)) return;
    busySave.add(it.id);
    render();
    try {
      if (it.offline) {
        await api.sfxRemoveOffline(it.id);
        it.offline = false;
        delete it.localPath;
        if (source === 'offline') items = items.filter(x => x.id !== it.id);
        if (it.source === 'favorites') X.onFavChange?.();
        X.toast(it.source === 'favorites' ? 'Removed from Favorites' : 'Removed from offline sounds');
      } else {
        const saved: { path: string } = await api.sfxSaveOffline(it);
        it.offline = true;
        it.localPath = saved.path;
        X.toast('Saved for offline use: ' + it.title);
      }
    } catch (e) {
      showError(e, 'APP-009', it.title);
    } finally {
      busySave.delete(it.id);
      render();
    }
  }

  async function dropToTrack(it: SfxItem, to: any = null) {
    if (busyAdd.has(it.id)) return;
    busyAdd.add(it.id);
    render();
    try {
      const f: { path: string; name: string } = it.offline && it.localPath
        ? { path: it.localPath, name: `${it.title}.${it.ext || 'wav'}` }
        : await api.sfxPrepare(it);
      await X.placeAudio(f.path, f.name, to);
    } catch (e) {
      showError(e, 'AUD-008', it.title);
    } finally {
      busyAdd.delete(it.id);
      render();
    }
  }

  // eventos da barra
  tabsEl.addEventListener('click', e => {
    const b = (e.target as HTMLElement).closest('[data-sfxs]') as HTMLElement | null;
    if (!b || b.dataset.sfxs === source) return;
    source = b.dataset.sfxs!;
    void runSearch(true);
  });

  qInp.addEventListener('input', () => {
    clearTimeout(debounce);
    const fast = source === 'offline' || source === 'curated';
    debounce = setTimeout(() => void runSearch(true), fast ? 80 : 380);
  });
  qInp.addEventListener('keydown', e => {
    if (e.key === 'Enter') { clearTimeout(debounce); void runSearch(true) }
  });

  catSel.addEventListener('change', () => {
    category = catSel.value as SfxCategory;
    void runSearch(true);
  });

  cc0Chk.addEventListener('change', () => {
    cc0Only = cc0Chk.checked;
    void runSearch(true);
  });

  if (keyBtn) keyBtn.onclick = () => X.openSettings();
  warnEl.addEventListener('click', e => {
    if ((e.target as HTMLElement).closest('#sfxopenkey')) X.openSettings();
  });

  // cliques na lista
  listEl.addEventListener('click', e => {
    const tg = e.target as HTMLElement;
    if (tg.id === 'sfxmore') { page++; void runSearch(false); return }
    const row = tg.closest('[data-sfx]') as HTMLElement | null;
    if (!row) return;
    const it = byId(row.dataset.sfx!);
    if (!it) return;
    if (tg.closest('.sfx-play')) { void togglePreview(it); return }
    if (tg.closest('.sfx-save')) { void toggleOffline(it); return }
    if (tg.closest('.sfx-add')) { void dropToTrack(it, null); return }
    // clique no corpo do item também faz pré-escuta rápida
    void togglePreview(it);
  });

  listEl.addEventListener('dblclick', e => {
    const tg = e.target as HTMLElement;
    if (tg.closest('button')) return;
    const row = tg.closest('[data-sfx]') as HTMLElement | null;
    const it = row && byId(row.dataset.sfx!);
    if (it) void dropToTrack(it, null);
  });

  // arrastar efeito sonoro direto para qualquer pista de áudio na timeline
  listEl.addEventListener('pointerdown', e => {
    if (e.button) return;
    const tg = e.target as HTMLElement;
    if (tg.closest('button')) return;
    const row = tg.closest('[data-sfx]') as HTMLElement | null;
    const it = row && byId(row.dataset.sfx!);
    if (!it) return;
    X.drag(e, it.title, it.dur > 0 ? it.dur : 2, to => { void dropToTrack(it, to) }, true);
  });

  // menu de contexto (salvar offline, créditos, abrir no Finder, página original)
  listEl.addEventListener('contextmenu', e => {
    const row = (e.target as HTMLElement).closest('[data-sfx]') as HTMLElement | null;
    const it = row && byId(row.dataset.sfx!);
    if (!it) return;
    e.preventDefault();
    const credit = `${it.title} by ${it.author} (${it.license})${it.pageUrl ? ' — ' + it.pageUrl : ''}`;
    const menu: any[] = [
      ['Add to audio track', () => void dropToTrack(it, null)],
      [it.source === 'favorites' ? 'Remove from Favorites' : it.offline ? 'Remove from offline library' : 'Save for offline use', () => void toggleOffline(it)],
      ...(it.source === 'favorites' ? [] : ['-', ['Copy attribution', () => { api.copy(credit); X.toast('Attribution copied') }]]),
    ];
    if (it.offline && it.localPath) menu.push([api.isWin() ? 'Show in Explorer' : api.isMac() ? 'Show in Finder' : 'Show in Files', () => void X.reveal(it.localPath!)]);
    if (it.pageUrl) menu.push(['Open source page', () => { api.sfxOpenUrl(it.pageUrl!).catch(() => {}) }]);
    X.openMenu(e.clientX, e.clientY, menu);
  });

  return {
    open() {
      if (!booted) { booted = true; void runSearch(true) }
      else if (source === 'offline') void runSearch(true);
    },
    refresh() {
      if (booted && box.offsetParent !== null) void runSearch(true);
    },
    stop: stopAudio,
  };
}
