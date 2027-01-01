// Monta "Avantik.app": cópia do Electron com o editor compilado dentro.
import { execFileSync as run } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync, readFileSync } from 'node:fs';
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
const EX = 'projects/relogio-laptop-controle', EXF = `${EX}/relogio-laptop-controle.json`; // só o exemplo do menu File
if (existsSync(EXF)) cpSync(EX, path.join(R, 'app/examples'), { recursive: true });
else { mkdirSync(path.join(R, 'app/examples')); writeFileSync(path.join(R, 'app/examples/relogio-laptop-controle.json'), run('git', ['show', `HEAD:${EXF}`])) } // apagado da pasta: vale o do último commit
const { name, productName, version, main } = pkg;
writeFileSync(path.join(R, 'app/package.json'), JSON.stringify({ name, productName, version, main }));

// ffmpeg e ffprobe próprios (ffmpeg/build.sh), com as licenças
if (existsSync('ffmpeg/bin/ffmpeg')) cpSync('ffmpeg/bin', path.join(R, 'ffmpeg'), { recursive: true });
else console.warn('aviso: sem ffmpeg/bin, o app vai depender do ffmpeg do sistema. Rode ffmpeg/build.sh para embutir.');

// motor das legendas (whisper/build.sh), com a licença
if (existsSync('whisper/bin/whisper-cli')) cpSync('whisper/bin', path.join(R, 'whisper'), { recursive: true });
else console.warn('aviso: sem whisper/bin, as legendas vão compilar o Whisper no primeiro uso. Rode whisper/build.sh para embutir.');

// onnxruntime (voz isolada): só os binários deste Mac. A biblioteca vem duas vezes no pacote do npm, com nomes diferentes; o programa abre a libonnxruntime.1.dylib
const NM = path.join(R, 'app/node_modules'), ORT = 'node_modules/onnxruntime-node'; mkdirSync(NM);
cpSync('node_modules/onnxruntime-common', path.join(NM, 'onnxruntime-common'), { recursive: true });
cpSync(ORT, path.join(NM, 'onnxruntime-node'), { recursive: true, filter: f => { const q = path.relative(ORT, f); return !/^bin\/napi-v\d+\/(?!darwin)/.test(q) && !/^bin\/.*libonnxruntime\.\d+\.\d+\.\d+\.dylib$/.test(q) && !/^script/.test(q) } });

cpSync('LICENSE', path.join(R, 'LICENSE.txt')); cpSync('assets/licenses/voice.txt', path.join(R, 'LICENSE-voice.txt'));

// ícone
const tmp = mkdtempSync(path.join(tmpdir(), 'icone-')), set = path.join(tmp, 'icon.iconset');
mkdirSync(set);
for (const s of [16, 32, 128, 256, 512]) for (const k of [1, 2])
  run('sips', ['-z', `${s * k}`, `${s * k}`, 'assets/icon.png', '--out', path.join(set, `icon_${s}x${s}${k === 2 ? '@2x' : ''}.png`)], { stdio: 'ignore' });
run('iconutil', ['-c', 'icns', set, '-o', path.join(R, 'editor.icns')]);
rmSync(path.join(R, 'electron.icns'), { force: true }); // sem ele, nada volta a mostrar o átomo do Electron
rmSync(tmp, { recursive: true, force: true });

// identidade
const plist = path.join(C, 'Info.plist');
const set_ = (k, v) => run('plutil', ['-replace', k, '-string', v, plist]);
set_('CFBundleName', productName); set_('CFBundleDisplayName', productName);
set_('CFBundleIdentifier', 'local.avantik'); set_('CFBundleIconFile', 'editor.icns');
set_('CFBundleShortVersionString', version); set_('CFBundleVersion', version);
set_('NSMicrophoneUsageDescription', 'Avantik uses the microphone to record a voiceover on the timeline, only when you press Record.');
set_('LSMinimumSystemVersion', '27.2'); // o mesmo do ffmpeg, do Whisper e dos programas em Swift: antes disso o macOS avisa em vez de abrir pela metade
// associa pacotes .avntk ao Avantik no Finder
run('plutil', ['-replace', 'CFBundleDocumentTypes', '-json', JSON.stringify([{
  CFBundleTypeName: 'Avantik Project Package',
  CFBundleTypeRole: 'Editor',
  CFBundleTypeExtensions: ['avntk'],
  CFBundleTypeIconFile: 'editor.icns',
  LSHandlerRank: 'Owner',
}]), plist]);
try { run('plutil', ['-remove', 'CFBundleIconName', plist], { stdio: 'ignore' }) } catch { }
try { run('plutil', ['-remove', 'ElectronAsarIntegrity', plist], { stdio: 'ignore' }) } catch { }

// assinatura local, sem certificado da Apple: em outro Mac a primeira abertura tem de ser liberada (dmg.mjs)
run('codesign', ['--force', '--deep', '--sign', '-', APP], { stdio: 'inherit' });
run('codesign', ['--verify', '--deep', APP], { stdio: 'inherit' });

// O ditto mantém as datas de 1979 do Electron: o macOS não percebe que o pacote mudou e segue com o nome e o ícone
// que registrou quando ele ainda era o Electron. Datas de agora e um novo registro trazem nome e ícone do Avantik.
const now = new Date(); for (const f of [path.join(C, 'Info.plist'), path.join(R, 'editor.icns'), C, APP]) utimesSync(f, now, now);
const LS = '/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister';
try { run(LS, ['-f', APP], { stdio: 'ignore' }) } catch { console.warn('aviso: não deu para registrar o app de novo; o Dock pode mostrar o ícone antigo até a próxima reinicialização') }
console.log('app pronto:', APP);
