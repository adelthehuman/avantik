// Atalhos de teclado personalizáveis do editor, guardados no localStorage. Sem Electron, para testar direto.
export interface ShortcutDef {
  id: ShortcutId;
  label: string;
  def: string;
}

export type ShortcutId =
  | 'play' | 'toolSelect' | 'toolBlade' | 'snapToggle' | 'split' | 'splitAll' | 'trimStart' | 'trimEnd'
  | 'del' | 'rippleDel' | 'selectAfter' | 'selectBefore' | 'detachAudio'
  | 'addKey' | 'easeIn' | 'easeOut' | 'easeSmooth' | 'graph' | 'search'
  | 'framePrev' | 'frameNext' | 'secPrev' | 'secNext' | 'eventPrev' | 'eventNext'
  | 'goStart' | 'goEnd' | 'shuttleBack' | 'shuttlePause' | 'shuttlePlay'
  | 'zoomIn' | 'zoomOut' | 'fitTL' | 'fullPreview' | 'pen'
  | 'toolSlip' | 'toolSlide' | 'toolRoll' | 'voiceover'
  | 'markAdd' | 'markIn' | 'markOut' | 'markClear';

export const SHORTCUTS: ShortcutDef[] = [
  { id: 'play', label: 'Play and pause', def: 'Space' },
  { id: 'toolSelect', label: 'Selection tool', def: 'KeyV' },
  { id: 'toolBlade', label: 'Blade tool', def: 'KeyC' },
  { id: 'toolSlip', label: 'Slip tool', def: 'KeyY' },
  { id: 'toolSlide', label: 'Slide tool', def: 'KeyU' },
  { id: 'toolRoll', label: 'Roll tool', def: 'KeyR' },
  { id: 'snapToggle', label: 'Toggle timeline snap', def: 'KeyS' },
  { id: 'split', label: 'Split selected clips at playhead', def: 'Mod+KeyB' },
  { id: 'splitAll', label: 'Split all tracks at playhead', def: 'Shift+KeyC' },
  { id: 'trimStart', label: 'Cut from the start of the clip to the playhead', def: 'KeyQ' },
  { id: 'trimEnd', label: 'Cut from the playhead to the end of the clip', def: 'KeyW' },
  { id: 'del', label: 'Delete selected clips', def: 'Delete' },
  { id: 'rippleDel', label: 'Ripple delete', def: 'Shift+Delete' },
  { id: 'selectAfter', label: 'Select clips after the playhead', def: 'KeyA' },
  { id: 'selectBefore', label: 'Select clips before the playhead', def: 'Shift+KeyA' },
  { id: 'detachAudio', label: 'Detach or restore the audio of a video', def: 'KeyZ' },
  { id: 'addKey', label: 'Add a keyframe at the playhead', def: 'Alt+Shift+KeyK' },
  { id: 'easeIn', label: 'Keyframe easing: ease in', def: 'F7' },
  { id: 'easeOut', label: 'Keyframe easing: ease out', def: 'F8' },
  { id: 'easeSmooth', label: 'Keyframe easing: smooth', def: 'F9' },
  { id: 'graph', label: 'Graph editor', def: 'KeyG' },
  { id: 'search', label: 'Search media, favorites and presets', def: 'Mod+KeyK' },
  { id: 'framePrev', label: 'Previous frame', def: 'ArrowLeft' },
  { id: 'frameNext', label: 'Next frame', def: 'ArrowRight' },
  { id: 'secPrev', label: 'Back 1 s', def: 'Shift+ArrowLeft' },
  { id: 'secNext', label: 'Forward 1 s', def: 'Shift+ArrowRight' },
  { id: 'eventPrev', label: 'Previous timeline event (skips captions)', def: 'ArrowUp' },
  { id: 'eventNext', label: 'Next timeline event (skips captions)', def: 'ArrowDown' },
  { id: 'goStart', label: 'Go to start', def: 'Home' },
  { id: 'goEnd', label: 'Go to end', def: 'End' },
  { id: 'shuttleBack', label: 'Back 1 s (shuttle)', def: 'KeyJ' },
  { id: 'shuttlePause', label: 'Pause (shuttle)', def: 'KeyK' },
  { id: 'shuttlePlay', label: 'Play / 2× while playing (shuttle)', def: 'KeyL' },
  { id: 'zoomIn', label: 'Timeline zoom in', def: 'Mod+Equal' },
  { id: 'zoomOut', label: 'Timeline zoom out', def: 'Mod+Minus' },
  { id: 'fitTL', label: 'Fit the timeline in the window', def: 'Shift+KeyZ' },
  { id: 'fullPreview', label: 'Preview in full screen', def: 'Mod+Shift+KeyF' },
  { id: 'pen', label: 'Pen', def: 'KeyP' },
  { id: 'voiceover', label: 'Record a voiceover', def: 'Shift+KeyR' },
  { id: 'markAdd', label: 'Add or edit a marker at the playhead', def: 'KeyM' },
  { id: 'markIn', label: 'Start of the range to export', def: 'KeyI' },
  { id: 'markOut', label: 'End of the range to export', def: 'KeyO' },
  { id: 'markClear', label: 'Clear the range', def: 'Alt+KeyX' },
];

const DEF_MAP = new Map<ShortcutId, ShortcutDef>(SHORTCUTS.map(s => [s.id, s]));
const STORAGE_KEY = 'shortcuts';

const MOD_CODES = new Set(['ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight', 'AltLeft', 'AltRight', 'MetaLeft', 'MetaRight', 'CapsLock', 'OSLeft', 'OSRight']);

const CODE_ALIAS: Record<string, string> = {
  Backspace: 'Delete',
  NumpadAdd: 'Equal',
  NumpadSubtract: 'Minus',
  NumpadEnter: 'Enter',
};

const CODE_LABEL: Record<string, string> = {
  Space: 'Space', Delete: 'Delete', Backspace: 'Delete', Escape: 'Esc', Enter: 'Enter', Tab: 'Tab',
  ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Home: 'Home', End: 'End',
  PageUp: 'PgUp', PageDown: 'PgDn', Equal: '+', Minus: '−', BracketLeft: '[', BracketRight: ']',
  Comma: ',', Period: '.', Slash: '/', Semicolon: ';', Quote: "'", Backslash: '\\', Backquote: '`',
};

/** normaliza um KeyboardEvent (ou objeto compatível) em string canônica como "Mod+Shift+KeyC" */
export function eventToCombo(e: { code?: string; key?: string; metaKey?: boolean; ctrlKey?: boolean; altKey?: boolean; shiftKey?: boolean }): string | null {
  let code = e.code || '';
  if (!code && e.key) {
    if (e.key === ' ') code = 'Space';
    else if (/^[a-z]$/i.test(e.key)) code = 'Key' + e.key.toUpperCase();
    else if (/^[0-9]$/.test(e.key)) code = 'Digit' + e.key;
    else if (e.key === '+' || e.key === '=') code = 'Equal';
    else if (e.key === '-' || e.key === '_') code = 'Minus';
    else code = e.key;
  }
  if (!code || MOD_CODES.has(code) || code === 'Escape') return null;
  code = CODE_ALIAS[code] || code;
  const parts: string[] = [];
  if (e.metaKey || e.ctrlKey) parts.push('Mod');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');
  parts.push(code);
  return parts.join('+');
}

/** formata um combo canônico para exibição (⌘/⇧/⌥ no Mac, Ctrl/Shift/Alt no Windows) */
export function formatCombo(combo: string, isWin = false): string {
  const parts = combo.split('+').filter(Boolean);
  const code = parts.pop() || '';
  const mods = new Set(parts);
  let keyText = CODE_LABEL[code];
  if (!keyText) {
    if (/^Key([A-Z])$/.test(code)) keyText = code.slice(3);
    else if (/^Digit([0-9])$/.test(code)) keyText = code.slice(5);
    else keyText = code;
  }
  if (isWin) {
    const out: string[] = [];
    if (mods.has('Mod')) out.push('Ctrl');
    if (mods.has('Alt')) out.push('Alt');
    if (mods.has('Shift')) out.push('Shift');
    out.push(keyText);
    return out.join('+');
  }
  let pref = '';
  if (mods.has('Alt')) pref += '⌥';
  if (mods.has('Shift')) pref += '⇧';
  if (mods.has('Mod')) pref += '⌘';
  return pref + keyText;
}

let overrides: Partial<Record<ShortcutId, string>> | null = null;

function readStorage(): Partial<Record<ShortcutId, string>> {
  if (overrides) return overrides;
  overrides = {};
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        for (const [k, v] of Object.entries(parsed)) {
          if (DEF_MAP.has(k as ShortcutId) && typeof v === 'string' && v.trim()) {
            overrides[k as ShortcutId] = v.trim();
          }
        }
      }
    }
  } catch { /* localStorage indisponível ou corrompido */ }
  return overrides;
}

function writeStorage() {
  try {
    if (typeof localStorage === 'undefined') return;
    const o = readStorage();
    if (Object.keys(o).length) localStorage.setItem(STORAGE_KEY, JSON.stringify(o));
    else localStorage.removeItem(STORAGE_KEY);
  } catch { /* ignora erro de quota */ }
}

export function getBinding(id: ShortcutId): string {
  return readStorage()[id] || DEF_MAP.get(id)!.def;
}

export function isCustomBinding(id: ShortcutId): boolean {
  const cur = readStorage()[id];
  return !!cur && cur !== DEF_MAP.get(id)!.def;
}

export function hasAnyCustomBinding(): boolean {
  return SHORTCUTS.some(s => isCustomBinding(s.id));
}

export function findConflict(id: ShortcutId, combo: string): ShortcutDef | null {
  for (const s of SHORTCUTS) {
    if (s.id !== id && getBinding(s.id) === combo) return s;
  }
  return null;
}

export function setBinding(id: ShortcutId, combo: string): ShortcutDef | null {
  if (!DEF_MAP.has(id) || !combo) return null;
  const o = readStorage();
  const conflict = findConflict(id, combo);
  if (conflict) {
    // troca ou limpa o conflito substituindo pelo valor antigo deste atalho para nunca deixar um comando inacessível
    const oldMine = getBinding(id);
    if (oldMine === DEF_MAP.get(conflict.id)!.def) delete o[conflict.id];
    else o[conflict.id] = oldMine;
  }
  if (combo === DEF_MAP.get(id)!.def) delete o[id];
  else o[id] = combo;
  writeStorage();
  return conflict;
}

export function resetBinding(id: ShortcutId) {
  const o = readStorage();
  if (id in o) { delete o[id]; writeStorage() }
}

export function resetAllShortcuts() {
  overrides = {};
  writeStorage();
}

/** encontra o comando ligado a este KeyboardEvent (usando o mapa de atalhos atuais) */
export function matchShortcut(e: { code?: string; key?: string; metaKey?: boolean; ctrlKey?: boolean; altKey?: boolean; shiftKey?: boolean }): ShortcutId | null {
  const combo = eventToCombo(e);
  if (!combo) return null;
  for (const s of SHORTCUTS) {
    if (getBinding(s.id) === combo) return s.id;
  }
  return null;
}
