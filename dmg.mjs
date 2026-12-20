// Monta out/Avantik-<versão>-arm64.dmg a partir do Avantik.app: arrastar para Aplicativos e pronto.
// O app não tem certificado da Apple: quem baixa precisa liberar a primeira abertura (o arquivo de texto explica).
import { execFileSync as run } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const { productName: NAME, version } = JSON.parse(readFileSync('package.json', 'utf8')), APP = `${NAME}.app`, OUT = path.resolve('out', `${NAME}-${version}-arm64.dmg`);
// num app para outras pessoas nada pode faltar em silêncio
for (const f of ['ffmpeg/ffmpeg', 'ffmpeg/ffprobe', 'ffmpeg/libdav1d.7.dylib', 'ffmpeg/LICENSES.txt', 'whisper/whisper-cli', 'whisper/LICENSE.txt', 'app/dist/matte', 'app/dist/track', 'app/dist/voice', 'app/dist/flow', 'LICENSE.txt'])
  if (!existsSync(path.join(APP, 'Contents/Resources', f))) { console.error(`falta ${f} no ${APP}. Rode ffmpeg/build.sh, whisper/build.sh e npm run app`); process.exit(1) }
run('codesign', ['--verify', '--deep', '--strict', APP], { stdio: 'inherit' });

const dir = mkdtempSync(path.join(tmpdir(), 'dmg-'));
try {
  run('ditto', [APP, path.join(dir, APP)]); symlinkSync('/Applications', path.join(dir, 'Applications'));
  writeFileSync(path.join(dir, 'How to install.txt'), `${NAME} ${version}
Needs a Mac with Apple Silicon and macOS 27.2 or later.

1. Drag ${NAME} to the Applications folder.
2. Open it. The first time, macOS blocks it, because ${NAME} is a free app without a paid Apple certificate. Click Done.
3. Open System Settings > Privacy & Security, scroll down to the message about ${NAME} and click Open Anyway.
You only do this once for each version you download.

----

Precisa de um Mac com Apple Silicon e macOS 27.2 ou mais novo.

1. Arraste o ${NAME} para a pasta Aplicativos.
2. Abra. Na primeira vez o macOS bloqueia, porque o ${NAME} é um app gratuito, sem o certificado pago da Apple. Clique em OK.
3. Abra Ajustes do Sistema > Privacidade e Segurança, desça até o aviso sobre o ${NAME} e clique em Abrir Mesmo Assim.
Só é preciso fazer isso uma vez para cada versão baixada.

Source code / Código-fonte: https://github.com/adelthehuman/avantik (GPL-3.0)
`);
  mkdirSync('out', { recursive: true }); rmSync(OUT, { force: true });
  run('hdiutil', ['create', '-quiet', '-volname', `${NAME} ${version}`, '-srcfolder', dir, '-fs', 'APFS', '-format', 'ULMO', OUT], { stdio: 'inherit' });
  run('hdiutil', ['verify', '-quiet', OUT], { stdio: 'inherit' });
} finally { rmSync(dir, { recursive: true, force: true }) }
console.log('instalador pronto:', OUT);
