// Settings: língua da interface, tamanho da interface, caches e modelos baixados.
// Língua e tamanho ficam no localStorage; os caches e os modelos são pastas nos dados do app, medidas e apagadas pelo processo principal.
import { api, showError } from './faults';

/** fator de zoom da janela inteira para cada tamanho da interface */
export const SIZES: Record<string, [string, number]> = { small: ['Small', .9], normal: ['Normal', 1], large: ['Large', 1.15] };
export const uiSize = () => { const s = localStorage.getItem('uiSize') || 'normal'; return SIZES[s] ? s : 'normal' };
export const applySize = () => api.setZoom(SIZES[uiSize()][1]);
export const LANGS: Record<string, string> = { en: 'English', 'pt-BR': 'Português (Brasil)' };
export const uiLang = () => { const l = localStorage.getItem('lang') || 'en'; return LANGS[l] ? l : 'en' };

interface Ctx {
  dialog(title: string, body: (Node | string)[], btns: [string, () => void, boolean?][]): void;
  closeDlg(): void; toast(s: string): void;
  /** a língua mudou: traduz a janela e o menu */ lang(l: string): void;
  /** uma parte foi apagada: a interface esquece o que apontava para lá */ cleared(kind: string): void;
}
type Store = 'previews' | 'voice' | 'masks' | 'flow' | 'reverses' | 'upscales' | 'packages' | 'sfx' | 'frames' | 'backups' | 'logs' | 'model' | 'engine' | 'aiModels';
const STORES = (): [Store, string, string][] => [
  ['previews', 'Preview copies', 'Light copies, thumbnails, waveforms and extracted sound used to play the timeline. They are made again when you play.'],
  ['voice', 'Voice isolation', 'Separated voice and background sound. Made again when a clip with Voice on needs them.'],
  ['masks', 'Person masks', 'Background removal masks. Clips with Person turned on lose the cutout until you make the mask again.'],
  ['flow', 'Optical flow', api.isWin() ? 'Interpolated 2× frames made by the local RIFE AI model for smooth slow motion. Made again when a clip needs them.' : 'Interpolated 2× frames made by Apple Vision for smooth slow motion. Made again when a clip needs them.'],
  ['reverses', 'Reversed clips', 'Cached reversed video and audio clips.'],
  ['upscales', 'Upscaled media', 'Cached 2× and 4× upscaled images and videos.'],
  ['packages', 'Unpacked packages', 'Extracted media from opened .avntk project packages. Re-extracted when you open the package again.'],
  ['sfx', 'Sound effects cache', 'Downloaded online sound effects used for preview or timeline. Saved offline sounds are kept separately and are not cleared here.'],
  ['frames', 'Extracted frames', 'PNG frames extracted from unsaved projects. Saved projects keep frames next to the project file.'],
  ['backups', 'Recovery backups', 'Old discarded recovery snapshots kept in case you changed your mind.'],
  ['logs', 'Log files', 'Local diagnostic logs used when reporting a bug.'],
];
const MODELS = (): [Store, string, string][] => [
  ['model', 'Whisper model', 'large-v3-turbo, used for Whisper captions. Downloaded again the next time you generate captions.'],
  ['engine', 'Whisper engine', api.isWin() ? 'whisper.cpp engine for Windows. Downloaded again the next time you generate captions.' : 'whisper.cpp built for this Mac, and CMake if it was downloaded. Built again the next time you generate captions.'],
  ...(api.isWin() ? [['aiModels', 'Local AI models', 'Offline ONNX models for person cutout, voice isolation, face/object tracking and optical flow. Downloaded again when needed.'] as [Store, string, string]] : []),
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
  X.dialog('Settings', [lang, sz, el('h3', 'sett', 'Sound effects'), sfxBox, el('h3', 'sett', 'Storage'), caches, allRow, el('h3', 'sett', 'Downloaded models'), models], [['Close', X.closeDlg, true]]);
  void measure();
  void refreshFs();
}
