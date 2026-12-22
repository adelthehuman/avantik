// Fluxo óptico (2× quadros) no Mac usando Apple Vision (tools/flow.swift).
// Gera um vídeo MP4 em 2× fps para o trecho usado do clipe e guarda em Flow/, nos dados do app.
// Prévia (WebCodecs) e exportação (Frames) leem o mesmo arquivo 2×, então câmera lenta 0,5x fica fluida e idêntica nos dois.
import { spawn, ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import { AvantikError, note } from '../errors';
import { cache, decIn, FFMPEG, ffError, probe, proxyH264, stamp, toRGB } from './media';
import { fetchModel, FLOW_MODEL } from './models';

export interface FlowAsset { path: string; t0: number; t1: number; fps: number }

const jobs = new Map<string, { p: Promise<FlowAsset | null>; tell: Set<(pct: number) => void>; cancel: () => void }>();
const procs = new Set<ChildProcess>();
let runId = 0;
app.on('will-quit', () => { for (const p of procs) p.kill('SIGKILL') });

const ONNX = process.platform === 'win32' || process.platform === 'linux';
const helper = (model: string | null, W: number, H: number, nFrames: number): { cmd: string; args: string[]; env?: NodeJS.ProcessEnv } => {
  if (ONNX) {
    const script = path.join(__dirname, 'flow-win.js');
    if (!fs.existsSync(script) || !model) throw new AvantikError('MED-012', 'flow helper missing');
    return { cmd: process.execPath, args: [script, model, String(W), String(H), String(nFrames)], env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } };
  }
  const p = path.join(__dirname, 'flow'); if (!fs.existsSync(p)) throw new AvantikError('MED-012', 'flow helper missing');
  return { cmd: p, args: [String(W), String(H), String(nFrames)] };
};
/** pasta própria para vídeos de fluxo óptico: o Settings mede e limpa à parte */
export const flowDir = () => { const d = path.join(app.getPath('userData'), 'Flow'); fs.mkdirSync(d, { recursive: true }); return d };

/** encaixa o trecho em meias-segundos para pequenos ajustes no clipe reaproveitarem o cache */
export function flowSpan(start: number, end: number, dur: number): [number, number] {
  const s = Math.max(0, Math.floor(Math.max(0, start) * 2) / 2);
  const e = Math.min(Math.max(s + .25, dur || end + .25), Math.ceil((Math.max(s + .25, end) + .25) * 2) / 2);
  return [s, e];
}

function fileOf(file: string, t0: number, t1: number): string {
  const h = createHash('sha1').update(`flow1|${stamp(file)}|${t0.toFixed(2)}|${t1.toFixed(2)}`).digest('hex').slice(0, 20);
  return path.join(flowDir(), h + '.mp4');
}

/** devolve o arquivo de fluxo óptico se já existir no cache, sem gerar nada */
export async function flowReady(file: string, start: number, end: number): Promise<FlowAsset | null> {
  if (process.platform !== 'darwin' && !ONNX) return null;
  try {
    const info = await probe(file); if (!info.video) return null;
    const [t0, t1] = flowSpan(start, end, info.dur);
    const out = fileOf(file, t0, t1);
    if (!fs.existsSync(out)) return null;
    const now = new Date(); fs.utimesSync(out, now, now);
    return { path: out, t0, t1, fps: Math.max(1, Math.min(120, info.fps || 30)) * 2 };
  } catch { return null } // arquivo original ausente ou ilegível
}

/** gera (ou reaproveita do cache) o vídeo em 2× fps com Apple Vision para o trecho [start, end] */
export async function buildFlow(file: string, start: number, end: number, tell?: (pct: number) => void): Promise<FlowAsset | null> {
  if (process.platform !== 'darwin' && !ONNX) throw new AvantikError('MED-012', 'optical flow is not available on this system');
  const info = await probe(file); if (!info.video) throw new AvantikError('MED-012', 'no video');
  const [t0, t1] = flowSpan(start, end, info.dur);
  const out = fileOf(file, t0, t1), srcFps = Math.max(1, Math.min(120, info.fps || 30)), outFps = srcFps * 2;
  if (fs.existsSync(out)) {
    const now = new Date(); fs.utimesSync(out, now, now);
    tell?.(100);
    return { path: out, t0, t1, fps: outFps };
  }
  let J = jobs.get(out);
  if (!J) {
    const tells = new Set<(pct: number) => void>(), say = (pct: number) => { for (const t of tells) t(pct) };
    const myRun = ++runId;
    let canceled = false;
    const runProcs: ChildProcess[] = [];
    const cancel = () => { canceled = true; for (const p of runProcs) p.kill('SIGKILL') };
    const work = async (): Promise<FlowAsset | null> => {
      let winModel: string | null = null;
      if (ONNX) {
        try { winModel = await fetchModel(FLOW_MODEL, p => say(Math.min(10, Math.round(p * 10)))) }
        catch (e: any) { throw new AvantikError('MED-012', String(e?.message || e)) }
      }
      if (canceled) return null;
      const ev = (v: number) => Math.max(2, Math.round(v / 2) * 2);
      const W = ev(info.w), H = ev(info.h);
      const ss = Math.max(0, t0 - .25), d = t0 - ss + .001;
      const nFrames = Math.max(2, Math.round((t1 - t0) * srcFps));
      const bin = helper(winModel, W, H, nFrames);
      const tmp = `${out}.parcial${myRun}.mp4`;
      const hide = process.platform === 'win32' ? { windowsHide: true } : {};
      const encCfg = process.platform === 'darwin' ? { args: ['-c:v', 'h264_videotoolbox', '-q:v', '72'], bin: FFMPEG } : proxyH264('alta', 0);
      const base = winModel ? 10 : 0;
      try {
        say(base);
        const dec = spawn(FFMPEG, [
          '-nostdin', '-v', 'error', ...decIn(info), '-ss', ss.toFixed(6), '-i', file,
          '-map', '0:V:0', '-an',
          '-vf', `setpts=PTS-${d.toFixed(6)}/TB,fps=${srcFps}:round=up:start_time=0,${toRGB(info, W, H, 'lanczos', false)},format=bgra`,
          '-frames:v', String(nFrames), '-f', 'rawvideo', '-',
        ], { stdio: ['ignore', 'pipe', 'pipe'], cwd: cache(), ...hide });
        const flw = spawn(bin.cmd, bin.args, { stdio: ['pipe', 'pipe', 'pipe'], ...hide, env: bin.env });
        const enc = spawn(encCfg.bin, [
          '-nostdin', '-y', '-v', 'error', ...(encCfg.inArgs || []), '-f', 'rawvideo', '-pix_fmt', 'bgra', '-s', `${W}x${H}`, '-r', String(outFps), '-i', '-',
          '-vf', `scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709${encCfg.vfSuffix || ''}`,
          ...encCfg.args,
          '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
          '-movflags', '+faststart', tmp,
        ], { stdio: ['pipe', 'ignore', 'pipe'], ...hide });
        runProcs.push(dec, flw, enc);
        for (const p of runProcs) procs.add(p);
        dec.stdout.pipe(flw.stdin);
        flw.stdout.pipe(enc.stdin);
        // erros de EPIPE se um estágio sair antes são tratados pelo código de saída abaixo
        flw.stdin.on('error', () => { /* fluxo interrompido */ });
        enc.stdin.on('error', () => { /* fluxo interrompido */ });

        let decErr = '', flwErr = '', encErr = '', buf = '';
        dec.stderr.on('data', c => { decErr = (decErr + c).slice(-1500) });
        enc.stderr.on('data', c => { encErr = (encErr + c).slice(-1500) });
        flw.stderr.on('data', (c: Buffer) => {
          buf += c.toString('utf8');
          let i;
          while ((i = buf.indexOf('\n')) >= 0) {
            const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
            const m = /^p ([\d.]+)/.exec(line);
            if (m) say(Math.min(99, Math.round(base + (100 - base) * +m[1])));
            else if (line) flwErr = (flwErr + '\n' + line).slice(-1500);
          }
        });
        const wait = (p: ChildProcess) => new Promise<number>(res => {
          p.on('error', () => res(1));
          p.on('close', c => { procs.delete(p); res(c ?? 1) });
        });
        const [cDec, cFlw, cEnc] = await Promise.all([wait(dec), wait(flw), wait(enc)]);
        if (canceled) { fs.rmSync(tmp, { force: true }); return null }
        if (cFlw !== 0) throw new AvantikError('MED-012', flwErr.trim() || `flow exited ${cFlw}`);
        if (cDec !== 0) throw ffError(decErr, 'MED-012');
        if (cEnc !== 0) throw ffError(encErr, 'MED-012');
        fs.renameSync(tmp, out);
        say(100);
        return { path: out, t0, t1, fps: outFps };
      } catch (e) {
        fs.rmSync(tmp, { force: true });
        if (canceled) return null;
        throw e;
      }
    };
    J = { p: work().finally(() => jobs.delete(out)), tell: tells, cancel };
    jobs.set(out, J);
  }
  if (tell) J.tell.add(tell);
  return J.p;
}

export function cancelFlow() {
  for (const J of jobs.values()) J.cancel();
  jobs.clear();
}

/** apaga arquivos de fluxo óptico sem uso há 30 dias e parciais de execuções interrompidas */
export function cleanFlows() {
  const d = flowDir(), old = Date.now() - 30 * 864e5;
  for (const f of fs.readdirSync(d)) {
    const p = path.join(d, f);
    try { if (f.includes('.parcial') || fs.statSync(p).mtimeMs < old) fs.rmSync(p, { force: true }) } catch (e) { note(e, 'APP-008') }
  }
}

export function emptyFlows() {
  cancelFlow();
  fs.rmSync(flowDir(), { recursive: true, force: true });
}
