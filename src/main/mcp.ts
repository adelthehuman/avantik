// Servidor da conexão com o Claude: um soquete local, só para este usuário do Mac, desligado até a pessoa ligar.
// Os pedidos vão para a janela do editor, que os executa no projeto aberto (src/editor/mcp.ts).
import { app, BrowserWindow } from 'electron';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { AvantikError, isFault, note } from '../errors';
import { handle, hide } from './log';
import { Answer, checkArgs, Refuse, TOOLS } from '../mcp/spec';
import { cleanName } from '../engine/model';
import { projectHome } from './packproj';

const conf = () => path.join(app.getPath('userData'), 'mcp.json');
function sockFile() {
  const ud = app.getPath('userData');
  if (process.platform !== 'win32') return path.join(ud, 'mcp.sock');
  const tag = app.commandLine.hasSwitch('user-data-dir') ? '-' + createHash('sha1').update(ud.toLowerCase()).digest('hex').slice(0, 12) : '';
  return `\\\\.\\pipe\\avantik-mcp-${os.userInfo().username.replace(/[^a-zA-Z0-9_-]/g, '_')}${tag}`;
}
export interface McpState { on: boolean; clients: string[]; busy: number; error?: string }
let server: net.Server | null = null, win: () => BrowserWindow | null = () => null, error = '', busy = 0, still: (json: string, t: number, size: number) => Promise<Buffer>, projects: () => string;
const clients = new Map<net.Socket, string>();
const state = (): McpState => ({ on: !!server, clients: [...clients.values()].filter(Boolean), busy, error: error || undefined });
const tell = () => { const w = win(); if (w && !w.isDestroyed()) w.webContents.send('mcpState', state()) };

// ---------- pedido para a janela ----------
let n = 0; const wait = new Map<number, (r: any) => void>();
handle('mcpReply', 'MCP-002', (_e, id: number, r: any) => { wait.get(id)?.(r); wait.delete(id) });
function ask(tool: string, args: any): Promise<any> {
  const w = win(); if (!w || w.isDestroyed() || w.webContents.isLoading()) throw new Refuse('The Avantik window is not open. Ask the person to open it.');
  return new Promise((res, rej) => {
    const id = ++n, T = setTimeout(() => { wait.delete(id); off(); rej(new Refuse('Avantik took too long to answer. Check with list_clips if the change was made.')) }, 60000);
    const gone = () => { wait.delete(id); off(); rej(new Refuse('The Avantik window was reloaded before it answered. Check with list_clips if the change was made.')) };
    const off = () => { clearTimeout(T); if (!w.isDestroyed()) w.webContents.off('render-process-gone', gone) };
    w.webContents.once('render-process-gone', gone); wait.set(id, r => { off(); if (isFault(r)) rej(AvantikError.of(r.fault)); else if (r.refused) rej(new Refuse(r.refused)); else res(r.ok) });
    w.webContents.send('mcpCall', id, tool, args);
  });
}
// ---------- caminhos ----------
/** caminho completo do que o Claude pediu. Só um nome vai para a pasta `dir` */
function full(p: string, dir: string | null) {
  const f = p.trim().replace(/^~(?=[/\\])/, app.getPath('home')); if (!f || f.includes('\0')) throw new Refuse('The path is empty.');
  if (path.isAbsolute(f)) return path.normalize(f); if (!dir || f.includes('/') || f.includes('\\')) throw new Refuse(`"${p}" is not an absolute path.`); return path.join(dir, f);
}
const real = (f: string) => { const p = (() => { try { return fs.realpathSync(f) } catch { return path.normalize(f) } })(); return process.platform === 'linux' ? p : p.toLowerCase() }; // ainda não existe: compara o caminho como veio
/** confere onde gravar: pasta que existe, extensão certa, e nada é substituído sem a pessoa ter concordado */
function target(a: any, exts: string[], dir: string, stem: string, keep: string[]): string {
  if (!a.path) { for (let i = 1; i < 10000; i++) { const f = path.join(dir, `${stem}${i > 1 ? ` (${i - 1})` : ''}.${exts[0]}`); if (!fs.existsSync(f)) return f } throw new Refuse('Too many files with that name already exist in the folder.') }
  let f = full(a.path, dir); const ext = path.extname(f).slice(1).toLowerCase(); if (!exts.includes(ext)) { if (/^(mp4|mov|json|avntk|srt|txt|m4v|mkv|webm|avi|gif)$/.test(ext)) throw new Refuse(`This file must end in .${exts.join(' or .')}.`); f += '.' + exts[0] }
  const d = path.dirname(f); if (!fs.existsSync(d) || !fs.statSync(d).isDirectory()) throw new Refuse(`The folder ${d} does not exist.`);
  if (!fs.existsSync(f)) return f; if (fs.statSync(f).isDirectory()) throw new Refuse(`${f} is a folder.`);
  if (keep.some(k => real(k) === real(f))) throw new Refuse(`${path.basename(f)} is used in this project and cannot be replaced. Choose another name.`);
  if (!a.overwrite) throw new Refuse(`${path.basename(f)} already exists there. Choose another name, or ask the person before passing overwrite.`); return f;
}
/** troca os caminhos do pedido pelos conferidos */
async function paths(tool: string, a: any): Promise<any> {
  if (tool === 'import_media') return { paths: [...new Set(a.paths.map((p: string) => { const f = full(p, null); hide([f]); if (!fs.existsSync(f)) throw new Refuse(`There is no file at ${f}.`); if (!fs.statSync(f).isFile()) throw new Refuse(`${f} is a folder. Pass the files inside it.`); return f }))] };
  if (tool === 'clip_action') {
    if (a.action !== 'relink') return a;
    if (!a.path) throw new Refuse('relink needs path (a replacement file with id, or a folder to search recursively).');
    const f = full(a.path, null); hide([f]);
    if (!fs.existsSync(f)) throw new Refuse(`There is no file or folder at ${f}.`);
    const st = fs.statSync(f);
    if (a.id && !st.isFile()) throw new Refuse(`${f} is a folder. Omit id to search a folder recursively, or pass a file path with id.`);
    if (!a.id && !st.isDirectory()) throw new Refuse(`${f} is a file. Pass the media id to relink one file, or pass a folder path to search recursively.`);
    return { ...a, path: f, isDir: st.isDirectory() };
  }
  const w = await ask('where', {}), named = typeof w.name === 'string' ? cleanName(w.name) : '';
  const stem = named || (w.file ? path.basename(w.file).replace(/((\.anim)?\.json|\.avntk)$/i, '') : '') || 'Untitled', beside = w.file && fs.existsSync(path.dirname(w.file)) ? path.dirname(w.file) : app.getPath('videos');
  if (tool === 'save_project') {
    if (!a.path) { if (!w.file) throw new Refuse('This project was never saved. Pass a path, or a name to use the projects folder.'); return { path: w.file } }
    if (w.file && real(full(/\.(json|avntk)$/i.test(a.path) ? a.path : a.path + '.json', projects())) === real(w.file)) return { path: w.file }; // o arquivo do próprio projeto
    // só um nome: o projeto ganha a pasta dele, como no Save do app
    if (!/[\\/]/.test(a.path) && !/\.avntk$/i.test(a.path) && !/\.autosave\.json$/i.test(a.path)) {
      const own = cleanName(a.path); if (w.file && own && real(path.join(projects(), own, own + '.json')) === real(w.file)) return { path: w.file };
      const h = projectHome(projects(), a.path); if ('path' in h) return { path: h.path }; if ('bad' in h) throw new Refuse('Pass a project name.');
      const n = cleanName(a.path), old = [path.join(projects(), n, n + '.json'), path.join(projects(), n + '.json')].find(q => fs.existsSync(q)); if (old && a.overwrite) return { path: old };
      throw new Refuse(`A project or folder named ${n} already exists. Choose another name${old ? ', or ask the person before passing overwrite' : ''}.`);
    }
    const f = target(a, ['json', 'avntk'], projects(), stem, w.keep); if (/\.autosave\.json$/i.test(f)) throw new Refuse('That name is reserved for automatic backups.'); return { path: f };
  }
  if (tool === 'export_video') {
    if (a.size !== undefined && !(a.size >= 144 && a.size <= 4320)) throw new Refuse('size must be from 144 to 4320.'); if (a.fps !== undefined && !(a.fps >= 1 && a.fps <= 120)) throw new Refuse('fps must be from 1 to 120.');
    return { ...a, path: target(a, a.codec?.startsWith('prores') ? ['mov'] : ['mp4', 'mov'], beside, stem, w.keep) };
  }
  return { ...a, path: target(a, [a.format], beside, stem, w.keep) };
}
/** as legendas são gravadas daqui: a janela só devolve o texto */
async function writeCaptions(a: any): Promise<string> {
  const L: { name: string; n: number; txt: string; srt: string }[] = await ask('captions_text', {}); if (!L.length) throw new Refuse('This project has no text clips.');
  const q = a.track ? L.find(x => x.name.toLowerCase() === a.track.trim().toLowerCase()) : L[0]; if (!q) throw new Refuse(`No texts on "${a.track}". Tracks with texts: ${L.map(x => x.name).join(', ')}.`);
  hide([a.path]); try { fs.writeFileSync(a.path, q[a.format as 'srt' | 'txt']) } catch (e) { throw AvantikError.from(e, 'EXP-009') }
  return `Saved ${q.n} texts from ${q.name} in ${a.path}${L.length > 1 ? `\nOther tracks with texts: ${L.filter(x => x !== q).map(x => `${x.name} (${x.n})`).join(', ')}` : ''}`;
}
const FILES = new Set(['import_media', 'save_project', 'export_video', 'export_captions', 'clip_action']);
async function run(tool: string, args: any): Promise<Answer> {
  const T = TOOLS.find(t => t.name === tool);
  try {
    if (!T) throw new Refuse('Unknown tool: ' + tool); checkArgs(T.inputSchema, args); if (FILES.has(tool)) args = await paths(tool, args); if (tool === 'export_captions') return { text: await writeCaptions(args) };
    if (tool !== 'render_frame') return { text: String(await ask(tool, args)) };
    const P = await ask('project_json', {}), size = Math.min(1568, Math.max(256, Math.round(args.max_size || 960))), images: Answer['images'] = [], said: string[] = [];
    for (const t of args.times) { const at = Math.min(Math.max(0, t), P.last); images.push({ data: (await still(P.json, at, size)).toString('base64'), mimeType: 'image/jpeg' }); said.push(`${+at.toFixed(3)} s${at !== t ? ` (${t} is outside the video)` : ''}`) }
    return { text: `Frame${said.length > 1 ? 's' : ''} at ${said.join(', ')}.`, images };
  } catch (x) {
    if (x instanceof Refuse) return { text: x.message, error: true };
    const e = note(x, 'MCP-002', 'error'); return { text: `${e.code} ${e.title}. ${e.text} ${e.hint}${e.about ? ` (${e.about})` : ''}`, error: true };
  }
}

// ---------- soquete ----------
function accept(s: net.Socket) {
  clients.set(s, ''); let buf = '', chain = Promise.resolve(); s.setEncoding('utf8');
  s.on('data', d => {
    buf += d; if (buf.length > 16e6) return void s.destroy(); let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      let m: any; try { m = JSON.parse(buf.slice(0, i)) } catch { return void s.destroy() } buf = buf.slice(i + 1); // não é a ponte: desliga
      if (m.hello) { clients.set(s, String(m.hello).slice(0, 60)); tell(); continue }
      // um pedido de cada vez, na ordem em que chegaram
      chain = chain.then(async () => { busy++; tell(); try { const answer = await run(String(m.tool), m.args); if (!s.destroyed) s.write(JSON.stringify({ id: m.id, answer }) + '\n') } finally { busy--; tell() } });
    }
  });
  s.on('error', () => { }); /* a ponte fechou no meio: o 'close' cuida */ s.on('close', () => { clients.delete(s); tell() });
}
/** há outro Avantik atendendo neste soquete? */
const taken = () => new Promise<boolean>(r => { const s = net.connect(sockFile()); s.on('connect', () => { s.destroy(); r(true) }); s.on('error', () => r(false)) });
async function start() {
  if (server) return; if (await taken()) throw new AvantikError('MCP-001', 'another Avantik window is using the connection');
  if (process.platform !== 'win32') fs.rmSync(sockFile(), { force: true });
  const S = net.createServer(accept);
  if (process.platform === 'win32') {
    await new Promise<void>((res, rej) => { S.once('error', rej); S.listen(sockFile(), res) });
  } else {
    const mask = process.umask(0o177); try { await new Promise<void>((res, rej) => { S.once('error', rej); S.listen(sockFile(), res) }) } finally { process.umask(mask) } // nasce só para o dono
  }
  S.on('error', e => note(e, 'MCP-001')); server = S; error = '';
}
function stop() { const S = server; server = null; for (const s of clients.keys()) s.destroy(); if (S) { S.close(); if (process.platform !== 'win32') fs.rmSync(sockFile(), { force: true }) } }
app.on('will-quit', stop);

handle('mcpState', 'MCP-001', state);
handle('mcpSet', 'MCP-001', async (_e, on: boolean) => { error = ''; if (on) await start(); else stop(); fs.writeFileSync(conf(), JSON.stringify({ on })); tell(); return state() });
/** como ligar cada programa: o comando do Claude Code e o trecho de configuração do Claude Desktop */
handle('mcpSetup', 'MCP-001', () => {
  const ps = process.platform === 'win32', exe = process.execPath, js = path.join(__dirname, 'mcp.js'), env: Record<string, string> = { ELECTRON_RUN_AS_NODE: '1', ...(ps || app.commandLine.hasSwitch('user-data-dir') ? { AVANTIK_SOCKET: sockFile() } : {}) }, q = (s: string) => ps ? `'${s.replace(/'/g, "''")}'` : `'${s.replace(/'/g, `'\\''`)}'`;
  return { code: `claude mcp add avantik --scope user ${Object.entries(env).map(([k, v]) => `--env ${q(k + '=' + v)}`).join(' ')} -- ${q(exe)} ${q(js)}`, desktop: JSON.stringify({ mcpServers: { avantik: { command: exe, args: [js], env } } }, null, 2) };
});
/** na abertura: volta ligado se ficou ligado */
export async function initMcp(w: typeof win, s: typeof still, p: typeof projects) {
  win = w; still = s; projects = p; let on = false; try { on = !!JSON.parse(fs.readFileSync(conf(), 'utf8')).on } catch (e: any) { if (e.code !== 'ENOENT') note(e, 'APP-004') }
  if (on) try { await start() } catch (e) { const E = note(e, 'MCP-001', 'error'); error = `${E.text} ${E.hint}` } tell();
}
