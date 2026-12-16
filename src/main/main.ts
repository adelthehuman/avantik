// Processo principal do Electron: janela, menus, diálogos de arquivo e exportação de vídeo.
import { app, BrowserWindow, Menu, dialog, ipcMain, shell, NativeImage } from 'electron';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { crc32 } from 'node:zlib';
import { FFMPEG, softFFmpeg, probe, playable, poster, thumbs, image, cleanCache, Frames, Pipe, pcm, stereo, track, sound, readAt, hdrLut } from './media';
import { needsFx } from '../engine/audio';
import { isGraded } from '../engine/grade';

// O decodificador do macOS clareia os meios-tons dos vídeos (gama 1.96 da Apple) e o arquivo exportado
// sairia diferente do original. Por software, cada tom sai igual ao que entrou.

// O Chromium reserva só 512 MB para as camadas da janela. Passando disso ele deixa de desenhar pedaços da interface;
// num editor, com vídeo, 3D e motion blur em tela Retina, o limite acompanha a memória do Mac.
app.commandLine.appendSwitch('force-gpu-mem-available-mb', String(Math.round(Math.min(4096, Math.max(1024, os.totalmem() / 2 ** 20 / 5)))));

const DIST = __dirname;
const ROOT = path.join(DIST, '..');
let win: BrowserWindow | null = null;
let cancelExport = false;

function createWindow() {
  win = new BrowserWindow({
    width: 1480, height: 920, minWidth: 900, minHeight: 600, backgroundColor: '#0d0d10', title: 'Avantik',
    show: !process.env.EDITOR_TEST, // testes automáticos rodam sem aparecer na tela
    webPreferences: { preload: path.join(DIST, 'preload.js'), contextIsolation: true, sandbox: false, offscreen: !!process.env.EDITOR_TEST },
  });
  win.loadFile(path.join(DIST, 'editor.html'));
  // a lista de fontes do sistema só é liberada com um gesto do usuário; daqui ela conta como gesto
  win.webContents.on('did-finish-load', () => { win?.webContents.executeJavaScript('window.__fonts && window.__fonts()', true).catch(() => { }) });
  win.on('closed', () => { win = null });
}

const send = (cmd: string) => win?.webContents.send('menu', cmd);
const NAME = 'Avantik';
function buildMenu() {
  const T: Electron.MenuItemConstructorOptions[] = [
    { label: NAME, submenu: [{ role: 'about', label: 'About ' + NAME }, { type: 'separator' }, { role: 'services', label: 'Services' }, { type: 'separator' }, { role: 'hide', label: 'Hide ' + NAME }, { role: 'hideOthers', label: 'Hide Others' }, { role: 'unhide', label: 'Show All' }, { type: 'separator' }, { role: 'quit', label: 'Quit ' + NAME }] },
    { label: 'File', submenu: [
      { label: 'New Project', accelerator: 'CmdOrCtrl+N', click: () => send('new') },
      { label: 'Open…', accelerator: 'CmdOrCtrl+O', click: () => send('open') },
      { label: 'Open Recent', submenu: recents().filter(r => r.ok).map(r => ({ label: r.name, click: () => openFile(r.path) })) },
      { label: 'Save', accelerator: 'CmdOrCtrl+S', click: () => send('save') },
      { label: 'Save As…', accelerator: 'CmdOrCtrl+Shift+S', click: () => send('saveAs') },
      { type: 'separator' },
      { label: 'Import Media…', accelerator: 'CmdOrCtrl+I', click: () => send('import') },
      { label: 'Import SVG as Shape…', click: () => send('svg') },
      { label: 'Import CSV Spreadsheet…', click: () => send('csv') },
      { label: 'Import Font…', click: () => send('font') },
      { type: 'separator' },
      { label: 'Export Video…', accelerator: 'CmdOrCtrl+E', click: () => send('exportVideo') },
      { label: 'Export Captions (.txt, .srt)…', click: () => send('exportCaptions') },
      { type: 'separator' },
      { label: 'Example: Watch, Laptop and Controller', click: () => send('demo') },
    ] },
    { label: 'Edit', submenu: [
      { label: 'Undo', accelerator: 'CmdOrCtrl+Z', click: () => send('undo') },
      { label: 'Redo', accelerator: 'CmdOrCtrl+Shift+Z', click: () => send('redo') },
      { type: 'separator' }, { role: 'cut', label: 'Cut' }, { role: 'copy', label: 'Copy' }, { role: 'paste', label: 'Paste' }, { label: 'Select All', accelerator: 'CmdOrCtrl+A', click: () => send('selectAll') },
      { type: 'separator' },
      { label: 'Duplicate Clip', accelerator: 'CmdOrCtrl+D', click: () => send('dup') },
    ] },
    { label: 'View', submenu: [{ role: 'reload' }, { role: 'toggleDevTools' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
    { role: 'windowMenu' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(T));
}

// ---------- abrir projeto pelo Finder ou pelo Terminal ----------
let pending: string | null = null;
const openFile = (file: string) => {
  pending = file;
  if (win && !win.webContents.isLoading()) { win.webContents.send('openPending'); win.focus() } else if (!win && app.isReady()) createWindow();
};
app.on('open-file', (e, file) => { e.preventDefault(); openFile(file) });
ipcMain.handle('pending', () => { const f = pending; pending = null; return f && fs.existsSync(f) ? { path: f, text: fs.readFileSync(f, 'utf8') } : null });
/** cópia do projeto que estava aberto com mudanças não salvas */
ipcMain.handle('backup', (_e, text: string) => { const d = path.join(app.getPath('userData'), 'Copias'); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, new Date().toISOString().replace(/[:.]/g, '-') + '.json'), text) });

// ---------- salvamento automático em disco e recuperação ----------
/** nome.autosave.json, ao lado do projeto; projetos sem nome ficam na pasta de dados do app */
const autoFile = (f: string | null) => f ? f.replace(/\.json$/i, '') + '.autosave.json' : path.join(app.getPath('userData'), 'untitled.autosave.json');
/** marca de "app aberto": some ao sair normalmente, então encontrá-la na abertura quer dizer que o app caiu */
const runFile = () => path.join(app.getPath('userData'), 'running.json');
let crash: { file: string | null } | null = null, mine = false;
const markRun = (file: string | null) => { if (mine) try { fs.writeFileSync(runFile(), JSON.stringify({ pid: process.pid, file })) } catch { } };
function startRun() {
  let r: any = null; try { r = JSON.parse(fs.readFileSync(runFile(), 'utf8')) } catch { }
  if (r) { let who = ''; try { who = execFileSync('/bin/ps', ['-p', String(+r.pid), '-o', 'comm='], { encoding: 'utf8' }).trim() } catch { } if (path.basename(who) === path.basename(process.execPath) && +r.pid !== process.pid) return; crash = { file: r.file || null } } // outra janela do app aberta não é queda
  mine = true; markRun(crash?.file || null);
}
app.on('will-quit', () => { if (mine) fs.rmSync(runFile(), { force: true }) });
ipcMain.handle('crashed', () => { const c = crash; crash = null; return c });
ipcMain.handle('current', (_e, file: string | null) => markRun(file));
ipcMain.handle('autosave', (_e, file: string | null, text: string) => {
  const f = autoFile(file), tmp = f + '.tmp'; try { fs.writeFileSync(tmp, text); fs.renameSync(tmp, f); return true } catch { fs.rmSync(tmp, { force: true }); return false } // troca de uma vez: uma queda no meio não deixa arquivo pela metade
});
ipcMain.handle('dropAutosave', (_e, file: string | null) => fs.rmSync(autoFile(file), { force: true }));
ipcMain.handle('readAutosave', (_e, file: string | null) => { const f = autoFile(file); try { return { text: fs.readFileSync(f, 'utf8'), at: fs.statSync(f).mtimeMs, saved: file && fs.existsSync(file) ? fs.statSync(file).mtimeMs : 0 } } catch { return null } });

// ---------- pasta de projetos e recentes ----------
/** a pasta "projects" ao lado do app (ou do código); sem ela, Documentos */
function projectsDir() {
  for (const d of [path.resolve(process.execPath, '../../../../projects'), path.join(ROOT, 'projects')]) if (fs.existsSync(d)) return d;
  return app.getPath('documents');
}
const projectFiles = () => { try { return fs.readdirSync(projectsDir(), { withFileTypes: true }).flatMap(d => { const p = path.join(projectsDir(), d.name); return d.isDirectory() ? fs.readdirSync(p).map(f => path.join(p, f)) : [p] }).filter(f => f.endsWith('.json') && !f.endsWith('.autosave.json')) } catch { return [] } };
const recFile = () => path.join(app.getPath('userData'), 'recentes.json');
type Recent = { path: string; at: number };
function recList(): Recent[] {
  try { return JSON.parse(fs.readFileSync(recFile(), 'utf8')) } catch { }
  return projectFiles().map(p => ({ path: p, at: fs.statSync(p).mtimeMs })).sort((a, b) => b.at - a.at).slice(0, 10); // primeira vez: os que já existem na pasta
}
const recents = () => recList().map(r => ({ ...r, name: path.basename(r.path).replace(/(\.anim)?\.json$/, ''), dir: path.dirname(r.path).replace(os.homedir(), '~'), ok: fs.existsSync(r.path) }));
function addRecent(p: string) { fs.writeFileSync(recFile(), JSON.stringify([{ path: p, at: Date.now() }, ...recList().filter(r => r.path !== p)].slice(0, 10))); buildMenu() }
ipcMain.handle('recents', recents);
ipcMain.handle('addRecent', (_e, p: string) => addRecent(p));
ipcMain.handle('readProject', (_e, p: string) => fs.existsSync(p) ? { path: p, text: fs.readFileSync(p, 'utf8'), at: fs.statSync(p).mtimeMs } : null);
/** o projeto mudou de pasta? procura o mesmo arquivo na pasta de projetos */
ipcMain.handle('findProject', (_e, p: string) => fs.existsSync(p) ? p : projectFiles().find(f => path.basename(f) === path.basename(p)) || null);
/** mídias que sumiram do lugar, mas estão ao lado do projeto: devolve o caminho novo de cada uma */
ipcMain.handle('relink', (_e, file: string | null, paths: string[]) => { const o: Record<string, string> = {}; if (file) for (const p of paths) if (!fs.existsSync(p)) { const n = path.join(path.dirname(file), path.basename(p)); if (fs.existsSync(n)) o[p] = n } return o });

// ---------- arquivos ----------
ipcMain.handle('openProject', async () => {
  const r = await dialog.showOpenDialog(win!, { defaultPath: projectsDir(), filters: [{ name: 'Project', extensions: ['json'] }], properties: ['openFile'] });
  if (r.canceled || !r.filePaths[0]) return null;
  return { path: r.filePaths[0], text: fs.readFileSync(r.filePaths[0], 'utf8') };
});
ipcMain.handle('saveText', async (_e, name: string, text: string) => {
  const ext = path.extname(name).slice(1), r = await dialog.showSaveDialog(win!, { defaultPath: path.isAbsolute(name) ? name : path.join(projectsDir(), name), filters: [{ name: ext.toUpperCase(), extensions: [ext] }] });
  if (r.canceled || !r.filePath) return null; fs.writeFileSync(r.filePath, text); return r.filePath;
});
ipcMain.handle('saveProject', async (_e, file: string | null, text: string) => {
  if (!file) {
    const r = await dialog.showSaveDialog(win!, { defaultPath: path.join(projectsDir(), 'project.json'), filters: [{ name: 'Project', extensions: ['json'] }] });
    if (r.canceled || !r.filePath) return null; file = r.filePath;
  }
  fs.writeFileSync(file, text); return file;
});
const VIDEO = ['mp4', 'mov', 'm4v', 'webm', 'mkv', 'avi', 'mts', 'm2ts', 'ts', 'wmv', 'flv', 'f4v', 'mpg', 'mpeg', 'vob', 'mxf', '3gp', '3g2', 'ogv', 'hevc', 'h264', '264', '265', 'dv', 'asf', 'rm', 'rmvb', 'y4m', 'divx'];
const AUDIO = ['mp3', 'wav', 'm4a', 'aac', 'ogg', 'oga', 'opus', 'flac', 'aif', 'aiff', 'aifc', 'caf', 'wma', 'ac3', 'eac3', 'amr', 'm4b', 'mka', 'ape', 'dts'];
const IMAGE = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'avif', 'bmp', 'heic', 'heif', 'tif', 'tiff', 'psd', 'dng', 'cr2', 'cr3', 'nef', 'arw', 'raf', 'orf', 'rw2', 'jp2', 'tga', 'exr'];
ipcMain.handle('importMedia', async () => {
  const r = await dialog.showOpenDialog(win!, { properties: ['openFile', 'multiSelections'], filters: [{ name: 'Media', extensions: [...VIDEO, ...AUDIO, ...IMAGE] }, { name: 'All Files', extensions: ['*'] }] });
  return r.canceled ? [] : Promise.all(r.filePaths.map(kindOf));
});
ipcMain.handle('classify', (_e, paths: string[]) => Promise.all(paths.map(kindOf)));
async function kindOf(p: string) {
  const ext = path.extname(p).slice(1).toLowerCase();
  let kind: string | null = IMAGE.includes(ext) ? 'image' : ext === 'json' ? 'project' : ext === 'csv' ? 'csv' : ext === 'cube' ? 'lut' : ['ttf', 'otf', 'woff', 'woff2'].includes(ext) ? 'font' : null;
  // para o resto quem decide é o conteúdo, não a extensão (um .mp4 pode ser só som)
  if (!kind) try { const i = await probe(p); kind = i.video ? 'video' : i.audio ? 'audio' : null } catch { }
  return { path: p, name: path.basename(p), kind };
}
ipcMain.handle('openCSV', async () => {
  const r = await dialog.showOpenDialog(win!, { properties: ['openFile'], filters: [{ name: 'CSV Spreadsheet', extensions: ['csv', 'txt'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  return { path: r.filePaths[0], name: path.basename(r.filePaths[0]), text: fs.readFileSync(r.filePaths[0], 'utf8') };
});
ipcMain.handle('readText', (_e, p: string) => fs.readFileSync(p, 'utf8'));
ipcMain.handle('importFont', async () => {
  const r = await dialog.showOpenDialog(win!, { properties: ['openFile', 'multiSelections'], filters: [{ name: 'Fonts', extensions: ['ttf', 'otf', 'woff', 'woff2'] }] });
  return r.canceled ? [] : r.filePaths.map(p => ({ path: p, family: path.basename(p).replace(/\.(ttf|otf|woff2?)$/i, '').replace(/[-_]+/g, ' ') }));
});
ipcMain.handle('example', (_e, name: string) => fs.readFileSync([path.join(ROOT, 'examples', path.basename(name)), path.join(ROOT, 'projects', path.parse(name).name, path.basename(name))].find(f => fs.existsSync(f))!, 'utf8'));
ipcMain.handle('reveal', (_e, p: string) => shell.showItemInFolder(p));

/** forma de onda: 100 picos por segundo, normalizados de 0 a 1 */
ipcMain.handle('peaks', async (_e, file: string) => new Promise<number[]>(res => {
  const ff = spawn(FFMPEG, ['-v', 'error', '-i', file, '-ac', '1', '-ar', '4000', '-f', 's16le', '-']);
  const chunks: Buffer[] = [];
  ff.stdout.on('data', d => chunks.push(d));
  ff.on('error', () => res([]));
  ff.on('close', () => {
    const b = Buffer.concat(chunks), n = Math.floor(b.length / 2), per = 40, out: number[] = [];
    for (let i = 0; i < n; i += per) { let m = 0; for (let j = i; j < Math.min(n, i + per); j++) m = Math.max(m, Math.abs(b.readInt16LE(j * 2))); out.push(+(m / 32768).toFixed(3)) }
    res(out);
  });
}));

const tryIt = async (f: () => Promise<any>) => { try { return await f() } catch (e: any) { return { error: String(e?.message || e) } } };
ipcMain.handle('info', (_e, file: string) => tryIt(() => probe(file)));
ipcMain.handle('poster', (_e, file: string) => poster(file));
ipcMain.handle('thumbs', (_e, file: string) => thumbs(file));
ipcMain.handle('image', (_e, file: string) => tryIt(async () => ({ path: await image(file) })));
/** caminho que a prévia consegue tocar; avisa o andamento quando precisa criar um proxy */
ipcMain.handle('prepare', (e, file: string, o: any = {}) => tryIt(async () => ({ path: await playable(file, p => { if (!e.sender.isDestroyed()) e.sender.send('prepareProgress', file, p) }, o) })));
/** dá para codificar sem o chip? */
ipcMain.handle('softEncode', () => !!softFFmpeg());
ipcMain.handle('track', (_e, file: string) => track(file).catch(() => null));
ipcMain.handle('sound', (_e, file: string) => tryIt(async () => ({ path: await sound(file) })));
ipcMain.handle('readAt', (_e, file: string, off: number, len: number) => readAt(file, off, len));
ipcMain.handle('hdrLut', (_e, k: 'hlg' | 'pq') => hdrLut(k));
ipcMain.handle('openLUT', async () => { const r = await dialog.showOpenDialog(win!, { filters: [{ name: 'LUT', extensions: ['cube'] }], properties: ['openFile', 'multiSelections'] }); return r.canceled ? [] : r.filePaths });

ipcMain.handle('openSVG', async () => {
  const r = await dialog.showOpenDialog(win!, { properties: ['openFile'], filters: [{ name: 'SVG Drawing', extensions: ['svg'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  return { name: path.basename(r.filePaths[0], '.svg'), text: fs.readFileSync(r.filePaths[0], 'utf8') };
});

ipcMain.handle('chooseOut', async (_e, ext: string, perRow: boolean) => {
  if (perRow) {
    const r = await dialog.showOpenDialog(win!, { title: 'Folder for the videos', properties: ['openDirectory', 'createDirectory'] });
    return r.canceled ? null : r.filePaths[0];
  }
  const r = await dialog.showSaveDialog(win!, { defaultPath: 'animation.' + ext, filters: [{ name: 'Video', extensions: [ext] }] });
  return r.canceled ? null : r.filePath;
});
ipcMain.handle('cancelExport', () => { cancelExport = true });
ipcMain.handle('exportVideo', async (e, json: string, out: string, opts: ExportOpts) => {
  cancelExport = false;
  return renderVideo(json, out, opts, (f, n) => e.sender.send('exportProgress', f, n));
});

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
  /** janelas desenhando ao mesmo tempo; vazio = automático */ jobs?: number;
}
const clampN = (v: number, m: number) => Math.max(0, Math.min(m, v));
const CRF: Record<string, Record<string, number>> = { h264: { baixa: 28, media: 23, alta: 18, maxima: 13 }, hevc: { baixa: 30, media: 26, alta: 21, maxima: 16 } };
const VTQ: Record<string, number> = { baixa: 40, media: 55, alta: 68, maxima: 82 };
const ABR: Record<string, string> = { baixa: '128k', media: '192k', alta: '256k', maxima: '320k' };

ipcMain.handle('pcm', (_e, file: string, at: number, dur: number) => pcm(file, at, dur));
const sinks = new Map<number, (b: Uint8Array) => void>();
ipcMain.handle('baked', (e, b: Uint8Array) => sinks.get(e.sender.id)?.(b));
/** quanto o clipe chega a crescer na tela, contando os pais (para ler o vídeo no tamanho certo) */
function maxScale(P: any, c: any): number {
  const mx = (p: string) => Math.max(...(c.kf?.[p]?.length ? c.kf[p].map((k: any) => Math.abs(k.v)) : [Math.abs(c.p[p] ?? 1)])), par = c.parent && P.clips.find((o: any) => o.id === c.parent);
  // em 3D, o que se aproxima da câmera também cresce
  const top = par || c, pp = Math.max(60, top.p.persp || 1400), mz = Math.max(c.p.z || 0, ...(c.kf?.z || []).map((k: any) => k.v)), near = Math.min(4, pp / Math.max(pp / 4, pp - mz));
  return near * mx('scale') * (par && par !== c ? maxScale(P, par) : 1);
}
const sessions = new Map<number, (id: string, i: number) => Promise<any>>();
ipcMain.handle('frame', (e, id: string, i: number) => sessions.get(e.sender.id)?.(id, i));
/** quadros desenhados antes de cada trecho, para ele começar igual a uma exportação corrida */
const WARM = 6;
let exportN = 0;
/**
 * Divide o vídeo em trechos e desenha vários ao mesmo tempo, cada um com a sua janela, os seus leitores e o seu codificador.
 * O som é mixado em paralelo. No fim, tudo é juntado sem recodificar a imagem.
 */
export async function renderVideo(json: string, out: string, opts: ExportOpts, progress: (f: number, n: number) => void) {
  const J = JSON.parse(json);
  const P = J.proj ? { ...J.proj, media: { ...(J.media || {}), ...(J.proj.media || {}) } } : { ...J, media: J.media || {} };
  const exists = (m: any) => !!m?.path && fs.existsSync(m.path);
  const missing = [...new Set(P.clips.filter((c: any) => c.media && !exists(P.media[c.media]) && P.media[c.media]?.path).map((c: any) => P.media[c.media].path))];
  for (const c of P.clips) if (c.p.lut) { const L = P.luts?.[c.p.lut]; if (L && !fs.existsSync(L.path)) missing.push(L.path) }
  if (missing.length) return { ok: false, error: 'Not found: ' + missing.join(', ') };
  for (const m of Object.values(P.media) as any[]) if (m.kind === 'image' && exists(m)) m.play = await image(m.path);
  json = JSON.stringify(P);
  const codec = opts.codec || (opts.transparent ? 'prores4444' : 'h264'), q = opts.quality || 'alta', pro = codec.startsWith('prores');
  const transparent = codec === 'prores4444' && opts.transparent !== false;
  const fps = opts.fps || P.fps || 30, T = Math.max(1, ...P.clips.map((c: any) => c.start + c.dur));
  const N = Math.max(1, Math.round(T * fps)), n0 = opts.range ? clampN(Math.round(opts.range[0] * fps), N - 1) : 0, n1 = opts.range ? Math.max(n0 + 1, clampN(Math.round(opts.range[1] * fps), N)) : N, total = n1 - n0;
  const k = opts.size ? opts.size / Math.min(P.W, P.H) : 1, even = (v: number) => Math.max(2, Math.round(v / 2) * 2);
  const W = even(P.W * k), H = even(P.H * k);
  const byId = new Map<string, any>(P.clips.map((c: any) => [c.id, c])), vids = P.clips.filter((c: any) => c.type === 'video' && exists(P.media[c.media]));

  // quantas janelas ao mesmo tempo: pelos núcleos, pela memória e pelo tamanho do quadro
  const cores = os.cpus().length, big = W * H > 4.5e6;
  const K = Math.max(1, Math.min(opts.jobs || Math.min(big ? 2 : 4, Math.floor(cores / 2), Math.floor(os.totalmem() / 3e9)), Math.ceil(total / (fps * 1.5))));
  const len = Math.max(Math.ceil(fps * 2), Math.ceil(total / (K * 4))), parts: [number, number][] = [];
  if (K === 1) parts.push([n0, n1]); else for (let a = n0; a < n1; a += len) parts.push([a, Math.min(n1, a + len)]);
  if (parts.length > 1 && parts[parts.length - 1][1] - parts[parts.length - 1][0] < fps) { const l = parts.pop()!; parts[parts.length - 1][1] = l[1] }

  const dir = path.join(app.getPath('temp'), `export-${process.pid}-${++exportN}`); fs.mkdirSync(dir, { recursive: true });
  const procs = new Set<{ kill: (s?: any) => any }>(), wins: BrowserWindow[] = [];
  let stop = false, done = 0, sent = 0;
  const halted = () => stop || cancelExport;
  const chip = !!opts.hw || !softFFmpeg(); // sem x264 e x265 por perto, o chip faz o trabalho
  const ffmpeg = (args: string[]) => {
    const proc = spawn(FFMPEG, ['-y', '-v', 'error', ...args]), st = { proc, err: '', dead: false, closed: null as unknown as Promise<void> }; procs.add(proc);
    proc.stderr!.on('data', d => st.err += d); proc.stdin!.on('error', () => { }); // o erro de verdade chega pelo stderr
    st.closed = new Promise<void>((res, rej) => { const end = (c: number) => { st.dead = true; procs.delete(proc); if (c && !halted()) rej(new Error(st.err.slice(-800) || 'ffmpeg failed')); else res() }; proc.on('error', e => { st.err += e.message; end(1) }); proc.on('close', c => end(c ?? 1)) });
    st.closed.catch(() => { }); return st;
  };
  const venc: string[] = pro ? ['-c:v', 'prores_ks', '-profile:v', codec === 'prores4444' ? '4444' : q === 'baixa' ? 'lt' : q === 'media' ? 'standard' : 'hq', '-vendor', 'apl0']
    : chip ? ['-c:v', codec + '_videotoolbox', '-q:v', String(VTQ[q])]
      : ['-c:v', codec === 'hevc' ? 'libx265' : 'libx264', '-crf', String(CRF[codec][q]), '-preset', q === 'maxima' ? 'slow' : 'medium', ...(codec === 'hevc' ? ['-x265-params', 'log-level=error'] : [])];
  if (codec === 'hevc') venc.push('-tag:v', 'hvc1');
  const tags = ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv'], pix = codec === 'prores4444' ? 'yuva444p10le' : codec === 'prores' ? 'yuv422p10le' : 'yuv420p';
  const ext = pro ? '.mov' : '.mp4', partFile = (i: number) => path.join(dir, `p${i}${ext}`);

  /** janela escondida com o projeto montado */
  const openStage = async () => {
    const rw = new BrowserWindow({
      show: false, width: W, height: H, useContentSize: true, frame: false, enableLargerThanScreen: true,
      transparent, backgroundColor: transparent ? '#00000000' : '#000000',
      webPreferences: { preload: path.join(DIST, 'preload.js'), offscreen: true, contextIsolation: true, sandbox: false, backgroundThrottling: false },
    });
    wins.push(rw); rw.setContentSize(W, H + 4); // 4 linhas a mais embaixo: o marcador de quadro, cortado fora do vídeo
    rw.webContents.setFrameRate(240); // o relógio não segura a exportação: quem garante o quadro certo é o marcador
    await rw.loadFile(path.join(DIST, 'render.html'));
    await rw.webContents.executeJavaScript(`window.__init(${JSON.stringify(json)}, ${opts.row ?? 'undefined'}, ${transparent}, ${W / P.W}, ${H / P.H}, ${fps})`);
    return rw;
  };
  /** desenha e codifica os quadros [a, b) */
  const renderPart = async (rw: BrowserWindow, idx: number) => {
    const [a, b] = parts[idx], w0 = Math.max(0, a - WARM), wc = rw.webContents, wcId = wc.id;
    // cada clipe de vídeo tem o seu leitor, aberto pouco antes de o clipe entrar e fechado quando sai
    const readers = new Map<string, Promise<Frames>>(), firstOf = (c: any) => Math.max(w0, Math.ceil(c.start * fps - 1e-4));
    const open = (c: any) => {
      let R = readers.get(c.id); if (R) return R;
      R = (async () => {
        const file = P.media[c.media].path, info = await probe(file), mx = (p: string) => Math.max(c.p[p], ...(c.kf?.[p] || []).map((k: any) => k.v)), left = Math.min(c.dur, b / fps - c.start) - Math.max(0, firstOf(c) / fps - c.start);
        return new Frames(file, info, { raw: isGraded(c), at: (c.srcIn || 0) + Math.max(0, firstOf(c) / fps - c.start), dur: Math.max(1 / fps, left), fps, scale: Math.max(mx('w') / info.w, mx('h') / info.h) * maxScale(P, c) * k });
      })(); R.catch(() => { }); readers.set(c.id, R); return R;
    };
    sessions.set(wcId, async (id, i) => { const c = byId.get(id), R = await open(c), I = await probe(P.media[c.media].path); return { w: R.w, h: R.h, yuv: R.yuv && { matrix: I.matrix, full: I.full, rot: I.rot, deep: I.pix.includes('10') }, hdr: I.hdr, data: await R.get(i - firstOf(c)) } });
    const ff = new Pipe(['-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'bgra', '-s', `${W}x${H}`, '-r', String(fps), '-i', '-',
      // converte com a matriz BT.709 e etiqueta o arquivo, para as cores não mudarem de um player para outro
      '-vf', `scale=out_color_matrix=bt709:out_range=tv,format=${pix},setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709`, ...venc, ...tags, '-video_track_timescale', String(Math.round(fps * 1000)), partFile(idx)], { bin: pro || chip ? FFMPEG : softFFmpeg()! }); procs.add(ff);
    let busy: Promise<void> = Promise.resolve();
    try {
      for (let i = w0; i < b; i++) {
        if (halted() || ff.code !== null) break;
        for (const c of vids) { const f = firstOf(c); if (f < b && i >= f - 15 && i / fps < c.start + c.dur) open(c) }
        await wc.executeJavaScript(`window.__seek(${i / fps}, ${i})`);
        for (const [id, R] of readers) { const c = byId.get(id); if (i / fps >= c.start + c.dur) { R.then(r => r.close(), () => { }); readers.delete(id) } }
        if (i < a) continue;
        // a captura pode chegar com a imagem de um instante antes: só vale quando o marcador mostra este quadro
        let im: NativeImage | undefined, d!: Buffer, ok = false;
        for (const t0 = Date.now(); !ok && Date.now() - t0 < 30000;) {
          if (im) await new Promise(r => setTimeout(r, 2));
          const shot = im = await new Promise<NativeImage>(res => { wc.once('paint', (_e, _d, im) => res(im)); wc.invalidate() }); d = shot.toBitmap();
          const s = shot.getSize(), z = s.width / W, y = Math.floor((H + 2) * z); let n = 0;
          for (let q = 0; q < 16; q++) if (d[(y * s.width + Math.floor((q * 4 + 2) * z)) * 4 + 1] > 127) n |= 1 << q;
          ok = n === i % 65535 + 1;
        }
        if (!ok || !im) throw new Error(`frame ${i + 1} was not ready in time`);
        const s = im.getSize(), z = s.width / W;
        if (z === 1) d = d.subarray(0, W * H * 4); else { im = im.crop({ x: 0, y: 0, width: s.width, height: Math.round(H * z) }); d = im.toBitmap() }
        if (d.length !== W * H * 4) { im = im.resize({ width: W, height: H, quality: 'best' }); d = im.toBitmap() }
        if (d.length !== W * H * 4) throw new Error(`unexpected frame size: ${JSON.stringify(im.getSize())}, expected ${W}x${H}`);
        if (process.env.EDITOR_CRC) { fs.appendFileSync(process.env.EDITOR_CRC, `${i} ${crc32(d)}\n`) }
        if (process.env.EDITOR_RAW?.split(',').slice(1).includes(String(i))) fs.writeFileSync(`${process.env.EDITOR_RAW.split(',')[0]}-${i}.raw`, d);
        await busy; busy = ff.write(d); // codifica enquanto o próximo quadro é desenhado
        if (++done - sent >= 3) progress(sent = done, total);
      }
      await busy; ff.finish(); if (await ff.closed && !halted()) throw new Error(ff.err.trim().slice(-800) || 'ffmpeg failed');
    } finally { procs.delete(ff); sessions.delete(wcId); for (const R of readers.values()) R.then(r => r.close(), () => { }) }
  };
  /** som: clipes de áudio e vídeos com som, menos os mudos e as pistas mudas */
  const mixSound = async (wc: Electron.WebContents) => {
    const old = P.atracks === undefined, mutedTrack = (c: any) => !old && !!((c.type === 'audio' ? P.at : P.vt) || [])[c.track]?.mute, aud: any[] = [];
    for (const c of P.clips) if ((c.type === 'audio' || c.type === 'video') && !c.p.mute && !mutedTrack(c) && exists(P.media[c.media]) && (await probe(P.media[c.media].path)).audio) aud.push(c);
    if (!aud.length) return null;
    const args: string[] = [], fil: string[] = [];
    for (const [i, c] of aud.entries()) {
      const ms = Math.round(c.start * 1000), file = P.media[c.media].path;
      if (needsFx(c)) { // equalizador, compressor ou volume animado passam pelo mesmo grafo da prévia
        const f = path.join(dir, `som-${i}.f32`); fs.writeFileSync(f, ''); sinks.set(wc.id, b => fs.appendFileSync(f, b));
        await wc.executeJavaScript(`window.__bake(${JSON.stringify(c.id)}, ${JSON.stringify(file)})`);
        args.push('-f', 'f32le', '-ar', '48000', '-ac', '2', '-i', f); fil.push(`[${i}:a:0]adelay=${ms}|${ms}[a${i}]`); continue;
      }
      // vai direto ao ponto do corte, com meio segundo de folga; em MP3 o salto não é exato, então lê do começo
      const info = await probe(file), at = c.srcIn || 0, ss = info.acodec === 'mp3' ? 0 : Math.max(0, at - .5), v = c.p.vol ?? 1, fi = c.p.fi || 0, fo = c.p.fo || 0;
      if (ss) args.push('-ss', ss.toFixed(6)); args.push('-t', (at - ss + c.dur + .5).toFixed(6), '-vn', '-i', file);
      fil.push(`[${i}:a:0]atrim=start=${(at - ss).toFixed(6)}:duration=${c.dur},asetpts=PTS-STARTPTS,${stereo(info)},volume=${v}${fi ? `,afade=t=in:st=0:d=${fi}` : ''}${fo ? `,afade=t=out:st=${Math.max(0, c.dur - fo)}:d=${fo}` : ''},adelay=${ms}|${ms}[a${i}]`);
    }
    fil.push(`${aud.map((_, i) => `[a${i}]`).join('')}amix=inputs=${aud.length}:normalize=0:duration=longest${n0 ? `,atrim=start=${n0 / fps},asetpts=PTS-STARTPTS` : ''}[aout]`);
    const f = path.join(dir, 'som.wav'); await ffmpeg([...args, '-filter_complex', fil.join(';'), '-map', '[aout]', '-c:a', 'pcm_f32le', '-t', String(total / fps), f]).closed; return f;
  };
  try {
    const first = await openStage(), sound = mixSound(first.webContents); sound.catch(() => { });
    // quem tem som tratado espera a janela: o grafo de áudio usa a mesma página
    if (P.clips.some((c: any) => (c.type === 'audio' || c.type === 'video') && needsFx(c))) await sound;
    let next = 0;
    const worker = async (n: number) => { const rw = n ? await openStage() : first; while (next < parts.length && !halted()) await renderPart(rw, next++) };
    const jobs = Array.from({ length: K }, (_, n) => worker(n).catch(e => { stop = true; for (const p of procs) p.kill('SIGKILL'); throw e }));
    const bad = (await Promise.allSettled(jobs)).find(r => r.status === 'rejected') as PromiseRejectedResult | undefined;
    if (cancelExport) return { ok: false, canceled: true };
    if (bad) throw bad.reason;
    const wav = await sound, list = path.join(dir, 'list.txt'), mov = pro || out.toLowerCase().endsWith('.mov');
    if (cancelExport) return { ok: false, canceled: true };
    fs.writeFileSync(list, parts.map((_, i) => `file 'p${i}${ext}'\n`).join(''));
    await ffmpeg(['-f', 'concat', '-safe', '0', '-i', list, ...(wav ? ['-i', wav, '-map', '0:v', '-map', '1:a', ...(pro ? ['-c:a', 'pcm_s16le'] : ['-c:a', 'aac', '-b:a', ABR[q]])] : ['-map', '0:v']),
      '-c:v', 'copy', ...(codec === 'hevc' ? ['-tag:v', 'hvc1'] : []), ...tags, '-video_track_timescale', String(Math.round(fps * 1000)), '-t', String(total / fps), ...(mov ? [] : ['-movflags', '+faststart']), out]).closed;
    if (cancelExport) { fs.rmSync(out, { force: true }); return { ok: false, canceled: true } }
    progress(total, total);
    return { ok: true, out, W, H, fps, bytes: fs.statSync(out).size };
  } catch (e: any) { return { ok: false, error: String(e?.message || e) } }
  finally { stop = true; for (const p of procs) p.kill('SIGKILL'); for (const w of wins) { if (!w.isDestroyed()) { sinks.delete(w.webContents.id); w.destroy() } } fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }) }
}

// ---------- linha de comando: electron . --render projeto.json saida.mp4
//   [--transparent] [--row N] [--size 2160] [--fps 60] [--quality baixa|media|alta|maxima] [--codec h264|hevc|prores|prores4444] [--hw] [--range 10,15] [--jobs 4]
const argv = process.argv;
const ri = argv.indexOf('--render');
if (ri >= 0) {
  app.whenReady().then(async () => {
    const [inp, out] = [argv[ri + 1], argv[ri + 2]];
    const arg = (k: string) => argv.includes('--' + k) ? argv[argv.indexOf('--' + k) + 1] : undefined, num = (k: string) => arg(k) === undefined ? undefined : +arg(k)!;
    const o: any = { row: num('row'), size: num('size'), fps: num('fps'), quality: arg('quality'), codec: arg('codec'), hw: argv.includes('--hw'), transparent: argv.includes('--transparent') || undefined, jobs: num('jobs'), range: arg('range')?.split(',').map(Number) };
    const t0 = Date.now();
    const r = await renderVideo(fs.readFileSync(inp, 'utf8'), path.resolve(out), o, (f, n) => process.stdout.write(`\rquadro ${f}/${n}`));
    console.log('\n', JSON.stringify(r), ((Date.now() - t0) / 1000).toFixed(1) + 's');
    app.exit(r.ok ? 0 : 1);
  }).catch(err => { console.error(err); app.exit(1) });
  app.on('window-all-closed', () => { });
} else {
  app.whenReady().then(() => { startRun(); cleanCache(); buildMenu(); createWindow() });
  app.on('window-all-closed', () => app.quit());
  app.on('activate', () => { if (!win) createWindow() });
}
