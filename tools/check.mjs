// Roda as conferências de tools/check-*.ts: empacota cada uma com o esbuild e executa no Node, sem Electron.
import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = mkdtempSync(path.join(os.tmpdir(), 'avantik-check-'));
let failed = 0;
try {
  for (const f of readdirSync('tools').filter(f => /^check-.*\.ts$/.test(f)).sort()) {
    const out = path.join(dir, f.replace(/\.ts$/, '.mjs'));
    await build({ entryPoints: [path.join('tools', f)], bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'warning' });
    const r = spawnSync(process.execPath, [out], { stdio: 'inherit' });
    if (r.status) { failed++; console.error(`${f}: falhou`) }
  }
} finally { rmSync(dir, { recursive: true, force: true }) }
process.exit(failed ? 1 : 0);
