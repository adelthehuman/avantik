// Empacotamento e abertura de projetos autossuficientes (.avntk = ZIP com project.anim.json + mídias/fontes/LUTs)
// e busca recursiva de mídias ausentes para revinculação.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile, execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { AvantikError } from '../errors';
import { cleanName } from '../engine/model';

export const isAvntk = (p: string) => /\.avntk$/i.test(p || '');

const safeFile = (name: string) => name.replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+/, '') || 'asset';

export interface PackagePlan {
  json: any;
  assets: { src: string; rel: string }[];
  missing: string[];
}

/**
 * Reescreve os caminhos externos de media, luts e fonts para caminhos relativos dentro de `assets/...`,
 * devolvendo o JSON pronto para gravar no pacote e a lista de arquivos existentes a copiar.
 */
export function rewriteForPackage(raw: any, exists: (p: string) => boolean = fs.existsSync): PackagePlan {
  const clone = JSON.parse(JSON.stringify(raw));
  const Q = clone.proj ? clone.proj : clone;
  const seen = new Map<string, string>();
  const usedRel = new Set<string>();
  const assets: { src: string; rel: string }[] = [];
  const missing: string[] = [];

  const mapPath = (src: string, bucket: 'media' | 'luts' | 'fonts'): string | null => {
    if (!src || typeof src !== 'string') return null;
    const hit = seen.get(src); if (hit) return hit;
    if (!exists(src)) { missing.push(src); return null }
    const base = safeFile(path.basename(src));
    let rel = `assets/${bucket}/${base}`, n = 2;
    while (usedRel.has(rel.toLowerCase())) {
      const ext = path.extname(base), stem = path.basename(base, ext);
      rel = `assets/${bucket}/${stem}_${n++}${ext}`;
    }
    usedRel.add(rel.toLowerCase());
    seen.set(src, rel);
    assets.push({ src, rel });
    return rel;
  };

  for (const m of Object.values<any>(Q.media || {})) {
    if (!m?.path) continue;
    const rel = mapPath(m.path, 'media');
    if (rel) { m.path = rel; delete m.url }
  }
  for (const l of Object.values<any>(Q.luts || {})) {
    if (!l?.path) continue;
    const rel = mapPath(l.path, 'luts');
    if (rel) l.path = rel;
  }
  for (const f of (Q.fonts || []) as any[]) {
    if (!f?.path) continue;
    const rel = mapPath(f.path, 'fonts');
    if (rel) { f.path = rel; delete f.url }
  }
  return { json: clone, assets, missing };
}

/**
 * Resolve caminhos relativos (`assets/...`) de um projeto desempacotado para caminhos absolutos em `baseDir`.
 */
export function resolvePackaged(raw: any, baseDir: string): any {
  const clone = JSON.parse(JSON.stringify(raw));
  const Q = clone.proj ? clone.proj : clone;
  const toAbs = (p: string) => {
    if (!p || typeof p !== 'string' || path.isAbsolute(p)) return p;
    return path.resolve(baseDir, p);
  };
  for (const m of Object.values<any>(Q.media || {})) {
    if (m?.path) m.path = toAbs(m.path);
  }
  for (const l of Object.values<any>(Q.luts || {})) {
    if (l?.path) l.path = toAbs(l.path);
  }
  for (const f of (Q.fonts || []) as any[]) {
    if (f?.path) {
      f.path = toAbs(f.path);
      f.url = pathToFileURL(f.path).href;
    }
  }
  return clone;
}

const unixBin = (name: string) => fs.existsSync(`/usr/bin/${name}`) ? `/usr/bin/${name}` : name;
const runZip = (cwd: string, outZip: string) => new Promise<void>((res, rej) => {
  if (process.platform === 'win32') {
    // bsdtar (Windows 10/11) cria ZIP padrão com suporte a ZIP64 (> 4 GB) por streaming;
    // passa os itens de topo (sem '.') para não gravar prefixo "./" nas entradas do ZIP
    const items = fs.readdirSync(cwd);
    execFile('tar.exe', ['-a', '-cf', outZip, ...items], { cwd, maxBuffer: 16 * 1024 * 1024, windowsHide: true }, err => err ? rej(err) : res());
  } else {
    execFile(unixBin('zip'), ['-r', '-q', outZip, '.'], { cwd, maxBuffer: 16 * 1024 * 1024 }, err => err ? rej(err) : res());
  }
});

/** empacota um projeto (JSON + mídias, fontes e LUTs existentes) num arquivo .avntk */
export async function packageAvntk(projText: string, destPath: string, packagesDir?: string): Promise<{ path: string; files: number; missing: string[] }> {
  const raw = JSON.parse(projText);
  const plan = rewriteForPackage(raw);
  // a mídia extraída foi apagada (Settings › Unpacked packages): gravar por cima tiraria do pacote a única cópia dela
  const lost = packagesDir && fs.existsSync(destPath) ? plan.missing.filter(p => p.startsWith(packagesDir + path.sep)) : [];
  if (lost.length) throw new AvantikError('PRJ-011', `${lost.length} extracted files missing`, path.basename(destPath));
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'avntk-pack-'));
  const tmpZip = path.join(os.tmpdir(), `avntk-${process.pid}-${Date.now()}.zip`);
  try {
    fs.writeFileSync(path.join(stage, 'project.anim.json'), JSON.stringify(plan.json, null, 2));
    for (const a of plan.assets) {
      const target = path.join(stage, a.rel);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.copyFileSync(a.src, target);
    }
    await runZip(stage, tmpZip);
    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    // troca atômica no destino para não corromper um .avntk anterior se faltar espaço
    const destTmp = destPath + '.tmp';
    try {
      fs.copyFileSync(tmpZip, destTmp);
      fs.renameSync(destTmp, destPath);
    } catch (e) {
      fs.rmSync(destTmp, { force: true });
      throw e;
    }
    return { path: destPath, files: plan.assets.length, missing: plan.missing };
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
    fs.rmSync(tmpZip, { force: true });
  }
}

/** pasta de um pacote extraído: muda quando o arquivo muda */
function unpackDir(avntkPath: string, packagesDir: string) {
  const st = fs.statSync(avntkPath);
  const key = crypto.createHash('sha1').update(`${avntkPath}|${st.mtimeMs}|${st.size}`).digest('hex').slice(0, 14);
  const stem = safeFile(path.basename(avntkPath, path.extname(avntkPath))).slice(0, 40);
  return { st, outDir: path.join(packagesDir, `${stem}_${key}`) };
}
/** o pacote já foi extraído? Extrair de novo pode levar minutos */
export const avntkReady = (avntkPath: string, packagesDir: string) => fs.existsSync(path.join(unpackDir(avntkPath, packagesDir).outDir, '.ok'));

/** abre um pacote .avntk extraindo os arquivos em packagesDir e resolvendo os caminhos relativos */
export function readAvntk(avntkPath: string, packagesDir: string): { path: string; text: string; at: number } {
  const { st, outDir } = unpackDir(avntkPath, packagesDir);
  const marker = path.join(outDir, '.ok');
  if (!fs.existsSync(marker)) {
    fs.rmSync(outDir, { recursive: true, force: true });
    fs.mkdirSync(outDir, { recursive: true });
    if (process.platform === 'win32') execFileSync('tar.exe', ['-xf', avntkPath, '-C', outDir], { maxBuffer: 16 * 1024 * 1024, windowsHide: true });
    else execFileSync(unixBin('unzip'), ['-oq', avntkPath, '-d', outDir], { maxBuffer: 16 * 1024 * 1024 });
    fs.writeFileSync(marker, '1');
  }
  let projFile = path.join(outDir, 'project.anim.json');
  if (!fs.existsSync(projFile)) {
    const first = fs.readdirSync(outDir).find(f => /\.json$/i.test(f));
    if (!first) throw new Error('The .avntk package does not contain a project JSON file');
    projFile = path.join(outDir, first);
  }
  const raw = JSON.parse(fs.readFileSync(projFile, 'utf8'));
  const resolved = resolvePackaged(raw, outDir);
  return { path: avntkPath, text: JSON.stringify(resolved), at: st.mtimeMs };
}

const run = (cmd: string, args: string[]) => new Promise<void>((res, rej) => execFile(cmd, args, { maxBuffer: 16 * 1024 * 1024, windowsHide: true }, e => e ? rej(e) : res()));
/** transforma um .avntk num projeto comum: pasta nova em `root`, com Nome.json e media/, luts/ e fonts/ ao lado. O pacote não é tocado.
 *  Tudo é montado numa pasta escondida e só no fim ganha o nome; se algo falhar, não sobra nada.
 *  `auto`: cópia automática de quando os pacotes eram abertos no lugar. `was`: onde cada mídia ficava no cache antigo */
export async function unpackProject(pkg: string, root: string, packagesDir: string, auto = ''): Promise<{ path: string; text: string; was: [string, string][] }> {
  const st = fs.statSync(pkg), base = cleanName(path.basename(pkg)).replace(/^\.+/, '') || 'Untitled', old = unpackDir(pkg, packagesDir).outDir, stage = fs.mkdtempSync(path.join(root, '.unpack-'));
  try {
    if (process.platform === 'win32') await run('tar.exe', ['-xf', pkg, '-C', stage]); else await run(unixBin('unzip'), ['-oq', pkg, '-d', stage]);
    const from = fs.existsSync(path.join(stage, 'project.anim.json')) ? 'project.anim.json' : fs.readdirSync(stage).find(f => /\.json$/i.test(f)); if (!from) throw new Error('no project JSON in the package');
    const raw = JSON.parse(fs.readFileSync(path.join(stage, from), 'utf8')); if (!Array.isArray((raw?.proj || raw)?.clips)) throw new Error('no clips list'); fs.rmSync(path.join(stage, from));
    const inPkg = path.join(stage, 'assets'); if (fs.existsSync(inPkg)) { for (const d of fs.readdirSync(inPkg)) fs.renameSync(path.join(inPkg, d), path.join(stage, d)); fs.rmdirSync(inPkg) }
    let home: { path: string } | null = null; for (let i = 1; i < 1000 && !home; i++) { const h = projectHome(root, base + (i > 1 ? ' ' + i : '')); if ('path' in h) home = h }
    if (!home) throw new Error('no free name');
    const dir = path.dirname(home.path), flat = (J: any) => { // assets/media/x passa a media/x
      const Q = J.proj || J; for (const m of [...Object.values<any>(Q.media || {}), ...Object.values<any>(Q.luts || {}), ...(Q.fonts || [])]) if (typeof m?.path === 'string') { const q = path.isAbsolute(m.path) ? (isInsideDir(m.path, old) ? path.relative(old, m.path) : '') : m.path; if (q) m.path = q.replace(/\\/g, '/').replace(/^assets\//, '') }
      return JSON.stringify(resolvePackaged(J, dir), null, 1);
    };
    const text = flat(raw), name = path.basename(home.path), f = path.join(stage, name); fs.writeFileSync(f, text); fs.utimesSync(f, st.atime, st.mtime);
    if (auto && fs.existsSync(auto)) { const at = fs.statSync(auto); let t = ''; try { t = flat(JSON.parse(fs.readFileSync(auto, 'utf8'))) } catch { /* cópia automática quebrada: o projeto salvo basta */ } if (t) { const g = path.join(stage, name.replace(/\.json$/i, '.autosave.json')); fs.writeFileSync(g, t); fs.utimesSync(g, at.atime, at.mtime) } }
    if (fs.existsSync(dir)) { fs.rmSync(path.join(dir, '.DS_Store'), { force: true }); fs.rmdirSync(dir) } // só existe se está vazia
    fs.renameSync(stage, dir);
    const was = ['media', 'luts', 'fonts'].flatMap(k => { const d = path.join(dir, k); return fs.existsSync(d) ? fs.readdirSync(d).map((x): [string, string] => [path.join(old, 'assets', k, x), path.join(d, x)]) : [] });
    return { path: home.path, text, was };
  } catch (e) { fs.rmSync(stage, { recursive: true, force: true }); throw e }
}

/** percorre uma pasta recursivamente procurando arquivos pelos nomes ausentes (case-insensitive) */
export function walkFolderForNames(rootDir: string, missingNames: string[], maxDepth = 6, maxEntries = 25000): Record<string, string> {
  const want = new Set(missingNames.map(n => n.toLowerCase()));
  const found: Record<string, string> = {};
  if (!want.size || !fs.existsSync(rootDir)) return found;
  let visited = 0;
  const skip = new Set(['node_modules', '.git', '.Trash', 'Library']);

  const walk = (dir: string, depth: number) => {
    if (depth > maxDepth || visited >= maxEntries || Object.keys(found).length >= want.size) return;
    let list: fs.Dirent[];
    try { list = fs.readdirSync(dir, { withFileTypes: true }) } catch { return } // pasta sem permissão: ignora e segue
    for (const d of list) {
      if (visited++ >= maxEntries || Object.keys(found).length >= want.size) return;
      if (d.name.startsWith('.') || skip.has(d.name)) continue;
      const full = path.join(dir, d.name);
      if (d.isDirectory()) walk(full, depth + 1);
      else if (d.isFile()) {
        const low = d.name.toLowerCase();
        if (want.has(low) && !found[low]) found[low] = full;
      }
    }
  };
  walk(rootDir, 0);
  return found;
}

export const isInsideDir = (file: string, dir: string) => {
  const rel = path.relative(path.resolve(dir), path.resolve(file));
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
};

const real = (p: string) => { try { return fs.realpathSync(p) } catch { return path.resolve(p) } /* não existe neste computador: vale o caminho escrito */ };

const isSharedDir = (dir: string, shared: string[]) => {
  const at = real(dir);
  return at === path.dirname(at) || shared.some(s => { const r = real(s); return r === at || isInsideDir(r, at) });
};

/** verifica se uma pasta contém algum projeto Avantik (.json com clips+media/fps; pacotes .avntk são ZIPs fechados sem mídia solta ao lado) */
function dirHasAvantikProject(dir: string): boolean {
  try {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!ent.isFile()) continue;
      const low = ent.name.toLowerCase();
      if (low.endsWith('.json') && !low.endsWith('.autosave.json')) {
        const full = path.join(dir, ent.name);
        try {
          const st = fs.statSync(full);
          if (st.size > 0 && st.size <= 20 * 1024 * 1024) {
            const head = fs.readFileSync(full, 'utf8').slice(0, 65536);
            if (head.includes('"clips"') && (head.includes('"media"') || head.includes('"fps"'))) return true;
          }
        } catch { /* arquivo ilegível */ }
      }
    }
  } catch { /* pasta ilegível */ }
  return false;
}

/** confere se o arquivo já pertence à pasta de outro projeto Avantik ou às pastas internas do app */
export function isInAnotherProjectFolder(
  filePath: string,
  currentProjFile: string,
  appDataDir: string,
  recentProjFiles: string[] = [],
  sharedDirs: string[] = [],
): boolean {
  const abs = real(filePath);
  const curDir = real(path.dirname(path.resolve(currentProjFile)));
  if (isInsideDir(abs, curDir)) return false;
  if (appDataDir && isInsideDir(abs, real(appDataDir))) return true;
  const common = [os.homedir(), ...sharedDirs];
  for (const rp of recentProjFiles) {
    if (!rp || isAvntk(rp) || !fs.existsSync(rp)) continue;
    const rDir = real(path.dirname(path.resolve(rp)));
    if (rDir === curDir || isSharedDir(rDir, common)) continue;
    if (isInsideDir(abs, rDir)) return true;
  }
  // checa a pasta do arquivo e a pasta pai (ex.: outro-projeto/media/arquivo.mp4)
  let dir = path.dirname(abs);
  for (let up = 0; up < 2; up++) {
    if (!dir || dir === curDir || isSharedDir(dir, common)) break;
    if (dirHasAvantikProject(dir)) return true;
    dir = path.dirname(dir);
  }
  return false;
}

/** move uma mídia para <pasta-do-projeto>/media/ se ela não estiver na pasta de outro projeto */
export function moveMediaToProjectFolder(
  filePath: string,
  currentProjFile: string | null,
  appDataDir: string,
  recentProjFiles: string[] = [],
  sharedDirs: string[] = [],
): { path: string; moved: boolean; skipped?: 'unsaved' | 'missing' | 'same' | 'other-project' } {
  if (!currentProjFile || isAvntk(currentProjFile)) return { path: filePath, moved: false, skipped: 'unsaved' };
  const src = path.resolve(filePath);
  if (!fs.existsSync(src)) return { path: filePath, moved: false, skipped: 'missing' };
  const projDir = path.dirname(path.resolve(currentProjFile));
  if (isInsideDir(real(src), real(projDir))) return { path: src, moved: false, skipped: 'same' };
  if (isInAnotherProjectFolder(src, currentProjFile, appDataDir, recentProjFiles, sharedDirs)) {
    return { path: src, moved: false, skipped: 'other-project' };
  }
  const mediaDir = path.join(projDir, 'media');
  fs.mkdirSync(mediaDir, { recursive: true });
  const ext = path.extname(src), stem = path.basename(src, ext) || 'media';
  let dst = path.join(mediaDir, stem + ext);
  for (let i = 1; fs.existsSync(dst); i++) dst = path.join(mediaDir, `${stem} (${i})${ext}`);
  try {
    fs.renameSync(src, dst);
  } catch (e: any) {
    if (e?.code !== 'EXDEV') throw e;
    // discos/partições diferentes: copia atômica e só remove o original depois
    const tmp = dst + '.tmp';
    try {
      fs.copyFileSync(src, tmp);
      fs.renameSync(tmp, dst);
      fs.unlinkSync(src);
    } catch (err) {
      fs.rmSync(tmp, { force: true });
      throw err;
    }
  }
  return { path: dst, moved: true };
}

const stemOf = (f: string) => path.basename(f).replace(/((\.anim)?(\.autosave)?\.json|\.avntk)$/i, '');
/** Apagar um projeto leva a pasta dele junto, com tudo o que há dentro. `dir` é null quando a pasta não é só dele:
 *  é um lugar comum (`shared`: Documentos, a pasta de projetos…), contém um desses, ou guarda outro projeto (`others`).
 *  Uma cópia com o mesmo nome, numa subpasta, é do próprio projeto. */
export function projectFolder(file: string, shared: string[]): { dir: string | null; files: number; bytes: number; others: string[] } {
  const dir = path.dirname(path.resolve(file)), no = { dir: null, files: 1, bytes: fs.statSync(file).size, others: [] as string[] };
  if (isSharedDir(dir, shared) || fs.lstatSync(dir).isSymbolicLink()) return no;
  const mine = stemOf(file), others: string[] = []; let files = 0, bytes = 0;
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name); if (e.isDirectory()) { walk(p); continue }
      files++; if (!e.isFile()) continue; const size = fs.statSync(p).size; bytes += size;
      if (stemOf(p) === mine) continue; if (isAvntk(p)) { others.push(stemOf(p)); continue }
      if (!/\.json$/i.test(p) || size > 200e6) continue;
      try { if (Array.isArray(JSON.parse(fs.readFileSync(p, 'utf8'))?.clips)) others.push(stemOf(p)) } catch { /* JSON de outra coisa, ou quebrado: não é projeto */ }
    }
  };
  walk(dir); return others.length ? { ...no, others: [...new Set(others)] } : { dir, files, bytes, others };
}

/** onde um projeto novo é gravado: uma pasta com o nome dele, dentro da pasta de projetos. Uma pasta vazia com esse nome serve; qualquer outra coisa conta como nome em uso */
export function projectHome(root: string, raw: string): { path: string } | { exists: true } | { bad: true } {
  const name = cleanName(raw); if (!name || name.startsWith('.')) return { bad: true };
  const dir = path.join(root, name), file = path.join(dir, name + '.json'), loose = path.join(root, name + '.json');
  if (fs.existsSync(loose)) return { exists: true };
  if (fs.existsSync(dir) && (!fs.statSync(dir).isDirectory() || fs.readdirSync(dir).some(f => f !== '.DS_Store'))) return { exists: true };
  return { path: file };
}
