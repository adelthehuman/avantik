// Rastreamento de rostos (YuNet ONNX) e objetos (VitTrack ONNX) no Windows via DirectML/CPU.
// Uso: track-win <modelo.onnx> faces|object <largura> <altura> [x y w h]
// Mesmo protocolo de tools/track.swift: lê quadros BGRA (w*h*4) da entrada padrão e escreve uma linha JSON por quadro:
// [[x, y, w, h, confiança, giro], …] com coordenadas de 0 a 1 (origem no topo esquerdo).
import fs from 'node:fs';
import { stdin } from 'node:process';
import * as ort from 'onnxruntime-node';
import { openSession, rememberCpu } from './ep';

function die(s: string): never { console.error(s); process.exit(1) }

const model = process.argv[2];
const mode = process.argv[3];
const W = Number(process.argv[4]);
const H = Number(process.argv[5]);
const seed = process.argv.slice(6).map(Number);

if (!model || !fs.existsSync(model)) die('tracking model missing');
if (!(W >= 2 && H >= 2 && W <= 4096 && H <= 4096)) die('bad arguments');
const isFaces = mode === 'faces';
if (!isFaces && (mode !== 'object' || seed.length !== 4 || seed.some(v => !Number.isFinite(v)))) die('bad arguments');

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
      if (this.n < k) return this.ended ? (this.n === 0 ? null : die('truncated frame')) : undefined;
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

function emit(boxes: number[][]) {
  const s = boxes.map(b => `[${b[0].toFixed(6)},${b[1].toFixed(6)},${b[2].toFixed(6)},${b[3].toFixed(6)},${b[4].toFixed(3)},${b[5].toFixed(3)}]`);
  process.stdout.write('[' + s.join(',') + ']\n');
}

// ---------- YuNet (detecção de rostos 640×640 BGR 0..255) ----------
const YN = 640;
const YN_STRIDES = [8, 16, 32] as const;
const YN_SCORE = 0.55;
const YN_NMS = 0.35;

/** redimensiona BGRA (W×H) com letterbox para 640×640 planar BGR float32 (0..255) */
function yunetPreprocess(bgra: Buffer) {
  const scale = Math.min(YN / W, YN / H);
  const rw = Math.max(1, Math.round(W * scale)), rh = Math.max(1, Math.round(H * scale));
  const out = new Float32Array(3 * YN * YN);
  const plane = YN * YN;
  const invS = 1 / scale;
  for (let y = 0; y < rh; y++) {
    const sy = Math.min(H - 1, Math.max(0, (y + 0.5) * invS - 0.5)), y0 = Math.floor(sy), y1 = Math.min(H - 1, y0 + 1), fy = sy - y0;
    const rowOut = y * YN;
    const row0 = y0 * W * 4, row1 = y1 * W * 4;
    for (let x = 0; x < rw; x++) {
      const sx = Math.min(W - 1, Math.max(0, (x + 0.5) * invS - 0.5)), x0 = Math.floor(sx), x1 = Math.min(W - 1, x0 + 1), fx = sx - x0;
      const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
      const i00 = row0 + x0 * 4, i10 = row0 + x1 * 4, i01 = row1 + x0 * 4, i11 = row1 + x1 * 4;
      const p = rowOut + x;
      out[p] = bgra[i00] * w00 + bgra[i10] * w10 + bgra[i01] * w01 + bgra[i11] * w11;
      out[plane + p] = bgra[i00 + 1] * w00 + bgra[i10 + 1] * w10 + bgra[i01 + 1] * w01 + bgra[i11 + 1] * w11;
      out[2 * plane + p] = bgra[i00 + 2] * w00 + bgra[i10 + 2] * w10 + bgra[i01 + 2] * w01 + bgra[i11 + 2] * w11;
    }
  }
  return { tensor: new ort.Tensor('float32', out, [1, 3, YN, YN]), scale };
}

interface FaceDet { x: number; y: number; w: number; h: number; score: number; yaw: number }

function iou(a: FaceDet, b: FaceDet) {
  const x0 = Math.max(a.x, b.x), y0 = Math.max(a.y, b.y);
  const x1 = Math.min(a.x + a.w, b.x + b.w), y1 = Math.min(a.y + a.h, b.y + b.h);
  const inter = Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
  const union = a.w * a.h + b.w * b.h - inter;
  return union > 0 ? inter / union : 0;
}

function yunetDecode(out: ort.InferenceSession.OnnxValueMapType, scale: number): number[][] {
  const dets: FaceDet[] = [];
  for (const stride of YN_STRIDES) {
    const cls = out[`cls_${stride}`]?.data as Float32Array;
    const obj = out[`obj_${stride}`]?.data as Float32Array;
    const bbox = out[`bbox_${stride}`]?.data as Float32Array;
    const kps = out[`kps_${stride}`]?.data as Float32Array;
    if (!cls || !obj || !bbox || !kps) continue;
    const cols = YN / stride, rows = YN / stride;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const idx = r * cols + c;
        const cl = Math.max(0, Math.min(1, cls[idx]));
        const ob = Math.max(0, Math.min(1, obj[idx]));
        const score = Math.sqrt(cl * ob);
        if (score < YN_SCORE) continue;
        const b4 = idx * 4;
        const cx = (c + bbox[b4]) * stride;
        const cy = (r + bbox[b4 + 1]) * stride;
        const bw = Math.exp(bbox[b4 + 2]) * stride;
        const bh = Math.exp(bbox[b4 + 3]) * stride;
        const x0 = Math.max(0, (cx - bw / 2) / scale) / W;
        const y0 = Math.max(0, (cy - bh / 2) / scale) / H;
        const x1 = Math.min(W, (cx + bw / 2) / scale) / W;
        const y1 = Math.min(H, (cy + bh / 2) / scale) / H;
        const nw = x1 - x0, nh = y1 - y0;
        if (nw < 0.004 || nh < 0.004) continue;
        // estima o giro lateral (yaw) pelos olhos e nariz (mesmo sinal do Apple Vision)
        const k10 = idx * 10;
        const reX = (c + kps[k10]) * stride;
        const leX = (c + kps[k10 + 2]) * stride;
        const noseX = (c + kps[k10 + 4]) * stride;
        const midEyeX = (reX + leX) * 0.5;
        const eyeDist = Math.max(bw * 0.25, Math.abs(leX - reX));
        const yaw = Math.max(-1.0, Math.min(1.0, ((noseX - midEyeX) / eyeDist) * 0.85));
        dets.push({ x: x0, y: y0, w: nw, h: nh, score, yaw });
      }
    }
  }
  dets.sort((a, b) => b.score - a.score);
  const kept: FaceDet[] = [];
  for (const d of dets) {
    if (kept.some(k => iou(k, d) > YN_NMS)) continue;
    kept.push(d);
    if (kept.length >= 32) break;
  }
  return kept.map(d => [d.x, d.y, d.w, d.h, d.score, d.yaw]);
}

async function runFaces(reader: Reader) {
  let opened = await openSession(model, 'track-face');
  const frameBytes = W * H * 4;
  while (true) {
    const bgra = await reader.take(frameBytes);
    if (!bgra) break;
    const { tensor, scale } = yunetPreprocess(bgra);
    let out: ort.InferenceSession.OnnxValueMapType;
    try {
      out = await opened.session.run({ input: tensor });
    } catch (e: any) {
      if (opened.ep === 'cpu') die(String(e?.message || e));
      rememberCpu(opened.mark);
      opened = { session: await ort.InferenceSession.create(model, { executionProviders: ['cpu'], logSeverityLevel: 3 }), ep: 'cpu', mark: opened.mark };
      out = await opened.session.run({ input: tensor });
    }
    emit(yunetDecode(out, scale));
  }
}

// ---------- VitTrack (rastreamento de objeto: template 128×128, search 256×256) ----------
const MEAN = [0.485, 0.456, 0.406];
const STD = [0.229, 0.224, 0.225];
const GRID = 16;
const HANN: Float32Array = (() => {
  const h1 = new Float32Array(GRID);
  for (let i = 0; i < GRID; i++) h1[i] = 0.5 * (1 - Math.cos(2 * Math.PI * (i + 1) / (GRID + 1)));
  const h2 = new Float32Array(GRID * GRID);
  for (let y = 0; y < GRID; y++) for (let x = 0; x < GRID; x++) h2[y * GRID + x] = h1[y] * h1[x];
  return h2;
})();

/** recorta janela quadrada centrada no retângulo [x, y, bw, bh] com fator de contexto e normaliza ImageNet RGB */
function vitCrop(bgra: Buffer, bx: number, by: number, bw: number, bh: number, factor: number, outSize: number) {
  const cropSz = Math.max(8, Math.ceil(Math.sqrt(Math.max(1, bw * bh)) * factor));
  const cx = bx + bw * 0.5, cy = by + bh * 0.5;
  const x0 = cx - cropSz * 0.5, y0 = cy - cropSz * 0.5;
  const out = new Float32Array(3 * outSize * outSize);
  const plane = outSize * outSize;
  // cor média das bordas/centro para padding fora do quadro
  const clampX = (v: number) => Math.max(0, Math.min(W - 1, v));
  const clampY = (v: number) => Math.max(0, Math.min(H - 1, v));
  for (let y = 0; y < outSize; y++) {
    const sy = y0 + (y + 0.5) * cropSz / outSize - 0.5;
    const sy0 = clampY(Math.floor(sy)), sy1 = clampY(sy0 + 1), fy = Math.max(0, Math.min(1, sy - Math.floor(sy)));
    const r0 = sy0 * W * 4, r1 = sy1 * W * 4, rowOut = y * outSize;
    for (let x = 0; x < outSize; x++) {
      const sx = x0 + (x + 0.5) * cropSz / outSize - 0.5;
      const sx0 = clampX(Math.floor(sx)), sx1 = clampX(sx0 + 1), fx = Math.max(0, Math.min(1, sx - Math.floor(sx)));
      const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
      const i00 = r0 + sx0 * 4, i10 = r0 + sx1 * 4, i01 = r1 + sx0 * 4, i11 = r1 + sx1 * 4;
      const b = (bgra[i00] * w00 + bgra[i10] * w10 + bgra[i01] * w01 + bgra[i11] * w11) / 255;
      const g = (bgra[i00 + 1] * w00 + bgra[i10 + 1] * w10 + bgra[i01 + 1] * w01 + bgra[i11 + 1] * w11) / 255;
      const r = (bgra[i00 + 2] * w00 + bgra[i10 + 2] * w10 + bgra[i01 + 2] * w01 + bgra[i11 + 2] * w11) / 255;
      const p = rowOut + x;
      out[p] = (r - MEAN[0]) / STD[0];
      out[plane + p] = (g - MEAN[1]) / STD[1];
      out[2 * plane + p] = (b - MEAN[2]) / STD[2];
    }
  }
  return { tensor: new ort.Tensor('float32', out, [1, 3, outSize, outSize]), cropSz, cx, cy };
}

async function runObject(reader: Reader) {
  let opened = await openSession(model, 'track-obj');
  const frameBytes = W * H * 4;
  let rect = { x: seed[0] * W, y: seed[1] * H, w: seed[2] * W, h: seed[3] * H };
  let template: ort.Tensor | null = null;
  let lost = false;

  while (true) {
    const bgra = await reader.take(frameBytes);
    if (!bgra) break;
    if (!template) {
      template = vitCrop(bgra, rect.x, rect.y, rect.w, rect.h, 2.0, 128).tensor;
      emit([[rect.x / W, rect.y / H, rect.w / W, rect.h / H, 1.0, 0]]);
      continue;
    }
    if (lost) { emit([]); continue }
    const search = vitCrop(bgra, rect.x, rect.y, rect.w, rect.h, 4.0, 256);
    let out: ort.InferenceSession.OnnxValueMapType;
    try {
      out = await opened.session.run({ template, search: search.tensor });
    } catch (e: any) {
      if (opened.ep === 'cpu') die(String(e?.message || e));
      rememberCpu(opened.mark);
      opened = { session: await ort.InferenceSession.create(model, { executionProviders: ['cpu'], logSeverityLevel: 3 }), ep: 'cpu', mark: opened.mark };
      out = await opened.session.run({ template, search: search.tensor });
    }
    const conf = out.output1.data as Float32Array;
    const sizeMap = out.output2.data as Float32Array;
    const offMap = out.output3.data as Float32Array;
    let bestI = 0, bestWeighted = -1;
    for (let i = 0; i < GRID * GRID; i++) {
      const s = conf[i] * HANN[i];
      if (s > bestWeighted) { bestWeighted = s; bestI = i }
    }
    const rawScore = conf[bestI];
    if (!(rawScore >= 0.25)) {
      lost = true;
      emit([]);
      continue;
    }
    const gy = Math.floor(bestI / GRID), gx = bestI % GRID, plane = GRID * GRID;
    const cxNorm = (gx + offMap[bestI]) / GRID;
    const cyNorm = (gy + offMap[plane + bestI]) / GRID;
    const wNorm = Math.max(0.02, Math.min(1.0, sizeMap[bestI]));
    const hNorm = Math.max(0.02, Math.min(1.0, sizeMap[plane + bestI]));
    const ncx = search.cx + (cxNorm - 0.5) * search.cropSz;
    const ncy = search.cy + (cyNorm - 0.5) * search.cropSz;
    const nw = Math.max(4, Math.min(W, wNorm * search.cropSz));
    const nh = Math.max(4, Math.min(H, hNorm * search.cropSz));
    const nx = Math.max(0, Math.min(W - nw, ncx - nw * 0.5));
    const ny = Math.max(0, Math.min(H - nh, ncy - nh * 0.5));
    rect = { x: nx, y: ny, w: nw, h: nh };
    emit([[nx / W, ny / H, nw / W, nh / H, rawScore, 0]]);
  }
}

const reader = new Reader();
(isFaces ? runFaces(reader) : runObject(reader)).catch((e: any) => die(String(e?.message || e)));
