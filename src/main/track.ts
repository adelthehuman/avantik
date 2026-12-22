// Rastreamento de rosto e de objeto, só no Mac. O ffmpeg lê os quadros do trecho que o clipe usa e o Vision (tools/track.swift)
// devolve a caixa em cada um. Aqui não há projeto nem timeline: quem transforma as caixas em keyframes é src/engine/track.ts.
import { app } from 'electron';
import { spawn, ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { AvantikError } from '../errors';
import { FFMPEG, ffError, probe } from './media';
import { fetchModel, TRACK_FACE_MODEL, TRACK_OBJECT_MODEL } from './models';
import type { Box, Seen } from '../engine/track';

export interface TrackAsk { mode: 'face' | 'object'; /** trecho, em segundos do arquivo */ a: number; b: number; /** objeto: onde ele está, e em que instante */ at?: number; box?: Box }
class Job { stopped = false; procs = new Set<ChildProcess>(); stop() { this.stopped = true; for (const p of this.procs) p.kill('SIGKILL') } }
class Stop extends Error { }
let current: Job | null = null;
export const cancelTrack = () => { current?.stop() };
app.on('will-quit', cancelTrack);

const ONNX = process.platform === 'win32' || process.platform === 'linux';
const helper = (model: string | null): { cmd: string; pre: string[]; env?: NodeJS.ProcessEnv } => {
  if (ONNX) {
    const script = path.join(__dirname, 'track-win.js');
    if (!fs.existsSync(script) || !model) throw new AvantikError('MED-011', 'tracking helper missing');
    return { cmd: process.execPath, pre: [script, model], env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } };
  }
  const p = path.join(__dirname, 'track'); if (!fs.existsSync(p)) throw new AvantikError('MED-011', 'tracking helper missing');
  return { cmd: p, pre: [] };
};
/** quadros por leitura: para andar para trás, cada bloco é lido para a frente e entregue ao contrário */
const BLOCK = 48;

export async function trackVideo(file: string, ask: TrackAsk, tell: (pct: number) => void = () => { }): Promise<Seen | { cancelled: true }> {
  if (process.platform !== 'darwin' && !ONNX) throw new AvantikError('MED-011', 'tracking is not available on this system');
  let winModel: string | null = null;
  if (ONNX) {
    try { winModel = await fetchModel(ask.mode === 'face' ? TRACK_FACE_MODEL : TRACK_OBJECT_MODEL, p => tell(Math.min(10, Math.round(p * 10)))) }
    catch (e: any) { throw new AvantikError('MED-011', String(e?.message || e)) }
  }
  const bin = helper(winModel), info = await probe(file); if (!info.video || !(info.fps > 0) || info.w < 2 || info.h < 2) throw new AvantikError('MED-011', 'no video');
  const fps = info.fps, end = info.dur > 0 ? Math.ceil(info.dur * fps - 1e-6) : Infinity;
  const i0 = Math.max(0, Math.floor(ask.a * fps + 1e-4)), i1 = Math.min(end, Math.ceil(ask.b * fps - 1e-4)), n = i1 - i0; if (!(n > 0) || !isFinite(n)) throw new AvantikError('MED-011', 'empty range');
  const k = Math.min(1, 960 / Math.max(info.w, info.h)), even = (v: number) => Math.max(2, Math.round(v * k / 2) * 2), w = even(info.w), h = even(info.h), size = w * h * 4;
  current?.stop(); const job = new Job(); current = job;
  const run = (cmd: string, args: string[], env?: NodeJS.ProcessEnv) => { if (job.stopped) throw new Stop(); const p = spawn(cmd, args, { windowsHide: process.platform === 'win32', env }); job.procs.add(p); p.on('close', () => job.procs.delete(p)); return p };
  /** quadros [from, from + count) do arquivo. Vem menos quando o vídeo acaba antes */
  const read = (from: number, count: number) => new Promise<Buffer[]>((res, rej) => {
    const start = from / fps, pre = Math.min(start, 1), args = ['-v', 'error', '-nostdin', ...(start - pre > .001 ? ['-ss', (start - pre).toFixed(6)] : []), '-i', file, ...(pre > .001 ? ['-ss', pre.toFixed(6)] : [])];
    const ff = run(FFMPEG, [...args, '-map', '0:V:0', '-an', '-vf', `scale=${w}:${h}:flags=bilinear,fps=${fps.toFixed(6)}:start_time=0,format=bgra`, '-frames:v', String(count), '-f', 'rawvideo', '-']);
    const parts: Buffer[] = []; let err = ''; ff.stdout!.on('data', d => parts.push(d)); ff.stderr!.on('data', d => { err = (err + d).slice(-2000) }); ff.on('error', rej);
    ff.on('close', code => { if (job.stopped) return rej(new Stop()); if (code) return rej(ffError(err, 'MED-011')); const b = Buffer.concat(parts); res(Array.from({ length: Math.min(count, Math.floor(b.length / size)) }, (_, i) => b.subarray(i * size, (i + 1) * size))) });
  });
  /** o ajudante: recebe quadros e devolve as caixas de cada um, na ordem */
  const eye = (args: string[]) => {
    const p = run(bin.cmd, [...bin.pre, ...args], bin.env), wait: { ok: (b: Box[]) => void; no: (e: unknown) => void }[] = []; let buf = '', err = '', dead: unknown = null;
    const fail = (e: unknown) => { dead ||= e; for (const q of wait.splice(0)) q.no(dead) };
    p.stdout!.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const L: number[][] = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); wait.shift()?.ok(L.map(([x, y, bw, bh, , yaw]) => ({ x: x + bw / 2 - Math.max(-.45, Math.min(.45, (yaw || 0) * .55)) * bw /* de lado, a caixa do Vision fica em volta dos traços: volta para o meio da cabeça */, y: y + bh / 2, w: bw, h: bh }))) } });
    p.stderr!.on('data', d => { err = (err + d).slice(-2000) }); p.on('error', fail); p.on('close', () => fail(job.stopped ? new Stop() : new AvantikError('MED-011', err.trim() || 'tracker closed')));
    p.stdin!.on('error', () => { /* fechou no meio: o 'close' traz o motivo */ });
    const see = (f: Buffer) => new Promise<Box[]>((ok, no) => { if (dead) return no(dead); wait.push({ ok, no }); p.stdin!.write(f) });
    return { see, close: () => { p.stdin!.end() } };
  };
  const out: Box[][] = Array.from({ length: n }, () => []); let done = 0; const base = winModel ? 10 : 0; const tick = () => tell(Math.min(99, Math.round(base + (100 - base) * ++done / n)));
  try {
    const walk = async (E: ReturnType<typeof eye>, from: number, to: number) => { // de from até to, sem to; para trás quando to < from
      const back = to < from; let lost = false;
      for (let i = from; back ? i > to : i < to;) {
        const c = Math.min(BLOCK, Math.abs(to - i)), a = back ? i - c + 1 : i, F = await read(a, c), ix = F.map((_, j) => a + j); if (back) ix.reverse();
        const L = await Promise.all(ix.map(j => E.see(F[j - a]).then(b => { out[j - i0] = b; tick(); return b.length })));
        if (ask.mode === 'object' && L.includes(0)) lost = true; if (lost || (!back && F.length < c)) break; i += back ? -c : c;
      }
      E.close();
    };
    if (ask.mode === 'face') await walk(eye(['faces', String(w), String(h)]), i0, i1);
    else {
      const b = ask.box!, s = Math.min(i1 - 1, Math.max(i0, Math.floor((ask.at ?? ask.a) * fps + 1e-4))), x0 = Math.max(0, b.x - b.w / 2), y0 = Math.max(0, b.y - b.h / 2), bw = Math.min(1, b.x + b.w / 2) - x0, bh = Math.min(1, b.y + b.h / 2) - y0;
      if (!(bw * w >= 8) || !(bh * h >= 8)) throw new AvantikError('MED-011', 'area too small or outside the picture');
      const A = ['object', String(w), String(h), ...[x0, y0, bw, bh].map(v => v.toFixed(6))];
      await walk(eye(A), s, i1); if (s > i0) await walk(eye(A), s, i0 - 1);
    }
    tell(100); return { fps, i0, boxes: out };
  } catch (e) { if (job.stopped || e instanceof Stop) return { cancelled: true }; throw e instanceof AvantikError ? e : new AvantikError('MED-011', String((e as any)?.message || e)) }
  finally { for (const p of job.procs) p.kill('SIGKILL'); if (current === job) current = null }
}
