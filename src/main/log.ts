// Registro de erros em arquivo local e relatos. Nada sai do Mac sozinho.
// Tudo passa por redact(): caminhos, nomes de arquivos e textos do projeto não são gravados.
import { app, clipboard, ipcMain, shell } from 'electron';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AvantikError, CATALOG, Code, Fault, Level, note, redact, setSink } from '../errors';

const REPO = 'https://github.com/adelthehuman/avantik', KEEP = 14, MAX = 2e6;
const TEST = !!process.env.EDITOR_TEST;
/** ~/Library/Logs/Avantik; com --user-data-dir (testes), dentro dessa pasta */
export const logDir = () => app.commandLine.hasSwitch('user-data-dir') || TEST ? path.join(app.getPath('userData'), 'Logs') : app.getPath('logs');
const pad = (n: number) => String(n).padStart(2, '0'), day = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fileOf = () => path.join(logDir(), `avantik-${day()}.log`);

let ff = 'unknown'; export const setFFmpeg = (s: string) => { ff = s };
let sys = '';
export function system() {
  if (!sys) {
    const chip = os.cpus()[0]?.model || 'unknown', mem = `${chip} (${process.arch}), ${Math.round(os.totalmem() / 2 ** 30)} GB | Electron ${process.versions.electron}`;
    if (process.platform === 'win32') sys = `Avantik ${app.getVersion()} | Windows ${process.getSystemVersion()} (${os.release()}) | ${mem}`;
    else if (process.platform === 'linux') {
      let distro = 'Linux';
      try { distro = /^PRETTY_NAME="?([^"\n]+)"?/m.exec(fs.readFileSync('/etc/os-release', 'utf8'))?.[1] || distro } catch { /* sem /etc/os-release */ }
      sys = `Avantik ${app.getVersion()} | ${distro} (${os.release()}) | ${mem}`;
    } else { let build = ''; try { build = ` (${execFileSync('/usr/bin/sw_vers', ['-buildVersion'], { encoding: 'utf8', timeout: 5000 }).trim()})` } catch { } sys = `Avantik ${app.getVersion()} | macOS ${process.getSystemVersion()}${build} | ${mem}` }
  }
  return `${sys} | FFmpeg ${ff}`;
}

// caminhos e nomes já vistos nesta sessão: somem de qualquer mensagem
const seen = new Set<string>();
export const hide = (L: Iterable<string>) => { for (const s of L) if (s) seen.add(s); if (seen.size > 20000) for (const s of seen) { seen.delete(s); if (seen.size <= 10000) break } };
const roots = () => [__dirname, process.resourcesPath].filter(Boolean); // não a pasta toda: no código-fonte ela contém projects/
const clean = (s: string) => redact(s, seen, roots(), os.userInfo().username);

const recent: string[] = []; const last = new Map<string, number>(); let broken = false, opened = '';
function write(line: string) {
  recent.push(line); if (recent.length > 30) recent.shift(); if (broken) return;
  try {
    const f = fileOf(); if (opened !== f) { fs.mkdirSync(logDir(), { recursive: true }); fs.appendFileSync(f, `\n=== ${new Date().toISOString()} | ${system()}\n`); opened = f; tidy() }
    if (fs.statSync(f).size < MAX) fs.appendFileSync(f, line + '\n');
  } catch (e) { broken = true; console.error('log', e) } // sem onde gravar, sobra o terminal
}
/** guarda duas semanas */
function tidy() { for (const f of fs.readdirSync(logDir()).filter(f => /^avantik-\d{4}-\d\d-\d\d\.log$/.test(f)).sort().slice(0, -KEEP)) fs.rmSync(path.join(logDir(), f), { force: true }) }
/** tamanho total dos arquivos de registro do Avantik */
export async function logsSize(): Promise<number> {
  const d = logDir(); if (!fs.existsSync(d)) return 0;
  let n = 0;
  for (const f of await fs.promises.readdir(d)) if (/^avantik-\d{4}-\d\d-\d\d\.log$/.test(f)) n += (await fs.promises.stat(path.join(d, f)).catch(() => ({ size: 0 }))).size;
  return n;
}
/** apaga os arquivos de registro do Avantik, mantendo a pasta intacta */
export function clearLogs() {
  const d = logDir(); if (!fs.existsSync(d)) return;
  for (const f of fs.readdirSync(d)) if (/^avantik-\d{4}-\d\d-\d\d\.log$/.test(f)) fs.rmSync(path.join(d, f), { force: true });
  opened = '';
}
function log(e: AvantikError, level: Level) {
  const key = e.code + e.detail, now = Date.now(); if (now - (last.get(key) || 0) < 3000) return; if (last.size > 200) last.clear(); last.set(key, now); // o mesmo erro a cada quadro vira uma linha só
  const stack = e.code === 'APP-001' ? String(e.stack || '').split('\n').filter(l => /^\s*at /.test(l)).slice(0, 6).map(l => '\n    ' + clean(l.trim())).join('') : '';
  write(`${new Date().toISOString()} ${level.toUpperCase().padEnd(5)} ${e.code} ${CATALOG[e.code][0]}${e.detail ? ' | ' + clean(e.detail).replace(/\s*\n\s*/g, ' / ').slice(0, 1200) : ''}${stack}`);
}
setSink(log);
/** abre o registro da sessão */
export function startLog() { write(`${new Date().toISOString()} INFO  started`) }

/** texto para copiar ou relatar: código, o que houve, versões e, no relato, as últimas linhas do registro */
export function report(L: Fault[], lines: boolean) {
  const o = L.flatMap(f => { const c = CATALOG[f.code]; return c ? [`${f.code} ${c[0]}`, c[1], ...(f.detail ? ['Detail: ' + clean(f.detail).slice(0, 1500)] : []), ''] : [] });
  o.push(system(), `Time: ${new Date().toISOString()}`); if (lines) o.push('', 'Recent log:', ...(recent.length ? recent.slice(-20) : ['(empty)']));
  return (lines ? 'Avantik bug report\nMedia, file names and project content are not included.\n\n' : '') + o.join('\n');
}

/** têm saída própria: ficam no registro, sem interromper */
const MILD = new Set<Code>(['APP-004', 'APP-006', 'APP-008', 'PRJ-007', 'MED-006', 'MED-007', 'AUD-002']);
/**
 * Canal entre a janela e o processo principal. O erro é registrado aqui e volta como dado, com código;
 * do outro lado, bridge() o lança de novo. O primeiro caminho recebido dá o nome do arquivo para a tela.
 */
export function handle(ch: string, code: Code, f: (e: Electron.IpcMainInvokeEvent, ...a: any[]) => any, quiet = false) {
  ipcMain.handle(ch, async (ev, ...a) => {
    const p = a.find(x => typeof x === 'string' && x.length < 4096 && path.isAbsolute(x)); if (p) hide([p]);
    try { return await f(ev, ...a) } catch (x) { const e = AvantikError.from(x, code, p && path.basename(p)); if (!quiet) note(e, code, MILD.has(e.code) ? 'warn' : 'error'); return { fault: e.toFault() } }
  });
}

handle('log', 'APP-001', (_e, f: Fault, level: Level, words: string[]) => { hide(words || []); const e = AvantikError.of(f); e.logged = false; note(e, 'APP-001', level) });
handle('report', 'APP-001', (_e, L: Fault[], lines: boolean, words: string[]) => { hide(words || []); return report(L, lines) });
handle('copy', 'APP-001', (_e, s: string) => { if (TEST) (globalThis as any).__copied = s; else clipboard.writeText(s) });
// o endereço leva só o código do erro: o texto vai pela área de transferência, depois de a pessoa ler
handle('openIssue', 'APP-007', async (_e, code: string) => {
  const u = new URL(REPO + '/issues/new'); u.searchParams.set('title', code in CATALOG ? `[${code}] ${CATALOG[code as Code][0]}` : 'Bug report'); u.searchParams.set('body', `What were you doing when it happened?\n\n\nPaste the report here (${process.platform === 'darwin' ? 'Cmd+V' : 'Ctrl+V'}):\n`);
  if (TEST) (globalThis as any).__opened = u.href; else await shell.openExternal(u.href);
});
export async function showLogs() { fs.mkdirSync(logDir(), { recursive: true }); const f = fileOf(); if (TEST) return; if (fs.existsSync(f)) shell.showItemInFolder(f); else { const e = await shell.openPath(logDir()); if (e) throw new Error(e) } }
handle('showLogs', 'APP-007', showLogs);
