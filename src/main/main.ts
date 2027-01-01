// Processo principal do Electron: janela, menus, diálogos de arquivo e exportação de vídeo.
import { app, BrowserWindow, Menu, clipboard, dialog, screen, shell, systemPreferences, NativeImage } from 'electron';
import { createHash } from 'node:crypto';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { crc32 } from 'node:zlib';
import { AvantikError, note, open as unwrap, privateWords } from '../errors';
import { clearLogs, handle, hide, logsSize, report, showLogs, startLog } from './log';
import { initMcp } from './mcp';
import { heardDir, initWhisper, whisperParts, removeWhisper } from './whisper';
import { PT } from '../i18n/pt';
import { voices, forPreview, heard, cleanVoices, emptyVoices, voiceDir, speechReady, speechVoices } from './voice';
import { initLibrary } from './library';
import { FFMPEG, ffError, softFFmpeg, proxyH264, winVideoArgs, probe, playable, poster, thumbs, image, cleanCache, emptyCache, av1Chip, chipIn, Frames, Pipe, pcm, syncPcm, loudness, stereo, tempo, track, sound, readAt, hdrLut } from './media';
import { emptyModels, modelsDir } from './models';
import { cancelStab, lockVideo, stabVideo } from './stab';
import { masterFile, Mastered } from './master';
import { masterOn } from '../engine/master';
import { cancelTrack, trackVideo, TrackAsk } from './track';
import { buildMatte, cancelMatte, cleanMattes, emptyMattes, matteFrame, matteInfo, carryMattes } from './matte';
import { findUses, rescue, stuck, type OpenNow } from './shared';
import { buildFlow, cancelFlow, cleanFlows, emptyFlows, flowDir, flowReady, FlowAsset } from './flow';
import { audioCrossfades, channelPanFilter, fxTail, needsFx, upGain } from '../engine/audio';
import { directRuns, Run, Src } from '../engine/direct';
import { alignAll, cleanName, flat, hasRamp, holdLt, liveSpan, marked, normProject, rate, span, srcAt, total as duration } from '../engine/model';
import { isGraded } from '../engine/grade';
import { addItem, dropItem, kitDir, listKits, readItem, saveKit, type KitIn, type Role } from '../library/brand';
import type { PresetIn } from '../library/place';
import { dropVersion, favVersion, keepVersion, listVersions, moveVersions, readVersion, starVersion, versionsDir, versionThumb } from './versions';
import { avntkReady, isAvntk, moveMediaToProjectFolder, packageAvntk, projectFolder, projectHome, readAvntk, unpackProject, walkFolderForNames } from './packproj';
import { makeBars } from './bars';
import { makeStatic } from './static';
import { scanScenes } from './scenes';
import { recEnd, recStart, recWrite } from './record';
import { clearSfxCache, ensureSfxFile, isAllowedSfxUrl, listOfflineSfx, readSfxConfig, removeOfflineSfx, searchSfx, sfxCacheDir, SfxItem, SfxSearchOpts, writeSfxConfig } from './sfx';

// O decodificador do macOS clareia os meios-tons dos vídeos (gama 1.96 da Apple) e o arquivo exportado
// sairia diferente do original. Por software, cada tom sai igual ao que entrou.

// O Chromium reserva só 512 MB para as camadas da janela. Passando disso ele deixa de desenhar pedaços da interface;
// num editor, com vídeo, 3D e motion blur em tela Retina, o limite acompanha a memória do Mac.
app.commandLine.appendSwitch('force-gpu-mem-available-mb', String(Math.round(Math.min(4096, Math.max(1024, os.totalmem() / 2 ** 20 / 5)))));
if (process.platform === 'win32') app.setAppUserModelId('local.avantik');
// No Linux (especialmente VMs ou drivers sem aceleração 3D), o Chromium 137+ bloqueia o fallback SwiftShader do WebGL 2 sem esta flag;
// em máquinas com GPU real, o hardware continua sendo usado normalmente.
if (process.platform === 'linux') app.commandLine.appendSwitch('enable-unsafe-swiftshader');

const DIST = __dirname;
const ROOT = path.join(DIST, '..');
let win: BrowserWindow | null = null;
let cancelExport = false;
/** a janela só fecha de verdade depois que o editor confirma, para poder perguntar pelo projeto não salvo */
let allowClose = false;

/** a janela da prévia (popout.ts). O conteúdo é da página do editor; aqui ficam o lugar, que é lembrado, e quem está na frente */
let prev: BrowserWindow | null = null;
function popWindow(w: BrowserWindow) {
  const file = path.join(app.getPath('userData'), 'preview-window.json');
  w.webContents.setWindowOpenHandler(({ frameName, url }) => {
    if (frameName !== 'preview' || url !== 'about:blank') return { action: 'deny' };
    let b: Partial<Electron.Rectangle> = { width: 720, height: 560 };
    // num monitor que foi desligado a janela nasceria fora da tela
    try { const q = JSON.parse(fs.readFileSync(file, 'utf8')), a = screen.getDisplayMatching(q).workArea; if (q.width >= 240 && q.height >= 200 && q.x < a.x + a.width - 80 && q.x + q.width > a.x + 80 && q.y >= a.y - 8 && q.y < a.y + a.height - 60) b = { x: q.x, y: q.y, width: q.width, height: q.height } } catch { /* primeira vez */ }
    return { action: 'allow', overrideBrowserWindowOptions: { ...b, minWidth: 240, minHeight: 200, backgroundColor: '#171719', title: NAME, autoHideMenuBar: true, icon: path.join(DIST, 'icon.png'), show: !process.env.EDITOR_TEST, webPreferences: { preload: undefined, contextIsolation: true, sandbox: false, offscreen: false, backgroundThrottling: false } } };
  });
  w.webContents.on('did-create-window', (p, { frameName }) => {
    if (frameName !== 'preview') return; prev = p; let T: NodeJS.Timeout; const keep = () => { clearTimeout(T); T = setTimeout(() => { if (!p.isDestroyed() && !p.isFullScreen() && !p.isMinimized()) try { fs.writeFileSync(file, JSON.stringify(p.getBounds())) } catch (e) { note(e, 'APP-008') } }, 400) };
    p.on('move', keep); p.on('resize', keep); p.on('closed', () => { clearTimeout(T); if (prev === p) prev = null }); p.webContents.on('will-navigate', e => e.preventDefault()); p.setAlwaysOnTop(true, 'floating');
  });
  w.on('closed', () => { if (prev && !prev.isDestroyed()) prev.destroy() });
}
// flutua sobre a janela principal, mas não sobre os outros apps
app.on('browser-window-focus', () => { if (prev && !prev.isDestroyed()) prev.setAlwaysOnTop(true, 'floating') });
app.on('browser-window-blur', () => setTimeout(() => { if (prev && !prev.isDestroyed() && !BrowserWindow.getFocusedWindow()) prev.setAlwaysOnTop(false) }, 50));
function createWindow() {
  win = new BrowserWindow({
    width: 1480, height: 920, minWidth: 900, minHeight: 600, backgroundColor: '#171719', title: 'Avantik',
    icon: path.join(DIST, 'icon.png'),
    show: !process.env.EDITOR_TEST, // testes automáticos rodam sem aparecer na tela
    webPreferences: { preload: path.join(DIST, 'preload.js'), contextIsolation: true, sandbox: false, offscreen: !!process.env.EDITOR_TEST },
  });
  popWindow(win);
  win.loadFile(path.join(DIST, 'editor.html'));
  // a lista de fontes do sistema só é liberada com um gesto do usuário; daqui ela conta como gesto
  win.webContents.on('did-finish-load', () => { win?.webContents.executeJavaScript('window.__fonts && window.__fonts()', true).catch(e => note(e, 'APP-006')) });
  // a página caiu: sem isto sobra uma janela em branco. A sessão guardada volta ao recarregar
  win.webContents.on('render-process-gone', (_e, d) => {
    if (d.reason === 'clean-exit' || !win) return; const E = note(new AvantikError('APP-002', `${d.reason}, exit code ${d.exitCode}`), 'APP-002', 'error'), w = win; if (process.env.EDITOR_TEST) return w.reload();
    const ask = async () => { const r = await dialog.showMessageBox(w, { type: 'error', message: E.title, detail: `${E.text} ${E.hint}\n\n${E.code}`, buttons: ['Reload', 'Copy Details', 'Quit'], defaultId: 0, cancelId: 0 }); if (r.response === 1) { clipboard.writeText(report([E.toFault()], false)); return ask() } if (r.response === 2) app.quit(); else if (!w.isDestroyed()) w.reload() }; ask();
  });
  win.webContents.on('unresponsive', () => note('the editor window stopped responding', 'APP-002'));
  win.on('close', e => {
    if (allowClose || process.env.EDITOR_TEST || win?.webContents.isDestroyed()) return;
    e.preventDefault();
    if (win && !win.webContents.isDestroyed()) win.webContents.send('menu', 'quit');
  });
  win.on('closed', () => { win = null });
}

const send = (cmd: string) => win?.webContents.send('menu', cmd);
const NAME = 'Avantik';
/** língua da interface, que a janela avisa ao abrir e quando muda no Settings */
let lang = 'en';
handle('appVersion', 'APP-004', () => app.getVersion());
handle('setLang', 'APP-004', (_e, l: string) => { lang = l === 'pt-BR' ? 'pt-BR' : 'en'; buildMenu() }, true);
/** troca os rótulos do menu pelo dicionário da interface. Os que levam o nome do app vêm por padrão */
function localize(items: Electron.MenuItemConstructorOptions[]): Electron.MenuItemConstructorOptions[] {
  if (lang !== 'pt-BR') return items;
  // itens que o macOS monta sozinho, sem rótulo nosso
  const roles: Record<string, string> = { reload: 'Recarregar', toggleDevTools: 'Ferramentas do desenvolvedor', togglefullscreen: 'Tela cheia', windowMenu: 'Janela', minimize: 'Minimizar', zoom: 'Zoom', front: 'Trazer tudo para a frente' };
  const named: Record<string, string> = { ['About ' + NAME]: 'Sobre o ' + NAME, ['Hide ' + NAME]: 'Ocultar ' + NAME, ['Quit ' + NAME]: 'Encerrar ' + NAME };
  return items.map(i => ({ ...i, ...(i.label ? { label: named[i.label] ?? PT[i.label] ?? i.label } : i.role && roles[i.role] ? { label: roles[i.role] } : {}), ...(Array.isArray(i.submenu) ? { submenu: localize(i.submenu as Electron.MenuItemConstructorOptions[]) } : {}) }));
}
function buildMenu() {
  const mac = process.platform === 'darwin';
  const fileItems: Electron.MenuItemConstructorOptions[] = [
    { label: 'New Project', accelerator: 'CmdOrCtrl+N', click: () => send('new') },
    { label: 'Open…', accelerator: 'CmdOrCtrl+O', click: () => send('open') },
    { label: 'Projects…', accelerator: 'CmdOrCtrl+Shift+O', click: () => send('home') },
    { label: 'Open Recent', submenu: recents().filter(r => r.ok).slice(0, 10).map(r => ({ label: r.name, click: () => openFile(r.path) })) },
    { label: 'Save', accelerator: 'CmdOrCtrl+S', click: () => send('save') },
    { label: 'Save As…', accelerator: 'CmdOrCtrl+Shift+S', click: () => send('saveAs') },
    { label: 'Save Favorite Version', accelerator: 'Alt+CmdOrCtrl+S', click: () => send('star') },
    { label: 'Package Project (.avntk)…', click: () => send('packageAvntk') },
    { label: 'Relink Missing Media…', click: () => send('relinkMedia') },
    { label: 'Rename Project…', click: () => send('rename') },
    { label: 'Version History…', click: () => send('versions') },
    { type: 'separator' },
    { label: 'Clear Cache…', click: () => send('clearCache') },
    { type: 'separator' },
    { label: 'Import Media…', accelerator: 'CmdOrCtrl+I', click: () => send('import') },
    { label: 'Search Assets', accelerator: 'CmdOrCtrl+K', click: () => send('search') },
    { label: 'Favorite Media', click: () => send('favorites') },
    { label: 'Presets', click: () => send('presets') },
    { label: 'Import SVG as Shape…', click: () => send('svg') },
    { label: 'Import CSV Spreadsheet…', click: () => send('csv') },
    { label: 'Import Font…', click: () => send('font') },
    { type: 'separator' },
    { label: 'Export Video…', accelerator: 'CmdOrCtrl+E', click: () => send('exportVideo') },
    { label: 'Extract Current Frame', click: () => send('extractFrame') },
    { label: 'Import Captions (.srt, .vtt)…', click: () => send('importCaptions') },
    { label: 'Export Captions (.txt, .srt)…', click: () => send('exportCaptions') },
    { label: 'Generate Captions…', click: () => send('whisper') },
    { type: 'separator' },
    { label: 'Claude Connection…', click: () => send('mcp') },
    { type: 'separator' },
    { label: 'Example: Watch, Laptop and Controller', click: () => send('demo') },
  ];
  const T: Electron.MenuItemConstructorOptions[] = [
    ...(mac ? [{ label: NAME, submenu: [{ label: 'About ' + NAME, click: () => send('about') }, { type: 'separator' }, { label: 'Settings…', accelerator: 'CmdOrCtrl+,', click: () => send('settings') }, { type: 'separator' }, { role: 'services', label: 'Services' }, { type: 'separator' }, { role: 'hide', label: 'Hide ' + NAME }, { role: 'hideOthers', label: 'Hide Others' }, { role: 'unhide', label: 'Show All' }, { type: 'separator' }, { role: 'quit', label: 'Quit ' + NAME }] as Electron.MenuItemConstructorOptions[] }] : []),
    { label: 'File', submenu: mac ? fileItems : [...fileItems, { type: 'separator' }, { label: 'Settings…', accelerator: 'CmdOrCtrl+,', click: () => send('settings') }, { role: 'quit', label: 'Quit ' + NAME }] },
    { label: 'Edit', submenu: [
      { label: 'Undo', accelerator: 'CmdOrCtrl+Z', click: () => send('undo') },
      { label: 'Redo', accelerator: 'CmdOrCtrl+Shift+Z', click: () => send('redo') },
      { type: 'separator' }, { role: 'cut', label: 'Cut' }, { role: 'copy', label: 'Copy' }, { role: 'paste', label: 'Paste' }, { label: 'Select All', accelerator: 'CmdOrCtrl+A', click: () => send('selectAll') },
      { type: 'separator' },
      { label: 'Copy Attributes', accelerator: 'CmdOrCtrl+Shift+C', click: () => send('copyAttrs') },
      { label: 'Paste Attributes', accelerator: 'CmdOrCtrl+Shift+V', click: () => send('pasteAttrs') },
      { label: 'Duplicate Forward', accelerator: 'CmdOrCtrl+D', click: () => send('dup') },
      { label: 'Duplicate to Layer', accelerator: 'CmdOrCtrl+Shift+D', click: () => send('dupLayer') },
      { label: 'Add Marker', click: () => send('addMarker') },
      { label: 'Cut to the Beat…', click: () => send('cutBeat') },
      { label: 'Find Scene Cuts…', click: () => send('scenes') },
      { label: 'Create Multicam…', click: () => send('multicam') },
      { label: 'Record a Voiceover…', click: () => send('voiceover') },
      { label: 'Nest Clips', accelerator: 'Alt+G', click: () => send('nest') },
      { label: 'Unnest', accelerator: 'Alt+Shift+G', click: () => send('unnest') },
    ] },
    { label: 'View', submenu: [{ label: 'Multicam', click: () => send('camsView') }, { label: 'Motion Path', click: () => send('motionPath') }, { label: 'Captions', accelerator: 'Shift+CmdOrCtrl+T', click: () => send('captions') }, { label: 'Transcript', click: () => send('transcript') }, { label: 'Sound Effects', click: () => send('sfx') }, { label: 'Brand Kits', click: () => send('brand') }, { label: 'Cover', click: () => send('cover') }, { label: 'Preview in Separate Window', click: () => send('popout') }, { label: 'Video Scopes', click: () => send('scopes') }, { type: 'separator' }, { role: 'reload' }, { role: 'toggleDevTools' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
    mac ? { role: 'windowMenu', submenu: [{ role: 'minimize' }, { role: 'zoom' }, { type: 'separator' }, { role: 'front' }] } : { label: 'Window', submenu: [{ role: 'minimize' }, { role: 'close' }] },
    { role: 'help', label: 'Help', submenu: [...(mac ? [] : [{ label: 'About ' + NAME, click: () => send('about') } as Electron.MenuItemConstructorOptions, { type: 'separator' } as Electron.MenuItemConstructorOptions]), { label: 'Report a Bug…', click: () => send('report') }, { label: 'Show Log Files', click: () => showLogs().catch(e => note(e, 'APP-007')) }] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(localize(T)));
}

// ---------- abrir projeto pelo Finder ou pelo Terminal ----------
let pending: string | null = null;
const openFile = (file: string) => {
  pending = file;
  if (win && !win.webContents.isLoading()) { win.webContents.send('openPending'); win.focus() } else if (!win && app.isReady()) createWindow();
};
app.on('open-file', (e, file) => { e.preventDefault(); openFile(file) });
const readProjAny = (p: string) => {
  if (!fs.existsSync(p)) return null;
  if (isAvntk(p)) return readAvntk(p, userDir('Packages'));
  return { path: p, text: fs.readFileSync(p, 'utf8'), at: fs.statSync(p).mtimeMs };
};
/** o que a pessoa mandou abrir. Um pacote não é lido aqui: vira um projeto em unpackProject, depois de a pessoa confirmar que fecha o atual */
const toOpen = (p: string) => isAvntk(p) && fs.existsSync(p) ? { path: p, text: '', at: 0 } : readProjAny(p);
handle('pending', 'PRJ-003', () => { const f = pending; pending = null; return f ? toOpen(f) : null });
/** pacotes que já viraram projeto nesta sessão: só eles podem ir para a Lixeira pelo aviso */
const unpacked = new Set<string>();
handle('unpackProject', 'PRJ-015', async (_e, p: string) => {
  if (!isAvntk(p) || !fs.existsSync(p)) throw new AvantikError('PRJ-001'); const d = chosenDir(); if (d && !isDir(d)) return { gone: d };
  hide([p]); const r = await unpackProject(p, projectsDir(), userDir('Packages'), autoFile(p)); hide([r.path]);
  for (const [a, b] of r.was) await carryMattes(a, b).catch(e => note(e, 'MED-010')); // máscaras feitas quando o pacote era aberto no lugar
  unpacked.add(p); dropThumbs(p); forget(p); return { path: r.path, text: r.text };
});
handle('trashPackage', 'PRJ-016', async (_e, p: string) => { if (!unpacked.has(p) || !fs.existsSync(p)) throw new AvantikError('PRJ-001'); hide([p]); await shell.trashItem(p); unpacked.delete(p) });
/** captura o palco já composto (vídeo, LUT, camadas de ajuste e texto) reduzido para os escopos ao vivo */
handle('captureStage', 'APP-005', async (e, rect: { x: number; y: number; width: number; height: number }, maxW = 320, apart = false) => {
  const from = apart && prev && !prev.isDestroyed() ? prev.webContents : e.sender, x = Math.max(0, Math.round(rect?.x || 0)), y = Math.max(0, Math.round(rect?.y || 0));
  const w = Math.max(0, Math.round(rect?.width || 0)), h = Math.max(0, Math.round(rect?.height || 0));
  if (w < 8 || h < 8) return null;
  const img = await from.capturePage({ x, y, width: w, height: h });
  const sz = img.getSize();
  if (sz.width < 2 || sz.height < 2) return null;
  const tw = Math.min(Math.max(64, Math.round(maxW)), sz.width);
  const th = Math.max(2, Math.round(sz.height * tw / sz.width));
  const small = tw < sz.width ? img.resize({ width: tw, height: th, quality: 'good' }) : img;
  const out = small.getSize();
  return { w: out.width, h: out.height, bgra: small.toBitmap() };
});
/** cópia do projeto que estava aberto com mudanças não salvas */
handle('backup', 'PRJ-005', (_e, text: string) => { const d = path.join(app.getPath('userData'), 'Copias'); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, new Date().toISOString().replace(/[:.]/g, '-') + '.json'), text) });

// ---------- salvamento automático em disco e recuperação ----------
/** nome.autosave.json, ao lado do projeto; projetos sem nome ficam na pasta de dados do app */
const autoFile = (f: string | null) => f ? f.replace(/\.json$/i, '') + '.autosave.json' : path.join(app.getPath('userData'), 'untitled.autosave.json');
/** marca de "app aberto": some ao sair normalmente, então encontrá-la na abertura quer dizer que o app caiu */
const runFile = () => path.join(app.getPath('userData'), 'running.json');
let crash: { file: string | null } | null = null, mine = false;
const markRun = (file: string | null) => { if (mine) try { fs.writeFileSync(runFile(), JSON.stringify({ pid: process.pid, file })) } catch (e) { note(e, 'APP-004') } };
function sameApp(pid: number) {
  if (!(pid > 0) || pid === process.pid) return false;
  try {
    if (process.platform === 'win32') {
      const out = execFileSync('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], { encoding: 'utf8', windowsHide: true, timeout: 8000 });
      const name = /^"([^"]+)"/.exec(out.trim())?.[1] || '';
      return name.toLowerCase() === path.basename(process.execPath).toLowerCase();
    }
    if (process.platform === 'linux') {
      try { return path.basename(fs.readlinkSync(`/proc/${pid}/exe`)) === path.basename(process.execPath) } catch { /* fallback para ps */ }
      const who = execFileSync('ps', ['-p', String(pid), '-o', 'comm='], { encoding: 'utf8', timeout: 8000 }).trim();
      return path.basename(who) === path.basename(process.execPath);
    }
    const who = execFileSync('/bin/ps', ['-p', String(pid), '-o', 'comm='], { encoding: 'utf8', timeout: 8000 }).trim();
    return path.basename(who) === path.basename(process.execPath);
  } catch { return false } // o processo não existe mais: foi queda
}
function startRun() {
  let r: any = null; try { r = JSON.parse(fs.readFileSync(runFile(), 'utf8')) } catch (e: any) { if (e.code !== 'ENOENT') note(e, 'APP-004') } // não existir é o normal
  if (r) { if (sameApp(+r.pid)) return; crash = { file: r.file || null } } // outra janela do app aberta não é queda
  mine = true; markRun(crash?.file || null);
}
app.on('will-quit', () => { if (mine) fs.rmSync(runFile(), { force: true }) });
handle('crashed', 'APP-004', () => { const c = crash; crash = null; return c });
handle('current', 'APP-004', (_e, file: string | null) => markRun(file));
/** grava ao lado, confere que chegou ao disco e troca de uma vez: uma queda ou o disco cheio no meio deixam o arquivo anterior inteiro */
function writeSafe(f: string, text: string) {
  const had = fs.existsSync(f), to = had ? fs.realpathSync(f) : f, tmp = to + '.tmp'; if (had) fs.accessSync(to, fs.constants.W_OK);
  try { const h = fs.openSync(tmp, 'w'); try { fs.writeFileSync(h, text); fs.fsyncSync(h) } finally { fs.closeSync(h) } fs.renameSync(tmp, to) } catch (e) { try { fs.rmSync(tmp, { force: true }) } catch { /* o disco sumiu: vale o primeiro erro */ } throw e }
}
/** cópia de um projeto que não deu para salvar no lugar dele: fica nos dados do app, porque o disco dele pode ter sumido */
const rescueFile = (f: string) => path.join(app.getPath('userData'), 'Rescue', createHash('sha1').update(f).digest('hex').slice(0, 16) + '.json');
/** quando o salvamento automático guardou a última versão, e a data do arquivo que ele mesmo gravou */
const kept = new Map<string, number>(), wrote = new Map<string, number>(), KEEP_EVERY = 10 * 60e3;
/** salva sozinho, a cada mudança. Uma versão a cada 10 minutos, e sempre que o que está no disco não foi gravado por aqui: a primeira vez da sessão, ou outro programa mexeu */
function autoSave(file: string, text: string) {
  try {
    if (fs.existsSync(file)) { const at = fs.statSync(file).mtimeMs; if (wrote.get(file) !== at || Date.now() - (kept.get(file) || 0) > KEEP_EVERY) try { keepVersion(file, fs.readFileSync(file, 'utf8'), at); kept.set(file, Date.now()) } catch (e) { note(e, 'PRJ-017') } }
    writeSafe(file, text); wrote.set(file, fs.statSync(file).mtimeMs);
  } catch (e) {
    const r = rescueFile(file); fs.mkdirSync(path.dirname(r), { recursive: true }); writeSafe(r, text); throw AvantikError.from(e, 'PRJ-018', path.basename(file)); // se nem a cópia der, o erro é outro: PRJ-005
  }
  for (const f of [rescueFile(file), autoFile(file)]) try { fs.rmSync(f, { force: true }) } catch (e) { note(e, 'PRJ-005') } // mais velhas que o arquivo: não servem mais
}
// sem registro aqui: com o disco fora, isto se repete, e a janela registra a primeira vez
handle('autosave', 'PRJ-005', (_e, file: string | null, text: string) => { if (file) autoSave(file, text); else writeSafe(autoFile(null), text) }, true);
handle('dropAutosave', 'PRJ-005', (_e, file: string | null) => { for (const f of file ? [autoFile(file), rescueFile(file)] : [autoFile(null)]) fs.rmSync(f, { force: true }) });
/** a cópia mais nova do que não foi salvo, ao lado do projeto ou nos dados do app */
handle('readAutosave', 'PRJ-006', (_e, file: string | null) => {
  const L = (file ? [autoFile(file), rescueFile(file)] : [autoFile(null)]).filter(f => fs.existsSync(f)).map(f => ({ f, at: fs.statSync(f).mtimeMs })).sort((a, b) => b.at - a.at); if (!L.length) return null;
  return { text: fs.readFileSync(L[0].f, 'utf8'), at: L[0].at, saved: file && fs.existsSync(file) ? fs.statSync(file).mtimeMs : 0 };
});

// ---------- pasta de projetos e recentes ----------
/** a pasta padrão: "projects" ao lado do app (ou do código); sem ela, Documentos */
function defaultProjectsDir() {
  const exeDir = path.dirname(process.execPath);
  const dirs = process.platform === 'darwin'
    ? [path.resolve(process.execPath, '../../../../projects'), path.join(ROOT, 'projects')]
    : [path.join(exeDir, 'Projetos'), path.join(exeDir, 'projects'), path.join(ROOT, 'projects')];
  for (const d of dirs) if (fs.existsSync(d)) return d;
  return app.getPath('documents');
}
const projDirFile = () => path.join(app.getPath('userData'), 'projects-dir.txt');
/** a pasta escolhida em Settings, exista ou não agora (o disco pode estar desligado). '' é a padrão */
function chosenDir() { try { return fs.readFileSync(projDirFile(), 'utf8').trim() } catch (e: any) { if (e.code !== 'ENOENT') note(e, 'APP-004'); return '' } }
const isDir = (d: string) => { try { return fs.statSync(d).isDirectory() } catch { return false } /* não existe */ };
function projectsDir() { const d = chosenDir(); return d && isDir(d) ? d : defaultProjectsDir() }
/** projetos nas duas pastas, a escolhida e a padrão: trocar a pasta não esconde os antigos */
const projectFiles = () => {
  const list = (d: string) => { try { return fs.readdirSync(d, { withFileTypes: true }) } catch (e) { note(e, 'PRJ-003'); return [] } };
  return [...new Set([projectsDir(), defaultProjectsDir()])].flatMap(root => list(root).flatMap(d => { const p = path.join(root, d.name); return d.isDirectory() ? (d.name.startsWith('.') ? [] : list(p).filter(f => f.isFile()).map(f => path.join(p, f.name))) : [p] })).filter(f => (f.endsWith('.json') || f.endsWith('.avntk')) && !f.endsWith('.autosave.json'));
};
/** quantos projetos o painel de abertura mostra. O menu e a lista do botão Open ficam nos 10 últimos */
const RECENT_MAX = 30;
const recFile = () => path.join(app.getPath('userData'), 'recentes.json');
type Recent = { path: string; at: number };
function recList(): Recent[] {
  try { return JSON.parse(fs.readFileSync(recFile(), 'utf8')) } catch (e: any) { if (e.code !== 'ENOENT') note(e, 'APP-004') }
  return projectFiles().map(p => ({ path: p, at: fs.statSync(p).mtimeMs })).sort((a, b) => b.at - a.at).slice(0, RECENT_MAX); // primeira vez: os que já existem na pasta
}
/** a lista guardada e o que mais houver na pasta de projetos, do mais novo para o mais velho */
function everyProject(): Recent[] {
  const L = recList(), has = new Set(L.map(r => r.path)), like = (p: string) => { if (isAvntk(p)) return true; const b = Buffer.alloc(2048), d = fs.openSync(p, 'r'); try { return /"W"\s*:\s*\d/.test(b.toString('utf8', 0, fs.readSync(d, b, 0, 2048, 0))) } finally { fs.closeSync(d) } };
  for (const p of projectFiles()) if (!has.has(p)) try { if (like(p)) L.push({ path: p, at: fs.statSync(p).mtimeMs }) } catch (e) { note(e, 'PRJ-003') }
  return L.sort((x, y) => y.at - x.at);
}
const allProjects = () => everyProject().slice(0, RECENT_MAX);
const recents = () => allProjects().map(r => ({ ...r, name: path.basename(r.path).replace(/((\.anim)?\.json|\.avntk)$/i, ''), dir: path.dirname(r.path).replace(os.homedir(), '~'), ok: fs.existsSync(r.path) }));
function addRecent(p: string) { fs.writeFileSync(recFile(), JSON.stringify([{ path: p, at: Date.now() }, ...recList().filter(r => r.path !== p)].slice(0, RECENT_MAX))); buildMenu() }
handle('recents', 'APP-004', recents);
handle('addRecent', 'APP-004', (_e, p: string) => addRecent(p));
handle('readProject', 'PRJ-003', (_e, p: string) => readProjAny(p));
// painel de abertura: só mexe em projeto que está na lista
const listed = (p: string) => { if (!allProjects().some(r => r.path === p) || !fs.existsSync(p)) throw new AvantikError('PRJ-001', undefined, path.basename(String(p))); return p };
const forget = (p: string) => { fs.writeFileSync(recFile(), JSON.stringify(recList().filter(r => r.path !== p))); buildMenu() };
handle('forgetProject', 'APP-004', (_e, p: string) => forget(p));
/** cópia do projeto, ou de uma versão guardada dele (`ver`), sem copiar nenhuma mídia */
handle('duplicateProject', 'PRJ-012', (_e, p: string, ver?: string) => {
  listed(p); hide([p]); const stem = path.basename(p).replace(/((\.anim)?\.json|\.avntk)$/i, '') + ' copy';
  if (isAvntk(p)) { const to = freeName(path.dirname(p), stem, 'avntk'); fs.copyFileSync(p, to, fs.constants.COPYFILE_EXCL); addRecent(to); return to }
  // a cópia ganha pasta própria. A mídia que só era achada por estar ao lado do original passa a ter o caminho certo
  const text = ver ? readVersion(p, ver) : fs.readFileSync(p, 'utf8'), J = JSON.parse(text), Q = J.proj || J; let moved = false;
  for (const m of [...Object.values<any>(Q.media || {}), ...Object.values<any>(Q.luts || {}), ...(Q.fonts || [])]) { const n = m?.path && beside(p, m.path); if (n) { m.path = n; delete m.url; moved = true } }
  for (let i = 1; i < 1000; i++) { const h = projectHome(projectsDir(), stem + (i > 1 ? ' ' + i : '')); if ('path' in h) { writeNew(h.path, moved ? JSON.stringify(J, null, 1) : text); addRecent(h.path); return h.path } if ('bad' in h) break }
  throw new AvantikError('PRJ-012', 'no free name');
});
/** lugares que nunca são a pasta de um projeto só, nem podem estar dentro dela */
const sharedDirs = () => [os.homedir(), projectsDir(), defaultProjectsDir(), ROOT, app.getPath('userData'), process.execPath, ...(['documents', 'desktop', 'downloads', 'music', 'pictures', 'videos', 'temp'] as const).map(k => app.getPath(k))];
const usesOf = (dir: string, open?: OpenNow) => findUses(dir, [...everyProject().map(r => r.path), ...(open?.file ? [open.file] : [])], open);
/** o que Delete vai levar: a pasta do projeto ou, quando ela não é só dele, o arquivo. `used`: projetos que usam arquivos de dentro da pasta e vão receber cópias. `stuck`: o projeto aberto usa a pasta e ainda não tem a dele */
handle('trashPlan', 'PRJ-013', (_e, p: string, open: OpenNow) => {
  const F = projectFolder(listed(p), sharedDirs()); if (!F.dir) return { ...F, used: [], stuck: false };
  return { ...F, stuck: stuck(F.dir, open), used: usesOf(F.dir, open).map(u => ({ name: path.basename(u.file).replace(/(\.anim)?\.json$/i, ''), files: u.paths.map(q => path.basename(q)) })) };
});
/** vai para a Lixeira; nada é apagado de vez. `dir` é a pasta que a pessoa viu na pergunta: se deixou de ser só deste projeto, nada sai.
 *  Antes, cada projeto que usa algo de lá recebe a própria cópia. Devolve os caminhos que mudaram no projeto aberto */
handle('trashProject', 'PRJ-013', async (_e, p: string, dir: string | null, open: OpenNow) => {
  listed(p); hide([p]);
  if (dir) {
    if (projectFolder(p, sharedDirs()).dir !== dir || stuck(dir, open)) throw new AvantikError('PRJ-013', 'the folder changed after the question');
    let R: Awaited<ReturnType<typeof rescue>>; try { const U = usesOf(dir, open); hide(U.flatMap(u => [u.file, ...u.paths])); R = await rescue(U, carryMattes) } catch (e) { throw AvantikError.from(e, 'PRJ-014') }
    const gone = recList().map(r => r.path).filter(q => q.startsWith(dir + path.sep));
    try { await shell.trashItem(dir) } catch (e) { R.undo(); throw e }
    for (const q of gone) { dropThumbs(q); forget(q) } return open?.file ? R.moved[open.file] || {} : {};
  }
  await shell.trashItem(p); const auto = autoFile(p);
  for (const f of [auto, versionsDir(p)]) if (!isAvntk(p) && fs.existsSync(f)) await shell.trashItem(f).catch(e => note(e, 'PRJ-013'));
  dropThumbs(p); forget(p); return {};
});
// ---------- kits de marca ----------
const dataDir = () => app.getPath('userData');
handle('brandList', 'APP-011', () => listKits(dataDir()));
handle('brandSave', 'APP-011', (_e, k: KitIn) => saveKit(dataDir(), k));
handle('brandAddItem', 'APP-011', (_e, id: string, role: Role, input: PresetIn) => addItem(dataDir(), id, role, input));
handle('brandItem', 'APP-010', (_e, id: string, item: string) => readItem(dataDir(), id, item));
handle('brandDropItem', 'APP-011', (_e, id: string, item: string) => dropItem(dataDir(), id, item));
/** o kit vai para a Lixeira. Os projetos que usam arquivos dele recebem uma cópia antes, como ao apagar um projeto */
handle('brandDelete', 'APP-011', async (_e, id: string, open: OpenNow) => {
  const dir = kitDir(dataDir(), id); if (!fs.existsSync(dir)) return {}; if (stuck(dir, open)) return { stuck: true };
  let R: Awaited<ReturnType<typeof rescue>>; try { const U = usesOf(dir, open); hide(U.flatMap(u => [u.file, ...u.paths])); R = await rescue(U, carryMattes) } catch (e) { throw AvantikError.from(e, 'PRJ-014') }
  try { await shell.trashItem(dir) } catch (e) { R.undo(); throw e } return { moved: open?.file ? R.moved[open.file] || {} : {} };
});
const thumbDir = () => userDir('ProjectThumbs'), thumbKey = (p: string) => createHash('sha1').update(p).digest('hex').slice(0, 16);
function dropThumbs(p: string, but = '') { try { for (const f of fs.readdirSync(thumbDir())) if (f.startsWith(thumbKey(p)) && f !== but) fs.rmSync(path.join(thumbDir(), f), { force: true }) } catch (e: any) { if (e.code !== 'ENOENT') note(e, 'APP-008') } }
let thumbLine: Promise<unknown> = Promise.resolve();
/** miniatura do projeto, desenhada como na exportação e guardada até o arquivo mudar. Uma por vez. null: pacote ainda não extraído ou projeto ilegível */
handle('projectThumb', 'EXP-003', (_e, p: string) => {
  const job = thumbLine.then(async () => {
    if (!fs.existsSync(listed(p))) return null; const name = `${thumbKey(p)}-${Math.round(fs.statSync(p).mtimeMs)}.jpg`, out = path.join(thumbDir(), name); if (fs.existsSync(out)) return out;
    if (isAvntk(p) && !avntkReady(p, userDir('Packages'))) return null;
    const P = normProject(JSON.parse(readProjAny(p)!.text)), im = await stillOf(...faceOf(P), 480);
    fs.mkdirSync(thumbDir(), { recursive: true }); fs.writeFileSync(out, im); dropThumbs(p, name); return out;
  });
  thumbLine = job.catch(() => { }); return job; // o erro vai para quem pediu; a fila segue
}, true);
/** o projeto mudou de pasta? procura o mesmo arquivo na pasta de projetos */
handle('findProject', 'PRJ-003', (_e, p: string) => fs.existsSync(p) ? p : projectFiles().find(f => path.basename(f) === path.basename(p)) || null);
/** mídias que sumiram do lugar, mas estão ao lado do projeto: devolve o caminho novo de cada uma */
const beside = (file: string, p: string) => fs.existsSync(p) ? '' : [path.join(path.dirname(file), path.basename(p)), path.join(path.dirname(file), 'media', path.basename(p))].find(f => fs.existsSync(f)) || '';
handle('relink', 'PRJ-003', (_e, file: string | null, paths: string[]) => { const o: Record<string, string> = {}; if (file) for (const p of paths) { const n = beside(file, p); if (n) o[p] = n } return o });
handle('moveMediaToProject', 'MED-003', (_e, filePath: string, projFile: string | null) =>
  moveMediaToProjectFolder(filePath, projFile, app.getPath('userData'), recList().map(r => r.path), sharedDirs()),
);
/** devolve quais caminhos da lista não existem no disco */
handle('checkMissing', 'PRJ-003', (_e, paths: string[]) => (paths || []).filter(p => typeof p === 'string' && !!p && !fs.existsSync(p)));
/** escolhe um arquivo substituto para uma mídia ausente */
handle('pickRelinkFile', 'MED-003', async (_e, oldPath: string, kind: string) => {
  const dir = oldPath ? path.dirname(oldPath) : projectsDir();
  const def = fs.existsSync(dir) ? dir : projectsDir();
  const exts = kind === 'video' ? VIDEO : kind === 'audio' ? AUDIO : kind === 'image' ? IMAGE : kind === 'lut' ? ['cube'] : kind === 'font' ? ['ttf', 'otf', 'woff', 'woff2'] : [...VIDEO, ...AUDIO, ...IMAGE];
  const r = await dialog.showOpenDialog(win!, { defaultPath: def, properties: ['openFile'], filters: [{ name: 'Media', extensions: exts }, { name: 'All Files', extensions: ['*'] }] });
  return r.canceled || !r.filePaths[0] ? null : r.filePaths[0];
});
/** escolhe uma pasta e procura recursivamente pelos nomes ausentes */
handle('searchRelinkFolder', 'MED-003', async (_e, missingNames: string[]) => {
  const r = await dialog.showOpenDialog(win!, { defaultPath: projectsDir(), properties: ['openDirectory'] });
  if (r.canceled || !r.filePaths[0]) return null;
  const folder = r.filePaths[0];
  return { folder, found: walkFolderForNames(folder, missingNames || []) };
});
/** varre uma pasta informada diretamente (usado pelo MCP sem abrir diálogo) */
handle('scanRelinkFolder', 'MED-003', (_e, folder: string, missingNames: string[]) => {
  if (!folder || !fs.existsSync(folder) || !fs.statSync(folder).isDirectory()) return {};
  return walkFolderForNames(folder, missingNames || []);
});

// ---------- arquivos ----------
handle('openProject', 'PRJ-003', async () => {
  const r = await dialog.showOpenDialog(win!, { defaultPath: projectsDir(), filters: [{ name: 'Avantik Project', extensions: ['json', 'avntk'] }], properties: ['openFile'] });
  if (r.canceled || !r.filePaths[0]) return null;
  return toOpen(r.filePaths[0]);
});
handle('packageProject', 'PRJ-004', async (_e, text: string, suggest?: string) => {
  const sug = typeof suggest === 'string' ? suggest : '';
  const def = path.isAbsolute(sug)
    ? path.join(path.dirname(sug), (cleanName(path.basename(sug)) || 'Untitled') + '.avntk')
    : path.join(projectsDir(), (cleanName(sug) || 'Untitled') + '.avntk');
  const r = await dialog.showSaveDialog(win!, { defaultPath: def, filters: [{ name: 'Avantik Package (.avntk)', extensions: ['avntk'] }] });
  if (r.canceled || !r.filePath) return null;
  const dest = isAvntk(r.filePath) ? r.filePath : r.filePath + '.avntk';
  hide([dest]);
  return packageAvntk(text, dest, userDir('Packages')); // fora dos recentes: abrir o pacote criaria outro projeto
});
handle('saveText', 'EXP-009', async (_e, name: string, text: string) => {
  const ext = path.extname(name).slice(1), r = await dialog.showSaveDialog(win!, { defaultPath: path.isAbsolute(name) ? name : path.join(projectsDir(), name), filters: [{ name: ext.toUpperCase(), extensions: [ext] }] });
  if (r.canceled || !r.filePath) return null; fs.writeFileSync(r.filePath, text); return r.filePath;
});
/** o mesmo arquivo? No APFS o realpath devolve a caixa pedida, então a comparação é pelo inode */
const samePath = (a: string, b: string) => { try { const x = fs.statSync(a), y = fs.statSync(b); return x.dev === y.dev && x.ino === y.ino } catch { return false } };
/** troca o nome no mesmo disco. No APFS, mudar só a caixa da letra pede um arquivo no meio */
function renameInPlace(from: string, to: string) {
  if (fs.existsSync(to) && samePath(from, to)) {
    if (path.basename(from) === path.basename(to)) return;
    const tmp = path.join(path.dirname(from), `.rename-${process.pid}-${Date.now()}.json`);
    fs.renameSync(from, tmp);
    try { fs.renameSync(tmp, to) } catch (e) { try { fs.renameSync(tmp, from) } catch { /* não deu para voltar: o arquivo ficou com o nome temporário */ } throw e }
    return;
  }
  fs.renameSync(from, to);
}
/** grava um projeto novo na pasta dele. Se a gravação falhar, a pasta criada aqui não fica para trás */
function writeNew(file: string, text: string) {
  const dir = path.dirname(file), had = fs.existsSync(dir); fs.mkdirSync(dir, { recursive: true });
  const tmp = file + '.tmp'; try { fs.writeFileSync(tmp, text); fs.renameSync(tmp, file) } catch (e) { fs.rmSync(tmp, { force: true }); if (!had) try { fs.rmdirSync(dir) } catch { /* já tem algo dentro: não é nossa para apagar */ } throw e }
}
/** salvar pela primeira vez, ou com outro nome: só o nome, sem janela do sistema. exists, bad e gone não são erro */
handle('saveNew', 'PRJ-004', (_e, name: string, text: string) => {
  const d = chosenDir(); if (d && !isDir(d)) return { gone: d }; const h = projectHome(projectsDir(), name); if (!('path' in h)) return h;
  hide([h.path]); writeNew(h.path, text); history(h.path, text); return h;
});
handle('projectsLoc', 'APP-004', () => { const d = chosenDir(); return { dir: d || defaultProjectsDir(), custom: !!d, gone: !!d && !isDir(d) } });
/** a pasta onde os próximos projetos são salvos. Os que já existem não mudam de lugar */
handle('pickProjectsDir', 'APP-004', async () => {
  const r = await dialog.showOpenDialog(win!, { defaultPath: projectsDir(), properties: ['openDirectory', 'createDirectory'] }), d = r.filePaths[0]; if (r.canceled || !d) return false;
  hide([d]); fs.accessSync(d, fs.constants.W_OK); fs.writeFileSync(projDirFile(), d); return true;
});
handle('resetProjectsDir', 'APP-004', () => fs.rmSync(projDirFile(), { force: true }));
handle('saveProject', 'PRJ-004', async (_e, file: string, text: string) => {
  hide([file]);
  if (isAvntk(file)) { await packageAvntk(text, file, userDir('Packages')); return file }
  if (!fs.existsSync(path.dirname(file)) && path.dirname(path.dirname(file)) === projectsDir()) { writeNew(file, text); history(file, text); return file } // o MCP deu só o nome
  // grava ao lado e troca de uma vez: com o disco cheio, o projeto anterior continua inteiro
  const to = fs.existsSync(file) ? fs.realpathSync(file) : file;
  // na primeira vez, o que já estava no arquivo também entra no histórico
  try { if (fs.existsSync(to) && !listVersions(file).length) keepVersion(file, fs.readFileSync(to, 'utf8'), fs.statSync(to).mtimeMs) } catch (e) { note(e, 'PRJ-017') }
  writeSafe(file, text); wrote.set(file, fs.statSync(file).mtimeMs); history(file, text); kept.set(file, Date.now()); return file;
});
/** guarda uma versão. Falhar aqui não pode impedir de salvar */
const history = (file: string, text: string) => { try { keepVersion(file, text) } catch (e) { note(e, 'PRJ-017') } };
handle('versions', 'PRJ-017', (_e, file: string) => listVersions(file));
handle('readVersion', 'PRJ-017', (_e, file: string, id: string) => readVersion(file, id));
handle('keepVersion', 'PRJ-017', (_e, file: string, text: string) => { keepVersion(file, text) });
handle('starVersion', 'PRJ-017', (_e, file: string, text: string) => starVersion(file, text));
handle('favVersion', 'PRJ-017', (_e, file: string, id: string, on: boolean) => favVersion(file, id, on));
handle('dropVersion', 'PRJ-017', (_e, file: string, id: string) => dropVersion(file, id));
/** miniatura de uma versão, desenhada uma vez e guardada ao lado dela */
handle('versionThumb', 'EXP-003', (_e, file: string, id: string) => {
  const job = thumbLine.then(async () => {
    const out = versionThumb(file, id); if (fs.existsSync(out)) return out; const J = JSON.parse(readVersion(file, id)), Q = J.proj || J;
    for (const m of [...Object.values<any>(Q.media || {}), ...Object.values<any>(Q.luts || {}), ...(Q.fonts || [])]) { const n = m?.path && beside(file, m.path); if (n) { m.path = n; delete m.url } }
    const P = normProject(J), im = await stillOf(...faceOf(P), 240); fs.writeFileSync(out, im); return out;
  });
  thumbLine = job.catch(() => { }); return job;
}, true);
/** renomeia o .json e a cópia ao lado. Não substitui outro projeto. exists/bad não são erro */
handle('renameProject', 'PRJ-010', (_e, file: string, stem: string) => {
  if (!file || !fs.existsSync(file)) throw new AvantikError('PRJ-001');
  const name = cleanName(stem); if (!name) return { bad: true };
  const dest = path.join(path.dirname(file), name + '.json');
  if (fs.existsSync(dest) && !samePath(file, dest)) return { exists: true };
  if (path.basename(file) === path.basename(dest)) return file;
  renameInPlace(file, dest);
  const autoFrom = autoFile(file), autoTo = autoFile(dest);
  if (autoFrom !== autoTo && fs.existsSync(autoFrom)) try {
    if (fs.existsSync(autoTo) && !samePath(autoFrom, autoTo)) fs.rmSync(autoTo, { force: true }); // sobra de um nome que não é mais um projeto
    renameInPlace(autoFrom, autoTo);
  } catch (e) { note(e, 'PRJ-005') }
  try { moveVersions(file, dest) } catch (e) { note(e, 'PRJ-017') }
  try {
    const L = recList().map(r => r.path === file ? { path: dest, at: Date.now() } : r).filter((r, i, a) => a.findIndex(x => x.path === r.path) === i);
    if (!L.some(r => r.path === dest)) L.unshift({ path: dest, at: Date.now() });
    fs.writeFileSync(recFile(), JSON.stringify(L.slice(0, RECENT_MAX))); buildMenu();
  } catch (e) { note(e, 'APP-004') }
  return dest;
});
const VIDEO = ['mp4', 'mov', 'm4v', 'webm', 'mkv', 'avi', 'mts', 'm2ts', 'ts', 'wmv', 'flv', 'f4v', 'mpg', 'mpeg', 'vob', 'mxf', '3gp', '3g2', 'ogv', 'hevc', 'h264', '264', '265', 'dv', 'asf', 'rm', 'rmvb', 'y4m', 'divx'];
const AUDIO = ['mp3', 'wav', 'm4a', 'aac', 'ogg', 'oga', 'opus', 'flac', 'aif', 'aiff', 'aifc', 'caf', 'wma', 'ac3', 'eac3', 'amr', 'm4b', 'mka', 'ape', 'dts'];
const IMAGE = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'avif', 'bmp', 'heic', 'heif', 'tif', 'tiff', 'psd', 'dng', 'cr2', 'cr3', 'nef', 'arw', 'raf', 'orf', 'rw2', 'jp2', 'tga', 'exr'];
handle('importMedia', 'MED-003', async () => {
  const r = await dialog.showOpenDialog(win!, { properties: ['openFile', 'multiSelections'], filters: [{ name: 'Media', extensions: [...VIDEO, ...AUDIO, ...IMAGE] }, { name: 'All Files', extensions: ['*'] }] });
  return r.canceled ? [] : Promise.all(r.filePaths.map(kindOf));
});
handle('classify', 'MED-003', (_e, paths: string[]) => Promise.all(paths.map(kindOf)));
async function kindOf(p: string) {
  const ext = path.extname(p).slice(1).toLowerCase();
  let kind: string | null = IMAGE.includes(ext) ? 'image' : (ext === 'json' || ext === 'avntk') ? 'project' : ext === 'csv' ? 'csv' : ext === 'srt' || ext === 'vtt' ? 'subs' : ext === 'cube' ? 'lut' : ['ttf', 'otf', 'woff', 'woff2'].includes(ext) ? 'font' : null;
  // para o resto quem decide é o conteúdo, não a extensão (um .mp4 pode ser só som)
  if (!kind) try { const i = await probe(p); kind = i.video ? 'video' : i.audio ? 'audio' : null } catch (x) {
    hide([p]); const e = AvantikError.from(x, 'MED-003', path.basename(p)); if (e.code !== 'MED-003') { note(e, 'MED-003', 'error'); return { path: p, name: path.basename(p), kind, fault_: e.toFault() } } // sumiu ou sem permissão; o resto é formato desconhecido
  }
  return { path: p, name: path.basename(p), kind };
}
handle('openCSV', 'IMP-007', async () => {
  const r = await dialog.showOpenDialog(win!, { properties: ['openFile'], filters: [{ name: 'CSV Spreadsheet', extensions: ['csv', 'txt'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  return { path: r.filePaths[0], name: path.basename(r.filePaths[0]), text: fs.readFileSync(r.filePaths[0], 'utf8') };
});
/** LUT: quem falta ou não abre tem código próprio */
handle('readLUT', 'IMP-001', (_e, p: string) => fs.readFileSync(p, 'utf8'));
/** legendas: UTF-8, UTF-16 com marca de ordem ou, se o UTF-8 não fechar, Windows-1252, comum em .srt antigo */
const subsText = (p: string) => { const b = fs.readFileSync(p); if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b); if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b); try { return new TextDecoder('utf-8', { fatal: true }).decode(b) } catch { return new TextDecoder('windows-1252').decode(b) } };
handle('readSubs', 'IMP-007', (_e, p: string) => subsText(p));
handle('openSubs', 'IMP-007', async () => {
  const r = await dialog.showOpenDialog(win!, { properties: ['openFile'], filters: [{ name: 'Captions', extensions: ['srt', 'vtt'] }] });
  return r.canceled || !r.filePaths[0] ? null : { name: path.basename(r.filePaths[0]), text: subsText(r.filePaths[0]) };
});
handle('readText', 'IMP-007', (_e, p: string) => fs.readFileSync(p, 'utf8'));
handle('importFont', 'IMP-006', async () => {
  const r = await dialog.showOpenDialog(win!, { properties: ['openFile', 'multiSelections'], filters: [{ name: 'Fonts', extensions: ['ttf', 'otf', 'woff', 'woff2'] }] });
  return r.canceled ? [] : r.filePaths.map(p => ({ path: p, family: path.basename(p).replace(/\.(ttf|otf|woff2?)$/i, '').replace(/[-_]+/g, ' ') }));
});
handle('example', 'PRJ-008', (_e, name: string) => fs.readFileSync([path.join(ROOT, 'examples', path.basename(name)), path.join(ROOT, 'projects', path.parse(name).name, path.basename(name))].find(f => fs.existsSync(f))!, 'utf8'));
handle('reveal', 'APP-007', (_e, p: string) => { fs.statSync(p); shell.showItemInFolder(p) });

/** forma de onda: 100 picos por segundo, normalizados de 0 a 1 */
handle('peaks', 'AUD-002', async (_e, file: string) => (await probe(file)).audio ? new Promise<number[]>((res, rej) => {
  const ff = spawn(FFMPEG, ['-v', 'error', '-i', file, '-ac', '1', '-ar', '4000', '-f', 's16le', '-'], { windowsHide: process.platform === 'win32' });
  const chunks: Buffer[] = []; let err = '';
  ff.stderr.on('data', d => { err = (err + d).slice(-2000) }); ff.stdout.on('data', d => chunks.push(d));
  ff.on('error', rej);
  ff.on('close', c => {
    if (c && !chunks.length) return rej(ffError(err, 'AUD-002'));
    const b = Buffer.concat(chunks), n = Math.floor(b.length / 2), per = 40, out: number[] = [];
    for (let i = 0; i < n; i += per) { let m = 0; for (let j = i; j < Math.min(n, i + per); j++) m = Math.max(m, Math.abs(b.readInt16LE(j * 2))); out.push(+(m / 32768).toFixed(3)) }
    res(out);
  });
}) : []);

/** volume do som a cada 10 ms, em dB. Serve para achar as pausas da fala */
handle('loudEnv', 'AUD-002', async (_e, file: string) => (await probe(file)).audio ? new Promise<Float32Array>((res, rej) => {
  const ff = spawn(FFMPEG, ['-v', 'error', '-i', file, '-vn', '-ac', '1', '-ar', '16000', '-af', 'highpass=f=80', '-f', 's16le', '-'], { windowsHide: process.platform === 'win32' }), out: number[] = []; let rest = Buffer.alloc(0), err = '';
  ff.stderr.on('data', d => { err = (err + d).slice(-2000) });
  ff.stdout.on('data', (d: Buffer) => { const b = rest.length ? Buffer.concat([rest, d]) : d; let o = 0; for (; o + 320 <= b.length; o += 320) { let s = 0; for (let i = 0; i < 320; i += 2) { const v = b.readInt16LE(o + i); s += v * v } out.push(Math.max(-90, 10 * Math.log10(s / 160 / 1073741824 + 1e-9))) } rest = Buffer.from(b.subarray(o)) });
  ff.on('error', rej); ff.on('close', c => c && !out.length ? rej(ffError(err, 'AUD-002')) : res(Float32Array.from(out)));
}) : new Float32Array(0));
handle('info', 'MED-003', (_e, file: string) => probe(file));
handle('poster', 'MED-007', (_e, file: string) => poster(file));
handle('thumbs', 'MED-007', (_e, file: string) => thumbs(file));
handle('image', 'MED-008', (_e, file: string) => image(file));
/** caminho que a prévia consegue tocar; avisa o andamento quando precisa criar um proxy */
handle('prepare', 'MED-005', (e, file: string, o: any = {}) => playable(file, p => { if (!e.sender.isDestroyed()) e.sender.send('prepareProgress', file, p) }, o));
/** máscara de pessoa. O andamento volta para a janela que pediu; um pedido novo cancela o anterior */
handle('matteBuild', 'MED-010', (e, file: string, q: string, spans: { a: number; b: number }[]) => buildMatte(file, q, spans, p => { if (!e.sender.isDestroyed()) e.sender.send('matteProgress', p, file) }));
handle('trackMask', 'MED-011', (e, file: string, ask: TrackAsk) => trackVideo(file, ask, p => { if (!e.sender.isDestroyed()) e.sender.send('trackProgress', p) }));
handle('stabilize', 'MED-015', (e, file: string, a: number, b: number) => stabVideo(file, a, b, p => { if (!e.sender.isDestroyed()) e.sender.send('stabProgress', p) }));
handle('lockOn', 'MED-016', (e, file: string, media: string, a: number, b: number, at: number, box: any) => lockVideo(file, media, a, b, at, box, p => { if (!e.sender.isDestroyed()) e.sender.send('stabProgress', p) }));
handle('stabStop', 'MED-015', () => { cancelStab(); return true }, true);
handle('trackMaskStop', 'MED-011', () => { cancelTrack(); return true }, true);
handle('matteCancel', 'MED-010', () => { cancelMatte(); return true }, true);
handle('matteInfo', 'MED-010', (_e, file: string, q: string) => matteInfo(file, q), true);
handle('matteFrame', 'MED-010', (_e, file: string, q: string, t: number) => matteFrame(file, q, t), true);
handle('flowBuild', 'MED-012', (e, file: string, start: number, end: number) => buildFlow(file, start, end, p => { if (!e.sender.isDestroyed()) e.sender.send('flowProgress', p, file) }));
handle('flowReady', 'MED-012', (_e, file: string, start: number, end: number) => flowReady(file, start, end), true);
handle('flowCancel', 'MED-012', () => { cancelFlow(); return true }, true);
/** gera cópia invertida (vídeo + áudio ou só áudio) em cache Reverses/ usando aceleração de hardware */
handle('reverseMedia', 'MED-003', async (_e, file: string, start: number, dur: number, isAudioOnly: boolean) => {
  const info = await probe(file), s0 = Math.max(0, start), d = Math.max(0.05, Math.min(dur, Math.max(0.05, (info.dur || dur) - s0)));
  const st = fs.statSync(file), dir = userDir('Reverses'); fs.mkdirSync(dir, { recursive: true });
  const key = createHash('sha1').update(`rev1|${file}|${st.size}|${st.mtimeMs}|${s0.toFixed(3)}|${d.toFixed(3)}|${isAudioOnly ? 1 : 0}`).digest('hex').slice(0, 18);
  const ext = isAudioOnly || !info.video ? '.m4a' : '.mp4';
  const out = path.join(dir, `${path.parse(file).name}-rev-${key}${ext}`), tmp = out + '.tmp' + ext;
  if (!fs.existsSync(out)) {
    const args = ['-y', '-v', 'error', '-ss', s0.toFixed(4), '-t', d.toFixed(4), '-i', file];
    let bin = FFMPEG;
    if (isAudioOnly || !info.video) {
      args.push('-vn', '-af', 'areverse', '-c:a', 'aac', '-b:a', '256k', tmp);
    } else {
      const enc = process.platform === 'darwin' ? { args: ['-c:v', 'h264_videotoolbox', '-q:v', '70'], bin: FFMPEG } : proxyH264('alta', 0);
      bin = enc.bin;
      if (enc.inArgs?.length) args.splice(3, 0, ...enc.inArgs);
      args.push('-vf', `reverse${enc.vfSuffix || ''}`, ...enc.args, ...(enc.vfSuffix ? [] : ['-pix_fmt', 'yuv420p']), '-movflags', '+faststart');
      if (info.audio) args.push('-af', 'areverse', '-c:a', 'aac', '-b:a', '256k'); else args.push('-an');
      args.push(tmp);
    }
    await new Promise<void>((res, rej) => {
      const ff = spawn(bin, args, { windowsHide: process.platform === 'win32' }); let err = '';
      ff.stderr.on('data', b => err += b); ff.on('error', rej);
      ff.on('close', code => code === 0 ? res() : rej(ffError(err, 'MED-003')));
    });
    fs.renameSync(tmp, out);
  }
  const oi = await probe(out);
  return { path: out, name: path.parse(file).name + ' (rev)' + ext, kind: isAudioOnly || !info.video ? 'audio' : 'video', w: oi.w, h: oi.h, dur: oi.dur };
});
/** upscale nativo offline (Lanczos alta precisão + nitidez adaptativa CAS) em cache Upscales/ */
handle('upscaleMedia', 'MED-003', async (_e, file: string, kind: 'image' | 'video', factor: number) => {
  const f = factor === 4 ? 4 : 2, st = fs.statSync(file), dir = userDir('Upscales'); fs.mkdirSync(dir, { recursive: true });
  const key = createHash('sha1').update(`up1|${file}|${st.size}|${st.mtimeMs}|${kind}|${f}`).digest('hex').slice(0, 18);
  const ext = kind === 'image' ? '.png' : '.mp4';
  const out = path.join(dir, `${path.parse(file).name}-${f}x-${key}${ext}`), tmp = out + '.tmp' + ext;
  if (!fs.existsSync(out)) {
    const info = await probe(file);
    const maxDim = kind === 'image' ? 8192 : 3840;
    const rawW = Math.max(2, (info.w || 1920) * f), rawH = Math.max(2, (info.h || 1080) * f);
    const lim = Math.min(1, maxDim / Math.max(rawW, rawH));
    const tw = Math.max(2, Math.round(rawW * lim / 2) * 2), th = Math.max(2, Math.round(rawH * lim / 2) * 2);
    const vf = `scale=${tw}:${th}:flags=lanczos+accurate_rnd+full_chroma_int,cas=0.32`;
    const enc = kind === 'video' ? (process.platform === 'darwin' ? { args: ['-c:v', 'h264_videotoolbox', '-q:v', '74'], bin: FFMPEG } : proxyH264('alta', 0)) : { args: [], bin: FFMPEG };
    const args = kind === 'image'
      ? ['-y', '-v', 'error', '-i', file, '-vf', vf, '-frames:v', '1', tmp]
      : ['-y', '-v', 'error', ...(enc.inArgs || []), '-i', file, '-vf', `${vf}${enc.vfSuffix || ''}`, ...enc.args, ...(enc.vfSuffix ? [] : ['-pix_fmt', 'yuv420p']), '-c:a', 'copy', '-movflags', '+faststart', tmp];
    await new Promise<void>((res, rej) => {
      const ff = spawn(kind === 'image' ? FFMPEG : enc.bin, args, { windowsHide: process.platform === 'win32' }); let err = '';
      ff.stderr.on('data', b => err += b); ff.on('error', rej);
      ff.on('close', code => code === 0 ? res() : rej(ffError(err, 'MED-003')));
    });
    fs.renameSync(tmp, out);
  }
  const oi = await probe(out);
  return { path: out, name: `${path.parse(file).name} (${f}×)${ext}`, kind, w: oi.w, h: oi.h, dur: oi.dur };
});
handle('finishQuit', 'APP-004', () => { allowClose = true; if (win && !win.isDestroyed()) win.close(); else app.quit(); return true }, true);
handle('clearCache', 'APP-008', () => { if (sessions.size) return { busy: true }; emptyMattes(); emptyFlows(); emptyVoices(); emptyCache(); clearLogs(); return { busy: false } }); // invertidos e ampliados são mídia do projeto: só saem por Settings
/** bytes de um arquivo ou de uma pasta inteira; o que não existe conta zero */
async function du(p: string): Promise<number> {
  try {
    const s = await fs.promises.stat(p); if (!s.isDirectory()) return s.size;
    let n = 0; for (const d of await fs.promises.readdir(p, { withFileTypes: true, recursive: true })) if (d.isFile()) n += (await fs.promises.stat(path.join(d.parentPath, d.name)).catch(() => ({ size: 0 }))).size;
    return n;
  } catch { return 0 } // ainda não existe
}
const userDir = (d: string) => path.join(app.getPath('userData'), d);
/** o que o Settings mostra: cada cache e cada modelo baixado, em bytes */
handle('storage', 'APP-008', async () => {
  const W = whisperParts();
  return {
    previews: await du(userDir('Proxies')),
    voice: await du(voiceDir()),
    masks: await du(userDir('Mattes')),
    flow: await du(flowDir()),
    reverses: await du(userDir('Reverses')),
    upscales: await du(userDir('Upscales')),
    packages: await du(userDir('Packages')),
    sfx: await du(sfxCacheDir(app.getPath('userData'))),
    frames: await du(userDir('Frames')),
    backups: await du(userDir('Copias')),
    transcripts: await du(heardDir()),
    logs: await logsSize(),
    model: await du(W.model),
    engine: (await Promise.all(W.engine.map(du))).reduce((a, b) => a + b, 0),
    aiModels: await du(modelsDir()),
  };
}, true);
/** limpa uma parte de cada vez (ou todos os caches de uma vez com 'all'). busy: uma exportação ou o Whisper está usando agora */
handle('clearStore', 'APP-008', (_e, kind: string) => {
  if (kind === 'model' || kind === 'engine') return { busy: !removeWhisper(kind) };
  if (sessions.size) return { busy: true };
  if (kind === 'aiModels') emptyModels();
  else if (kind === 'previews') emptyCache();
  else if (kind === 'voice') emptyVoices();
  else if (kind === 'masks') emptyMattes();
  else if (kind === 'flow') emptyFlows();
  else if (kind === 'reverses') fs.rmSync(userDir('Reverses'), { recursive: true, force: true });
  else if (kind === 'upscales') fs.rmSync(userDir('Upscales'), { recursive: true, force: true });
  else if (kind === 'packages') fs.rmSync(userDir('Packages'), { recursive: true, force: true });
  else if (kind === 'sfx') clearSfxCache(app.getPath('userData'));
  else if (kind === 'frames') fs.rmSync(userDir('Frames'), { recursive: true, force: true });
  else if (kind === 'backups') fs.rmSync(userDir('Copias'), { recursive: true, force: true });
  else if (kind === 'transcripts') fs.rmSync(heardDir(), { recursive: true, force: true });
  else if (kind === 'logs') clearLogs();
  else if (kind === 'all') {
    emptyCache(); emptyVoices(); emptyMattes(); emptyFlows();
    fs.rmSync(userDir('Reverses'), { recursive: true, force: true });
    fs.rmSync(userDir('Upscales'), { recursive: true, force: true });
    fs.rmSync(userDir('Packages'), { recursive: true, force: true });
    clearSfxCache(app.getPath('userData'));
    fs.rmSync(userDir('Frames'), { recursive: true, force: true });
    fs.rmSync(userDir('Copias'), { recursive: true, force: true });
    fs.rmSync(heardDir(), { recursive: true, force: true });
    clearLogs();
  } else throw new AvantikError('APP-008', 'unknown store');
  return { busy: false };
});
/** dá para codificar sem o chip? */
handle('softEncode', 'APP-003', () => !!softFFmpeg());
handle('track', 'MED-006', (_e, file: string) => track(file));
handle('sound', 'AUD-001', (_e, file: string) => sound(file));
handle('loudness', 'AUD-007', (_e, file: string, at: number, dur: number) => loudness(file, at, dur));
handle('scanScenes', 'MED-014', (e, file: string, at: number, dur: number) => scanScenes(file, at, dur, p => { if (!e.sender.isDestroyed()) e.sender.send('scenesProgress', p) }));
/** narração: o macOS pergunta uma vez se o app pode usar o microfone */
handle('micAccess', 'AUD-010', async () => process.platform !== 'darwin' || app.commandLine.hasSwitch('use-fake-device-for-media-stream') || systemPreferences.getMediaAccessStatus('microphone') === 'granted' || systemPreferences.askForMediaAccess('microphone'));
handle('recStart', 'AUD-011', (_e, rate: number) => recStart(app.getPath('userData'), rate));
handle('recWrite', 'AUD-011', (_e, id: string, b: Uint8Array) => recWrite(id, b), true);
handle('recEnd', 'AUD-011', (_e, id: string, keep: boolean) => recEnd(id, keep));
handle('makeBars', 'MED-013', (_e, o: Parameters<typeof makeBars>[1]) => makeBars(app.getPath('userData'), o || {}));
handle('makeStatic', 'MED-013', (_e, o: Parameters<typeof makeStatic>[1]) => makeStatic(app.getPath('userData'), o || {} as any));
handle('sfxSearch', 'AUD-008', (_e, opts: SfxSearchOpts) => searchSfx(app.getPath('userData'), opts || {}));
handle('sfxPrepare', 'AUD-008', (_e, item: SfxItem) => ensureSfxFile(app.getPath('userData'), item, false));
handle('sfxSaveOffline', 'APP-009', (_e, item: SfxItem) => ensureSfxFile(app.getPath('userData'), item, true));
handle('sfxRemoveOffline', 'APP-009', (_e, id: string) => removeOfflineSfx(app.getPath('userData'), id));
handle('sfxListOffline', 'APP-009', () => listOfflineSfx(app.getPath('userData')));
handle('sfxGetConfig', 'APP-004', () => ({ hasFreesoundKey: !!readSfxConfig(app.getPath('userData')).freesoundKey }), true);
handle('sfxSetConfig', 'APP-004', (_e, cfg: { freesoundKey?: string }) => writeSfxConfig(app.getPath('userData'), cfg || {}));
handle('sfxOpenUrl', 'APP-007', async (_e, url: string) => {
  if (typeof url === 'string' && isAllowedSfxUrl(url) && url.startsWith('https://')) await shell.openExternal(url);
});
/** a voz já separada deste arquivo, ou null. Não separa nada */
handle('voiceReady', 'AUD-006', (_e, file: string) => speechReady(file));
handle('speechVoice', 'AUD-006', (_e, file: string) => speechVoices(file));
handle('voice', 'AUD-006', (e, file: string) => voices(file, n => { if (!e.sender.isDestroyed()) e.sender.send('voiceProgress', file, n) }).then(forPreview));
handle('readAt', 'MED-009', (_e, file: string, off: number, len: number) => readAt(file, off, len));
handle('hdrLut', 'APP-004', (_e, k: 'hlg' | 'pq') => hdrLut(k));
handle('openLUT', 'IMP-001', async () => { const r = await dialog.showOpenDialog(win!, { filters: [{ name: 'LUT', extensions: ['cube'] }], properties: ['openFile', 'multiSelections'] }); return r.canceled ? [] : r.filePaths });

handle('openSVG', 'IMP-007', async () => {
  const r = await dialog.showOpenDialog(win!, { properties: ['openFile'], filters: [{ name: 'SVG Drawing', extensions: ['svg'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  return { name: path.basename(r.filePaths[0], '.svg'), text: fs.readFileSync(r.filePaths[0], 'utf8') };
});

const expDirFile = () => path.join(app.getPath('userData'), 'export-dir.txt');
/** última pasta de exportação. Falha ao gravar não impede o arquivo de sair */
function rememberedDir() { try { const d = fs.readFileSync(expDirFile(), 'utf8').trim(); if (d && fs.existsSync(d) && fs.statSync(d).isDirectory()) return d } catch { /* ainda não há pasta, ou ela saiu do disco */ } return '' }
function rememberDir(d: string) { try { fs.writeFileSync(expDirFile(), d) } catch (e) { note(e, 'EXP-005') } }
/** Nome.ext, e se já existir, Nome (1).ext, Nome (2).ext… antes do ponto */
function freeName(dir: string, stem: string, ext: string) {
  const base = cleanName(stem) || 'Untitled';
  for (let i = 0; i < 10000; i++) { const f = path.join(dir, `${base}${i ? ` (${i})` : ''}.${ext}`); if (!fs.existsSync(f)) return f }
  return path.join(dir, `${base} (${Date.now()}).${ext}`);
}
handle('chooseOut', 'EXP-005', async (_e, ext: string, perRow: boolean, name?: string, near?: string) => {
  const nearOk = near && fs.existsSync(near) && fs.statSync(near).isDirectory() ? near : '';
  const dir = rememberedDir() || nearOk || app.getPath('videos');
  if (perRow) {
    const r = await dialog.showOpenDialog(win!, { title: 'Folder for the videos', defaultPath: dir, properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths[0]) return null; rememberDir(r.filePaths[0]); return r.filePaths[0];
  }
  const r = await dialog.showSaveDialog(win!, { defaultPath: freeName(dir, name || 'Untitled', ext), filters: [{ name: 'Video', extensions: [ext] }] });
  if (r.canceled || !r.filePath) return null; rememberDir(path.dirname(r.filePath)); return r.filePath;
});
handle('cancelExport', 'EXP-002', () => { cancelExport = true });
handle('exportVideo', 'EXP-002', async (e, json: string, out: string, opts: ExportOpts) => {
  cancelExport = false;
  return renderVideo(json, out, opts, (f, n) => e.sender.send('exportProgress', f, n));
});
handle('measureMix', 'AUD-012', (_e, json: string) => { cancelExport = false; return renderVideo(json, '', { mixOnly: true, jobs: 1 }, () => { }) });
handle('extractFrame', 'EXP-003', async (_e, json: string, at: number, projFile: string | null, name?: string) => extractFramePng(json, at, projFile, name));

// ---------- renderização quadro a quadro ----------
export interface ExportOpts {
  row?: number; transparent?: boolean;
  codec?: 'h264' | 'hevc' | 'prores' | 'prores4444';
  quality?: 'baixa' | 'media' | 'alta' | 'maxima';
  /** tamanho do lado menor (720, 1080, 2160…); vazio = tamanho do projeto */
  size?: number; fps?: number;
  /** codificador do chip da Apple: mais rápido, arquivo um pouco maior */
  hw?: boolean;
  /** só um trecho, em segundos */ range?: [number, number];
  /** só um quadro (o primeiro do trecho), sem som nem arquivo: recebe a imagem */ still?: (im: NativeImage) => void;
  /** só mixa e mede o som, sem desenhar */ mixOnly?: boolean;
  /** janelas desenhando ao mesmo tempo; vazio = automático */ jobs?: number;
}
const clampN = (v: number, m: number) => Math.max(0, Math.min(m, v));
const CRF: Record<string, Record<string, number>> = { h264: { baixa: 28, media: 23, alta: 18, maxima: 13 }, hevc: { baixa: 30, media: 26, alta: 21, maxima: 16 } };
const VTQ: Record<string, number> = { baixa: 40, media: 55, alta: 68, maxima: 82 };
const ABR: Record<string, string> = { baixa: '128k', media: '192k', alta: '256k', maxima: '320k' };

handle('pcm', 'AUD-005', (_e, file: string, at: number, dur: number, speed: number, vari: boolean) => pcm(file, at, dur, speed, vari), true);
handle('syncPcm', 'AUD-001', (_e, file: string, at: number, dur: number, speed: number, vari: boolean, sr: number) => syncPcm(file, at, dur, speed, vari, sr));
const sinks = new Map<number, (b: Uint8Array) => void>();
handle('baked', 'AUD-005', (e, b: Uint8Array) => sinks.get(e.sender.id)?.(b), true);
/** quanto o clipe chega a crescer na tela, contando os pais (para ler o vídeo no tamanho certo) */
function maxScale(P: any, c: any): number {
  const mx = (p: string) => Math.max(...(c.kf?.[p]?.length ? c.kf[p].map((k: any) => Math.abs(k.v)) : [Math.abs(c.p[p] ?? 1)])), par = c.parent && P.clips.find((o: any) => o.id === c.parent);
  // em 3D, o que se aproxima da câmera também cresce
  const top = par || c, pp = Math.max(60, top.p.persp || 1400), mz = Math.max(c.p.z || 0, ...(c.kf?.z || []).map((k: any) => k.v)), near = Math.min(4, pp / Math.max(pp / 4, pp - mz));
  return near * mx('scale') * (par && par !== c ? maxScale(P, par) : c.up ? maxScale(P, c.up) : 1);
}
const sessions = new Map<number, (id: string, i: number) => Promise<any>>();
handle('frame', 'EXP-007', (e, id: string, i: number) => sessions.get(e.sender.id)?.(id, i), true); // o erro volta pela página até renderVideo, que o entrega com código
/** quadros desenhados antes de cada trecho, para ele começar igual a uma exportação corrida */
const WARM = 6;
let exportN = 0;
/**
 * Divide o vídeo em trechos e desenha vários ao mesmo tempo, cada um com a sua janela, os seus leitores e o seu codificador.
 * O som é mixado em paralelo. No fim, tudo é juntado sem recodificar a imagem.
 */
export async function renderVideo(json: string, out: string, opts: ExportOpts, progress: (f: number, n: number) => void) {
  let J: any; try { J = JSON.parse(json); if (!Array.isArray((J?.proj || J)?.clips)) throw new Error('no clips list') } catch (e) { throw AvantikError.from(e, 'PRJ-002') }
  const src = J.proj ? { ...J.proj, media: { ...(J.media || {}), ...(J.proj.media || {}) } } : { ...J, media: J.media || {} }; alignAll(src as any); const P: any = flat(src as any); // a página recebe o original e abre os aninhados do mesmo jeito
  hide(privateWords(src)); hide([out]); if (!opts.still && !opts.mixOnly) try { fs.accessSync(path.dirname(out), fs.constants.W_OK) } catch (e) { throw AvantikError.from(e, 'EXP-005', path.dirname(out)) } // melhor saber agora do que depois de desenhar tudo
  const exists = (m: any) => !!m?.path && fs.existsSync(m.path);
  const missing = [...new Set(P.clips.filter((c: any) => c.media && !exists(P.media[c.media]) && P.media[c.media]?.path).map((c: any) => P.media[c.media].path))];
  for (const c of P.clips) if (c.p.lut) { const L = P.luts?.[c.p.lut]; if (L && !fs.existsSync(L.path)) { if (opts.still) c.p.lut = ''; else if (!missing.includes(L.path)) missing.push(L.path) } }
  if (missing.length && !opts.still) throw new AvantikError('EXP-001', missing.length + ' missing', missing.map((f: any) => path.basename(f)).join(', '));
  for (const m of Object.values(P.media) as any[]) if (m.kind === 'image' && exists(m)) m.play = await image(m.path);
  json = JSON.stringify(src);
  const codec = opts.codec || (opts.transparent ? 'prores4444' : 'h264'), q = opts.quality || 'alta', pro = codec.startsWith('prores');
  const transparent = codec === 'prores4444' && opts.transparent !== false;
  const fps = opts.fps || P.fps || 30, T = duration(P);
  const N = Math.max(1, Math.round(T * fps)), n0 = opts.range ? clampN(Math.round(opts.range[0] * fps), N - 1) : 0, n1 = opts.range ? Math.max(n0 + 1, clampN(Math.round(opts.range[1] * fps), N)) : N, total = n1 - n0;
  const k = opts.size ? opts.size / Math.min(P.W, P.H) : 1, even = (v: number) => Math.max(2, Math.round(v / 2) * 2);
  const W = even(P.W * k), H = even(P.H * k);
  const byId = new Map<string, any>(P.clips.map((c: any) => [c.id, c])), vids = P.clips.filter((c: any) => c.type === 'video' && exists(P.media[c.media]));

  // quantas janelas ao mesmo tempo: pelos núcleos, pela memória e pelo tamanho do quadro
  const cores = os.cpus().length, big = W * H > 4.5e6;
  const K = Math.max(1, Math.min(opts.jobs || Math.min(big ? 2 : 4, Math.floor(cores / 2), Math.floor(os.totalmem() / 3e9)), Math.ceil(total / (fps * 1.5))));
  const len = Math.max(Math.ceil(fps * 2), Math.ceil(total / (K * 4)));
  /** um pedaço do vídeo, num arquivo só. `run`: vai direto do decodificador ao codificador (direct.ts) */
  interface Part { a: number; b: number; run?: Run; /** outros pedaços tomaram o lugar deste */ off?: boolean; /** já está no arquivo */ made?: boolean }
  const parts: Part[] = [], split = (a: number, b: number) => {
    if (b <= a) return; const from = parts.length;
    if (K === 1) parts.push({ a, b }); else for (let x = a; x < b; x += len) parts.push({ a: x, b: Math.min(b, x + len) });
    const last = parts[parts.length - 1]; if (parts.length - from > 1 && last.b - last.a < fps) { parts.pop(); parts[parts.length - 1].b = last.b }
  };
  // só no Mac, onde foi conferido. AVANTIK_DIRECT=0 desliga, para comparar os dois caminhos
  const srcs = new Map<string, Src>(), direct = process.platform === 'darwin' && !opts.still && !opts.mixOnly && !transparent && opts.row === undefined && process.env.AVANTIK_DIRECT !== '0' && !process.env.EDITOR_CRC && !process.env.EDITOR_RAW;
  if (direct) for (const id of new Set<string>(vids.map((c: any) => c.media))) await probe(P.media[id].path).then(v => srcs.set(id, v), () => { }); // ilegível: a página mostra o erro com o nome do arquivo
  let at0 = n0; for (const run of direct ? directRuns(P, n0, n1, fps, W, H, m => srcs.get(m) || null, { min: Math.ceil(fps), items: process.env.AVANTIK_DIRECT !== 'video' }) : []) {
    split(at0, run.a); for (let x = run.a; x < run.b;) { const y = run.b - x < fps * 45 ? run.b : x + Math.ceil(fps * 30); parts.push({ a: x, b: y, run }); x = y } at0 = run.b;
  }
  split(at0, n1);

  const dir = path.join(app.getPath('temp'), `export-${process.pid}-${++exportN}`); fs.mkdirSync(dir, { recursive: true });
  const procs = new Set<{ kill: (s?: any) => any }>(), wins: BrowserWindow[] = [];
  let stop = false, done = 0, sent = 0, mastered: Mastered | undefined;
  const halted = () => stop || (cancelExport && !opts.still);
  const chip = !!opts.hw || !softFFmpeg(); // sem x264 e x265 por perto, o chip faz o trabalho
  const ffmpeg = (args: string[], code: 'EXP-002' | 'EXP-005' | 'AUD-005', bin = FFMPEG) => {
    const proc = spawn(bin, ['-y', '-v', 'error', ...args], { windowsHide: process.platform === 'win32' }), st = { proc, err: '', dead: false, closed: null as unknown as Promise<void> }; procs.add(proc);
    proc.stderr!.on('data', d => st.err += d); proc.stdin!.on('error', () => { }); // aqui só o cano fechado: o erro de verdade chega pelo stderr
    st.closed = new Promise<void>((res, rej) => { const end = (c: number) => { st.dead = true; procs.delete(proc); if (c && !halted()) rej(ffError(st.err, code)); else res() }; proc.on('error', e => { st.err += e.message; end(1) }); proc.on('close', c => end(c ?? 1)) });
    st.closed.catch(() => { }); return st; // quem espera por closed recebe o erro
  };
  let venc: string[];
  let vencIn: string[] = [];
  let vencVf = '';
  let encBin: string | null;
  if (process.platform !== 'darwin' && !pro) {
    const wv = winVideoArgs(codec as 'h264' | 'hevc', q, chip);
    venc = wv ? wv.args : [];
    vencIn = wv?.inArgs || [];
    vencVf = wv?.vfSuffix || '';
    encBin = wv ? wv.bin : null;
  } else {
    venc = pro ? ['-c:v', 'prores_ks', '-profile:v', codec === 'prores4444' ? '4444' : q === 'baixa' ? 'lt' : q === 'media' ? 'standard' : 'hq', '-vendor', 'apl0']
      : chip ? ['-c:v', codec + '_videotoolbox', '-q:v', String(VTQ[q]), ...(codec === 'hevc' ? ['-prio_speed', '1'] : [])] // no HEVC, 1,7 vez mais rápido pelo mesmo tamanho e até 0,6 dB a menos; no H.264 não muda nada
        : ['-c:v', codec === 'hevc' ? 'libx265' : 'libx264', '-crf', String(CRF[codec][q]), '-preset', q === 'maxima' ? 'slow' : 'medium', ...(codec === 'hevc' ? ['-x265-params', 'log-level=error'] : [])];
    if (codec === 'hevc') venc.push('-tag:v', 'hvc1');
    encBin = pro || chip ? FFMPEG : softFFmpeg();
  }
  const tags = ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv'], pix = codec === 'prores4444' ? 'yuva444p10le' : codec === 'prores' ? 'yuv422p10le' : 'yuv420p';
  const ext = pro ? '.mov' : '.mp4', partFile = (i: number) => path.join(dir, `p${i}${ext}`);

  /** espera a página; se a janela cair, a resposta nunca viria */
  const alive = <T,>(wc: Electron.WebContents, p: Promise<T>) => new Promise<T>((res, rej) => {
    const f = (_e: any, d: Electron.RenderProcessGoneDetails) => rej(new AvantikError('EXP-011', `${d.reason}, exit code ${d.exitCode}`)), end = () => { if (!wc.isDestroyed()) wc.off('render-process-gone', f) };
    wc.once('render-process-gone', f); p.then(v => { end(); res(v) }, e => { end(); rej(/frame was disposed|has been destroyed/.test(e?.message) ? new AvantikError('EXP-011', e.message) : e) }); // na queda, esta recusa pode chegar antes do aviso
  });
  const page = async (wc: Electron.WebContents, js: string) => unwrap(await alive(wc, wc.executeJavaScript(js)));
  let warn: string[] = [];
  /** janela escondida com o projeto montado */
  // o projeto só com o que pode ir por cima do vídeo no caminho direto
  const loose = JSON.stringify({ ...src, cover: undefined, nests: {}, clips: src.clips.filter((c: any) => !['video', 'audio', 'nest', 'fx', 'null'].includes(c.type)) });
  const openStage = async (over = false) => {
    const rw = new BrowserWindow({
      show: false, width: W, height: H, useContentSize: true, frame: false, enableLargerThanScreen: true,
      transparent: transparent || over, backgroundColor: transparent || over ? '#00000000' : '#000000',
      webPreferences: { preload: path.join(DIST, 'preload.js'), offscreen: true, contextIsolation: true, sandbox: false, backgroundThrottling: false },
    });
    wins.push(rw); rw.setContentSize(W, H + 4); // 4 linhas a mais embaixo: o marcador de quadro, cortado fora do vídeo
    rw.webContents.setFrameRate(240); // o relógio não segura a exportação: quem garante o quadro certo é o marcador
    try { await rw.loadFile(path.join(DIST, 'render.html')); const bad = await page(rw.webContents, `window.__init(${JSON.stringify(over ? loose : json)}, ${opts.row ?? 'undefined'}, ${transparent || over}, ${W / P.W}, ${H / P.H}, ${fps})`); if (!over) warn = bad }
    catch (e) { throw AvantikError.from(e, 'EXP-008') }
    return rw;
  };
  /**
   * Espera a imagem que mostra o marcador `want`: a captura pode chegar com a de um instante antes.
   * Ler só a linha do marcador evita copiar o quadro inteiro das que não servem.
   */
  const catchFrame = (wc: Electron.WebContents, want: number) => {
    let im: NativeImage | undefined, tell: (() => void) | null = null, nudge: NodeJS.Timeout | undefined, late: NodeJS.Timeout | undefined;
    const see = (_e: unknown, _d: unknown, shot: NativeImage) => {
      if (im) return; const s = shot.getSize(), z = s.width / W, row = shot.crop({ x: 0, y: Math.floor((H + 2) * z), width: Math.ceil(64 * z), height: 1 }).toBitmap(); let n = 0;
      for (let q = 0; q < 16; q++) if (row[Math.floor((q * 4 + 2) * z) * 4 + 1] > 127) n |= 1 << q;
      if (n === want) { im = shot; tell?.() }
    };
    wc.on('paint', see);
    return {
      got: () => new Promise<NativeImage | undefined>(res => {
        if (im) { res(im); return } tell = () => res(im); late = setTimeout(() => res(undefined), 30000);
        nudge = setInterval(() => { if (!wc.isDestroyed()) wc.invalidate() }, 100); // nada mudou na tela, ou a imagem se perdeu
      }),
      stop: () => { clearInterval(nudge); clearTimeout(late); if (!wc.isDestroyed()) wc.off('paint', see) },
    };
  };
  /** desenha e codifica os quadros [a, b) */
  const renderPart = async (rw: BrowserWindow, idx: number) => {
    const { a, b } = parts[idx], w0 = Math.max(0, a - WARM), wc = rw.webContents, wcId = wc.id;
    // cada clipe de vídeo tem o seu leitor, aberto pouco antes de o clipe entrar e fechado quando sai
    const readers = new Map<string, Promise<{ R: Frames; I: Awaited<ReturnType<typeof probe>>; fl: FlowAsset | null }>>(), winOf = (c: any) => liveSpan(P, c);
    const firstOf = (c: any) => { const [sa, sb] = span(c), f0 = Math.ceil(sa * fps - 1e-4), fLast = Math.max(f0, Math.ceil(sb * fps - 1e-4) - 1); return Math.min(Math.max(w0, f0), fLast) };
    const open = (c: any) => {
      let R = readers.get(c.id); if (R) return R;
      R = (async () => {
        const orig = P.media[c.media].path;
        const useFlow = (process.platform === 'darwin' || process.platform === 'win32' || process.platform === 'linux') && c.type === 'video' && !!c.p?.optFlow && (rate(c) < 1 - 1e-3 || hasRamp(c));
        const fl = useFlow ? await buildFlow(orig, c.srcIn || 0, srcAt(c, c.dur)) : null;
        const file = fl ? fl.path : orig, off = fl ? fl.t0 : 0;
        const info = await probe(file), chipDec = await av1Chip(file, info), mx = (p: string) => Math.max(c.p[p], ...(c.kf?.[p] || []).map((k: any) => k.v)), startF = firstOf(c), left = Math.max(1 / fps, Math.min(span(c)[1], b / fps) - startF / fps);
        const startLt = Math.max(0, startF / fps - c.start), endLt = Math.min(c.dur, Math.max(startLt + 1 / fps, Math.min(span(c)[1], b / fps) - c.start));
        const reader = c.p.freeze
          ? new Frames(file, info, { chip: chipDec, raw: isGraded(c), speed: 1, at: Math.max(0, +c.p.freezeT || 0), dur: 2 / fps, fps, scale: Math.max(mx('w') / info.w, mx('h') / info.h) * Math.max(1, mx('pnZ') || 1) * maxScale(P, c) * k })
          : new Frames(file, info, { chip: chipDec, raw: isGraded(c), speed: rate(c), at: Math.max(0, srcAt(c, startLt) - off), dur: left, fps, scale: Math.max(mx('w') / info.w, mx('h') / info.h) * Math.max(1, mx('pnZ') || 1) * maxScale(P, c) * k, ...(hasRamp(c) ? { ramp: { srcEnd: Math.max(0, srcAt(c, endLt) - off) } } : {}) });
        return { R: reader, I: info, fl };
      })(); R.catch(() => { }) /* aberto antes da hora: quem pede o quadro recebe o erro */; readers.set(c.id, R); return R;
    };
    sessions.set(wcId, async (id, i) => {
      const c = byId.get(id), { R, I, fl } = await open(c), off = fl ? fl.t0 : 0;
      const fi = c.p.freeze ? 0 : R.ramped ? Math.max(0, Math.floor((Math.max(0, srcAt(c, holdLt(c, i / fps, fps)) - off) - R.src0) * R.srcFps + 1e-4)) : Math.max(0, i - firstOf(c));
      // quadro do arquivo que a leitura entrega aqui, para a estabilização usar a correção dele
      const lt = Math.min(c.dur, Math.max(0, (R.ramped ? holdLt(c, i / fps, fps) : (firstOf(c) + fi) / fps - c.start))), src = c.p.freeze ? Math.max(0, +c.p.freezeT || 0) : srcAt(c, lt), ff = I.fps || fps, at = Math.floor((src - off) * ff + 2e-2) / ff + off;
      return { at, w: R.w, h: R.h, yuv: R.yuv && { matrix: I.matrix, full: I.full, rot: I.rot, deep: I.pix.includes('10') }, hdr: I.hdr, data: await R.get(fi) };
    });
    const ff = opts.still ? { code: null as number | null, err: '', closed: Promise.resolve(0), write: async (_: Uint8Array) => { }, finish() { }, kill() { } } : new Pipe(['-y', '-v', 'error', ...vencIn, '-f', 'rawvideo', '-pix_fmt', 'bgra', '-s', `${W}x${H}`, '-r', String(fps), '-i', '-',
      // converte com a matriz BT.709 e etiqueta o arquivo, para as cores não mudarem de um player para outro
      '-vf', `scale=out_color_matrix=bt709:out_range=tv,format=${pix},setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709${vencVf}`, ...venc, ...tags, '-video_track_timescale', String(Math.round(fps * 1000)), partFile(idx)], { bin: encBin! }); procs.add(ff);
    let busy: Promise<void> = Promise.resolve();
    try {
      for (let i = w0; i < b; i++) {
        if (halted() || ff.code !== null) break;
        for (const c of vids) { const w = winOf(c), f = Math.ceil(w[0] * fps - 1e-4); if (f < b && i >= f - 15 && i / fps < w[1]) open(c) }
        // escuta antes de pedir o quadro: ele sai uma vez só da placa de vídeo, sem redesenhos pedidos à toa
        const shot = i < a ? null : catchFrame(wc, i % 65535 + 1);
        try { await page(wc, `window.__seek(${i / fps}, ${i}, ${i + 1 < b ? (i + 1) / fps : -1})`) } catch (e) { shot?.stop(); throw e }
        for (const [id, R] of readers) { const c = byId.get(id); if (i / fps >= winOf(c)[1]) { R.then(r => r.R.close(), () => { }); readers.delete(id) } }
        if (!shot) continue;
        let im: NativeImage | undefined; try { im = await alive(wc, shot.got()) } finally { shot.stop() }
        if (!im) throw new AvantikError('EXP-003', `frame ${i + 1} of ${N}`);
        let d = im.toBitmap(); const s = im.getSize(), z = s.width / W;
        if (z === 1) d = d.subarray(0, W * H * 4); else { im = im.crop({ x: 0, y: 0, width: s.width, height: Math.round(H * z) }); d = im.toBitmap() }
        if (d.length !== W * H * 4) { im = im.resize({ width: W, height: H, quality: 'best' }); d = im.toBitmap() }
        if (d.length !== W * H * 4) throw new AvantikError('EXP-004', `${JSON.stringify(im.getSize())}, expected ${W}x${H}`);
        if (process.env.EDITOR_CRC) { fs.appendFileSync(process.env.EDITOR_CRC, `${i} ${crc32(d)}\n`) }
        if (process.env.EDITOR_RAW?.split(',').slice(1).includes(String(i))) fs.writeFileSync(`${process.env.EDITOR_RAW.split(',')[0]}-${i}.raw`, d);
        if (opts.still) { opts.still(im.getSize().height === H ? im : im.crop({ x: 0, y: 0, width: W, height: H })); break }
        await busy; busy = ff.write(d); // codifica enquanto o próximo quadro é desenhado
        if (++done - sent >= 3) progress(sent = done, total);
      }
      await busy; ff.finish(); if (await ff.closed && !halted()) throw ffError(ff.err, 'EXP-002');
    } finally { procs.delete(ff); sessions.delete(wcId); for (const R of readers.values()) R.then(r => r.R.close(), () => { }) }
  };
  /** elemento desenhado uma vez e posto por cima dos quadros [a, b) do vídeo */
  interface Over { a: number; b: number; x: number; y: number; w: number; h: number; file: string }
  let tags0 = 0;
  /** guarda só as partes da imagem que têm alguma coisa, em faixas: um logo em cima e uma legenda embaixo viram dois arquivos pequenos */
  const cutOut = async (im: NativeImage, name: string): Promise<Omit<Over, 'a' | 'b'>[]> => {
    const s = im.getSize(); if (s.width !== W) throw new AvantikError('EXP-004', `${JSON.stringify(s)}, expected ${W}x${H}`);
    const d = im.toBitmap(), p = d.byteOffset % 4 ? new Uint32Array(d.buffer.slice(d.byteOffset, d.byteOffset + W * H * 4)) : new Uint32Array(d.buffer, d.byteOffset, W * H), out: Omit<Over, 'a' | 'b'>[] = [];
    const GAP = 32, bands: [number, number][] = []; // em pares: a cor do vídeo vale para 2x2 pixels
    for (let y = 0; y < H; y++) { let on = false; for (let i = y * W, e = i + W; i < e; i++) if (p[i]) { on = true; break } if (!on) continue; const l = bands[bands.length - 1]; if (l && y - l[1] < GAP) l[1] = y + 1; else bands.push([y, y + 1]) }
    for (let [y0, y1] of bands) {
      let x0 = W, x1 = 0; for (let y = y0; y < y1; y++) { const o = y * W; for (let x = 0; x < x0; x++) if (p[o + x]) { x0 = x; break } for (let x = W - 1; x >= x1; x--) if (p[o + x]) { x1 = x + 1; break } }
      x0 &= ~1; y0 &= ~1; const w = Math.min(W, x1 + (x1 & 1)) - x0, h = Math.min(H, y1 + (y1 & 1)) - y0, o = Buffer.allocUnsafe(w * h * 4);
      // a janela entrega a cor já multiplicada pela transparência. O overlay do ffmpeg erra 16 níveis nesse modo: aqui ela volta à cor cheia
      for (let y = 0, q = 0; y < h; y++) for (let x = 0, i = ((y0 + y) * W + x0) * 4; x < w; x++, i += 4, q += 4) {
        const A = d[i + 3]; if (A === 255) { o[q] = d[i]; o[q + 1] = d[i + 1]; o[q + 2] = d[i + 2] } else if (A) { const f = 255 / A; o[q] = Math.min(255, d[i] * f + .5); o[q + 1] = Math.min(255, d[i + 1] * f + .5); o[q + 2] = Math.min(255, d[i + 2] * f + .5) } else o[q] = o[q + 1] = o[q + 2] = 0;
        o[q + 3] = A;
      }
      const file = path.join(dir, `${name}-${out.length}.bgra`); await fs.promises.writeFile(file, o); out.push({ x: x0, y: y0, w, h, file });
    }
    return out;
  };
  /** os quadros [a, b) vão do decodificador ao codificador, sem a página. São escolhidos pelos mesmos filtros de `Frames` */
  const encodeDirect = async (idx: number, overs: Over[]) => {
    const { a, b, run } = parts[idx], c = run!.base, file = P.media[c.media!].path, n = b - a; let got = 0;
    try {
      const i = await probe(file), from = srcAt(c, a / fps - c.start), ss = Math.max(0, from - .25);
      const pick = `setpts=PTS-${(from - ss + .001).toFixed(6)}/TB,fps=${fps}:round=up:start_time=0${i.w === W && i.h === H ? '' : `,scale=${W}:${H}:flags=lanczos+accurate_rnd`},format=yuv420p`;
      // sem cortar o que passa do branco do vídeo: quem mostra corta depois de converter, como a página. Cortar só o brilho aqui tinge os realces
      const tag = 'setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709', end = `format=${pix},${tag}`;
      // com elementos por cima a mistura é em RGB, como na página: em YUV o arredondamento puxa a cor, e um realce acima do branco
      // apareceria através de um elemento transparente. O rótulo no vídeo evita que um arquivo sem padrão de cor seja lido como BT.601
      const over = !!overs.length, rgb = ',scale=in_color_matrix=bt709:in_range=tv:out_range=pc:flags=bilinear+accurate_rnd+full_chroma_inp+full_chroma_int,format=gbrp';
      const g = [`[0:V:0]${tag},${pick},tpad=stop=-1:stop_mode=clone${over ? rgb : ''}[v0]`]; overs.forEach((o, k) => {
        g.push(`[${k + 1}:v]format=gbrap[o${k}]`, `[v${k}][o${k}]overlay=x=${o.x}:y=${o.y}:format=gbrp:eof_action=repeat:enable='between(n,${o.a - a},${o.b - a - 1})'[v${k + 1}]`);
      });
      g.push(`[v${overs.length}]${over ? 'scale=out_color_matrix=bt709:out_range=tv,' : ''}${end}[out]`);
      const st = ffmpeg(['-progress', 'pipe:1', '-nostats', '-noautorotate', ...chipIn(i, await av1Chip(file, i)), '-ss', ss.toFixed(6), '-i', file, ...overs.flatMap(o => ['-f', 'rawvideo', '-pix_fmt', 'bgra', '-s', `${o.w}x${o.h}`, '-r', String(fps), '-i', o.file]),
        '-filter_complex', g.join(';'), '-map', '[out]', '-an', '-frames:v', String(n), ...venc, ...tags, '-video_track_timescale', String(Math.round(fps * 1000)), partFile(idx)], 'EXP-002', encBin!);
      st.proc.stdout!.on('data', (d: Buffer) => { const m = [...String(d).matchAll(/frame=\s*(\d+)/g)].pop(); if (!m) return; const f = Math.min(n, +m[1]); done += f - got; got = f; if (done - sent >= 3) progress(sent = done, total) });
      await st.closed; if (!halted() && got !== n) throw new AvantikError('EXP-002', `direct part: ${got} of ${n} frames`);
    } catch (e) { done -= got; throw e }
  };
  /**
   * Caminho direto de um pedaço. Com elementos por cima, anda pelo trecho, desenha cada um só quando muda e divide em pedaços
   * menores. Onde eles mudam quase a cada quadro, a página é mais rápida: esses voltam para a fila sem `run`.
   */
  const directPart = async (idx: number, over: () => Promise<BrowserWindow>) => {
    const { a, b, run } = parts[idx];
    if (!run!.items.length) { await encodeDirect(idx, []); parts[idx].made = true; return }
    const wc = (await over()).webContents, kept: number[] = [];
    try {
      for (let x = a; x < b && !halted();) {
        const top = Math.min(b, x + Math.ceil(fps * 10)), L: Over[] = []; let i = x, y = top, drawn = 0, size = 0, busy = false; await page(wc, `window.__only(${JSON.stringify(run!.items)})`);
        while (i < top && !halted()) {
          const tag = tags0++ % 65535 + 1, shot = catchFrame(wc, tag);
          try {
            const r: { i: number; none: boolean } = await page(wc, `window.__still(${i}, ${top}, ${fps}, ${tag})`), cut = r.i; for (const o of L) if (o.b === top) o.b = cut; if (cut >= top) break;
            if (drawn >= 32 || size > 256e6) { y = r.i; break } // cada imagem fica na memória do ffmpeg até o fim do pedaço
            if (drawn >= 10 && r.i - x < drawn * 2) { busy = true; y = Math.min(top, r.i + Math.ceil(fps)); break }
            i = r.i + 1; if (r.none) continue; drawn++;
            const im = await alive(wc, shot.got()); if (!im) throw new AvantikError('EXP-003', `frame ${r.i + 1} of ${N}`);
            for (const o of await cutOut(im, `o${tag}`)) { L.push({ ...o, a: r.i, b: top }); size += o.w * o.h * 4 }
          } finally { shot.stop() }
        }
        if (halted()) break; const k = parts.push({ a: x, b: y, ...(busy ? {} : { run }), made: !busy }) - 1; kept.push(k);
        for (const o of L) o.b = Math.min(o.b, y);
        if (!busy) await encodeDirect(k, L); for (const o of L) await fs.promises.rm(o.file, { force: true }); x = y;
      }
      parts[idx].off = true;
    } catch (e) { for (const k of kept) { if (parts[k].made && k !== kept[kept.length - 1]) done -= parts[k].b - parts[k].a; parts[k].off = true } throw e }
  };
  /** som: clipes de áudio e vídeos com som, menos os mudos e as pistas mudas */
  const mixSound = async (wc: Electron.WebContents) => {
    const old = P.atracks === undefined, Q = { ...P, vt: P.vt || [], at: P.at || [] }, quiet = (c: any) => { if (c.p?.freeze) return true; for (let u = c; u; u = u.up) if (u.p.mute) return true; const [a, b] = span(c); return b <= a || (!old && marked(Q, c, 'mute')) }, aud: any[] = [];
    for (const c of P.clips) if ((c.type === 'audio' || c.type === 'video') && !quiet(c) && exists(P.media[c.media]) && (await probe(P.media[c.media].path)).audio) aud.push(c);
    if (!aud.length) return null;
    // só um trecho: entra apenas o que soa nele, já cortado no começo dele. Misturar desde o zero fazia a imagem esperar pelo som
    const s0 = Math.round(n0 / fps * 48000), len = Math.round(total / fps * 48000), from = (c: any) => Math.round(span(c)[0] * 1000) * 48 - s0;
    const all = aud.length, later = aud.some(c => from(c) >= len), heardIn = (c: any) => { const [a, b] = span(c); return from(c) < len && from(c) + Math.ceil((b - a + fxTail(c)) * 48000) + 480 > 0 };
    aud.splice(0, all, ...aud.filter(heardIn));
    if (!aud.length) { const f = path.join(dir, 'som.f32'); fs.writeFileSync(f, ''); fs.truncateSync(f, len * 8); return f } // há som no projeto, mas não aqui: silêncio, e não um vídeo sem faixa de som
    const args: string[] = [], fil: string[] = [];
    for (const [i, c] of aud.entries()) {
      // dentro de um aninhado, só entra o trecho que ele mostra
      const [a, b] = span(c), tail = fxTail(c), cut = a > c.start + 1e-6 || b < c.start + c.dur - 1e-6 || tail > 1e-4 ? `atrim=start=${Math.max(0, a - c.start).toFixed(6)}:duration=${(b - a + tail).toFixed(6)},asetpts=PTS-STARTPTS,` : '';
      const at0 = from(c), put = at0 >= 0 ? `adelay=${at0}S|${at0}S` : `atrim=start_sample=${-at0}:end_sample=${len - at0},asetpts=PTS-STARTPTS`, file = await heard(P.media[c.media].path, c.p.voice); // com a voz separada, o arquivo é o que a prévia toca
      if (needsFx(c) || upGain(c) || hasRamp(c)) { // equalizador, compressor, reverberação, distorção, volume animado ou rampa de velocidade: o mesmo grafo da prévia
        const f = path.join(dir, `som-${i}.f32`), fd = fs.openSync(f, 'w');
        sinks.set(wc.id, b => fs.writeSync(fd, b));
        try { await page(wc, `window.__bake(${JSON.stringify(c.id)}, ${JSON.stringify(file)})`) } finally { fs.closeSync(fd); sinks.delete(wc.id) }
        args.push('-f', 'f32le', '-ar', '48000', '-ac', '2', '-i', f); fil.push(`[${i}:a:0]${cut}${put}[a${i}]`); continue;
      }
      // vai direto ao ponto do corte, com meio segundo de folga; em MP3 o salto não é exato, então lê do começo
      const info = await probe(file), at = c.srcIn || 0, ss = info.acodec === 'mp3' ? 0 : Math.max(0, at - .5), v = c.p.vol ?? 1, fi = c.p.fi || 0, fo = c.p.fo || 0, sp = rate(c), src = c.dur * sp;
      const cf = audioCrossfades(P, c);
      const cfIn = cf.inDur > 1e-5 ? `,afade=t=in:st=0:d=${cf.inDur.toFixed(5)}:curve=${cf.inEq ? 'qsin' : 'tri'}` : '';
      const cfOut = cf.outDur > 1e-5 ? `,afade=t=out:st=${Math.max(0, c.dur - cf.outDur).toFixed(5)}:d=${cf.outDur.toFixed(5)}:curve=${cf.outEq ? 'qsin' : 'tri'}` : '';
      if (ss) args.push('-ss', ss.toFixed(6)); args.push('-t', (at - ss + src + .5).toFixed(6), '-vn', '-i', file);
      fil.push(`[${i}:a:0]atrim=start=${(at - ss).toFixed(6)}:duration=${src.toFixed(6)},asetpts=PTS-STARTPTS,${stereo(info)}${channelPanFilter(c.p.chMode)}${tempo(sp, !!c.p.vari)}${sp === 1 ? '' : `,atrim=duration=${c.dur}`},volume=${v}${fi ? `,afade=t=in:st=0:d=${fi}` : ''}${fo ? `,afade=t=out:st=${Math.max(0, c.dur - fo)}:d=${fo}` : ''}${cfIn}${cfOut},${cut}${put}[a${i}]`);
    }
    fil.push(`${aud.map((_, i) => `[a${i}]`).join('')}amix=inputs=${aud.length}:normalize=0:duration=longest${later ? ',apad' : ''}[aout]`);
    const f = path.join(dir, 'som.f32'); await ffmpeg([...args, '-filter_complex', fil.join(';'), '-map', '[aout]', '-f', 'f32le', '-ar', '48000', '-ac', '2', '-t', String(total / fps), f], 'AUD-005').closed;
    if (halted() || !masterOn(P)) return f; const r = await masterFile(f, P.master, halted); mastered = r.info; return r.file;
  };
  try {
    if (!opts.still && !opts.mixOnly && !encBin) throw new AvantikError('EXP-002', 'no video encoder');
    if (opts.still) { await renderPart(await openStage(), 0); return { ok: true } }
    if (opts.mixOnly) { await mixSound((await openStage()).webContents).catch(e => { throw AvantikError.from(e, 'AUD-005') }); return cancelExport ? { ok: false, canceled: true } : { ok: true, master: mastered } }
    const first = await openStage(), sound = mixSound(first.webContents).catch(e => { throw AvantikError.from(e, 'AUD-005') }); sound.catch(() => { }); // o erro aparece no await lá embaixo
    // quem tem som tratado espera a janela: o grafo de áudio usa a mesma página
    if (P.clips.some((c: any) => (c.type === 'audio' || c.type === 'video') && (needsFx(c) || upGain(c) || hasRamp(c)))) await sound;
    let next = 0;
    const worker = async (n: number) => {
      let rw = n ? null : first, ov: BrowserWindow | null = null; const over = async () => ov ||= await openStage(true);
      while (next < parts.length && !halted()) {
        const idx = next++, p = parts[idx]; if (p.made || p.off) continue;
        if (p.run) try { await directPart(idx, over); continue } catch (e) { if (halted()) continue; note(e, 'EXP-002') } // não deu certo: a página desenha o pedaço inteiro
        await renderPart(rw ||= await openStage(), idx);
      }
    };
    const jobs = Array.from({ length: K }, (_, n) => worker(n).catch(e => { stop = true; for (const p of procs) p.kill('SIGKILL'); throw e }));
    const bad = (await Promise.allSettled(jobs)).find(r => r.status === 'rejected') as PromiseRejectedResult | undefined;
    if (cancelExport) return { ok: false, canceled: true };
    if (bad) throw bad.reason;
    const wav = await sound, list = path.join(dir, 'list.txt'), mov = pro || out.toLowerCase().endsWith('.mov');
    if (cancelExport) return { ok: false, canceled: true };
    fs.writeFileSync(list, parts.map((p, i) => ({ p, i })).filter(v => !v.p.off).sort((u, v) => u.p.a - v.p.a).map(v => `file 'p${v.i}${ext}'\n`).join(''));
    await ffmpeg(['-f', 'concat', '-safe', '0', '-i', list, ...(wav ? ['-f', 'f32le', '-ar', '48000', '-ac', '2', '-i', wav, '-map', '0:v', '-map', '1:a', ...(pro ? ['-c:a', 'pcm_s16le'] : ['-c:a', 'aac', '-b:a', ABR[q]])] : ['-map', '0:v']),
      '-c:v', 'copy', ...(codec === 'hevc' ? ['-tag:v', 'hvc1'] : []), ...tags, '-video_track_timescale', String(Math.round(fps * 1000)), '-t', String(total / fps), ...(mov ? [] : ['-movflags', '+faststart']), out], 'EXP-005').closed;
    if (cancelExport) { fs.rmSync(out, { force: true }); return { ok: false, canceled: true } }
    progress(total, total);
    return { ok: true, out, W, H, fps, bytes: fs.statSync(out).size, warn, master: mastered };
  } finally { stop = true; for (const p of procs) p.kill('SIGKILL'); for (const w of wins) { if (!w.isDestroyed()) { sinks.delete(w.webContents.id); w.destroy() } } fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }) }
}

/** um quadro do projeto, como sairia na exportação, em JPEG */
/** o quadro que representa o projeto: a capa, se houver, mesmo que ela não apareça na timeline */
const faceOf = (P: ReturnType<typeof normProject>): [string, number] => P.cover ? [JSON.stringify({ ...P, cover: { ...P.cover, show: true } }), 0] : [JSON.stringify(P), Math.min(5, duration(flat(P)) / 4)];
async function stillOf(json: string, t: number, side: number): Promise<Buffer> {
  const P = JSON.parse(json), f = P.fps || 30, k = Math.min(1, side / Math.max(P.W, P.H)), at = Math.round(t * f) / f; let out: Buffer | null = null;
  await renderVideo(json, '', { size: Math.max(2, Math.round(Math.min(P.W, P.H) * k)), range: [at, at], jobs: 1, codec: 'h264', hw: true, still: im => { out = im.toJPEG(88) } }, () => { });
  if (!out) throw new AvantikError('EXP-003', 'no still image'); return out;
}
/** extrai o quadro atual na resolução do projeto em PNG, sem sobrescrever arquivos existentes */
async function extractFramePng(json: string, t: number, projFile: string | null, name?: string): Promise<{ path: string; name: string; w: number; h: number }> {
  const P = JSON.parse(json), f = P.fps || 30, at = Math.max(0, Math.round(t * f) / f);
  let png: Buffer | null = null, w = P.W || 1920, h = P.H || 1080;
  await renderVideo(json, '', { range: [at, at], jobs: 1, codec: 'h264', hw: true, still: im => { const s = im.getSize(); w = s.width || w; h = s.height || h; png = im.toPNG() } }, () => { });
  if (!png) throw new AvantikError('EXP-003', 'no still image');
  const near = projFile && fs.existsSync(path.dirname(projFile)) ? path.dirname(projFile) : '';
  const dir = near || path.join(app.getPath('userData'), 'Frames');
  fs.mkdirSync(dir, { recursive: true });
  const tot = Math.floor(at), mm = String(Math.floor(tot / 60)).padStart(2, '0'), ss = String(tot % 60).padStart(2, '0'), ff = String(Math.round((at - tot) * f)).padStart(2, '0');
  const out = freeName(dir, cleanName(name || '') || `Frame ${mm}-${ss}-${ff}`, 'png');
  fs.writeFileSync(out, png);
  return { path: out, name: path.basename(out), w, h };
}

// ---------- linha de comando: electron . --render projeto.json saida.mp4
//   [--transparent] [--row N] [--size 2160] [--fps 60] [--quality baixa|media|alta|maxima] [--codec h264|hevc|prores|prores4444] [--hw] [--range 10,15] [--jobs 4]
// o que ninguém tratou: registra e avisa na janela, em vez da caixa crua do Electron
process.on('uncaughtException', x => { const e = note(x, 'APP-001', 'error'); console.error(x); if (win && !win.isDestroyed()) win.webContents.send('fault', e.toFault()) });
process.on('unhandledRejection', x => { const e = note(x, 'APP-001', 'error'); console.error(x); if (win && !win.isDestroyed()) win.webContents.send('fault', e.toFault()) });
app.on('child-process-gone', (_e, d) => { if (d.reason !== 'clean-exit' && d.reason !== 'killed') note(`${d.type} process: ${d.reason}, exit code ${d.exitCode}`, 'APP-001') }); // o Chromium reabre sozinho
const argv = process.argv;
const ri = argv.indexOf('--render');
if (ri >= 0) {
  app.whenReady().then(async () => {
    const [inp, out] = [argv[ri + 1], argv[ri + 2]];
    const arg = (k: string) => argv.includes('--' + k) ? argv[argv.indexOf('--' + k) + 1] : undefined, num = (k: string) => arg(k) === undefined ? undefined : +arg(k)!;
    const o: any = { row: num('row'), size: num('size'), fps: num('fps'), quality: arg('quality'), codec: arg('codec'), hw: argv.includes('--hw'), transparent: argv.includes('--transparent') || undefined, jobs: num('jobs'), range: arg('range')?.split(',').map(Number) };
    const t0 = Date.now();
    let text = ''; try { text = fs.readFileSync(inp, 'utf8') } catch (e) { throw AvantikError.from(e, 'PRJ-003', inp) }
    const r = await renderVideo(text, path.resolve(out), o, (f, n) => process.stdout.write(`\rquadro ${f}/${n}`));
    console.log('\n', JSON.stringify(r), ((Date.now() - t0) / 1000).toFixed(1) + 's');
    app.exit(r.ok ? 0 : 1);
  }).catch(x => { const e = note(x, 'EXP-002', 'error'); console.log(`\n${e.code} ${e.title}${e.about ? ': ' + e.about : ''}\n${e.text} ${e.hint}${e.detail ? '\n' + e.detail : ''}`); app.exit(1) });
  app.on('window-all-closed', () => { });
} else {
  if (process.platform !== 'darwin' && !process.env.EDITOR_TEST) {
    const openedProj = (args: string[]) => {
      for (const a of args) {
        if (!a || a.startsWith('-') || !/\.(json|avntk)$/i.test(a) || /\.autosave\.json$/i.test(a)) continue;
        const f = path.resolve(a);
        if (f.includes(`${path.sep}node_modules${path.sep}`)) continue;
        try { if (fs.existsSync(f) && fs.statSync(f).isFile()) return f } catch { /* ignora argumento que não é arquivo */ }
      }
      return null;
    };
    if (!app.requestSingleInstanceLock()) app.exit(0);
    app.on('second-instance', (_e, cmd) => {
      const f = openedProj(cmd);
      if (f) openFile(f);
      else if (win) { if (win.isMinimized()) win.restore(); win.focus() }
    });
    const first = openedProj(process.argv);
    if (first) pending = first;
  }
  app.whenReady().then(() => { startLog(); startRun(); try { cleanCache(); cleanMattes(); cleanVoices(); cleanFlows() } catch (e) { note(e, 'APP-008') } initLibrary(); buildMenu(); createWindow(); initMcp(() => win, stillOf, projectsDir); initWhisper(() => win) });
  app.on('window-all-closed', () => app.quit());
  app.on('activate', () => { if (!win) createWindow() });
}
