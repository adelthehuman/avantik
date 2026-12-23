// Linha de execução que lê o vídeo em cinza e acha o movimento da câmera, ou segue uma região (src/engine/stab.ts).
import { spawn } from 'node:child_process';
import { parentPort, workerData } from 'node:worker_threads';
import { follower, motion, Move, Pyr, pyramid, Region } from '../engine/stab';
import { Gray, grayArgs } from './stab-read';

const D = workerData as { bin: string; args?: string[]; w: number; h: number; lock?: { g: Gray; i0: number; i1: number; seed: number; box: Region } }, port = parentPort!;
/** entrega cada quadro na ordem. A leitura espera a conta: o cano do ffmpeg segura os quadros seguintes. false em `each` para de ler */
async function frames(args: string[], w: number, h: number, each: (g: Uint8Array) => boolean | void): Promise<string> {
  const size = w * h, ff = spawn(D.bin, args, { windowsHide: process.platform === 'win32' }), cur = new Uint8Array(size); let err = '', at = 0, enough = false; port.postMessage({ pid: ff.pid }); ff.stderr.on('data', d => { err = (err + d).slice(-2000) });
  const closed = new Promise<number>(r => { ff.on('error', e => { err += e.message; r(1) }); ff.on('close', c => r(c ?? 1)) });
  read: for await (const b of ff.stdout as AsyncIterable<Buffer>) for (let i = 0; i < b.length;) { const n = Math.min(size - at, b.length - i); cur.set(b.subarray(i, i + n), at); at += n; i += n; if (at < size) continue; at = 0; if (each(cur) === false) { enough = true; break read } }
  if (enough) ff.kill('SIGKILL'); const code = await closed; port.postMessage({ gone: ff.pid }); return enough || !code ? '' : err || 'ffmpeg failed';
}
async function camera() {
  let prev: Pyr | null = null; const out: (Move | null)[] = [];
  const err = await frames(D.args!, D.w, D.h, g => { const P = pyramid(g, D.w, D.h); if (prev) { out.push(motion(prev, P)); if (out.length % 10 === 0) port.postMessage({ done: 10 }) } prev = P });
  port.postMessage({ end: true, code: err ? 1 : 0, err, out, frames: prev ? out.length + 1 : 0 });
}
async function subject() {
  const { g, i0, i1, seed, box } = D.lock!, fwd: (Move | null)[] = [], back: (Move | null)[] = []; let first: Pyr | null = null, F: ReturnType<typeof follower> | null = null, n = 0; const tick = () => { if (++n % 10 === 0) port.postMessage({ done: n }) };
  let err = await frames(grayArgs(g, seed, i1 - seed), g.w, g.h, q => { const P = pyramid(q, g.w, g.h); if (!F) { first = P; F = follower(P, box); return F.ok } fwd.push(F.step(P)); tick() });
  if (err) return port.postMessage({ end: true, err }); if (!first || !F!.ok) return port.postMessage({ end: true, lost: true });
  // para trás: lê blocos na ordem normal e usa cada um de trás para a frente
  const B = follower(first, box), BLOCK = 90;
  for (let e = seed; e > i0;) { const s = Math.max(i0, e - BLOCK), L: Uint8Array[] = []; err = await frames(grayArgs(g, s, e - s), g.w, g.h, q => { L.push(q.slice()) }); if (err) return port.postMessage({ end: true, err }); while (L.length < e - s) L.push(L[L.length - 1] || new Uint8Array(g.w * g.h)); for (let i = L.length - 1; i >= 0; i--) { back.push(B.step(pyramid(L[i], g.w, g.h))); tick() } e = s }
  // quadro sem resposta fica no meio do caminho entre os vizinhos; depois de perder de vez, segura o último
  const fill = (L: (Move | null)[]) => { let last = -1, was: Move = { x: 0, y: 0, a: 0, s: 0 }; const o: Move[] = []; L.forEach((m, i) => { if (!m) return; for (let j = last + 1; j < i; j++) { const u = (j - last) / (i - last), mix = (k: keyof Move) => was[k] + (m[k] - was[k]) * u; o[j] = { x: mix('x'), y: mix('y'), a: mix('a'), s: mix('s') } } o[i] = m; last = i; was = m }); for (let j = last + 1; j < L.length; j++) o[j] = was; return { o, seen: last + 1 } };
  const f = fill(fwd), b = fill(back); port.postMessage({ end: true, from: seed - back.length, path: [...b.o.reverse(), { x: 0, y: 0, a: 0, s: 0 }, ...f.o], ok: [back.length - b.seen, back.length + f.seen], lost: f.seen + b.seen < 1 });
}
(D.lock ? subject() : camera()).catch(e => port.postMessage({ end: true, code: 1, err: String(e?.message || e), out: [], frames: 0 }));
