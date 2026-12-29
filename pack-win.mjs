// Empacota o Avantik para Windows: cópia do Electron com o editor v0.8.1 e onnxruntime-node (win32-x64).
// Uso: node pack-win.mjs [pasta-destino]   (padrão: out/Avantik-win)
// Ao atualizar uma instalação existente (ex.: F:\Avantik), preserva Projetos/ e Whisper/ intactos.
import { execFileSync as run } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/** cópia recursiva segura entre unidades no Windows (evita crash do fs.cpSync entre discos no Node 26) */
function copyTree(src, dst, filter = () => true) {
  if (!filter(src)) return;
  const st = statSync(src);
  if (st.isDirectory()) {
    mkdirSync(dst, { recursive: true });
    for (const d of readdirSync(src)) copyTree(path.join(src, d), path.join(dst, d), filter);
  } else {
    mkdirSync(path.dirname(dst), { recursive: true });
    copyFileSync(src, dst);
  }
}

const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const DEST = path.resolve(process.argv[2] || path.join('out', `${pkg.productName}-win`));
const R = path.join(DEST, 'resources');
const ELECTRON_DIST = path.resolve('node_modules/electron/dist');

if (!existsSync(path.join(ELECTRON_DIST, 'electron.exe'))) {
  run(process.execPath, ['node_modules/electron/install.js'], { stdio: 'inherit' });
}

// Preserva pastas de dados do usuário caso DEST já exista (ex.: F:\Avantik\Projetos e F:\Avantik\Whisper)
const KEEP = new Set(['Projetos', 'projects', 'Whisper', 'Avantik.ico']);
mkdirSync(DEST, { recursive: true });
for (const entry of readdirSync(DEST)) {
  if (KEEP.has(entry)) continue;
  rmSync(path.join(DEST, entry), { recursive: true, force: true });
}

// Runtime do Electron
copyTree(ELECTRON_DIST, DEST);
renameSync(path.join(DEST, 'electron.exe'), path.join(DEST, `${pkg.productName}.exe`));
rmSync(path.join(R, 'default_app.asar'), { force: true });

// Código compilado do editor e helpers ONNX
const APP = path.join(R, 'app');
mkdirSync(APP, { recursive: true });
copyTree('dist', path.join(APP, 'dist'), f => !f.endsWith('.map'));
copyTree('projects/relogio-laptop-controle', path.join(APP, 'examples'));
const { name, productName, version, main } = pkg;
writeFileSync(path.join(APP, 'package.json'), JSON.stringify({ name, productName, version, main }));

// onnxruntime-node (somente binários win32/x64) + onnxruntime-common
const NM = path.join(APP, 'node_modules');
mkdirSync(NM, { recursive: true });
copyTree('node_modules/onnxruntime-common', path.join(NM, 'onnxruntime-common'));
copyTree('node_modules/onnxruntime-node', path.join(NM, 'onnxruntime-node'), src => {
  const rel = path.relative('node_modules/onnxruntime-node', src).replace(/\\/g, '/');
  if (rel.startsWith('bin/napi-v6/')) {
    const rest = rel.slice('bin/napi-v6/'.length);
    if (rest && !rest.startsWith('win32')) return false;
    if (rest.startsWith('win32/') && !rest.startsWith('win32/x64')) return false;
  }
  return true;
});

// FFmpeg e Whisper embutidos (opcionais, se estiverem presentes no repo)
if (existsSync('ffmpeg/bin/ffmpeg.exe')) copyTree('ffmpeg/bin', path.join(R, 'ffmpeg'));
if (existsSync('whisper/bin/whisper-cli.exe')) copyTree('whisper/bin', path.join(R, 'whisper'));

// Runtimes VC++/OpenMP para o whisper-cli CPU em Windows sem Redistribuível instalado
const sys32 = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
const vcrtDir = path.join(R, 'vcrt');
for (const dll of ['vcomp140.dll', 'msvcp140.dll', 'vcruntime140.dll', 'vcruntime140_1.dll']) {
  const src = path.join(sys32, dll);
  if (existsSync(src)) {
    mkdirSync(vcrtDir, { recursive: true });
    copyFileSync(src, path.join(vcrtDir, dll));
  }
}

copyFileSync('LICENSE', path.join(DEST, 'LICENSE.txt'));
copyFileSync('LICENSE', path.join(R, 'LICENSE.txt'));

// O ONNX (voz, recorte, rastreamento e câmera lenta) também precisa do VC++, com duas DLLs a mais. Ao lado do .node o Windows as acha
// antes das do sistema, que podem faltar ou ser antigas. Sem alguma delas nada disso abre: aqui a falta para o empacotamento
const ORT = path.join(NM, 'onnxruntime-node/bin/napi-v6/win32/x64');
for (const dll of ['msvcp140.dll', 'msvcp140_1.dll', 'msvcp140_atomic_wait.dll', 'vcruntime140.dll', 'vcruntime140_1.dll']) copyFileSync(path.join(sys32, dll), path.join(ORT, dll));

// Ícone ICO (gera a partir de assets/icon.png embutindo PNG 256×256 se ainda não existir)
const icoPath = path.join(DEST, `${pkg.productName}.ico`);
if (!existsSync(icoPath) && existsSync('assets/icon.png')) {
  const png = readFileSync('assets/icon.png');
  const hdr = Buffer.alloc(22);
  hdr.writeUInt16LE(0, 0);
  hdr.writeUInt16LE(1, 2);
  hdr.writeUInt16LE(1, 4);
  hdr.writeUInt8(0, 6); // 256
  hdr.writeUInt8(0, 7); // 256
  hdr.writeUInt8(0, 8);
  hdr.writeUInt8(0, 9);
  hdr.writeUInt16LE(1, 10);
  hdr.writeUInt16LE(32, 12);
  hdr.writeUInt32LE(png.length, 14);
  hdr.writeUInt32LE(22, 18);
  writeFileSync(icoPath, Buffer.concat([hdr, png]));
}

// Aplica ícone e metadados de versão no Avantik.exe quando rcedit está disponível
try {
  const { rcedit } = await import('rcedit');
  await rcedit(path.join(DEST, `${pkg.productName}.exe`), {
    icon: existsSync(icoPath) ? icoPath : undefined,
    'file-version': version,
    'product-version': version,
    'version-string': {
      ProductName: productName,
      FileDescription: `${productName} Video & Motion Editor`,
      InternalName: productName,
      OriginalFilename: `${productName}.exe`,
    },
  });
} catch (e) {
  console.warn('aviso: rcedit não aplicado:', e?.message || e);
}

console.log(`Avantik ${version} (Windows) pronto em: ${DEST}`);
