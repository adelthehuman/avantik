// Empacota o Avantik para Linux: cópia do Electron com o editor compilado e onnxruntime-node (linux-x64 / linux-arm64).
// Uso: node pack-linux.mjs [pasta-destino]   (padrão: out/Avantik-linux)
// Ao atualizar uma instalação existente, preserva Projetos/ e Whisper/ intactos.
import { execFileSync as run } from 'node:child_process';
import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const ARCH = process.arch; // x64 ou arm64
const DEST = path.resolve(process.argv[2] || path.join('out', `${pkg.productName}-linux`));
const R = path.join(DEST, 'resources');
const ELECTRON_DIST = path.resolve('node_modules/electron/dist');

if (!existsSync(path.join(ELECTRON_DIST, 'electron'))) {
  run(process.execPath, ['node_modules/electron/install.js'], { stdio: 'inherit' });
}

// Preserva pastas de dados do usuário caso DEST já exista
const KEEP = new Set(['Projetos', 'projects', 'Whisper']);
mkdirSync(DEST, { recursive: true });
for (const entry of readdirSync(DEST)) {
  if (KEEP.has(entry)) continue;
  rmSync(path.join(DEST, entry), { recursive: true, force: true });
}

// Runtime do Electron (preserva symlinks e permissões executáveis)
cpSync(ELECTRON_DIST, DEST, { recursive: true, verbatimSymlinks: true });
renameSync(path.join(DEST, 'electron'), path.join(DEST, pkg.name));
chmodSync(path.join(DEST, pkg.name), 0o755);
rmSync(path.join(R, 'default_app.asar'), { force: true });

// Código compilado do editor e helpers ONNX
const APP = path.join(R, 'app');
mkdirSync(APP, { recursive: true });
cpSync('dist', path.join(APP, 'dist'), { recursive: true, filter: f => !f.endsWith('.map') });
cpSync('projects/relogio-laptop-controle', path.join(APP, 'examples'), { recursive: true });
const { name, productName, version, main } = pkg;
writeFileSync(path.join(APP, 'package.json'), JSON.stringify({ name, productName, version, main }));

// onnxruntime-node (somente binários linux/<arch>) + onnxruntime-common
const NM = path.join(APP, 'node_modules');
mkdirSync(NM, { recursive: true });
cpSync('node_modules/onnxruntime-common', path.join(NM, 'onnxruntime-common'), { recursive: true, verbatimSymlinks: true });
cpSync('node_modules/onnxruntime-node', path.join(NM, 'onnxruntime-node'), {
  recursive: true,
  verbatimSymlinks: true,
  filter: src => {
    const rel = path.relative('node_modules/onnxruntime-node', src).replace(/\\/g, '/');
    if (rel.startsWith('bin/napi-v6/')) {
      const rest = rel.slice('bin/napi-v6/'.length);
      if (rest && !rest.startsWith('linux')) return false;
      if (rest.startsWith('linux/') && !rest.startsWith(`linux/${ARCH}`)) return false;
    }
    return true;
  },
});

// FFmpeg e Whisper embutidos (opcionais, se estiverem presentes no repo)
if (existsSync('ffmpeg/bin/ffmpeg')) cpSync('ffmpeg/bin', path.join(R, 'ffmpeg'), { recursive: true, verbatimSymlinks: true });
if (existsSync('whisper/bin/whisper-cli')) cpSync('whisper/bin', path.join(R, 'whisper'), { recursive: true, verbatimSymlinks: true });

copyFileSync('LICENSE', path.join(DEST, 'LICENSE.txt'));
copyFileSync('LICENSE', path.join(R, 'LICENSE.txt'));
if (existsSync('assets/icon.png')) copyFileSync('assets/icon.png', path.join(DEST, `${pkg.name}.png`));

console.log(`Avantik ${version} (Linux ${ARCH}) pronto em: ${DEST}`);
