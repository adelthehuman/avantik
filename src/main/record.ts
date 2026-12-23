// Narração gravada no app: recebe o som em PCM de 16 bits, mono, e escreve um WAV aos poucos, sem guardar nada na memória.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

interface Take { fd: number; path: string; dir: string; rate: number; bytes: number }
const takes = new Map<string, Take>();
function header(rate: number, bytes: number): Buffer {
  const h = Buffer.alloc(44); h.write('RIFF', 0); h.writeUInt32LE(36 + bytes, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(bytes, 40); return h;
}
export function recStart(root: string, rate: number): string {
  const d = new Date(), two = (v: number) => String(v).padStart(2, '0'), name = `Voiceover ${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}.${two(d.getMinutes())}.${two(d.getSeconds())}.wav`;
  const id = crypto.randomBytes(5).toString('hex'), dir = path.join(root, 'Recordings', id), file = path.join(dir, name), r = Math.min(192000, Math.max(8000, Math.round(+rate || 48000)));
  fs.mkdirSync(dir, { recursive: true }); const fd = fs.openSync(file, 'w'); fs.writeSync(fd, header(r, 0)); takes.set(id, { fd, path: file, dir, rate: r, bytes: 0 }); return id;
}
export function recWrite(id: string, b: Uint8Array) { const T = takes.get(id); if (!T) throw new Error('no such recording'); fs.writeSync(T.fd, b); T.bytes += b.byteLength }
/** fecha o arquivo. Sem `keep`, apaga: a gravação foi cancelada */
export function recEnd(id: string, keep: boolean): { path: string; name: string; kind: 'audio' } | null {
  const T = takes.get(id); if (!T) return null; takes.delete(id);
  try { fs.writeSync(T.fd, header(T.rate, T.bytes), 0, 44, 0) } finally { fs.closeSync(T.fd) }
  if (!keep || !T.bytes) { fs.rmSync(T.dir, { recursive: true, force: true }); return null } return { path: T.path, name: path.basename(T.path), kind: 'audio' };
}
