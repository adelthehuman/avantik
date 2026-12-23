// Inicia o Electron em desenvolvimento, tratando a restrição de userns do AppArmor no Ubuntu 24.04+
// quando node_modules/electron/dist/chrome-sandbox não tem bit SUID.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const electronBin = require('electron');
const extra = [];

if (process.platform === 'linux') {
  try {
    const restricted = readFileSync('/proc/sys/kernel/apparmor_restrict_unprivileged_userns', 'utf8').trim() === '1';
    if (restricted) {
      const sb = path.join(path.dirname(electronBin), 'chrome-sandbox');
      let suid = false;
      try { const st = statSync(sb); suid = st.uid === 0 && (st.mode & 0o4000) !== 0 } catch { /* sem chrome-sandbox */ }
      if (!suid) extra.push('--no-sandbox');
    }
  } catch { /* kernel sem restrição de userns */ }
}

const child = spawn(electronBin, [...extra, ...process.argv.slice(2)], { stdio: 'inherit' });
child.on('close', (code, sig) => {
  if (sig) process.kill(process.pid, sig);
  process.exit(code ?? 1);
});
