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
import { AvantikError } from '../errors';
import { handle } from './log';
import { wordsFrom } from './words';

const VERSION = 'v1.9.6';
const CMAKE_VERSION = '4.5.1';
const CMAKE_URL = `https://github.com/Kitware/CMake/releases/download/v${CMAKE_VERSION}/cmake-${CMAKE_VERSION}-macos-universal.tar.gz`;
const CMAKE_SHA256 = 'e1fb288543e4eb2a410e385ecebc64323bda51f0205782f2b094ccd5d572ca2d';
const MODEL = 'ggml-large-v3-turbo-q5_0.bin';
/** preset do DTW para o modelo acima. Trocar o modelo pede outro preset e uma nova medida de DTW_LEAD e DTW_TAIL (words.ts) */
const DTW_PRESET = 'large.v3.turbo';
const MODEL_URL = 'https://huggingface.co/ggerganov/whisper.cpp/resolve/0b364b566045a405be7225ee1e415a073e04da77/ggml-large-v3-turbo-q5_0.bin?download=true';
const MODEL_SHA1 = 'e050f7970618a659205450ad97eb95a18d69c9ee';
const home = () => path.join(app.getPath('userData'), 'Whisper');
const source = () => path.join(home(), 'whisper.cpp');
/** o motor que vem no app (whisper/build.sh). Sem ele, por exemplo num app compilado em casa, o setup compila um */
const OURS = [path.join(process.resourcesPath || '', 'whisper/whisper-cli'), path.join(__dirname, '../whisper/bin/whisper-cli')].find(f => fs.existsSync(f));
const cli = () => OURS || path.join(source(), 'build', 'bin', 'whisper-cli');
const model = () => path.join(home(), 'models', MODEL);
const bundledCmake = () => path.join(home(), 'tools', `cmake-${CMAKE_VERSION}-macos-universal`, 'CMake.app', 'Contents', 'bin', 'cmake');
let win: (() => BrowserWindow | null) = () => null;
let child: ChildProcess | null = null;
let cancelled = false;
const progress = (s: string) => { const w = win(); if (w && !w.isDestroyed()) w.webContents.send('whisperProgress', s) };

function run(bin: string, args: string[], stage: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const p = spawn(bin, args, { stdio: ['ignore', 'ignore', 'pipe'] }); child = p; let tail = '';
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
  const search = [...(process.env.PATH || '').split(path.delimiter), '/opt/homebrew/bin', '/usr/local/bin', '/opt/local/bin', '/usr/bin', '/bin', ...extra];
  const found = [...new Set(search)].map(d => path.isAbsolute(d) ? path.join(d, name) : '').find(f => {
    try { fs.accessSync(f, fs.constants.X_OK); return fs.statSync(f).isFile() } catch { return false }
  });
  return found || null;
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
function engineStatus() {
  if (OURS) return true;
  const cache = path.join(source(), 'build', 'CMakeCache.txt');
  try { return fs.existsSync(cli()) && /^GGML_METAL:BOOL=ON$/m.test(fs.readFileSync(cache, 'utf8')) } catch { return false }
}
function status() { return { ready: engineStatus() && modelStatus(), engine: engineStatus(), metal: engineStatus(), model: modelStatus(), modelName: 'Whisper large-v3-turbo Q5_0 · about 550 MB' } }

async function setup() {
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

async function transcribe(file: string, language: string) {
  if (!engineStatus() || !modelStatus()) throw new AvantikError('WHI-001', 'Set up local Whisper before transcribing');
  cancelled = false; const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'avantik-whisper-'));
  const wav = path.join(temp, 'audio.wav'), output = path.join(temp, 'words');
  try {
    progress('Preparing audio…');
    await run(FFMPEG, ['-nostdin', '-v', 'error', '-i', file, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', wav], 'Preparing audio');
    const args = ['-m', model(), '-f', wav, '-l', language || 'auto', '-t', String(Math.max(4, Math.min(8, os.cpus().length - 2))), '-ml', '1', '-ojf', '-of', output, '-pp', '-dtw', DTW_PRESET, '-nfa']; // o DTW não funciona com flash attention
    await run(cli(), args, 'Transcribing locally');
    const jsonFile = output + '.json';
    if (!fs.existsSync(jsonFile)) throw new Error('Whisper did not create its word-timing output');
    const j = JSON.parse(fs.readFileSync(jsonFile, 'utf8'));
    const words = wordsFrom(j);
    return { words, language: j.result?.language || language || 'auto' };
  } catch (e) { if (cancelled || (e as Error)?.message === 'Cancelled') throw new AvantikError('WHI-002', 'Transcription cancelled'); throw AvantikError.from(e, 'WHI-002', path.basename(file)) }
  finally { child = null; fs.rmSync(temp, { recursive: true, force: true }); progress('') }
}

/** o que o Whisper guarda no disco: o modelo e o motor (whisper.cpp compilado, mais o CMake baixado se faltou) */
export const whisperParts = () => ({ model: model(), engine: [source(), path.join(home(), 'tools')] });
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
  handle('whisperCancel', 'WHI-001', () => { cancelled = true; child?.kill(); return true }, true);
}
