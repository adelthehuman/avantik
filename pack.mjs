// Monta "Avantik.app": cópia do Electron com o editor compilado dentro.
import { execFileSync as run } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const APP = path.resolve(`${pkg.productName}.app`), C = path.join(APP, 'Contents'), R = path.join(C, 'Resources');
if (!existsSync('node_modules/electron/dist/Electron.app')) run(process.execPath, ['node_modules/electron/install.js'], { stdio: 'inherit' }); // o npm nem sempre baixa o Electron sozinho
rmSync(APP, { recursive: true, force: true });
run('ditto', ['node_modules/electron/dist/Electron.app', APP]);

// código do editor
rmSync(path.join(R, 'default_app.asar'), { force: true });
mkdirSync(path.join(R, 'app'));
cpSync('dist', path.join(R, 'app/dist'), { recursive: true, filter: f => !f.endsWith('.map') });
cpSync('projects/relogio-laptop-controle', path.join(R, 'app/examples'), { recursive: true }); // só o exemplo do menu File
const { name, productName, version, main } = pkg;
writeFileSync(path.join(R, 'app/package.json'), JSON.stringify({ name, productName, version, main }));

// ffmpeg e ffprobe próprios (ffmpeg/build.sh), com as licenças
if (existsSync('ffmpeg/bin/ffmpeg')) cpSync('ffmpeg/bin', path.join(R, 'ffmpeg'), { recursive: true });
else console.warn('aviso: sem ffmpeg/bin, o app vai depender do ffmpeg do sistema. Rode ffmpeg/build.sh para embutir.');

cpSync('LICENSE', path.join(R, 'LICENSE.txt'));

// ícone
const tmp = mkdtempSync(path.join(tmpdir(), 'icone-')), set = path.join(tmp, 'icon.iconset');
mkdirSync(set);
for (const s of [16, 32, 128, 256, 512]) for (const k of [1, 2])
  run('sips', ['-z', `${s * k}`, `${s * k}`, 'assets/icon.png', '--out', path.join(set, `icon_${s}x${s}${k === 2 ? '@2x' : ''}.png`)], { stdio: 'ignore' });
run('iconutil', ['-c', 'icns', set, '-o', path.join(R, 'editor.icns')]);
rmSync(tmp, { recursive: true, force: true });

// identidade
const plist = path.join(C, 'Info.plist');
const set_ = (k, v) => run('plutil', ['-replace', k, '-string', v, plist]);
set_('CFBundleName', productName); set_('CFBundleDisplayName', productName);
set_('CFBundleIdentifier', 'local.avantik'); set_('CFBundleIconFile', 'editor.icns');
set_('CFBundleShortVersionString', version); set_('CFBundleVersion', version);
try { run('plutil', ['-remove', 'CFBundleIconName', plist], { stdio: 'ignore' }) } catch { }
try { run('plutil', ['-remove', 'ElectronAsarIntegrity', plist], { stdio: 'ignore' }) } catch { }

// assinatura local (só para este Mac)
run('codesign', ['--force', '--deep', '--sign', '-', APP], { stdio: 'inherit' });
run('codesign', ['--verify', '--deep', APP], { stdio: 'inherit' });
console.log('app pronto:', APP);
