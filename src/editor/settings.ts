// Settings: língua da interface, tamanho da interface, caches e modelos baixados.
// Língua e tamanho ficam no localStorage; os caches e os modelos são pastas nos dados do app, medidas e apagadas pelo processo principal.
import { api, showError } from './faults';
import { look, LOOKS } from './theme';
import { eventToCombo, formatCombo, getBinding, hasAnyCustomBinding, isCustomBinding, resetAllShortcuts, resetBinding, setBinding, SHORTCUTS, type ShortcutId } from './shortcuts';

/** fator de zoom da janela inteira para cada tamanho da interface */
export const SIZES: Record<string, [string, number]> = { small: ['Small', .9], normal: ['Normal', 1], large: ['Large', 1.15] };
export const uiSize = () => { const s = localStorage.getItem('uiSize') || 'normal'; return SIZES[s] ? s : 'normal' };
export const applySize = () => api.setZoom(SIZES[uiSize()][1]);
export const LANGS: Record<string, string> = { en: 'English', 'pt-BR': 'Português (Brasil)' };
export const uiLang = () => { const l = localStorage.getItem('lang') || 'en'; return LANGS[l] ? l : 'en' };
/** reproduzir pequenos trechos de áudio enquanto arrasta o cursor da timeline (desligado por padrão) */
export const scrubAudioOn = () => localStorage.getItem('scrubAudio') === '1';
/** mover mídias importadas para a pasta do projeto (desligado por padrão; nunca move se estiver na pasta de outro projeto) */
export const moveMediaOn = () => localStorage.getItem('moveMediaToProj') === '1';

interface Ctx {
  dialog(title: string, body: (Node | string)[], btns: [string, () => void, boolean?][]): void;
  closeDlg(): void; toast(s: string): void;
  /** o esquema de cores mudou: redesenha o que é canvas */ look(): void; /** as cores de um esquema, para o desenho do botão */ palette(k: string): Record<string, string>;
  /** a língua mudou: traduz a janela e o menu */ lang(l: string): void;
  /** uma parte foi apagada: a interface esquece o que apontava para lá */ cleared(kind: string): void;
  /** move as mídias já importadas no projeto aberto para a pasta do projeto */ moveProjectMedia?: () => Promise<void>;
  /** atualiza dicas de atalho na interface após reatribuição */ onShortcutsChange?: () => void;
}
type Store = 'previews' | 'voice' | 'masks' | 'flow' | 'reverses' | 'upscales' | 'packages' | 'sfx' | 'frames' | 'backups' | 'transcripts' | 'logs' | 'model' | 'engine' | 'aiModels';
const STORES = (): [Store, string, string][] => [
  ['previews', 'Preview copies', 'Light copies, thumbnails, waveforms and extracted sound used to play the timeline. They are made again when you play.'],
  ['voice', 'Voice isolation', 'Separated voice and background sound. Made again when a clip with Voice on needs them.'],
  ['masks', 'Person masks', 'Background removal masks. Clips with Person turned on lose the cutout until you make the mask again.'],
  ['flow', 'Optical flow', !api.isMac() ? 'Interpolated 2× frames made by the local RIFE AI model for smooth slow motion. Made again when a clip needs them.' : 'Interpolated 2× frames made by Apple Vision for smooth slow motion. Made again when a clip needs them.'],
  ['reverses', 'Reversed clips', 'Cached reversed video and audio clips.'],
  ['upscales', 'Upscaled media', 'Cached 2× and 4× upscaled images and videos.'],
  ['packages', 'Unpacked packages', 'Media from .avntk packages opened in older versions. A package now becomes a regular project with its own folder.'],
  ['sfx', 'Sound effects cache', 'Downloaded online sound effects used for preview or timeline. Saved offline sounds are kept separately and are not cleared here.'],
  ['frames', 'Extracted frames', 'PNG frames extracted from unsaved projects. Saved projects keep frames next to the project file.'],
  ['backups', 'Recovery backups', 'Old discarded recovery snapshots kept in case you changed your mind.'],
  ['transcripts', 'Transcripts', 'What Whisper heard in each file. Transcribed again when you need captions or the transcript.'],
  ['logs', 'Log files', 'Local diagnostic logs used when reporting a bug.'],
];
const MODELS = (): [Store, string, string][] => [
  ['model', 'Whisper model', 'large-v3-turbo, used to generate captions. Downloaded again the next time you generate captions.'],
  ['engine', 'Whisper engine', api.isWin() ? 'whisper.cpp engine for Windows. Downloaded again the next time you generate captions.' : api.isLinux() ? 'whisper.cpp built for this PC. Built again the next time you generate captions.' : 'whisper.cpp built for this Mac, and CMake if it was downloaded. Built again the next time you generate captions.'],
  ['aiModels', 'Local AI models', api.isMac() ? 'Offline model for voice isolation (Mel-Band RoFormer). Downloaded again when needed.' : 'Offline ONNX models for person cutout, voice isolation, face/object tracking and optical flow. Downloaded again when needed.'],
];
const CLEAR_ALL = 'This deletes everything listed under Storage. Preview copies, voice isolation and optical flow are made again when needed.';
const CLEAR_LOST = 'This cannot be undone for recovery backups, extracted frames and person masks. Projects that use reversed clips, upscaled media or an open .avntk package will show missing media.';
const size = (n: number) => n >= 1e9 ? (n / 1e9).toFixed(1) + ' GB' : n >= 1e6 ? Math.round(n / 1e6) + ' MB' : n > 0 ? '< 1 MB' : 'Empty';
const el = (tag: string, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e };

export function openSettings(X: Ctx) {
  const pick = (label: string, id: string, opts: Record<string, string>, v: string, on: (v: string) => void) => {
    const f = el('div', 'f w'), l = el('label', '', label), s = el('select') as HTMLSelectElement; l.setAttribute('for', id); s.id = id;
    for (const [k, t] of Object.entries(opts)) { const o = el('option', '', t) as HTMLOptionElement; o.value = k; if (k === v) o.selected = true; s.append(o) }
    s.onchange = () => on(s.value); f.append(l, s); return f;
  };
  const lang = pick('Language', 'setlang', LANGS, uiLang(), v => { localStorage.setItem('lang', v); X.lang(v) });
  // o nome da língua aparece nela mesma: quem não lê inglês acha a sua
  for (const o of lang.querySelectorAll('option')) o.setAttribute('translate', 'no');
  const sz = pick('Interface size', 'setsize', Object.fromEntries(Object.entries(SIZES).map(([k, v]) => [k, v[0]])), uiSize(), v => { localStorage.setItem('uiSize', v); applySize() });
  const toggleRow = (label: string, hint: string, id: string, checked: boolean, on: (v: boolean) => void, extra?: HTMLElement) => {
    const r = el('div', 'store'), txt = el('div'), inp = document.createElement('input');
    inp.type = 'checkbox'; inp.id = id; inp.checked = checked;
    inp.onchange = () => on(inp.checked);
    txt.append(el('b', '', label), el('p', 'hint', hint));
    if (extra) txt.append(extra);
    r.append(txt, inp);
    return r;
  };
  const prefBox = el('div', 'stores');
  prefBox.append(toggleRow(
    'Play audio while scrubbing',
    'Plays short audio snippets as you drag the playhead across the timeline.',
    'setscrub',
    scrubAudioOn(),
    v => localStorage.setItem('scrubAudio', v ? '1' : '0'),
  ));
  const moveNowActs = el('div', 'acts sm');
  const moveNowBtn = el('button', '', 'Move current project media now') as HTMLButtonElement;
  moveNowBtn.onclick = async () => {
    if (!X.moveProjectMedia) return;
    moveNowBtn.disabled = true;
    try { await X.moveProjectMedia() } finally { moveNowBtn.disabled = false }
  };
  moveNowActs.append(moveNowBtn);
  prefBox.append(toggleRow(
    'Move media to project folder',
    'Moves imported media into the project’s media/ folder. Files inside another project’s folder or Avantik’s library are left in place.',
    'setmove',
    moveMediaOn(),
    v => localStorage.setItem('moveMediaToProj', v ? '1' : '0'),
    X.moveProjectMedia ? moveNowActs : undefined,
  ));
  // onde os projetos novos são salvos: cada um ganha uma pasta com o nome dele ali dentro
  const locBox = el('div', 'stores'), locRow = el('div', 'store'), locTxt = el('div'), locAt = el('p', 'path'), locActs = el('div', 'acts sm'), locWarn = el('p', 'hint', 'This folder was not found. Connect the disk or choose another folder.');
  const locPick = el('button', '', 'Choose folder…') as HTMLButtonElement, locDef = el('button', '', 'Use default') as HTMLButtonElement; locAt.setAttribute('translate', 'no'); locWarn.hidden = true;
  const showLoc = async () => { try { const r = await api.projectsLoc(); locAt.textContent = r.dir.replace(/^\/(?:Users|home)\/[^/]+/, '~'); locDef.hidden = !r.custom; locWarn.hidden = !r.gone } catch (e) { showError(e, 'APP-004') } };
  locPick.onclick = async () => { try { if (await api.pickProjectsDir()) X.toast('New projects will be saved there') } catch (e) { showError(e, 'APP-004') } await showLoc() };
  locDef.onclick = async () => { try { await api.resetProjectsDir() } catch (e) { showError(e, 'APP-004') } await showLoc() };
  locActs.append(locPick, locDef); locTxt.append(el('b', '', 'Save projects in'), el('p', 'hint', 'Each new project gets its own folder here. Projects you already have stay where they are.'), locAt, locWarn, locActs); locRow.append(locTxt); locBox.append(locRow);
  const rows = (list: [Store, string, string][]) => {
    const box = el('div', 'stores');
    for (const [k, name, hint] of list) {
      const r = el('div', 'store'), txt = el('div'), amt = el('span', 'amt', '…'), b = el('button', '', k === 'model' || k === 'engine' || k === 'aiModels' ? 'Delete' : 'Clear') as HTMLButtonElement;
      txt.append(el('b', '', name), el('p', 'hint', hint)); r.append(txt, amt, b); r.dataset.store = k; box.append(r);
      b.onclick = async () => {
        b.disabled = true;
        try {
          const res: { busy: boolean } = await api.clearStore(k);
          if (res.busy) X.toast(k === 'model' || k === 'engine' ? 'Wait for Whisper to finish' : 'Wait for the export to finish');
          else { X.cleared(k); X.toast(`Cleared: ${name}`) }
        } catch (e) { showError(e, 'APP-008') }
        await measure();
      };
    }
    return box;
  };
  const storeList = STORES(), modelList = MODELS();
  const caches = rows(storeList), models = rows(modelList);
  const allBtn = el('button', '', 'Clear all caches') as HTMLButtonElement;
  // aqui também saem coisas que o app não refaz sozinho: pergunta antes, e volta para o Settings nos dois casos
  allBtn.onclick = () => X.dialog('Clear all caches?', [el('p', '', CLEAR_ALL), el('p', '', CLEAR_LOST)], [
    ['Cancel', () => openSettings(X)],
    ['Clear all', async () => {
      X.closeDlg(); let failed = false;
      try {
        const res: { busy: boolean } = await api.clearStore('all');
        if (res.busy) X.toast('Wait for the export to finish');
        else { for (const k of ['previews', 'voice', 'masks', 'flow']) X.cleared(k); X.toast('Cache cleared') }
      } catch (e) { failed = true; showError(e, 'APP-008') }
      if (!failed) openSettings(X);
    }, true],
  ]);
  const allRow = el('div', 'acts sm'); allRow.append(allBtn);
  // chave opcional do Freesound para ampliar a busca no painel de efeitos sonoros
  const sfxBox = el('div', 'stores');
  const fsRow = el('div', 'store');
  const fsTxt = el('div');
  const fsState = el('span', 'amt', '…');
  const fsInp = document.createElement('input');
  fsInp.type = 'password';
  fsInp.placeholder = 'Paste Freesound API key…';
  fsInp.autocomplete = 'off';
  fsInp.style.cssText = 'width:100%;margin-top:6px';
  const fsBtns = el('div', 'acts sm');
  const fsSave = el('button', '', 'Save key') as HTMLButtonElement;
  const fsClear = el('button', '', 'Remove key') as HTMLButtonElement;
  const fsGet = el('button', '', 'Get free key') as HTMLButtonElement;
  fsClear.hidden = true;
  fsBtns.append(fsSave, fsClear, fsGet);
  fsTxt.append(
    el('b', '', 'Freesound API key (optional)'),
    el('p', 'hint', 'Unlocks 600,000+ community sounds in the Sounds panel. Built-in CC0 starter sounds, Wikimedia Commons and Internet Archive work without a key.'),
    fsInp,
    fsBtns,
  );
  fsRow.append(fsTxt, fsState);
  sfxBox.append(fsRow);
  const refreshFs = async () => {
    try {
      const cfg: { hasFreesoundKey: boolean } = await api.sfxGetConfig();
      fsState.textContent = cfg.hasFreesoundKey ? 'Connected' : 'Not set';
      fsClear.hidden = !cfg.hasFreesoundKey;
      fsInp.placeholder = cfg.hasFreesoundKey ? 'Key saved (enter a new key to replace)' : 'Paste Freesound API key…';
    } catch { fsState.textContent = 'Not set' }
  };
  fsSave.onclick = async () => {
    const key = fsInp.value.trim();
    if (!key) { X.toast('Paste a Freesound API key first'); return }
    try {
      await api.sfxSetConfig({ freesoundKey: key });
      fsInp.value = '';
      X.toast('Freesound API key saved');
      await refreshFs();
    } catch (e) { showError(e, 'APP-004') }
  };
  fsClear.onclick = async () => {
    try {
      await api.sfxSetConfig({ freesoundKey: '' });
      X.toast('Freesound API key removed');
      await refreshFs();
    } catch (e) { showError(e, 'APP-004') }
  };
  fsGet.onclick = () => { api.sfxOpenUrl('https://freesound.org/apiv2/apply/').catch(() => {}) };
  const measure = async () => {
    try {
      const s: Record<Store, number> = await api.storage();
      let cacheTotal = 0;
      for (const [k] of storeList) cacheTotal += s[k] || 0;
      allBtn.disabled = !cacheTotal;
      for (const r of [...caches.children, ...models.children] as HTMLElement[]) { const n = s[r.dataset.store as Store] || 0; r.querySelector('.amt')!.textContent = size(n); (r.querySelector('button') as HTMLButtonElement).disabled = !n }
    } catch (e) { showError(e, 'APP-008') }
  };

  // ---------- atalhos de teclado personalizáveis ----------
  const nonMac = !api.isMac();
  const kbWrap = el('div');
  const kbHint = el('p', 'hint', 'Click any shortcut and press a new key combination. Press Esc to cancel.');
  const kbList = el('div', 'kb-list');
  const kbRstAll = el('button', '', 'Reset to defaults') as HTMLButtonElement;
  const kbActs = el('div', 'acts sm');
  kbActs.append(kbRstAll);
  let recordingId: ShortcutId | null = null;

  const stopRec = () => {
    if (!recordingId) return;
    recordingId = null;
    window.removeEventListener('keydown', onRecKey, true);
    renderKb();
  };

  const onRecKey = (e: KeyboardEvent) => {
    if (!recordingId || !kbList.isConnected) { stopRec(); return }
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Escape') { stopRec(); return }
    const combo = eventToCombo(e);
    if (!combo) return; // aguardando tecla principal além dos modificadores
    const targetId = recordingId;
    const swapped = setBinding(targetId, combo);
    stopRec();
    X.onShortcutsChange?.();
    if (swapped) X.toast(`Shortcut swapped with "${swapped.label}"`);
  };

  const renderKb = () => {
    kbList.innerHTML = '';
    for (const s of SHORTCUTS) {
      const row = el('div', 'kb-row');
      const lbl = el('span', 'kb-lbl', s.label);
      const isRec = recordingId === s.id;
      const custom = isCustomBinding(s.id);
      const btn = el('button', `kb-key${custom ? ' custom' : ''}${isRec ? ' rec' : ''}`, isRec ? 'Press keys…' : formatCombo(getBinding(s.id), nonMac)) as HTMLButtonElement;
      btn.type = 'button';
      btn.title = isRec ? 'Press keys… (Esc to cancel)' : 'Click to change shortcut';
      btn.onclick = () => {
        if (recordingId === s.id) { stopRec(); return }
        stopRec();
        recordingId = s.id;
        window.addEventListener('keydown', onRecKey, true);
        renderKb();
      };
      const rst = el('button', 'kb-rst', '↺') as HTMLButtonElement;
      rst.type = 'button';
      rst.title = 'Reset shortcut';
      rst.setAttribute('aria-label', 'Reset shortcut');
      rst.hidden = !custom;
      rst.onclick = () => {
        stopRec();
        resetBinding(s.id);
        X.onShortcutsChange?.();
        renderKb();
      };
      row.append(lbl, btn, rst);
      kbList.append(row);
    }
    kbRstAll.disabled = !hasAnyCustomBinding();
  };

  kbRstAll.onclick = () => {
    stopRec();
    resetAllShortcuts();
    X.onShortcutsChange?.();
    renderKb();
    X.toast('Shortcuts reset to defaults');
  };
  renderKb();

  const roDet = document.createElement('details');
  roDet.className = 'kb-ro';
  const roSum = el('summary', '', 'System & mouse shortcuts');
  const roDl = el('dl', 'keys');
  const mod = nonMac ? 'Ctrl+' : '⌘', sh = nonMac ? 'Shift+' : '⇧', al = nonMac ? 'Alt+' : '⌥';
  const fixed: [string, string][] = [
    [`${mod}Z / ${sh}${mod}Z`, 'Undo and redo'],
    [`${mod}C ${mod}X ${mod}V`, 'Copy, cut and paste clips at the playhead'],
    [`${sh}${mod}C / ${sh}${mod}V`, 'Copy and paste the look of a clip'],
    [`${mod}D / ${sh}${mod}D`, 'Duplicate forward, or duplicate to another layer'],
    [`${al}G / ${sh}${al}G`, 'Nest the selected clips, and unnest'],
    [`${mod}A`, 'Select all clips'],
    ['Esc', 'Back to the selection tool; then clear the selection; then leave the open nest'],
    [`${sh}click`, 'Add or remove a clip from the selection'],
    [`${al}drag`, 'Move without snapping'],
    [`${mod}+ wheel`, 'Timeline zoom'],
    ['Double-click', 'Edit the points of a shape'],
  ];
  for (const [k, d] of fixed) roDl.append(el('dt', '', k), el('dd', '', d));
  roDet.append(roSum, roDl);
  kbWrap.append(kbHint, kbList, kbActs, roDet);

  // ---------- esquemas de cores: cada botão é um desenho pequeno da interface, nas cores dele ----------
  const looks = el('div', 'looks'); looks.setAttribute('role', 'radiogroup'); looks.setAttribute('aria-label', 'Color scheme');
  for (const [k, name] of Object.entries(LOOKS)) {
    const b = el('button', 'lk1') as HTMLButtonElement, i = document.createElement('i'); b.type = 'button'; b.dataset.k = k; b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(k === look()));
    for (let n = 0; n < 5; n++) i.append(document.createElement('u')); for (const [v, c] of Object.entries(X.palette(k))) i.style.setProperty(v, c); b.append(i, el('span', '', name)); looks.append(b);
    b.onclick = () => { localStorage.setItem('look', k); X.look(); for (const o of looks.children) o.setAttribute('aria-checked', String((o as HTMLElement).dataset.k === k)) };
  }
  // ---------- abas ----------
  const tabs: [string, string, HTMLElement[]][] = [
    ['general', 'General', [lang, el('h3', 'sett', 'Projects'), locBox, el('h3', 'sett', 'Playback & media'), prefBox]],
    ['looks', 'Appearance', [el('h3', 'sett', 'Size'), sz, el('h3', 'sett', 'Color scheme'), looks]],
    ['keys', 'Shortcuts', [kbWrap]], ['sounds', 'Sound effects', [sfxBox]], ['storage', 'Storage', [caches, allRow, el('h3', 'sett', 'Downloaded models'), models]],
  ];
  const nav = el('div', 'stabs'), panes = el('div', 'spanes'); nav.setAttribute('role', 'tablist');
  const show = (k: string, focus = false) => { stopRec(); localStorage.setItem('setTab', k); for (const b of nav.children as any as HTMLElement[]) { const on = b.dataset.k === k; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; if (on && focus) b.focus() } for (const p of panes.children as any as HTMLElement[]) p.hidden = p.dataset.k !== k; panes.scrollTop = 0 };
  for (const [k, name, L] of tabs) {
    const b = el('button', '', name) as HTMLButtonElement, p = el('div'); b.type = 'button'; b.dataset.k = p.dataset.k = k; b.id = 'st_' + k; b.setAttribute('role', 'tab'); p.setAttribute('role', 'tabpanel'); p.setAttribute('aria-labelledby', b.id);
    p.append(...L); b.onclick = () => show(k); nav.append(b); panes.append(p);
  }
  nav.onkeydown = e => { const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (!d) return; e.preventDefault(); e.stopPropagation(); const i = tabs.findIndex(q => q[0] === localStorage.getItem('setTab')); show(tabs[(i + d + tabs.length) % tabs.length][0], true) };
  show(tabs.some(q => q[0] === localStorage.getItem('setTab')) ? localStorage.getItem('setTab')! : 'general');
  X.dialog('Settings', [nav, panes], [['Close', () => { stopRec(); X.closeDlg() }, true]]);
  void measure();
  void refreshFs(); void showLoc();
}
