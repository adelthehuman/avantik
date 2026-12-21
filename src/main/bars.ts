// Barras de cor e tom de 1 kHz: desenha o PNG ponto a ponto e escreve o WAV, sem depender do ffmpeg.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { BARS, BarsKind, TONES } from '../engine/bars';

type RGB = [number, number, number];
/** uma faixa horizontal: altura e cores, com a largura de cada uma, em frações. 'ramp' vai do preto ao branco */
type Row = [number, [number, RGB | 'ramp'][]];
const g = (v: number): RGB => { const x = Math.round(v * 255); return [x, x, x] }, K = g(0), W = g(1);
const bars = (v: number): RGB[] => { const x = Math.round(v * 255); return [[x, x, x], [x, x, 0], [0, x, x], [0, x, 0], [x, 0, x], [x, 0, 0], [0, 0, x]] };
const C75 = bars(.75), C100 = bars(1), even = (L: RGB[]): [number, RGB][] => L.map(c => [1 / L.length, c]);
const c7 = 3 / 28, d8 = 1 / 8; // RP 219: a parte 4:3 do meio dividida em sete, e um oitavo de cada lado
const ROWS: Record<BarsKind, Row[]> = {
  hd: [
    [7 / 12, [[d8, g(.4)], ...C75.map((c): [number, RGB] => [c7, c]), [d8, g(.4)]]],
    [1 / 12, [[d8, [0, 255, 255]], [c7, W], [c7 * 6, g(.75)], [d8, [0, 0, 255]]]],
    [1 / 12, [[d8, [255, 255, 0]], [c7, K], [c7 * 5, 'ramp'], [c7, W], [d8, [255, 0, 0]]]],
    // o −2% da norma não existe em RGB de 8 bits: sai preto
    [3 / 12, [[d8, g(.15)], [c7 * 1.5, K], [c7 * 2, W], [c7 * 5 / 6, K], [c7 / 3, K], [c7 / 3, K], [c7 / 3, g(.02)], [c7 / 3, K], [c7 / 3, g(.04)], [c7, K], [d8, g(.15)]]],
  ],
  sd: [
    [2 / 3, even(C75)],
    [1 / 12, even([C75[6], K, C75[4], K, C75[2], K, C75[0]])],
    [1 / 4, [[5 / 28, [0, 33, 76]], [5 / 28, W], [5 / 28, [50, 0, 106]], [5 / 28, K], [1 / 21, K], [1 / 21, K], [1 / 21, g(.04)], [1 / 7, K]]],
  ],
  ebu: [[1, even([W, ...C75.slice(1), K])]],
  full: [[1, even([...C100, K])]],
};
/** os pontos da imagem, RGB de 8 bits. As divisas caem em pontos inteiros: nada de borda misturada */
export function barsPixels(kind: BarsKind, w: number, h: number): Buffer {
  const out = Buffer.alloc(w * h * 3); let y = 0, fy = 0;
  for (const [rh, cells] of ROWS[kind]) {
    const line = Buffer.alloc(w * 3); let x = 0, fx = 0; fy += rh; const y1 = Math.round(fy * h);
    for (const [cw, c] of cells) { const x0 = x; fx += cw; const x1 = Math.round(fx * w); for (; x < x1; x++) { const q = c === 'ramp' ? g((x - x0) / Math.max(1, x1 - x0 - 1)) : c; line[x * 3] = q[0]; line[x * 3 + 1] = q[1]; line[x * 3 + 2] = q[2] } }
    for (; y < y1; y++) line.copy(out, y * w * 3);
  }
  return out;
}
export function png(px: Buffer, w: number, h: number): Buffer {
  const chunk = (t: string, d: Buffer) => { const b = Buffer.alloc(d.length + 12); b.writeUInt32BE(d.length, 0); b.write(t, 4, 'latin1'); d.copy(b, 8); b.writeUInt32BE(crc32(b.subarray(4, d.length + 8)), d.length + 8); return b };
  const head = Buffer.alloc(13), raw = Buffer.alloc((w * 3 + 1) * h); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  for (let y = 0; y < h; y++) px.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))]);
}
/** seno de 1 kHz em 48 kHz, 16 bits, igual nos dois lados: 48 amostras por volta, então o ciclo se repete exato. O nível é o do pico */
export function tone(db: number, sec: number): Buffer {
  const n = Math.round(sec * 48000), b = Buffer.alloc(44 + n * 4), amp = 32767 * 10 ** (db / 20), wave = Array.from({ length: 48 }, (_, i) => Math.round(amp * Math.sin(2 * Math.PI * i / 48)));
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 4, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22); b.writeUInt32LE(48000, 24); b.writeUInt32LE(192000, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) { b.writeInt16LE(wave[i % 48], 44 + i * 4); b.writeInt16LE(wave[i % 48], 46 + i * 4) }
  return b;
}
/** grava os arquivos pedidos, cada geração na sua pasta: a opção que move mídia para o projeto nunca tira o arquivo de outro */
export function makeBars(root: string, o: { bars?: { kind: BarsKind; w: number; h: number }; tone?: { db: number; sec: number } }) {
  const dir = path.join(root, 'Generated', crypto.randomBytes(5).toString('hex')), size = (v: number) => Math.min(8192, Math.max(16, Math.round(+v || 0)));
  const put = (name: string, data: Buffer, kind: string) => { const f = path.join(dir, name); fs.writeFileSync(f + '.tmp', data); fs.renameSync(f + '.tmp', f); return { path: f, name, kind } };
  fs.mkdirSync(dir, { recursive: true }); const out: { bars?: ReturnType<typeof put>; tone?: ReturnType<typeof put> } = {};
  if (o.bars) { const k = Object.hasOwn(BARS, o.bars.kind) ? o.bars.kind : 'hd', w = size(o.bars.w), h = size(o.bars.h); out.bars = put(`Color bars ${BARS[k][1]} ${w}x${h}.png`, png(barsPixels(k, w, h), w, h), 'image') }
  if (o.tone) { const db = TONES.includes(o.tone.db) ? o.tone.db : -20; out.tone = put(`Tone 1 kHz ${db} dBFS.wav`, tone(db, Math.min(600, Math.max(1, +o.tone.sec || 60))), 'audio') }
  return out;
}
