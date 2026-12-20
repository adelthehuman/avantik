// Linha de execução à parte que conversa com o ffmpeg. Um quadro tem megabytes e o cano entrega de 64 em 64 KB:
// no processo principal do Electron cada pedaço custa uma volta no laço de eventos, aqui não.
import { spawn } from 'node:child_process';
import { parentPort, workerData } from 'node:worker_threads';

const { bin, args, cwd, size, ahead } = workerData as { bin: string; args: string[]; cwd?: string; /** bytes por quadro ao ler; 0 = escrever */ size: number; ahead: number };
const port = parentPort!, ff = spawn(bin, args, { cwd, windowsHide: process.platform === 'win32' }); let err = '', over = false;
port.postMessage({ pid: ff.pid });
ff.stderr.on('data', d => { err = (err + d).slice(-2000) });
const finish = (code: number) => { if (over) return; over = true; port.postMessage({ end: true, code, err }); port.close() };
ff.on('error', e => { err += e.message; finish(1) });
ff.on('close', c => finish(c ?? 1));
if (size) {
  let cur = new Uint8Array(size), at = 0, credit = ahead;
  ff.stdout.on('data', (b: Buffer) => {
    for (let i = 0; i < b.length;) {
      const n = Math.min(size - at, b.length - i); cur.set(b.subarray(i, i + n), at); at += n; i += n;
      if (at === size) { port.postMessage({ frame: cur }, [cur.buffer]); cur = new Uint8Array(size); at = 0; if (--credit <= 0) ff.stdout.pause() }
    }
  });
  port.on('message', m => { if (m === 'next') { if (++credit > 0) ff.stdout.resume() } else ff.kill('SIGKILL') });
} else {
  ff.stdin.on('error', () => { }); // o erro de verdade chega pelo stderr
  port.on('message', m => {
    if (m === 'end') ff.stdin.end(); else if (m === 'kill') ff.kill('SIGKILL');
    else ff.stdin.write(m, () => port.postMessage({ wrote: true }));
  });
}
