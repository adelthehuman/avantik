// Monta out/Avantik-<versão>-win-x64.zip a partir de out/Avantik-win: descompactar e abrir Avantik.exe.
// Paralelo ao dmg.mjs do Mac: não altera nada do empacotamento macOS.
import { execFileSync as run } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const { productName: NAME, version } = JSON.parse(readFileSync('package.json', 'utf8'));
const SRC = path.resolve(process.argv[2] || path.join('out', `${NAME}-win`));
const OUT = path.resolve('out', `${NAME}-${version}-win-x64.zip`);

function copyTree(src, dst) {
  const st = statSync(src);
  if (st.isDirectory()) {
    mkdirSync(dst, { recursive: true });
    for (const d of readdirSync(src)) copyTree(path.join(src, d), path.join(dst, d));
  } else {
    mkdirSync(path.dirname(dst), { recursive: true });
    copyFileSync(src, dst);
  }
}

for (const f of [
  `${NAME}.exe`,
  `${NAME}.ico`,
  'LICENSE.txt',
  'resources/app/package.json',
  'resources/app/dist/main.js',
  'resources/app/dist/editor.js',
  'resources/app/dist/render.js',
  'resources/app/dist/mcp.js',
  'resources/app/dist/matte-win.js',
  'resources/app/dist/voice-win.js',
  'resources/app/dist/track-win.js',
  'resources/app/dist/flow-win.js',
  'resources/app/node_modules/onnxruntime-node/package.json',
  ...['msvcp140', 'msvcp140_1', 'msvcp140_atomic_wait', 'vcruntime140', 'vcruntime140_1'].map(n => `resources/app/node_modules/onnxruntime-node/bin/napi-v6/win32/x64/${n}.dll`),
]) {
  if (!existsSync(path.join(SRC, f))) {
    console.error(`falta ${f} em ${SRC}. Rode npm run app:win antes.`);
    process.exit(1);
  }
}

const stage = mkdtempSync(path.join(tmpdir(), 'avantik-win-zip-'));
try {
  copyTree(SRC, path.join(stage, NAME));
  writeFileSync(path.join(stage, 'How to install.txt'), `${NAME} ${version} (Windows x64)
Needs Windows 10 or 11 (64-bit) and FFmpeg installed on PATH (e.g. winget install Gyan.FFmpeg).

1. Extract the "${NAME}" folder anywhere you like (for example C:\\Apps\\${NAME} or F:\\${NAME}).
2. Open ${NAME}.exe. If Windows SmartScreen warns about an unsigned app, click "More info" -> "Run anyway".
3. Offline AI features (person cutout, voice isolation, face/object tracking, optical flow) and Whisper captions download their local models once on first use and then run 100% offline with GPU acceleration when available.

To update: extract the new version over the existing folder (keep your Projetos/ and Whisper/ folders if you use them).
Settings and downloaded models live in %APPDATA%\\${NAME}.

----

Precisa do Windows 10 ou 11 (64 bits) e do FFmpeg instalado no PATH (ex.: winget install Gyan.FFmpeg).

1. Extraia a pasta "${NAME}" onde preferir (por exemplo C:\\Apps\\${NAME} ou F:\\${NAME}).
2. Abra o ${NAME}.exe. Se o Windows SmartScreen avisar sobre app sem assinatura paga, clique em "Mais informações" -> "Executar assim mesmo".
3. Os recursos de IA offline (recorte de pessoa, isolamento de voz, rastreamento de rosto/objeto, fluxo óptico) e legendas Whisper baixam os modelos locais uma única vez no primeiro uso e depois rodam 100% sem internet com aceleração da placa de vídeo quando disponível.

Para atualizar: extraia a versão nova por cima da pasta existente (mantenha suas pastas Projetos/ e Whisper/ se usar).
Preferências e modelos baixados ficam em %APPDATA%\\${NAME}.

Source code / Código-fonte: https://github.com/adelthehuman/avantik (GPL-3.0)
`);
  mkdirSync(path.dirname(OUT), { recursive: true });
  rmSync(OUT, { force: true });
  // passa os itens de topo (sem '.') para o ZIP não ter prefixo "./" (que o Explorer do Windows oculta)
  const items = readdirSync(stage);
  run('tar.exe', ['-a', '-cf', OUT, ...items], { cwd: stage, windowsHide: true, stdio: 'inherit' });
} finally {
  rmSync(stage, { recursive: true, force: true });
}

console.log('pacote Windows pronto:', OUT);
