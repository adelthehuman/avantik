// Interpolação de quadros 2× no Windows via RIFE 4.9 ONNX (DirectML/CPU).
// Uso: flow-win <modelo.onnx> <largura> <altura> [totalQuadros]
// Mesmo protocolo de tools/flow.swift: lê quadros BGRA (W×H×4) da entrada padrão, sintetiza o quadro intermediário
// t = 0,5 entre cada par consecutivo com proteção contra cortes secos e grava 2× quadros na saída padrão.
// Progresso sai em stderr no formato "p 0.420".
import fs from 'node:fs';
import { stdin } from 'node:process';
import * as ort from 'onnxruntime-node';
import { openSession, rememberCpu } from './ep';

function die(s: string): never { console.error(s); process.exit(1) }

const model = process.argv[2];
const W = Number(process.argv[3]);
const H = Number(process.argv[4]);
const totalIn = Math.max(1, Number(process.argv[5] || 1));

if (!model || !fs.existsSync(model)) die('flow model missing');
if (!(W >= 2 && H >= 2 && W <= 4096 && H <= 4096)) die('uso: flow-win modelo largura altura [totalQuadros]');

const frameBytes = W * H * 4;
// Limite interno para manter uso de VRAM estável em vídeos 4K (máx. ~1920 no lado maior), escalando de volta para W×H.
const cap = Math.max(W, H) > 1920 ? 1920 / Math.max(W, H) : 1;
const IW = Math.max(2, Math.round(W * cap));
const IH = Math.max(2, Math.round(H * cap));
const PW = Math.ceil(IW / 64) * 64;
const PH = Math.ceil(IH / 64) * 64;

class Reader {
  private bufs: Buffer[] = [];
  private n = 0;
  private ended = false;
  private wait: (() => void) | null = null;
  constructor() {
    stdin.on('data', (d: Buffer) => { this.bufs.push(d); this.n += d.length; this.kick() });
    stdin.on('end', () => { this.ended = true; this.kick() });
    stdin.resume();
  }
  private kick() { const w = this.wait; this.wait = null; w?.() }
  take(k: number): Promise<Buffer | null> {
    const ready = () => {
      if (this.n < k) return this.ended ? null : undefined;
      const out = Buffer.allocUnsafe(k);
      let filled = 0;
      while (filled < k) {
        const c = this.bufs[0], need = k - filled;
        if (c.length <= need) { c.copy(out, filled); filled += c.length; this.bufs.shift() }
        else { c.copy(out, filled, 0, need); this.bufs[0] = c.subarray(need); filled += need }
      }
      this.n -= k;
      return out;
    };
    const now = ready();
    if (now !== undefined) return Promise.resolve(now);
    return new Promise(res => {
      const check = () => { const v = ready(); if (v !== undefined) res(v); else this.wait = check };
      this.wait = check;
    });
  }
}

function writeFrame(b: Buffer) {
  let off = 0;
  while (off < b.length) off += fs.writeSync(1, b, off, b.length - off);
}

/** diferença média rápida (amostrada a cada 8 pixels) para detectar cortes secos ou cenas paradas */
function meanDiff(a: Buffer, b: Buffer): number {
  let sum = 0, n = 0;
  for (let y = 0; y < H; y += 8) {
    const row = y * W * 4;
    for (let x = 0; x < W; x += 8) {
      const i = row + x * 4;
      sum += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
      n += 3;
    }
  }
  return n > 0 ? sum / n : 0;
}

/** BGRA (W×H) -> Float32 planar RGB [1, 3, PH, PW] em [0, 1] com borda replicada */
function bgraToTensor(bgra: Buffer, dst: Float32Array) {
  const plane = PW * PH;
  if (IW === W && IH === H) {
    for (let y = 0; y < H; y++) {
      const sRow = y * W * 4, dRow = y * PW;
      for (let x = 0; x < W; x++) {
        const si = sRow + x * 4, di = dRow + x;
        dst[di] = bgra[si + 2] / 255;
        dst[plane + di] = bgra[si + 1] / 255;
        dst[2 * plane + di] = bgra[si] / 255;
      }
      // replica a última coluna até PW
      const last = dRow + W - 1;
      for (let x = W; x < PW; x++) {
        const di = dRow + x;
        dst[di] = dst[last];
        dst[plane + di] = dst[plane + last];
        dst[2 * plane + di] = dst[2 * plane + last];
      }
    }
  } else {
    for (let y = 0; y < IH; y++) {
      const sy = Math.min(H - 1, Math.max(0, (y + 0.5) * H / IH - 0.5)), y0 = Math.floor(sy), y1 = Math.min(H - 1, y0 + 1), fy = sy - y0;
      const r0 = y0 * W * 4, r1 = y1 * W * 4, dRow = y * PW;
      for (let x = 0; x < IW; x++) {
        const sx = Math.min(W - 1, Math.max(0, (x + 0.5) * W / IW - 0.5)), x0 = Math.floor(sx), x1 = Math.min(W - 1, x0 + 1), fx = sx - x0;
        const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
        const i00 = r0 + x0 * 4, i10 = r0 + x1 * 4, i01 = r1 + x0 * 4, i11 = r1 + x1 * 4;
        const di = dRow + x;
        dst[di] = (bgra[i00 + 2] * w00 + bgra[i10 + 2] * w10 + bgra[i01 + 2] * w01 + bgra[i11 + 2] * w11) / 255;
        dst[plane + di] = (bgra[i00 + 1] * w00 + bgra[i10 + 1] * w10 + bgra[i01 + 1] * w01 + bgra[i11 + 1] * w11) / 255;
        dst[2 * plane + di] = (bgra[i00] * w00 + bgra[i10] * w10 + bgra[i01] * w01 + bgra[i11] * w11) / 255;
      }
      const last = dRow + IW - 1;
      for (let x = IW; x < PW; x++) {
        const di = dRow + x;
        dst[di] = dst[last];
        dst[plane + di] = dst[plane + last];
        dst[2 * plane + di] = dst[2 * plane + last];
      }
    }
  }
  // replica a última linha até PH
  const lastRow = (IH - 1) * PW;
  for (let y = IH; y < PH; y++) {
    const dRow = y * PW;
    dst.copyWithin(dRow, lastRow, lastRow + PW);
    dst.copyWithin(plane + dRow, plane + lastRow, plane + lastRow + PW);
    dst.copyWithin(2 * plane + dRow, 2 * plane + lastRow, 2 * plane + lastRow + PW);
  }
}

const u8 = (v: number) => v <= 0 ? 0 : v >= 1 ? 255 : Math.round(v * 255);

/** Float32 planar RGB [1, 3, PH, PW] -> BGRA (W×H) */
function tensorToBgra(src: Float32Array, out: Buffer) {
  const plane = PW * PH;
  if (IW === W && IH === H) {
    for (let y = 0; y < H; y++) {
      const sRow = y * PW, dRow = y * W * 4;
      for (let x = 0; x < W; x++) {
        const si = sRow + x, di = dRow + x * 4;
        out[di] = u8(src[2 * plane + si]);
        out[di + 1] = u8(src[plane + si]);
        out[di + 2] = u8(src[si]);
        out[di + 3] = 255;
      }
    }
  } else {
    for (let y = 0; y < H; y++) {
      const sy = Math.min(IH - 1, Math.max(0, (y + 0.5) * IH / H - 0.5)), y0 = Math.floor(sy), y1 = Math.min(IH - 1, y0 + 1), fy = sy - y0;
      const r0 = y0 * PW, r1 = y1 * PW, dRow = y * W * 4;
      for (let x = 0; x < W; x++) {
        const sx = Math.min(IW - 1, Math.max(0, (x + 0.5) * IW / W - 0.5)), x0 = Math.floor(sx), x1 = Math.min(IW - 1, x0 + 1), fx = sx - x0;
        const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
        const i00 = r0 + x0, i10 = r0 + x1, i01 = r1 + x0, i11 = r1 + x1;
        const di = dRow + x * 4;
        out[di] = u8(src[2 * plane + i00] * w00 + src[2 * plane + i10] * w10 + src[2 * plane + i01] * w01 + src[2 * plane + i11] * w11);
        out[di + 1] = u8(src[plane + i00] * w00 + src[plane + i10] * w10 + src[plane + i01] * w01 + src[plane + i11] * w11);
        out[di + 2] = u8(src[i00] * w00 + src[i10] * w10 + src[i01] * w01 + src[i11] * w11);
        out[di + 3] = 255;
      }
    }
  }
}

async function main() {
  let opened = await openSession(model, 'flow');
  const reader = new Reader();
  let cur = await reader.take(frameBytes);
  if (!cur) return;

  const bufA = new Float32Array(3 * PW * PH);
  const bufB = new Float32Array(3 * PW * PH);
  const mid = Buffer.allocUnsafe(frameBytes);
  const ts = new ort.Tensor('float32', Float32Array.from([0.5]), [1]);
  let a = bufA, b = bufB;
  let aReady = false;
  let idx = 0;

  while (true) {
    const nxt = await reader.take(frameBytes);
    if (!nxt) break;
    writeFrame(cur);
    const diff = meanDiff(cur, nxt);
    if (diff < 0.8 || diff > 52) {
      // cena parada ou corte seco: repete o quadro sem distorcer
      writeFrame(cur);
      aReady = false;
    } else {
      if (!aReady) bgraToTensor(cur, a);
      bgraToTensor(nxt, b);
      const feeds = {
        img0: new ort.Tensor('float32', a, [1, 3, PH, PW]),
        img1: new ort.Tensor('float32', b, [1, 3, PH, PW]),
        timestep: ts,
      };
      let out: ort.InferenceSession.OnnxValueMapType;
      try {
        out = await opened.session.run(feeds);
      } catch (e: any) {
        if (opened.ep === 'cpu') die(String(e?.message || e));
        rememberCpu(opened.mark);
        opened = { session: await ort.InferenceSession.create(model, { executionProviders: ['cpu'], logSeverityLevel: 3 }), ep: 'cpu', mark: opened.mark };
        out = await opened.session.run(feeds);
      }
      tensorToBgra(out.output.data as Float32Array, mid);
      writeFrame(mid);
      const tmp = a; a = b; b = tmp;
      aReady = true;
    }
    cur = nxt;
    idx += 1;
    if (idx % 2 === 0 || idx >= totalIn - 1) {
      const frac = Math.min(0.99, idx / Math.max(1, totalIn - 1));
      process.stderr.write(`p ${frac.toFixed(3)}\n`);
    }
  }
  // último quadro duplicado para manter exatamente 2 × N quadros e a mesma duração exata
  writeFrame(cur);
  writeFrame(cur);
  process.stderr.write('p 1.000\n');
}

main().catch((e: any) => die(String(e?.message || e)));
