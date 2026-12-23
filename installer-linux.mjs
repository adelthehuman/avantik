// Monta pacotes Linux (.deb e AppImage) a partir de out/Avantik-linux.
// Uso: node installer-linux.mjs [--deb] [--appimage] [pasta-origem]
// Sem flags, gera os dois formatos em out/.
import { execFileSync as run } from 'node:child_process';
import { chmodSync, copyFileSync, cpSync, createWriteStream, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import https from 'node:https';
import { tmpdir } from 'node:os';
import path from 'node:path';

const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const { name: BIN, productName: NAME, version } = pkg;
const args = process.argv.slice(2);
const wantDeb = args.includes('--deb') || (!args.includes('--deb') && !args.includes('--appimage'));
const wantAppImage = args.includes('--appimage') || (!args.includes('--deb') && !args.includes('--appimage'));
const posArg = args.find(a => !a.startsWith('-'));
const SRC = path.resolve(posArg || path.join('out', `${NAME}-linux`));

const DEB_ARCH = process.arch === 'arm64' ? 'arm64' : 'amd64';
const AI_ARCH = process.arch === 'arm64' ? 'aarch64' : 'x86_64';

for (const f of [
  BIN,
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
]) {
  if (!existsSync(path.join(SRC, f))) {
    console.error(`falta ${f} em ${SRC}. Rode npm run app:linux antes.`);
    process.exit(1);
  }
}

const DESKTOP = `[Desktop Entry]
Name=${NAME}
Comment=Open-source video and motion graphics editor
Exec=/usr/bin/${BIN} %F
Icon=${BIN}
Terminal=false
Type=Application
Categories=AudioVideo;Video;AudioVideoEditing;
MimeType=application/x-avantik-project;
StartupWMClass=${BIN}
StartupNotify=true
`;

const MIME_XML = `<?xml version="1.0" encoding="UTF-8"?>
<mime-info xmlns="http://www.freedesktop.org/standards/shared-mime-info">
  <mime-type type="application/x-avantik-project">
    <comment>Avantik Project Package</comment>
    <comment xml:lang="pt-BR">Pacote de Projeto Avantik</comment>
    <glob pattern="*.avntk"/>
  </mime-type>
</mime-info>
`;

function dirSizeKB(dir) {
  let bytes = 0;
  const walk = d => {
    for (const ent of readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, ent.name);
      if (ent.isDirectory()) walk(p);
      else if (ent.isFile()) bytes += statSync(p).size;
    }
  };
  walk(dir);
  return Math.ceil(bytes / 1024);
}

function buildDeb() {
  const OUT = path.resolve('out', `${BIN}_${version}_${DEB_ARCH}.deb`);
  const stage = mkdtempSync(path.join(tmpdir(), 'avantik-deb-'));
  try {
    const optApp = path.join(stage, 'opt', BIN);
    const usrBin = path.join(stage, 'usr', 'bin');
    const appsDir = path.join(stage, 'usr', 'share', 'applications');
    const mimeDir = path.join(stage, 'usr', 'share', 'mime', 'packages');
    const iconDir = path.join(stage, 'usr', 'share', 'icons', 'hicolor', '512x512', 'apps');
    const docDir = path.join(stage, 'usr', 'share', 'doc', BIN);
    const debianDir = path.join(stage, 'DEBIAN');

    for (const d of [optApp, usrBin, appsDir, mimeDir, iconDir, docDir, debianDir]) mkdirSync(d, { recursive: true });
    cpSync(SRC, optApp, { recursive: true, verbatimSymlinks: true });
    chmodSync(path.join(optApp, BIN), 0o755);

    // Wrapper em /usr/bin/avantik: usa sandbox nativo quando disponível; cai para --no-sandbox apenas se userns estiver bloqueado e chrome-sandbox sem SUID
    const launcher = `#!/bin/sh
set -e
APP="/opt/${BIN}/${BIN}"
SANDBOX="/opt/${BIN}/chrome-sandbox"
EXTRA=""
if [ -f /proc/sys/kernel/apparmor_restrict_unprivileged_userns ] && [ "$(cat /proc/sys/kernel/apparmor_restrict_unprivileged_userns 2>/dev/null)" = "1" ]; then
  if [ ! -u "$SANDBOX" ]; then
    EXTRA="--no-sandbox"
  fi
fi
exec "$APP" $EXTRA "$@"
`;
    const binPath = path.join(usrBin, BIN);
    writeFileSync(binPath, launcher);
    chmodSync(binPath, 0o755);

    writeFileSync(path.join(appsDir, `${BIN}.desktop`), DESKTOP);
    writeFileSync(path.join(mimeDir, `${BIN}.xml`), MIME_XML);
    if (existsSync('assets/icon.png')) copyFileSync('assets/icon.png', path.join(iconDir, `${BIN}.png`));
    copyFileSync('LICENSE', path.join(docDir, 'copyright'));

    const installedSize = dirSizeKB(stage);
    writeFileSync(path.join(debianDir, 'control'), `Package: ${BIN}
Version: ${version}
Section: video
Priority: optional
Architecture: ${DEB_ARCH}
Installed-Size: ${installedSize}
Maintainer: Avantik Contributors <https://github.com/adelthehuman/avantik>
Homepage: https://github.com/adelthehuman/avantik
Depends: libgtk-3-0t64 | libgtk-3-0, libnss3, libgbm1, libasound2t64 | libasound2, libxss1, libxtst6, xdg-utils, zip, unzip
Recommends: ffmpeg
Description: Open-source video and motion graphics editor
 Avantik is a timeline video and motion graphics editor with local offline AI
 tools (person cutout, voice isolation, face/object tracking, optical flow,
 and Whisper captions) and MCP integration.
`);

    const postinst = `#!/bin/sh
set -e
if [ -f "/opt/${BIN}/chrome-sandbox" ]; then
  chown root:root "/opt/${BIN}/chrome-sandbox" || true
  chmod 4755 "/opt/${BIN}/chrome-sandbox" || true
fi
update-desktop-database -q /usr/share/applications 2>/dev/null || true
update-mime-database /usr/share/mime 2>/dev/null || true
gtk-update-icon-cache -q -t -f /usr/share/icons/hicolor 2>/dev/null || true
`;
    const postrm = `#!/bin/sh
set -e
update-desktop-database -q /usr/share/applications 2>/dev/null || true
update-mime-database /usr/share/mime 2>/dev/null || true
gtk-update-icon-cache -q -t -f /usr/share/icons/hicolor 2>/dev/null || true
`;
    writeFileSync(path.join(debianDir, 'postinst'), postinst);
    writeFileSync(path.join(debianDir, 'postrm'), postrm);
    chmodSync(path.join(debianDir, 'postinst'), 0o755);
    chmodSync(path.join(debianDir, 'postrm'), 0o755);

    mkdirSync(path.dirname(OUT), { recursive: true });
    rmSync(OUT, { force: true });
    run('dpkg-deb', ['--build', '--root-owner-group', stage, OUT], { stdio: 'inherit' });
    console.log('pacote .deb pronto:', OUT);
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

function download(url, dest) {
  return new Promise((resolve, reject) => {
    const tmp = dest + '.download';
    const fail = err => { rmSync(tmp, { force: true }); reject(err) };
    const get = (u, redirects = 0) => {
      if (redirects > 8) return fail(new Error('Too many redirects'));
      https.get(u, { headers: { 'User-Agent': 'Avantik' } }, res => {
        if ([301, 302, 303, 307, 308].includes(res.statusCode || 0) && res.headers.location) {
          res.resume();
          return get(new URL(res.headers.location, u).href, redirects + 1);
        }
        if (res.statusCode !== 200) {
          res.resume();
          return fail(new Error(`HTTP ${res.statusCode} downloading ${u}`));
        }
        const out = createWriteStream(tmp);
        res.on('error', fail);
        out.on('error', fail);
        out.on('finish', () => out.close(() => {
          renameSync(tmp, dest);
          resolve();
        }));
        res.pipe(out);
      }).on('error', fail);
    };
    get(url);
  });
}

async function ensureAppImageTool() {
  try {
    const found = run('which', ['appimagetool'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    if (found) return { cmd: found, pre: [] };
  } catch { /* não instalado no sistema: baixa em out/.tools */ }
  const cacheDir = path.resolve('out', '.tools');
  mkdirSync(cacheDir, { recursive: true });
  const toolPath = path.join(cacheDir, `appimagetool-${AI_ARCH}.AppImage`);
  if (!existsSync(toolPath)) {
    const url = `https://github.com/AppImage/appimagetool/releases/download/continuous/appimagetool-${AI_ARCH}.AppImage`;
    console.log('baixando appimagetool:', url);
    await download(url, toolPath);
    chmodSync(toolPath, 0o755);
  }
  return { cmd: toolPath, pre: ['--appimage-extract-and-run'] };
}

async function buildAppImage() {
  const OUT = path.resolve('out', `${NAME}-${version}-linux-${AI_ARCH}.AppImage`);
  const tool = await ensureAppImageTool();
  const stage = mkdtempSync(path.join(tmpdir(), 'avantik-appimage-'));
  try {
    const appDir = path.join(stage, `${NAME}.AppDir`);
    const libDir = path.join(appDir, 'usr', 'lib', BIN);
    const iconsDir = path.join(appDir, 'usr', 'share', 'icons', 'hicolor', '512x512', 'apps');
    mkdirSync(libDir, { recursive: true });
    mkdirSync(iconsDir, { recursive: true });

    cpSync(SRC, libDir, { recursive: true, verbatimSymlinks: true });
    chmodSync(path.join(libDir, BIN), 0o755);

    if (existsSync('assets/icon.png')) {
      copyFileSync('assets/icon.png', path.join(appDir, `${BIN}.png`));
      copyFileSync('assets/icon.png', path.join(iconsDir, `${BIN}.png`));
      symlinkSync(`${BIN}.png`, path.join(appDir, '.DirIcon'));
    }

    writeFileSync(path.join(appDir, `${BIN}.desktop`), DESKTOP.replace(`Exec=/usr/bin/${BIN} %F`, `Exec=${BIN} %F`));

    // AppRun: detecta restrição de userns do Ubuntu 24.04+/26.04 (AppImages montam com nosuid)
    const appRun = `#!/bin/sh
set -e
HERE="$(dirname "$(readlink -f "$0")")"
APP="$HERE/usr/lib/${BIN}/${BIN}"
EXTRA=""
if [ -f /proc/sys/kernel/apparmor_restrict_unprivileged_userns ] && [ "$(cat /proc/sys/kernel/apparmor_restrict_unprivileged_userns 2>/dev/null)" = "1" ]; then
  EXTRA="--no-sandbox"
fi
exec "$APP" $EXTRA "$@"
`;
    const runPath = path.join(appDir, 'AppRun');
    writeFileSync(runPath, appRun);
    chmodSync(runPath, 0o755);

    mkdirSync(path.dirname(OUT), { recursive: true });
    rmSync(OUT, { force: true });
    run(tool.cmd, [...tool.pre, appDir, OUT], {
      stdio: 'inherit',
      env: { ...process.env, ARCH: AI_ARCH },
    });
    chmodSync(OUT, 0o755);
    console.log('AppImage pronto:', OUT);
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

if (wantDeb) buildDeb();
if (wantAppImage) await buildAppImage();
