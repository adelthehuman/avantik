// Empacotamento e abertura de projetos autossuficientes (.avntk = ZIP com project.anim.json + mídias/fontes/LUTs)
// e busca recursiva de mídias ausentes para revinculação.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile, execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { AvantikError } from '../errors';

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

const runZip = (cwd: string, outZip: string) => new Promise<void>((res, rej) => {
  if (process.platform === 'win32') {
    // bsdtar (Windows 10/11) cria ZIP padrão com suporte a ZIP64 (> 4 GB) por streaming;
    // passa os itens de topo (sem '.') para não gravar prefixo "./" nas entradas do ZIP
    const items = fs.readdirSync(cwd);
    execFile('tar.exe', ['-a', '-cf', outZip, ...items], { cwd, maxBuffer: 16 * 1024 * 1024, windowsHide: true }, err => err ? rej(err) : res());
  } else {
    execFile('/usr/bin/zip', ['-r', '-q', outZip, '.'], { cwd, maxBuffer: 16 * 1024 * 1024 }, err => err ? rej(err) : res());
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

/** abre um pacote .avntk extraindo os arquivos em packagesDir e resolvendo os caminhos relativos */
export function readAvntk(avntkPath: string, packagesDir: string): { path: string; text: string; at: number } {
  const st = fs.statSync(avntkPath);
  const key = crypto.createHash('sha1').update(`${avntkPath}|${st.mtimeMs}|${st.size}`).digest('hex').slice(0, 14);
  const stem = safeFile(path.basename(avntkPath, path.extname(avntkPath))).slice(0, 40);
  const outDir = path.join(packagesDir, `${stem}_${key}`);
  const marker = path.join(outDir, '.ok');
  if (!fs.existsSync(marker)) {
    fs.rmSync(outDir, { recursive: true, force: true });
    fs.mkdirSync(outDir, { recursive: true });
    if (process.platform === 'win32') execFileSync('tar.exe', ['-xf', avntkPath, '-C', outDir], { maxBuffer: 16 * 1024 * 1024, windowsHide: true });
    else execFileSync('/usr/bin/unzip', ['-oq', avntkPath, '-d', outDir], { maxBuffer: 16 * 1024 * 1024 });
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
