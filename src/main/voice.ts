// Voz isolada e som sem voz. No Mac, o Mel-Band RoFormer (voice-rof.ts); no Windows e no Linux, o HTDemucs (voice-win.ts). Separa o som do arquivo inteiro
// uma vez só, e os dois resultados ficam em Voice/, nos dados do app, em FLAC, alinhados com o original amostra por amostra.
// A prévia toca esses arquivos e a exportação mixa os mesmos. No Mac, a fala (Whisper e pausas) é lida da separação da Apple (tools/voice.swift): é muito mais
// rápida, e as transcrições já feitas, guardadas por arquivo de voz, continuam valendo. Ela também entra se o RoFormer não puder rodar.
import { spawn, ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import { AvantikError, note } from '../errors';
import { FFMPEG, ffError, probe, stamp } from './media';
import { fetchModel, VOICE_MODEL, VOICE_ROFORMER } from './models';

/** `fast`: o RoFormer não pôde rodar, e estes são os da Apple */
export interface Voices { voice: string; rest: string; fast?: boolean; /** os mesmos sons para a prévia tocar */ play?: { voice: string; rest: string } }
type Engine = 'apple' | 'demucs' | 'roformer';
const MAC = process.platform === 'darwin', BEST: Engine = MAC ? 'roformer' : 'demucs', SPEECH: Engine = MAC ? 'apple' : 'demucs';
const jobs = new Map<string, { p: Promise<Voices>; tell: Set<(n: number) => void> }>();
const procs = new Set<ChildProcess>();
app.on('will-quit', () => { for (const p of procs) p.kill('SIGKILL') });

const helper = () => { const p = path.join(__dirname, 'voice'); if (!fs.existsSync(p)) throw new AvantikError('AUD-006', 'voice helper missing'); return p };
/** pasta própria, fora das prévias: o Settings mostra o tamanho e limpa à parte */
export const voiceDir = () => { const d = path.join(app.getPath('userData'), 'Voice'); fs.mkdirSync(d, { recursive: true }); return d };
const names = (file: string, eng: Engine) => { const k = path.join(voiceDir(), createHash('sha1').update((eng === 'roformer' ? 'rof1|' : 'voz1|') + stamp(file)).digest('hex').slice(0, 20)); return { voice: k + '.voz.flac', rest: k + '.resto.flac' } };

function ready(file: string, eng: Engine): Voices | null {
  try { const v = names(file, eng); return fs.existsSync(v.voice) && fs.existsSync(v.rest) ? v : null } catch { return null } // o original sumiu: não há o que separar
}
/** a voz em que a fala é lida, se já existe. Não gera nada */
export const speechReady = (file: string) => ready(file, SPEECH);

const ONNX = process.platform === 'win32' || process.platform === 'linux';
/** separa a voz do arquivo, ou devolve a separação já feita. Pedidos iguais ao mesmo tempo esperam o mesmo trabalho */
function make(file: string, eng: Engine, tell?: (n: number) => void): Promise<Voices> {
  if (!MAC && !ONNX) return Promise.reject(new AvantikError('AUD-006', 'voice separation is not available on this system'));
  const done = ready(file, eng);
  if (done) { const n = new Date(); for (const f of [done.voice, done.rest]) fs.utimesSync(f, n, n); return Promise.resolve(done) }
  const key = names(file, eng).voice; let J = jobs.get(key);
  if (!J) {
    const tells = new Set<(n: number) => void>(), say = (n: number) => { for (const t of tells) t(n) };
    J = { p: separate(file, eng, say).finally(() => jobs.delete(key)), tell: tells }; jobs.set(key, J);
  }
  if (tell) J.tell.add(tell);
  return J.p;
}
/** a separação em que a fala é lida: Whisper e pausas */
export const speechVoices = (file: string) => make(file, SPEECH);
/** arquivos em que o RoFormer falhou desde que o app abriu: seguem com a Apple, para a prévia e a exportação não saírem diferentes */
const fell = new Set<string>();
/** a separação que se ouve no clipe */
export async function voices(file: string, tell?: (n: number) => void): Promise<Voices> {
  if (BEST === SPEECH) return make(file, BEST, tell);
  const quick = async () => ({ ...await make(file, SPEECH, tell), fast: true });
  if (fell.has(file)) return quick();
  try { return await make(file, BEST, tell) } catch (e: any) {
    if (e?.stopped || !(await probe(file)).audio) throw e;
    note(new AvantikError('AUD-006', `RoFormer failed, using Apple voice isolation: ${e?.detail || e?.message || e}`)); fell.add(file); return quick();
  }
}

function go(bin: string, args: string[], line?: (s: string) => void, env?: NodeJS.ProcessEnv) {
  return new Promise<void>((res, rej) => {
    const p = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: process.platform === 'win32', env }); procs.add(p); let err = '', buf = '';
    p.stdout.on('data', (d: Buffer) => { if (!line) return; buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { line(buf.slice(0, i)); buf = buf.slice(i + 1) } });
    p.stderr.on('data', (d: Buffer) => { err = (err + d).slice(-2000) });
    p.on('error', rej);
    p.on('close', (code, sig) => { procs.delete(p); code === 0 ? res() : rej(Object.assign(new Error(`${err.trim()} (exit ${sig || code})`.trim()), { stopped: p.killed })) });
  });
}

async function separate(file: string, eng: Engine, say: (n: number) => void): Promise<Voices> {
  const info = await probe(file); if (!info.audio) throw new AvantikError('AUD-006', 'no audio');
  const out = names(file, eng), tmp = `${out.voice}.parcial${Date.now()}`, wav = tmp + '.wav', vw = tmp + '.v.wav', rw = tmp + '.r.wav', vf = tmp + '.v.flac', rf = tmp + '.r.flac';
  if (eng === 'roformer') return roformer(file, out, tmp, say);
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
      await onnx(script, model, [wav, vw, rw], n => say(.15 + n * .75));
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

/** roda um modelo ONNX noutro processo. Se o driver de vídeo derrubar o processo inteiro, refaz no processador e, se der certo, não usa mais a placa para a voz */
async function onnx(script: string, model: string, files: string[], say: (n: number) => void) {
  let gpu = false;
  const run = (env?: NodeJS.ProcessEnv) => go(process.execPath, [script, model, ...files], s => { if (s.trim() === 'gpu') gpu = true; const m = /^p ([\d.]+)/.exec(s); if (m) say(+m[1]) }, { ...process.env, ELECTRON_RUN_AS_NODE: '1', ...env });
  const fail = (e: any) => { throw Object.assign(new AvantikError('AUD-006', String(e?.message || e)), { stopped: !!e?.stopped }) };
  await run().catch(async e => {
    if (!gpu || e.stopped) return fail(e);
    note(new AvantikError('AUD-006', `graphics card failed, trying the CPU: ${e.message}`));
    await run({ AVANTIK_EP: 'cpu' }).catch(e2 => fail(e2.stopped ? e2 : new Error(`graphics card: ${e.message}; CPU: ${e2.message}`)));
    try { fs.writeFileSync(path.join(path.dirname(model), 'voice-ep.txt'), 'cpu') } catch { /* sem permissão: da próxima vez tenta a placa de novo */ }
  });
}

/** o modelo trabalha em 44,1 kHz; o resto é o original em 48 kHz menos a voz. Som cru, sem o limite de 4 GB do WAV */
async function roformer(file: string, out: { voice: string; rest: string }, tmp: string, say: (n: number) => void): Promise<Voices> {
  const full = tmp + '.48', low = tmp + '.44', voice = tmp + '.voz', vf = tmp + '.v.flac', rf = tmp + '.r.flac', raw = (sr: number) => ['-f', 'f32le', '-ar', `${sr}`, '-ac', '2'];
  const ff = (args: string[]) => go(FFMPEG, ['-nostdin', '-y', '-v', 'error', ...args]).catch(e => { throw Object.assign(ffError(String(e.message), 'AUD-006'), { stopped: !!e.stopped }) });
  try {
    say(0);
    const script = path.join(__dirname, 'voice-rof.js'); if (!fs.existsSync(script)) throw new AvantikError('AUD-006', 'voice helper missing');
    const model = await fetchModel(VOICE_ROFORMER, n => say(n * .15)).catch(e => { throw new AvantikError('AUD-006', String(e?.message || e)) });
    await ff(['-i', file, '-map', '0:a:0', '-vn', ...raw(48000), full]); await ff([...raw(48000), '-i', full, ...raw(44100), low]);
    await onnx(script, model, [low, voice], n => say(.15 + n * .8));
    // a voz é invertida pelo pan: o amix deste ffmpeg ignora peso negativo e somaria as duas
    const n = Math.floor(fs.statSync(full).size / 8), flac = ['-c:a', 'flac', '-sample_fmt', 's16'];
    await ff([...raw(48000), '-i', full, ...raw(44100), '-i', voice, '-filter_complex', `[1:a]aresample=48000,apad,atrim=end_sample=${n},asplit=2[v][w];[w]pan=stereo|c0=-1*c0|c1=-1*c1[x];[0:a][x]amix=inputs=2:normalize=0:duration=first[r]`, '-map', '[v]', ...flac, vf, '-map', '[r]', ...flac, rf]);
    fs.renameSync(vf, out.voice); fs.renameSync(rf, out.rest); say(1); return out;
  } finally { for (const f of [full, low, voice, vf, rf]) fs.rmSync(f, { force: true }) }
}

/** os mesmos sons, sem recodificar, em MP4 em vez de FLAC solto: o tocador da prévia morre num salto para os últimos 0,2 s de um FLAC, que não tem índice.
 * Os FLAC continuam sendo o original: a exportação, o Whisper e as transcrições guardadas usam o caminho deles */
export async function forPreview(v: Voices): Promise<Voices> {
  const wrap = async (f: string) => {
    const out = f.replace(/\.flac$/, '.mp4'), n = new Date();
    if (fs.existsSync(out)) { fs.utimesSync(out, n, n); return out }
    const tmp = `${f}.parcial${Date.now()}.mp4`;
    try { await go(FFMPEG, ['-nostdin', '-y', '-v', 'error', '-i', f, '-map', '0:a:0', '-c', 'copy', '-strict', '-2', '-movflags', '+faststart', tmp]); fs.renameSync(tmp, out); return out } finally { fs.rmSync(tmp, { force: true }) }
  };
  try { const [voice, rest] = await Promise.all([wrap(v.voice), wrap(v.rest)]); return { ...v, play: { voice, rest } } }
  catch (e: any) { note(new AvantikError('AUD-006', `preview copy: ${e?.message || e}`)); return v } // toca o FLAC: se o tocador morrer, o motor abre de novo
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
