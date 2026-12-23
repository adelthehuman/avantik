// Leitura de um trecho do vídeo em cinza e pequeno, usada pela estabilização e pelo Lock on (stab.ts e stab-work.ts).
export interface Gray { file: string; fps: number; w: number; h: number }
/** quadros [f0, f0 + count) do arquivo. Procura 1 s antes e descarta: assim o primeiro quadro é o certo em qualquer formato */
export function grayArgs(g: Gray, f0: number, count: number): string[] {
  const s = Math.max(0, f0 / g.fps - .25 / g.fps), pre = Math.min(s, 1);
  return ['-v', 'error', '-nostdin', ...(s - pre > .001 ? ['-ss', (s - pre).toFixed(6)] : []), '-i', g.file, ...(pre > .001 ? ['-ss', pre.toFixed(6)] : []), '-map', '0:V:0', '-an', '-vf', `scale=${g.w}:${g.h}:flags=area,fps=${g.fps.toFixed(6)},format=gray`, '-frames:v', String(count), '-f', 'rawvideo', '-'];
}
