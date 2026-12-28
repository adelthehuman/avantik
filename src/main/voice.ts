// Voz isolada e som sem voz, só no Mac. O AUSoundIsolation da Apple (tools/voice.swift) separa o som do arquivo inteiro
// uma vez só, e os dois resultados ficam em Voice/, nos dados do app, em FLAC, alinhados com o original amostra por amostra.
// A prévia toca esses arquivos, a exportação mixa os mesmos e o Whisper legenda a voz isolada: os três ouvem igual.
import { spawn, ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import { AvantikError, note } from '../errors';
import { FFMPEG, ffError, probe, stamp } from './media';
import { fetchModel, VOICE_MODEL } from './models';

export interface Voices { voice: string; rest: string }
const jobs = new Map<string, { p: Promise<Voices>; tell: Set<(n: number) => void> }>();
const procs = new Set<ChildProcess>();
app.on('will-quit', () => { for (const p of procs) p.kill('SIGKILL') });

const helper = () => { const p = path.join(__dirname, 'voice'); if (!fs.existsSync(p)) throw new AvantikError('AUD-006', 'voice helper missing'); return p };
/** pasta própria, fora das prévias: o Settings mostra o tamanho e limpa à parte */
export const voiceDir = () => { const d = path.join(app.getPath('userData'), 'Voice'); fs.mkdirSync(d, { recursive: true }); return d };
const names = (file: string) => { const k = path.join(voiceDir(), createHash('sha1').update('voz1|' + stamp(file)).digest('hex').slice(0, 20)); return { voice: k + '.voz.flac', rest: k + '.resto.flac' } };

/** os dois arquivos, se já existem. Não gera nada */
export function voicesReady(file: string): Voices | null {
  try { const v = names(file); return fs.existsSync(v.voice) && fs.existsSync(v.rest) ? v : null } catch { return null } // o original sumiu: não há o que separar
}

const ONNX = process.platform === 'win32' || process.platform === 'linux';
/** separa a voz do arquivo, ou devolve a separação já feita. Pedidos iguais ao mesmo tempo esperam o mesmo trabalho */
export function voices(file: string, tell?: (n: number) => void): Promise<Voices> {
  if (process.platform !== 'darwin' && !ONNX) return Promise.reject(new AvantikError('AUD-006', 'voice separation is not available on this system'));
  const done = voicesReady(file);
  if (done) { const n = new Date(); for (const f of [done.voice, done.rest]) fs.utimesSync(f, n, n); return Promise.resolve(done) }
  const key = names(file).voice; let J = jobs.get(key);
  if (!J) {
    const tells = new Set<(n: number) => void>(), say = (n: number) => { for (const t of tells) t(n) };
    J = { p: separate(file, say).finally(() => jobs.delete(key)), tell: tells }; jobs.set(key, J);
  }
  if (tell) J.tell.add(tell);
  return J.p;
}

/** `end`: a linha que o helper escreve quando os arquivos já estão prontos. Depois dela, uma queda ao fechar o processo não perde o trabalho */
function go(bin: string, args: string[], line?: (s: string) => void, env?: NodeJS.ProcessEnv, end?: string) {
  return new Promise<void>((res, rej) => {
    const p = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: process.platform === 'win32', env }); procs.add(p); let err = '', buf = '', ended = false;
    p.stdout.on('data', (d: Buffer) => { if (!line) return; buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const s = buf.slice(0, i).trim(); if (end && s === end) ended = true; else line(s); buf = buf.slice(i + 1) } });
    p.stderr.on('data', (d: Buffer) => { err = (err + d).slice(-2000) });
    p.on('error', rej);
    p.on('close', (code, sig) => { procs.delete(p); code === 0 || ended ? res() : rej(new Error(`${err.trim()} (exit ${sig || code})`.trim())) });
  });
}

async function separate(file: string, say: (n: number) => void): Promise<Voices> {
  const info = await probe(file); if (!info.audio) throw new AvantikError('AUD-006', 'no audio');
  const out = names(file), tmp = `${out.voice}.parcial${Date.now()}`, wav = tmp + '.wav', vw = tmp + '.v.wav', rw = tmp + '.r.wav', vf = tmp + '.v.flac', rf = tmp + '.r.flac';
  try {
    say(0);
    // 48 kHz estéreo, a mesma régua do resto do som do app; o primeiro trecho de áudio, como a prévia e a exportação
    await go(FFMPEG, ['-nostdin', '-y', '-v', 'error', '-i', file, '-map', '0:a:0', '-vn', '-ac', '2', '-ar', '48000', '-c:a', 'pcm_f32le', wav]).catch(e => { throw ffError(String(e.message), 'AUD-006') });
    if (ONNX) {
      const script = path.join(__dirname, 'voice-win.js');
      if (!fs.existsSync(script)) throw new AvantikError('AUD-006', 'voice helper missing');
      say(.02);
      let model: string;
      try { model = await fetchModel(VOICE_MODEL, n => say(.02 + n * .12)) }
      catch (e: any) { throw new AvantikError('AUD-006', String(e?.message || e)) }
      await go(process.execPath, [script, model, wav, vw, rw], s => { const m = /^p ([\d.]+)/.exec(s); if (m) say(.15 + +m[1] * .75) }, { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, 'done').catch(e => { throw new AvantikError('AUD-006', String(e.message)) });
    } else {
      const bin = helper();
      say(.05);
      await go(bin, [wav, vw, rw], s => { const m = /^p ([\d.]+)/.exec(s); if (m) say(.05 + +m[1] * .85) }).catch(e => { throw new AvantikError('AUD-006', String(e.message)) });
    }
    fs.rmSync(wav, { force: true });
    for (const [a, b] of [[vw, vf], [rw, rf]]) await go(FFMPEG, ['-nostdin', '-y', '-v', 'error', '-i', a, '-c:a', 'flac', '-sample_fmt', 's16', b]).catch(e => { throw ffError(String(e.message), 'AUD-006') });
    fs.renameSync(vf, out.voice); fs.renameSync(rf, out.rest); say(1);
    return out;
  } finally { for (const f of [wav, vw, rw, vf, rf]) fs.rmSync(f, { force: true }) }
}

/** o arquivo que se ouve num clipe: o original, a voz isolada ou o som sem a voz */
export async function heard(file: string, mode: unknown) {
  if (mode !== 'isolate' && mode !== 'remove') return file;
  const v = await voices(file); return mode === 'isolate' ? v.voice : v.rest;
}

/** apaga separações sem uso há 30 dias e restos de trabalhos interrompidos */
export function cleanVoices() {
  const d = voiceDir(), old = Date.now() - 30 * 864e5;
  for (const f of fs.readdirSync(d)) { const p = path.join(d, f); try { if (f.includes('.parcial') || fs.statSync(p).mtimeMs < old) fs.rmSync(p, { force: true }) } catch (e) { note(e, 'APP-008') } }
}
/** apaga todas as separações agora, parando as que estão em andamento */
export function emptyVoices() {
  for (const p of procs) p.kill('SIGKILL');
  jobs.clear(); fs.rmSync(voiceDir(), { recursive: true, force: true });
}
