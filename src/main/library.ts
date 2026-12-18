// Canais da biblioteca: presets, favoritos, recentes e a disposição da janela. Tudo fica nos dados do app.
import { app } from 'electron';
import { handle } from './log';
import { addFavorite, clearFavorites, deletePreset, duplicatePreset, listFavorites, listPresets, listRecentMedia, listRecentPresets, readPreset, readWorkspace, removeFavorite, removeRecentMedia, savePreset, touchRecentMedia, touchRecentPreset, writeWorkspace } from '../library/store';

export function initLibrary() {
  const root = () => app.getPath('userData');
  handle('presetSave', 'APP-009', async (_e, input) => savePreset(root(), input));
  handle('presetList', 'APP-009', () => listPresets(root()));
  handle('presetGet', 'APP-010', (_e, id: string) => readPreset(root(), id));
  handle('presetDup', 'APP-009', (_e, id: string) => duplicatePreset(root(), id));
  handle('presetDelete', 'APP-009', (_e, id: string, keep: string[]) => deletePreset(root(), id, keep || []));
  handle('favAdd', 'APP-009', async (_e, src) => addFavorite(root(), src));
  handle('favList', 'APP-009', () => listFavorites(root()));
  handle('favRemove', 'APP-009', (_e, id: string) => removeFavorite(root(), id));
  handle('favClear', 'APP-009', () => clearFavorites(root()));
  handle('recentMediaTouch', 'APP-004', (_e, item) => touchRecentMedia(root(), item), true);
  handle('recentMedia', 'APP-004', () => listRecentMedia(root()), true);
  handle('recentMediaRemove', 'APP-004', (_e, file: string) => removeRecentMedia(root(), file), true);
  handle('recentPresetTouch', 'APP-004', (_e, id: string) => touchRecentPreset(root(), id), true);
  handle('recentPresets', 'APP-004', () => listRecentPresets(root()), true);
  handle('workspaceGet', 'APP-004', () => readWorkspace(root()), true);
  handle('workspaceSet', 'APP-004', (_e, w) => writeWorkspace(root(), w || {}), true);
}
