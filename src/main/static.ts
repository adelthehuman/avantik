// Chuvisco de TV: dois segundos de ruído sorteado, repetidos sem comprimir de novo, com ruído branco no som. Barato de fazer: nada é sintetizado na prévia.
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { STATIC_MAX } from '../engine/bars';
import { ffError, FFMPEG, proxyH264 } from './media';

const FPS = 30, LOOP = 60, RATE = 48000;
const run = (bin: string, args: string[]) => new Promise<void>((ok, bad) => execFile(bin, ['-v', 'error', '-y', ...args], { maxBuffer: 1 << 20 }, (e, _o, err) => e ? bad(ffError(String(err || e.message), 'MED-013')) : ok()));
/** ruído na resolução baixa de uma TV: ampliado, cada ponto vira um grão. O lado menor tem 360 pontos */
export async function makeStatic(root: string, o: { w: number; h: number; sec: number }): Promise<{ path: string; name: string; kind: string }> {
  const W = Math.max(1, +o.w || 1920), H = Math.max(1, +o.h || 1080), k = 360 / Math.min(W, H), ev = (v: number) => Math.min(1280, Math.max(2, Math.round(v * k / 2) * 2)), w = ev(W), h = ev(H), sec = Math.min(STATIC_MAX, Math.max(1, +o.sec || 20));
  const dir = path.join(root, 'Generated', crypto.randomBytes(5).toString('hex')), at = (n: string) => path.join(dir, n), out = at('TV static.mp4'), tmp = ['v.raw', 'v.mp4', 'a.raw'].map(at);
  await fs.promises.mkdir(dir, { recursive: true });
  try {
    const px = crypto.randomBytes(w * h * LOOP); for (let i = 0; i < px.length; i++) px[i] = 16 + (px[i] * px[i] / 255) * .86; // mais escuro que claro, como na TV
    const pcm = crypto.randomBytes(Math.ceil(sec) * RATE * 4), S = new Int16Array(pcm.buffer, pcm.byteOffset, pcm.length / 2); for (let i = 0; i < S.length; i++) S[i] = S[i] >> 2; // pico em -12 dBFS
    await Promise.all([fs.promises.writeFile(tmp[0], px), fs.promises.writeFile(tmp[2], pcm)]);
    const v = proxyH264('alta', 15);
    await run(v.bin, ['-f', 'rawvideo', '-pix_fmt', 'gray', '-s', `${w}x${h}`, '-r', String(FPS), '-i', tmp[0], '-pix_fmt', 'yuv420p', ...v.args, tmp[1]]);
    await run(FFMPEG, ['-stream_loop', '-1', '-i', tmp[1], '-f', 's16le', '-ar', String(RATE), '-ac', '2', '-i', tmp[2], '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-t', String(sec), '-movflags', '+faststart', out]);
    return { path: out, name: 'TV static.mp4', kind: 'video' };
  } catch (e) { fs.rmSync(dir, { recursive: true, force: true }); throw e } finally { for (const f of tmp) fs.rmSync(f, { force: true }) }
}
