// Transcrição local para legendas com tempo por palavra. O app leva o whisper.cpp pronto, com Metal (whisper/build.sh),
// e na primeira vez baixa só o modelo (SHA-1 conferido). Sem o motor embutido, baixa também o código (git) e o CMake, se faltar
// (SHA-256 conferido), e compila. Tudo em Whisper/ nos dados do app. O áudio nunca sai do Mac.
import { app, BrowserWindow } from 'electron';
import { createHash } from 'node:crypto';
import { spawn, ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import https from 'node:https';
import { FFMPEG } from './media';
import { AvantikError, note } from '../errors';
import { handle } from './log';
import { wordsFrom, type Word } from './words';

const VERSION = 'v1.9.6';
const CMAKE_VERSION = '4.5.1';
const CMAKE_URL = `https://github.com/Kitware/CMake/releases/download/v${CMAKE_VERSION}/cmake-${CMAKE_VERSION}-macos-universal.tar.gz`;
const CMAKE_SHA256 = 'e1fb288543e4eb2a410e385ecebc64323bda51f0205782f2b094ccd5d572ca2d';
const MODEL = 'ggml-large-v3-turbo-q5_0.bin';
/** preset do DTW para o modelo acima. Trocar o modelo pede outro preset e uma nova medida de DTW_LEAD e DTW_TAIL (words.ts) */
const DTW_PRESET = 'large.v3.turbo';
const MODEL_URL = 'https://huggingface.co/ggerganov/whisper.cpp/resolve/0b364b566045a405be7225ee1e415a073e04da77/ggml-large-v3-turbo-q5_0.bin?download=true';
const MODEL_SHA1 = 'e050f7970618a659205450ad97eb95a18d69c9ee';
const WIN = process.platform === 'win32';
const MAC = process.platform === 'darwin';
const LINUX = process.platform === 'linux';
const VULKAN_URL = 'https://github.com/nyancodex/whisper-server-vulkan-windows/releases/download/v0.1.0/whisper-server-bundle.zip';
const VULKAN_SHA256 = '587d04a2805737436d134ab9e02c80437f41a7cb64018a7cd4d8f65a76a56af1';
const CPU_URL = 'https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-x64.zip';
const CPU_SHA256 = 'ecca07b277d943e9b9f4712856a144b857271a6b333104e511e1988e80db582b';
const macHome = () => path.join(app.getPath('userData'), 'Whisper');
const homeFile = () => path.join(app.getPath('userData'), 'whisper-home.json');
function winHome(): string {
  try {
    const d = JSON.parse(fs.readFileSync(homeFile(), 'utf8')).dir;
    if (typeof d === 'string' && d.trim() && fs.existsSync(d)) return d;
  } catch { /* sem pasta salva ainda */ }
  const beside = path.join(path.dirname(process.execPath), 'Whisper');
  if (fs.existsSync(path.join(beside, 'bin', 'whisper-cli.exe')) || fs.existsSync(path.join(beside, 'models', MODEL))) return beside;
  return macHome();
}
const home = () => WIN ? winHome() : macHome();
const source = () => path.join(macHome(), 'whisper.cpp');
/** o motor que vem no app (whisper/build.sh). Sem ele, por exemplo num app compilado em casa, o setup compila um */
const OURS = WIN
  ? [path.join(process.resourcesPath || '', 'whisper/whisper-cli.exe'), path.join(__dirname, '../whisper/bin/whisper-cli.exe')].find(f => fs.existsSync(f))
  : [path.join(process.resourcesPath || '', 'whisper/whisper-cli'), path.join(__dirname, '../whisper/bin/whisper-cli')].find(f => fs.existsSync(f));
const cli = () => OURS || (WIN ? path.join(home(), 'bin', 'whisper-cli.exe') : path.join(source(), 'build', 'bin', 'whisper-cli'));
const model = () => path.join(home(), 'models', MODEL);
const bundledCmake = () => path.join(macHome(), 'tools', `cmake-${CMAKE_VERSION}-macos-universal`, 'CMake.app', 'Contents', 'bin', 'cmake');
let win: (() => BrowserWindow | null) = () => null;
let child: ChildProcess | null = null;
let cancelled = false;
const progress = (s: string) => { const w = win(); if (w && !w.isDestroyed()) w.webContents.send('whisperProgress', s) };

function run(bin: string, args: string[], stage: string, cwd?: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const p = spawn(bin, args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: WIN, ...(cwd ? { cwd } : {}) }); child = p; let tail = '';
    p.stderr.on('data', d => {
      const s = String(d); tail = (tail + s).slice(-5000);
      const pct = /(?:^|\s)(\d{1,3})%/.exec(s)?.[1]; progress(pct ? `${stage} · ${pct}%` : stage);
    });
    p.on('error', reject); p.on('close', code => { if (child === p) child = null; if (cancelled) reject(new Error('Cancelled')); else if (code === 0) resolve(); else reject(new Error(tail || `${bin} exited with code ${code}`)) });
  });
}

function download(url: string, dest: string, stage: string, algorithm: 'sha1' | 'sha256', expectedHash: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const tmp = dest + '.download'; let req: any, settled = false;
    const fail = (e: unknown) => { if (settled) return; settled = true; if (child === (req as any)) child = null; fs.rmSync(tmp, { force: true }); reject(e) };
    const get = (u: string, redirects = 0) => {
      if (redirects > 8) return fail(new Error('Too many download redirects'));
      req = https.get(u, res => {
        if ([301, 302, 303, 307, 308].includes(res.statusCode || 0) && res.headers.location) { res.resume(); return get(new URL(res.headers.location, u).href, redirects + 1) }
        if (res.statusCode !== 200) { res.resume(); return fail(new Error(`Download returned HTTP ${res.statusCode}`)) }
        const total = Number(res.headers['content-length']) || 0; let got = 0; const hash = createHash(algorithm);
        const out = fs.createWriteStream(tmp); res.on('data', d => { got += d.length; hash.update(d); if (total) progress(`${stage} · ${Math.floor(got / total * 100)}%`) });
        res.on('error', fail); out.on('error', fail); out.on('finish', () => {
          out.close(() => {
            if (cancelled) return fail(new Error('Cancelled'));
            if (hash.digest('hex') !== expectedHash) return fail(new Error(`${stage} checksum did not match`));
            fs.renameSync(tmp, dest); settled = true; resolve();
          });
        }); res.pipe(out);
      });
      req.on('error', fail);
    };
    child = { kill: () => req?.destroy(new Error('Cancelled')) } as any;
    get(url);
  });
}

function findTool(name: string, extra: string[] = []) {
  const names = WIN ? [name + '.exe', name] : [name];
  const search = [...(process.env.PATH || '').split(path.delimiter), '/opt/homebrew/bin', '/usr/local/bin', '/opt/local/bin', '/usr/bin', '/bin', ...extra];
  for (const n of names) {
    const found = [...new Set(search)].map(d => path.isAbsolute(d) ? path.join(d, n) : '').find(f => {
      try { fs.accessSync(f, fs.constants.X_OK); return fs.statSync(f).isFile() } catch { return false }
    });
    if (found) return found;
  }
  return null;
}
async function cmakeTool() {
  const present = findTool('cmake', ['/Applications/CMake.app/Contents/bin']); if (present) return present;
  const archive = path.join(home(), `cmake-${CMAKE_VERSION}-macos-universal.tar.gz`), install = path.join(home(), 'tools');
  fs.mkdirSync(install, { recursive: true });
  if (!fs.existsSync(bundledCmake())) {
    await download(CMAKE_URL, archive, `Downloading CMake ${CMAKE_VERSION} · about 90 MB`, 'sha256', CMAKE_SHA256);
    await run('tar', ['-xzf', archive, '-C', install], 'Unpacking CMake');
    fs.rmSync(archive, { force: true });
  }
  if (!fs.existsSync(bundledCmake())) throw new Error('The downloaded CMake package did not contain cmake');
  return bundledCmake();
}

function modelStatus() { return fs.existsSync(model()) }
function backendFile() { return path.join(path.dirname(cli()), 'backend.txt') }
function engineStatus() {
  if (OURS) return true;
  if (WIN || LINUX) return fs.existsSync(cli());
  const cache = path.join(source(), 'build', 'CMakeCache.txt');
  try { return fs.existsSync(cli()) && /^GGML_METAL:BOOL=ON$/m.test(fs.readFileSync(cache, 'utf8')) } catch { return false }
}
function backendName() {
  if (!engineStatus()) return '';
  if (MAC) return 'metal';
  try { const b = fs.readFileSync(backendFile(), 'utf8').trim(); return b === 'vulkan' || b === 'cuda' || b === 'cpu' ? b : 'cpu' } catch { return 'cpu' }
}
function status() { const b = backendName(); return { ready: engineStatus() && modelStatus(), engine: engineStatus(), metal: b === 'metal', model: modelStatus(), modelName: 'Whisper large-v3-turbo Q5_0 · about 550 MB', backend: b } }

function findExe(dir: string): string | null {
  for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) { const f = findExe(p); if (f) return f }
    else if (d.name.toLowerCase() === 'whisper-cli.exe') return p;
  }
  return null;
}
const WIN_RT_DLLS = ['vcomp140.dll', 'msvcp140.dll', 'vcruntime140.dll', 'vcruntime140_1.dll'];
const WIN_VULKAN = { url: VULKAN_URL, sha: VULKAN_SHA256, backend: 'vulkan', label: 'graphics card' };
const WIN_CPU = { url: CPU_URL, sha: CPU_SHA256, backend: 'cpu', label: 'CPU' };
const hasVulkan = () => fs.existsSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'vulkan-1.dll'));
/** copia runtimes VC++/OpenMP embutidos no app para o bin/ do Whisper quando faltarem (CPU oficial usa VCOMP140) */
function ensureWinRuntime(dest: string) {
  const srcDir = path.join(process.resourcesPath || '', 'vcrt');
  if (!fs.existsSync(srcDir) || !fs.existsSync(dest)) return;
  const have = new Set(fs.readdirSync(dest).map(n => n.toLowerCase()));
  for (const dll of WIN_RT_DLLS) {
    if (have.has(dll)) continue;
    const src = path.join(srcDir, dll);
    if (fs.existsSync(src)) try { fs.copyFileSync(src, path.join(dest, dll)) } catch { /* sem permissão para copiar runtime */ }
  }
}
function cliOk(backend?: string): Promise<boolean> {
  return new Promise(resolve => {
    const p = spawn(cli(), ['-h'], { cwd: path.dirname(cli()), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    p.stdout.on('data', d => out += d);
    p.stderr.on('data', d => out += d);
    p.on('error', () => resolve(false));
    p.on('close', code => {
      if (code !== 0 || !/-dtw/.test(out) || !/-ojf/.test(out) || !/-nfa/.test(out)) return resolve(false);
      // Vulkan só quando o dispositivo padrão (0) é placa dedicada (uma: 0): o pacote Vulkan embute ggml-cpu com AVX-VNNI e falha em iGPUs antigas (uma: 1)
      if (backend === 'vulkan') return resolve(/ggml_vulkan:\s*0\s*=.*\|\s*uma:\s*0\b/i.test(out));
      resolve(true);
    });
  });
}
/** o tar do próprio Windows, que abre .zip. O do Git e o do MSYS não abrem, e podem vir antes no PATH */
const winTar = () => { const f = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'); return fs.existsSync(f) ? f : findTool('tar') || 'tar' };
async function installWinZip(zip: string, backend: string) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'avantik-whisper-'));
  try {
    await run(winTar(), ['-xf', zip, '-C', tmp], 'Unpacking Whisper');
    const exe = findExe(tmp);
    if (!exe) throw new Error('The Whisper download did not contain whisper-cli');
    const dest = path.join(home(), 'bin');
    fs.rmSync(dest, { recursive: true, force: true });
    fs.mkdirSync(dest, { recursive: true });
    for (const n of fs.readdirSync(path.dirname(exe))) {
      const p = path.join(path.dirname(exe), n);
      if (fs.statSync(p).isFile() && /\.(exe|dll)$/i.test(n)) fs.copyFileSync(p, path.join(dest, n));
    }
    ensureWinRuntime(dest);
    fs.writeFileSync(path.join(dest, 'backend.txt'), backend);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }) }
}
async function installWinBackend(o: { url: string; sha: string; backend: string; label: string }) {
  const zip = path.join(os.tmpdir(), `avantik-whisper-${o.backend}.zip`);
  try {
    await download(o.url, zip, `Downloading Whisper · ${o.label}`, 'sha256', o.sha);
    await installWinZip(zip, o.backend);
    if (await cliOk(o.backend)) return;
    fs.rmSync(path.join(home(), 'bin'), { recursive: true, force: true });
    throw new Error('The Whisper program did not start');
  } finally { fs.rmSync(zip, { force: true }) }
}
async function setupWin() {
  cancelled = false;
  const folder = home();
  fs.mkdirSync(path.join(folder, 'models'), { recursive: true });
  try {
    if (!engineStatus()) {
      const choices = [...(hasVulkan() ? [WIN_VULKAN] : []), WIN_CPU];
      let lastErr: unknown = null;
      for (const o of choices) {
        try {
          await installWinBackend(o);
          lastErr = null;
          break;
        } catch (e) {
          lastErr = e;
          if (cancelled || (e as Error)?.message === 'Cancelled' || o.backend === 'cpu') throw e;
        }
      }
      if (!engineStatus()) throw lastErr || new Error('The Whisper program did not install');
    }
    if (!modelStatus()) await download(MODEL_URL, model(), 'Downloading the 550 MB Whisper model', 'sha1', MODEL_SHA1);
    progress(backendName() === 'cpu' ? 'Whisper is ready' : 'Whisper is ready · graphics card');
    return status();
  } catch (e) {
    if (cancelled || (e as Error)?.message === 'Cancelled') throw new AvantikError('WHI-001', 'Setup cancelled');
    const code = String((e as Error)?.message || '').includes('download') || String((e as Error)?.message || '').includes('checksum') ? 'WHI-003' : 'WHI-001';
    throw AvantikError.from(e, code);
  } finally { child = null; progress('') }
}

function downloadRaw(url: string, dest: string, stage: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const tmp = dest + '.download'; let req: any, settled = false;
    const fail = (e: unknown) => { if (settled) return; settled = true; if (child === (req as any)) child = null; fs.rmSync(tmp, { force: true }); reject(e) };
    const get = (u: string, redirects = 0) => {
      if (redirects > 8) return fail(new Error('Too many download redirects'));
      req = https.get(u, res => {
        if ([301, 302, 303, 307, 308].includes(res.statusCode || 0) && res.headers.location) { res.resume(); return get(new URL(res.headers.location, u).href, redirects + 1) }
        if (res.statusCode !== 200) { res.resume(); return fail(new Error(`Download returned HTTP ${res.statusCode}`)) }
        const total = Number(res.headers['content-length']) || 0; let got = 0;
        const out = fs.createWriteStream(tmp); res.on('data', d => { got += d.length; if (total) progress(`${stage} · ${Math.floor(got / total * 100)}%`) });
        res.on('error', fail); out.on('error', fail); out.on('finish', () => {
          out.close(() => {
            if (cancelled) return fail(new Error('Cancelled'));
            fs.renameSync(tmp, dest); settled = true; resolve();
          });
        }); res.pipe(out);
      });
      req.on('error', fail);
    };
    child = { kill: () => req?.destroy(new Error('Cancelled')) } as any;
    get(url);
  });
}

async function setupLinux() {
  cancelled = false; fs.mkdirSync(home(), { recursive: true }); fs.mkdirSync(path.dirname(model()), { recursive: true });
  try {
    if (!engineStatus()) {
      const cmake = findTool('cmake');
      if (!cmake) throw new Error('CMake was not found. Install cmake and build-essential (e.g. sudo apt install cmake build-essential), then try again.');
      const cxx = findTool('g++') || findTool('clang++') || findTool('c++');
      if (!cxx) throw new Error('A C++ compiler was not found. Install build-essential (e.g. sudo apt install build-essential), then try again.');
      progress('Checking build tools…');
      fs.rmSync(source(), { recursive: true, force: true });
      const git = findTool('git');
      if (git) {
        await run(git, ['clone', '--depth', '1', '--branch', VERSION, 'https://github.com/ggml-org/whisper.cpp.git', source()], 'Downloading whisper.cpp');
      } else {
        const tar = findTool('tar');
        if (!tar) throw new Error('Neither git nor tar was found to download whisper.cpp.');
        const archive = path.join(home(), `whisper-${VERSION}.tar.gz`);
        try {
          await downloadRaw(`https://github.com/ggml-org/whisper.cpp/archive/refs/tags/${VERSION}.tar.gz`, archive, 'Downloading whisper.cpp');
          const stage = fs.mkdtempSync(path.join(home(), 'src-'));
          try {
            await run(tar, ['-xzf', archive, '-C', stage], 'Unpacking whisper.cpp');
            const dir = fs.readdirSync(stage).find(d => fs.statSync(path.join(stage, d)).isDirectory());
            if (!dir) throw new Error('Unpacked whisper.cpp archive was empty');
            fs.renameSync(path.join(stage, dir), source());
          } finally { fs.rmSync(stage, { recursive: true, force: true }) }
        } finally { fs.rmSync(archive, { force: true }) }
      }
      const useCuda = !!(findTool('nvcc') && fs.existsSync('/dev/nvidia0'));
      const useVulkan = !useCuda && !!(findTool('glslc') && fs.existsSync('/usr/include/vulkan/vulkan.h'));
      const backend = useCuda ? 'cuda' : useVulkan ? 'vulkan' : 'cpu';
      const gpuFlags = useCuda ? ['-DGGML_CUDA=ON'] : useVulkan ? ['-DGGML_VULKAN=ON'] : [];
      const cfgStage = backend === 'cpu' ? 'Configuring Whisper' : `Configuring Whisper (${backend})`;
      await run(cmake, ['-S', source(), '-B', path.join(source(), 'build'), '-DCMAKE_BUILD_TYPE=Release', '-DBUILD_SHARED_LIBS=OFF', ...gpuFlags, '-DWHISPER_BUILD_TESTS=OFF', '-DWHISPER_BUILD_EXAMPLES=ON', '-DWHISPER_BUILD_SERVER=OFF'], cfgStage);
      await run(cmake, ['--build', path.join(source(), 'build'), '--config', 'Release', '--target', 'whisper-cli', '-j', String(Math.max(2, Math.min(6, os.cpus().length - 2)))], 'Building Whisper');
      if (!engineStatus()) throw new Error('The Whisper build did not produce whisper-cli');
      try { fs.writeFileSync(backendFile(), backend) } catch { /* marcação opcional */ }
    }
    if (!modelStatus()) await download(MODEL_URL, model(), 'Downloading the 550 MB Whisper model', 'sha1', MODEL_SHA1);
    progress(backendName() === 'cpu' ? 'Whisper is ready' : 'Whisper is ready · graphics card');
    return status();
  } catch (e) {
    if (cancelled || (e as Error)?.message === 'Cancelled') throw new AvantikError('WHI-001', 'Setup cancelled');
    const code = String((e as Error)?.message || '').includes('download') || String((e as Error)?.message || '').includes('checksum') ? 'WHI-003' : 'WHI-001';
    throw AvantikError.from(e, code);
  } finally { child = null; progress(''); }
}

async function setup() {
  if (WIN) return setupWin();
  if (LINUX) return setupLinux();
  cancelled = false; fs.mkdirSync(home(), { recursive: true }); fs.mkdirSync(path.dirname(model()), { recursive: true });
  try {
    if (!engineStatus()) {
      const cmake = await cmakeTool(), git = findTool('git');
      if (!git) throw new Error('Git was not found. Install the Xcode Command Line Tools, then reopen Avantik.');
      progress('Checking build tools…');
      fs.rmSync(source(), { recursive: true, force: true });
      await run(git, ['clone', '--depth', '1', '--branch', VERSION, 'https://github.com/ggml-org/whisper.cpp.git', source()], 'Downloading whisper.cpp');
      await run(cmake, ['-S', source(), '-B', path.join(source(), 'build'), '-DCMAKE_BUILD_TYPE=Release', '-DGGML_METAL=ON', '-DWHISPER_BUILD_TESTS=OFF', '-DWHISPER_BUILD_EXAMPLES=ON', '-DWHISPER_BUILD_SERVER=OFF'], 'Configuring Metal');
      await run(cmake, ['--build', path.join(source(), 'build'), '--config', 'Release', '--target', 'whisper-cli', '-j', String(Math.max(2, Math.min(6, os.cpus().length - 2)))], 'Building Whisper with Metal');
      if (!engineStatus()) throw new Error('The Whisper build did not produce whisper-cli');
    }
    if (!modelStatus()) await download(MODEL_URL, model(), 'Downloading the 550 MB Whisper model', 'sha1', MODEL_SHA1);
    progress('Whisper is ready · Metal enabled'); return status();
  } catch (e) {
    if (cancelled || (e as Error)?.message === 'Cancelled') throw new AvantikError('WHI-001', 'Setup cancelled');
    const code = String((e as Error)?.message || '').includes('download') || String((e as Error)?.message || '').includes('checksum') ? 'WHI-003' : 'WHI-001';
    throw AvantikError.from(e, code);
  } finally { child = null; progress(''); }
}

/** o conteúdo do arquivo, e não o caminho: mover ou copiar a mídia não faz transcrever de novo */
async function heardKey(file: string) {
  const h = createHash('sha1'), size = fs.statSync(file).size, f = await fs.promises.open(file, 'r'), n = 1 << 18; h.update(`v1|${size}`);
  try { for (const at of [0, Math.max(0, Math.floor(size / 2)), Math.max(0, size - n)]) { const b = Buffer.alloc(n), r = await f.read(b, 0, n, at); h.update(b.subarray(0, r.bytesRead)) } } finally { await f.close() } return h.digest('hex');
}
export const heardDir = () => path.join(app.getPath('userData'), 'Transcripts');
/** o que já foi transcrito deste arquivo, ou null */
async function cached(file: string): Promise<{ words: Word[]; language: string; asked: string } | null> {
  try { return JSON.parse(fs.readFileSync(path.join(heardDir(), await heardKey(file) + '.json'), 'utf8')) } catch (e: any) { if (e.code !== 'ENOENT') note(e, 'WHI-002'); return null }
}
async function transcribe(file: string, language: string) {
  const asked = language || 'auto', had = await cached(file); if (had && had.asked === asked) return { words: had.words, language: had.language };
  if (!engineStatus() || !modelStatus()) throw new AvantikError('WHI-001', 'Set up local Whisper before transcribing');
  cancelled = false; const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'avantik-whisper-'));
  const wav = path.join(temp, 'audio.wav'), output = path.join(temp, 'words');
  try {
    progress('Preparing audio…');
    await run(FFMPEG, ['-nostdin', '-v', 'error', '-i', file, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', wav], 'Preparing audio');
    const args = ['-m', model(), '-f', wav, '-l', language || 'auto', '-t', String(Math.max(4, Math.min(8, os.cpus().length - 2))), '-ml', '1', '-ojf', '-of', output, '-pp', '-dtw', DTW_PRESET, '-nfa']; // o DTW não funciona com flash attention
    if (WIN && !OURS) {
      if (backendName() === 'cpu') ensureWinRuntime(path.dirname(cli()));
      else if (backendName() === 'vulkan' && !(await cliOk('vulkan'))) {
        progress('Switching Whisper to CPU…');
        await installWinBackend(WIN_CPU);
      }
    }
    try {
      await run(cli(), args, process.platform === 'darwin' ? 'Transcribing locally on this Mac' : 'Transcribing locally on this PC', path.dirname(cli()));
    } catch (e) {
      if (cancelled || !WIN || OURS || backendName() === 'cpu') throw e;
      // se o Vulkan falhar na placa de vídeo (driver antigo, memória ou CPU sem AVX-VNNI), troca para o motor CPU oficial
      progress('Switching Whisper to CPU…');
      await installWinBackend(WIN_CPU);
      await run(cli(), args, process.platform === 'darwin' ? 'Transcribing locally on this Mac' : 'Transcribing locally on this PC', path.dirname(cli()));
    }
    const jsonFile = output + '.json';
    if (!fs.existsSync(jsonFile)) throw new Error('Whisper did not create its word-timing output');
    const j = JSON.parse(fs.readFileSync(jsonFile, 'utf8'));
    const words = wordsFrom(j);
    const res = { words, language: j.result?.language || language || 'auto' };
    try { fs.mkdirSync(heardDir(), { recursive: true }); fs.writeFileSync(path.join(heardDir(), await heardKey(file) + '.json'), JSON.stringify({ ...res, asked })) } catch (e) { note(e, 'WHI-002') } // sem o cache, só transcreve de novo na próxima
    return res;
  } catch (e) { if (cancelled || (e as Error)?.message === 'Cancelled') throw new AvantikError('WHI-002', 'Transcription cancelled'); throw AvantikError.from(e, 'WHI-002', path.basename(file)) }
  finally { child = null; fs.rmSync(temp, { recursive: true, force: true }); progress('') }
}

/** o que o Whisper guarda no disco: o modelo e o motor (whisper.cpp compilado, mais o CMake baixado se faltou) */
export const whisperParts = () => ({ model: model(), engine: WIN ? [path.join(home(), 'bin')] : [source(), path.join(home(), 'tools')] });
/** apaga o modelo ou o motor. Recusa enquanto o Whisper trabalha */
export function removeWhisper(part: 'model' | 'engine') {
  if (child) return false;
  if (part === 'model') fs.rmSync(model(), { force: true }); else for (const d of whisperParts().engine) fs.rmSync(d, { recursive: true, force: true });
  return true;
}

export function initWhisper(getWindow: () => BrowserWindow | null) {
  win = getWindow;
  handle('whisperStatus', 'WHI-001', status);
  handle('whisperSetup', 'WHI-001', setup);
  handle('whisperTranscribe', 'WHI-002', (_e, file: string, language: string) => transcribe(file, language));
  handle('whisperCached', 'WHI-002', (_e, file: string) => cached(file));
  handle('whisperCancel', 'WHI-001', () => { cancelled = true; child?.kill(); return true }, true);
}
