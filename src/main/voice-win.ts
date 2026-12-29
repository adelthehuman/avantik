// Isolamento e remoção de voz no Windows via HTDemucs ONNX (DirectML/CPU).
// uso: voice-win modelo.onnx entrada.wav voz.wav resto.wav — escreve "p 0.42" em stdout, e "gpu" antes de usar a placa de vídeo.
import fs from 'node:fs';
import * as ort from 'onnxruntime-node';
import { cpuSession, openSession, rememberCpu } from './ep';

const SR = 44100;
const N = 343980;
const OVERLAP = Math.floor(N / 4);
const STRIDE = N - OVERLAP;

const model = process.argv[2];
const input = process.argv[3];
const voiceOut = process.argv[4];
const restOut = process.argv[5];

// gravação direta: no Windows, console.error num pipe é assíncrono e o motivo se perdia no process.exit
function die(s: string): never { fs.writeSync(2, s + '\n'); process.exit(1) }
function say(n: number) { process.stdout.write(`p ${n.toFixed(2)}\n`) }

function readWav(file: string) {
  const b = fs.readFileSync(file);
  if (b.toString('ascii', 0, 4) !== 'RIFF' || b.toString('ascii', 8, 12) !== 'WAVE') die('not a wav');
  let o = 12, audio = 0, ch = 0, sr = 0, bits = 0, data: Buffer | null = null;
  while (o + 8 <= b.length) {
    const id = b.toString('ascii', o, o + 4), sz = b.readUInt32LE(o + 4), body = b.subarray(o + 8, o + 8 + sz);
    if (id === 'fmt ') {
      audio = body.readUInt16LE(0);
      ch = body.readUInt16LE(2);
      sr = body.readUInt32LE(4);
      bits = body.readUInt16LE(14);
    } else if (id === 'data') data = body;
    o += 8 + sz + (sz & 1);
  }
  if (!data || ch < 1 || !sr) die('bad wav');
  const bytes = Math.max(1, bits / 8), n = Math.floor(data.length / (bytes * ch));
  const left = new Float32Array(n), right = new Float32Array(n);
  const sample = (frame: number, c: number) => {
    const p = (frame * ch + Math.min(c, ch - 1)) * bytes;
    if (audio === 3 || bits === 32) return data!.readFloatLE(p);
    if (bits === 16) return data!.readInt16LE(p) / 32768;
    return data!.readInt32LE(p) / 2147483648;
  };
  for (let i = 0; i < n; i++) {
    left[i] = sample(i, 0);
    right[i] = sample(i, ch > 1 ? 1 : 0);
  }
  return { sr, left, right };
}

function writeWav(file: string, sr: number, left: Float32Array, right: Float32Array) {
  const n = left.length, data = Buffer.alloc(n * 8);
  for (let i = 0; i < n; i++) {
    data.writeFloatLE(left[i], i * 8);
    data.writeFloatLE(right[i], i * 8 + 4);
  }
  const hdr = Buffer.alloc(44);
  hdr.write('RIFF', 0);
  hdr.writeUInt32LE(36 + data.length, 4);
  hdr.write('WAVE', 8);
  hdr.write('fmt ', 12);
  hdr.writeUInt32LE(16, 16);
  hdr.writeUInt16LE(3, 20);
  hdr.writeUInt16LE(2, 22);
  hdr.writeUInt32LE(sr, 24);
  hdr.writeUInt32LE(sr * 8, 28);
  hdr.writeUInt16LE(8, 32);
  hdr.writeUInt16LE(32, 34);
  hdr.write('data', 36);
  hdr.writeUInt32LE(data.length, 40);
  fs.writeFileSync(file, Buffer.concat([hdr, data]));
}

function resample(src: Float32Array, dstLen: number) {
  const out = new Float32Array(dstLen), n = src.length;
  if (n < 2 || dstLen < 2) { out.fill(n ? src[0] : 0); return out }
  for (let i = 0; i < dstLen; i++) {
    const x = i * (n - 1) / (dstLen - 1), i0 = Math.floor(x), i1 = Math.min(n - 1, i0 + 1), f = x - i0;
    out[i] = src[i0] * (1 - f) + src[i1] * f;
  }
  return out;
}

function windowOf() {
  const w = new Float32Array(N), fade = Math.floor(N * 0.25);
  w.fill(1);
  for (let i = 0; i < fade; i++) {
    const f = i / fade;
    w[i] = f;
    w[N - 1 - i] = f;
  }
  return w;
}

async function separate(left: Float32Array, right: Float32Array) {
  const total = left.length, nChunks = Math.max(1, Math.ceil(total / STRIDE));
  const vocalsL = new Float32Array(total), vocalsR = new Float32Array(total), weight = new Float32Array(total);
  const win = windowOf();
  let opened = await openSession(model, 'voice', () => fs.writeSync(1, 'gpu\n'));
  const mixOf = (start: number) => {
    const mix = new Float32Array(2 * N);
    const n = Math.min(N, total - start);
    mix.set(left.subarray(start, start + n), 0);
    mix.set(right.subarray(start, start + n), N);
    return new ort.Tensor('float32', mix, [1, 2, N]);
  };
  const run = (session: ort.InferenceSession, start: number) => session.run({ mix: mixOf(start) });
  for (let i = 0; i < nChunks; i++) {
    const start = i * STRIDE;
    let out: ort.InferenceSession.OnnxValueMapType;
    try {
      out = await run(opened.session, start);
      if (opened.ep !== 'cpu' && !(out.stems?.data as Float32Array)?.every(Number.isFinite)) throw new Error('the graphics card returned invalid sound');
    } catch (e: any) {
      if (opened.ep === 'cpu') die(String(e?.message || e));
      rememberCpu(opened.mark);
      await opened.session.release().catch(() => { /* a placa já caiu: não há o que liberar */ });
      opened = { session: await cpuSession(model), ep: 'cpu', mark: opened.mark };
      out = await run(opened.session, start);
    }
    const stems = out.stems;
    const data = stems?.data as Float32Array | undefined;
    if (!data || data.length < 4 * 2 * N) die('voice model returned no vocals');
    const baseL = 3 * 2 * N, baseR = baseL + N, n = Math.min(N, total - start);
    for (let k = 0; k < n; k++) {
      const w = win[k];
      vocalsL[start + k] += data[baseL + k] * w;
      vocalsR[start + k] += data[baseR + k] * w;
      weight[start + k] += w;
    }
    say((i + 1) / nChunks);
  }
  for (let i = 0; i < total; i++) {
    const w = weight[i] || 1;
    vocalsL[i] /= w;
    vocalsR[i] /= w;
  }
  return { vocalsL, vocalsR };
}

async function main() {
  if (!model || !input || !voiceOut || !restOut) die('uso: voice-win modelo entrada.wav voz.wav resto.wav');
  if (!fs.existsSync(model)) die('voice model missing');
  const wav = readWav(input);
  const dstLen = Math.max(1, Math.round(wav.left.length * SR / wav.sr));
  const vocals = await separate(resample(wav.left, dstLen), resample(wav.right, dstLen));
  const voiceL = resample(vocals.vocalsL, wav.left.length), voiceR = resample(vocals.vocalsR, wav.right.length);
  const restL = new Float32Array(wav.left.length), restR = new Float32Array(wav.right.length);
  for (let i = 0; i < wav.left.length; i++) {
    restL[i] = wav.left[i] - voiceL[i];
    restR[i] = wav.right[i] - voiceR[i];
  }
  writeWav(voiceOut, wav.sr, voiceL, voiceR);
  writeWav(restOut, wav.sr, restL, restR);
}

main().catch((e: any) => die(String(e?.message || e)));
