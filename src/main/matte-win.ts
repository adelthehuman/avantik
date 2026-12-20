// Máscara de pessoa no Windows via RobustVideoMatting (ONNX Runtime + DirectML/CPU).
// Mesmo protocolo binário de tools/matte.swift: entra u32 w, u32 h, BGRA; sai u16 lockW, u16 lockH, cinza por quadro.
import fs from 'node:fs';
import { stdin } from 'node:process';
import * as ort from 'onnxruntime-node';
import { openSession, rememberCpu } from './ep';

const model = process.argv[2];
const quality = process.argv[3] || 'balanced';
const askedW = Number(process.argv[4] || 0);
const askedH = Number(process.argv[5] || 0);
if (!model || !fs.existsSync(model)) { console.error('mask model missing'); process.exit(1) }

function die(s: string): never { console.error(s); process.exit(1) }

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

function ratioOf(w: number, h: number) {
  const target = quality === 'fast' ? 256 : quality === 'accurate' ? 512 : 384;
  return Math.max(0.15, Math.min(1, target / Math.max(w, h)));
}

function bgraToRgb(bgra: Buffer, w: number, h: number) {
  const plane = w * h, rgb = new Float32Array(3 * plane);
  for (let i = 0, p = 0; i < plane; i++, p += 4) {
    rgb[i] = bgra[p + 2] / 255;
    rgb[plane + i] = bgra[p + 1] / 255;
    rgb[2 * plane + i] = bgra[p] / 255;
  }
  return rgb;
}

function toGray(data: Float32Array, n: number) {
  const g = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const v = data[i];
    g[i] = v <= 0 ? 0 : v >= 1 ? 255 : Math.round(v * 255);
  }
  return g;
}

function scale(src: Uint8Array, sw: number, sh: number, dw: number, dh: number) {
  if (sw === dw && sh === dh) return src;
  const dst = new Uint8Array(dw * dh);
  for (let y = 0; y < dh; y++) {
    const sy = Math.min(sh - 1, Math.max(0, (y + 0.5) * sh / dh - 0.5)), y0 = Math.floor(sy), y1 = Math.min(sh - 1, y0 + 1), fy = sy - y0;
    for (let x = 0; x < dw; x++) {
      const sx = Math.min(sw - 1, Math.max(0, (x + 0.5) * sw / dw - 0.5)), x0 = Math.floor(sx), x1 = Math.min(sw - 1, x0 + 1), fx = sx - x0;
      const v = src[y0 * sw + x0] * (1 - fx) * (1 - fy) + src[y0 * sw + x1] * fx * (1 - fy) + src[y1 * sw + x0] * (1 - fx) * fy + src[y1 * sw + x1] * fx * fy;
      dst[y * dw + x] = Math.round(v);
    }
  }
  return dst;
}

function writeAll(b: Buffer) {
  let off = 0;
  while (off < b.length) off += fs.writeSync(1, b, off, b.length - off);
}

async function main() {
  let opened = await openSession(model, 'matte');
  const reader = new Reader();
  const zeros = (): ort.Tensor[] => [0, 1, 2, 3].map(() => new ort.Tensor('float32', new Float32Array([0]), [1, 1, 1, 1]));
  let rec: ort.Tensor[] = zeros();
  let down: ort.Tensor | null = null;
  let lockW = askedW >= 2 && askedH >= 2 ? askedW : 0;
  let lockH = askedW >= 2 && askedH >= 2 ? askedH : 0;
  let wrote = false;
  while (true) {
    const head = await reader.take(8);
    if (!head) break;
    const w = head.readUInt32LE(0), h = head.readUInt32LE(4);
    if (w < 2 || h < 2 || w > 4096 || h > 4096) die('bad size');
    const bgra = await reader.take(w * h * 4);
    if (!bgra) die('truncated frame');
    if (!down) down = new ort.Tensor('float32', Float32Array.from([ratioOf(w, h)]), [1]);
    const src = new ort.Tensor('float32', bgraToRgb(bgra, w, h), [1, 3, h, w]);
    const feeds = { src, r1i: rec[0], r2i: rec[1], r3i: rec[2], r4i: rec[3], downsample_ratio: down };
    let out: ort.InferenceSession.OnnxValueMapType;
    try {
      out = await opened.session.run(feeds);
    } catch (e: any) {
      if (opened.ep === 'cpu') die(String(e?.message || e));
      rememberCpu(opened.mark);
      opened = { session: await ort.InferenceSession.create(model, { executionProviders: ['cpu'], logSeverityLevel: 3 }), ep: 'cpu', mark: opened.mark };
      rec = zeros();
      out = await opened.session.run({ ...feeds, r1i: rec[0], r2i: rec[1], r3i: rec[2], r4i: rec[3] });
    }
    rec = [out.r1o, out.r2o, out.r3o, out.r4o];
    const pha = out.pha;
    const mh = Number(pha.dims[pha.dims.length - 2]), mw = Number(pha.dims[pha.dims.length - 1]);
    const phaData = pha.data as Float32Array;
    if (!(mw >= 2) || !(mh >= 2) || phaData.length < mw * mh) die('bad mask');
    if (!lockW) { lockW = mw; lockH = mh }
    const gray = scale(toGray(phaData, mw * mh), mw, mh, lockW, lockH);
    if (!wrote) {
      const hdr = Buffer.alloc(4);
      hdr.writeUInt16LE(lockW, 0);
      hdr.writeUInt16LE(lockH, 2);
      writeAll(hdr);
      wrote = true;
    }
    writeAll(Buffer.from(gray.buffer, gray.byteOffset, gray.byteLength));
  }
}

main().catch((e: any) => die(String(e?.message || e)));
