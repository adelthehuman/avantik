// Análise da estabilização: divide o trecho entre algumas linhas de execução (stab-work.ts) e junta os movimentos, na ordem dos quadros.
import { app } from 'electron';
import os from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { AvantikError } from '../errors';
import { FFMPEG, ffError, probe } from './media';
import { Lock, Move, packLock, packStab, Region, Stab } from '../engine/stab';
import { grayArgs } from './stab-read';

let stop: (() => void) | null = null;
export const cancelStab = () => stop?.();
app.on('will-quit', cancelStab);
const SIDE = 480;
/** movimento entre os quadros de [a, b) segundos do arquivo */
export async function stabVideo(file: string, a: number, b: number, tell: (pct: number) => void): Promise<Stab | { cancelled: true }> {
  stop?.(); let off = false; const live = new Set<Worker>(), pids = new Set<number>(), mine = () => { off = true; for (const p of pids) try { process.kill(p, 'SIGKILL') } catch { /* já tinha acabado */ } for (const w of live) void w.terminate() }; stop = mine;
  try {
    const I = await probe(file); if (!I.video || !(I.fps > 0) || I.w < 32 || I.h < 32) throw new AvantikError('MED-015', 'no video');
    const fps = I.fps, last = I.dur > 0 ? Math.ceil(I.dur * fps - 1e-3) : Infinity, i0 = Math.max(0, Math.floor(a * fps)), i1 = Math.min(last, Math.ceil(b * fps)), n = i1 - i0; if (!(n > 1) || !isFinite(n)) throw new AvantikError('MED-015', 'empty range');
    const k = Math.min(1, SIDE / Math.max(I.w, I.h)), even = (v: number) => Math.max(32, Math.round(v * k / 2) * 2), w = even(I.w), h = even(I.h), K = Math.max(1, Math.min(4, Math.floor(os.cpus().length / 2), Math.floor(n / 120))); let done = 0;
    const part = (from: number, to: number) => new Promise<(Move | null)[]>((res, rej) => { // quadros [from, to), e o anterior para comparar
      const f0 = Math.max(0, from - 1), args = grayArgs({ file, fps, w, h }, f0, to - f0);
      if (off) return rej(new Error('stopped')); const W = new Worker(path.join(__dirname, 'stab-work.js'), { workerData: { bin: FFMPEG, args, w, h } }); live.add(W); let pid = 0;
      W.on('message', m => {
        if (m.pid) { pids.add(pid = m.pid); return } if (m.done) { done += m.done; tell(Math.min(99, Math.round(done / n * 100))); return } if (!m.end) return; pids.delete(pid);
        if (m.code || !m.frames) return rej(ffError(m.err || 'no frames', 'MED-015')); const L: (Move | null)[] = from === f0 ? [null, ...m.out] : m.out; res(L.slice(0, to - from));
      });
      W.on('error', rej); W.on('exit', () => { live.delete(W); rej(new Error('stopped')) });
    });
    const cuts = Array.from({ length: K + 1 }, (_, i) => i0 + Math.round(n * i / K)), all = await Promise.all(cuts.slice(1).map((e, i) => part(cuts[i], e)));
    // o arquivo pode acabar um pouco antes do que diz: os quadros que faltam no meio seriam um buraco, no fim só encurtam
    const L: (Move | null)[] = []; all.forEach((P, i) => { L.push(...P); if (i < all.length - 1) while (L.length < cuts[i + 1] - i0) L.push({ x: 0, y: 0, a: 0, s: 0 }) }); if (off) return { cancelled: true }; if (L.length < 2) throw new AvantikError('MED-015', 'too few frames');
    tell(100); return packStab(fps, i0, I.h / I.w, L);
  } catch (e) { if (off) return { cancelled: true }; throw AvantikError.from(e, 'MED-015') } finally { mine(); if (stop === mine) stop = null }
}
/** segue a região escolhida no instante `at`, para a frente e para trás, dentro de [a, b) segundos do arquivo */
export async function lockVideo(file: string, media: string, a: number, b: number, at: number, box: Region, tell: (pct: number) => void): Promise<Lock | { cancelled: true } | { lost: true }> {
  stop?.(); let off = false, W: Worker | null = null; const pids = new Set<number>(), mine = () => { off = true; for (const p of pids) try { process.kill(p, 'SIGKILL') } catch { /* já tinha acabado */ } void W?.terminate() }; stop = mine;
  try {
    const I = await probe(file); if (!I.video || !(I.fps > 0) || I.w < 32 || I.h < 32) throw new AvantikError('MED-016', 'no video'); if (off) return { cancelled: true };
    const fps = I.fps, last = I.dur > 0 ? Math.ceil(I.dur * fps - 1e-3) : Infinity, i0 = Math.max(0, Math.floor(a * fps)), i1 = Math.min(last, Math.ceil(b * fps)), seed = Math.min(i1 - 1, Math.max(i0, Math.floor(at * fps + 1e-3))); if (!(i1 - i0 > 1) || !isFinite(i1)) throw new AvantikError('MED-016', 'empty range');
    // mais nítido que na estabilização: o assunto pode ser pequeno
    const k = Math.min(1, 960 / Math.max(I.w, I.h)), even = (v: number) => Math.max(32, Math.round(v * k / 2) * 2), g = { file, fps, w: even(I.w), h: even(I.h) };
    const r = await new Promise<any>((res, rej) => {
      W = new Worker(path.join(__dirname, 'stab-work.js'), { workerData: { bin: FFMPEG, lock: { g, i0, i1, seed, box } } });
      W.on('message', m => { if (m.pid) { pids.add(m.pid); return } if (m.gone) { pids.delete(m.gone); return } if (m.done) { tell(Math.min(99, Math.round(m.done / (i1 - i0) * 100))); return } if (m.end) { if (m.err) rej(ffError(m.err, 'MED-016')); else res(m) } }); W.on('error', rej); W.on('exit', () => rej(new Error('stopped')));
    });
    if (off) return { cancelled: true }; if (r.lost) return { lost: true }; tell(100); return packLock(media, fps, r.from, I.h / I.w, box, r.path, r.ok);
  } catch (e) { if (off) return { cancelled: true }; throw AvantikError.from(e, 'MED-016') } finally { mine(); if (stop === mine) stop = null }
}
