// Guarda o último commit e a última compilação em backups/, antes de fazer os próximos. Uso: npm run backup
// Roda sozinho antes de build, start, render, app e dmg; antes de um commit, rode à mão. Nada é apagado daqui, e o que já foi guardado não se repete.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.env.CI) process.exit(0); // no GitHub não há compilação anterior
process.chdir(fileURLToPath(new URL('..', import.meta.url)));
const DIR = 'backups', run = (cmd, a) => { const r = spawnSync(cmd, a, { encoding: 'utf8' }); if (r.status) throw new Error(`${cmd} ${a[0]}: ${r.stderr || r.error}`); return r.stdout.trim() };
/** no Mac, clone do APFS: na hora, e só ocupa espaço quando o original muda */
const copy = (a, b) => process.platform === 'darwin' ? run('cp', ['-Rpc', a, b]) : cpSync(a, b, { recursive: true, preserveTimestamps: true });
/** grava com outro nome e só no fim troca: um backup pela metade nunca parece pronto */
const save = (out, make) => { if (existsSync(out)) return; const tmp = out + '.parcial'; rmSync(tmp, { recursive: true, force: true }); make(tmp); renameSync(tmp, out); console.log('backup: ' + out) };
const stamp = f => { const d = statSync(f).mtime, n = v => String(v).padStart(2, '0'); return `${d.getFullYear()}-${n(d.getMonth() + 1)}-${n(d.getDate())}_${n(d.getHours())}${n(d.getMinutes())}${n(d.getSeconds())}` };
mkdirSync(DIR, { recursive: true });

// commit: o repositório inteiro num arquivo só (para abrir: git clone <arquivo> <pasta>)
const head = run('git', ['rev-parse', '--short', 'HEAD']);
save(path.join(DIR, `commit-${head}.bundle`), f => { run('git', ['bundle', 'create', f, 'HEAD', '--all']); run('git', ['bundle', 'verify', f]) });
// compilação: o JavaScript, o app pronto e o instalador da mesma versão
if (existsSync('dist/main.js')) save(path.join(DIR, `dist-${stamp('dist/main.js')}`), d => copy('dist', d));
const info = 'Avantik.app/Contents/Info.plist';
if (existsSync(info)) {
  const v = /CFBundleShortVersionString<\/key>\s*<string>([^<]+)/.exec(readFileSync(info, 'utf8'))?.[1] || 'sem-versao', dmg = `out/Avantik-${v}-arm64.dmg`;
  save(path.join(DIR, `app-${v}-${stamp(info)}`), d => { mkdirSync(d); copy('Avantik.app', path.join(d, 'Avantik.app')) });
  if (existsSync(dmg)) save(path.join(DIR, `Avantik-${v}-arm64-${stamp(dmg)}.dmg`), f => copy(dmg, f));
}
