// Lê os quadros de um vídeo em miniatura para achar os cortes de cena (engine/scenes.ts faz a conta).
import { spawn } from 'node:child_process';
import { SCENE_H, SCENE_W, SceneScan } from '../engine/scenes';
import { FFMPEG, ffError, hideWin, probe, procs } from './media';

/** diferença entre os quadros do trecho e quantos por segundo foram lidos */
export async function scanScenes(file: string, at: number, dur: number, progress: (p: number) => void): Promise<{ fps: number; gap: number[]; far: number[] }> {
  const i = await probe(file), fps = Math.min(60, Math.max(1, i.fps || 30)), S = new SceneScan(), size = SCENE_W * SCENE_H * 3, all = Math.max(1, dur * fps);
  await new Promise<void>((res, rej) => {
    const ff = spawn(FFMPEG, ['-nostdin', '-v', 'error', ...(at > 0 ? ['-ss', at.toFixed(6)] : []), '-i', file, '-t', dur.toFixed(6), '-map', '0:v:0', '-an', '-vf', `fps=${fps},scale=${SCENE_W}:${SCENE_H}:flags=area,format=rgb24`, '-f', 'rawvideo', '-'], { ...hideWin });
    procs.add(ff); let err = '', keep = Buffer.alloc(0), n = 0, said = 0;
    ff.stdout!.on('data', (d: Buffer) => {
      let b = keep.length ? Buffer.concat([keep, d]) : d; while (b.length >= size) { S.push(new Uint8Array(b.subarray(0, size))); b = b.subarray(size); n++ } keep = Buffer.from(b);
      const p = Math.min(99, Math.floor(n / all * 100)); if (p > said) { said = p; progress(p) }
    });
    ff.stderr!.on('data', d => { err = (err + d).slice(-4000) });
    ff.on('error', (e: any) => { procs.delete(ff); rej(ffError(String(e?.message || e), 'MED-014')) });
    ff.on('close', c => { procs.delete(ff); c === 0 && n ? res() : rej(ffError(err || 'no frames', 'MED-014')) });
  });
  return { fps, gap: S.gap, far: S.far };
}
