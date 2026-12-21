// Máscara de pessoa, só no Mac. O Vision (tools/matte.swift) olha o trecho do arquivo que o clipe de vídeo usa.
// Uma foto é um quadro só, no tempo zero: alongar o clipe não gera mais nada.
// O arquivo guarda só o cinza comprimido, fora do projeto, e a prévia e a exportação leem o mesmo.
// Estender um vídeo gera só os quadros que ainda faltam e junta no mesmo arquivo.
// Outro sistema pode escrever este formato no lugar do Vision; o desenho não muda.
import { app } from 'electron';
import { spawn, ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { promisify } from 'node:util';
import { AvantikError, note } from '../errors';
import { FFMPEG, ffError, probe, Info, image } from './media';
import { fetchModel, MATTE_ACCURATE, MATTE_FAST } from './models';

const QS = ['fast', 'balanced', 'accurate'] as const;
export type CutQ = typeof QS[number];
const QBYTE: Record<CutQ, number> = { fast: 0, balanced: 1, accurate: 2 };
const asQ = (q: string): CutQ => { if ((QS as readonly string[]).includes(q)) return q as CutQ; throw new AvantikError('MED-010', 'unknown quality') };

const dir = () => { const d = path.join(app.getPath('userData'), 'Mattes'); fs.mkdirSync(d, { recursive: true }); return d };
const helper = (model: string | null, q: CutQ, size: { w: number; h: number } | null): { cmd: string; args: string[]; env?: NodeJS.ProcessEnv } => {
  if (process.platform === 'win32') {
    const script = path.join(__dirname, 'matte-win.js');
    if (!fs.existsSync(script) || !model) throw new AvantikError('MED-010', 'mask helper missing');
    return { cmd: process.execPath, args: size ? [script, model, q, String(size.w), String(size.h)] : [script, model, q], env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } };
  }
  const p = path.join(__dirname, 'matte'); if (!fs.existsSync(p)) throw new AvantikError('MED-010', 'mask helper missing');
  return { cmd: p, args: size ? [q, String(size.w), String(size.h)] : [q] };
};

function pathFor(file: string, q: CutQ): string | null {
  try {
    const s = fs.statSync(file);
    const key = createHash('sha1').update(`avkm1|960|${q}|${file}|${s.size}|${s.mtimeMs}`).digest('hex');
    return path.join(dir(), key + '.avkm');
  } catch { return null } // o arquivo sumiu: não há máscara, e não é um erro para mostrar
}

/** o arquivo foi copiado para outro lugar: a máscara, guardada pelo caminho, vale para a cópia também */
export async function carryMattes(from: string, to: string) {
  for (const q of QS) { const a = pathFor(from, q), b = pathFor(to, q); if (a && b && a !== b && fs.existsSync(a) && !fs.existsSync(b)) await fs.promises.copyFile(a, b, fs.constants.COPYFILE_FICLONE) }
}

interface Seg { t0: number; n: number; index: Uint32Array; base: number; end: number }
interface Open { fd: number; fps: number; w: number; h: number; segs: Seg[]; size: number }
const opens = new Map<string, Open>();
const lru = new Map<string, Uint8Array>();

function forget(p: string) {
  const o = opens.get(p); if (o) { try { fs.closeSync(o.fd) } catch { /* já fechado */ } opens.delete(p) }
  for (const k of [...lru.keys()]) if (k.startsWith(p + '#')) lru.delete(k);
}

function readIndex(fd: number, n: number, at: number) {
  const buf = Buffer.alloc(n * 4);
  if (fs.readSync(fd, buf, 0, buf.length, at) !== buf.length) throw new Error('bad mask');
  const idx = new Uint32Array(n);
  for (let i = 0; i < n; i++) { idx[i] = buf.readUInt32LE(i * 4); if (i && idx[i] <= idx[i - 1]) throw new Error('bad mask') }
  return idx;
}

function openFile(p: string): Open | null {
  const hit = opens.get(p); if (hit) return hit;
  let fd = -1;
  try {
    const st = fs.statSync(p); fd = fs.openSync(p, 'r');
    const hdr = Buffer.alloc(18);
    if (fs.readSync(fd, hdr, 0, 18, 0) !== 18 || hdr.toString('ascii', 0, 4) !== 'AVKM') throw new Error('bad mask');
    const ver = hdr[4], w = hdr.readUInt16LE(10), h = hdr.readUInt16LE(12), fps = hdr.readFloatLE(6);
    if ((ver !== 1 && ver !== 2) || w < 2 || h < 2 || w > 4096 || h > 4096 || !(fps > 0) || w * h > 4_000_000) throw new Error('bad mask');
    const segs: Seg[] = [];
    if (ver === 1) { // versão antiga: o arquivo inteiro, a partir do zero
      const n = hdr.readUInt32LE(14);
      if (n < 1 || n > 2_000_000) throw new Error('bad mask');
      const index = readIndex(fd, n, 18), base = 18 + n * 4;
      if (base > st.size || index[n - 1] >= st.size - base) throw new Error('bad mask');
      segs.push({ t0: 0, n, index, base, end: st.size });
    } else {
      const nseg = hdr.readUInt16LE(14);
      if (nseg < 1 || nseg > 64) throw new Error('bad mask');
      const table = Buffer.alloc(nseg * 16);
      if (fs.readSync(fd, table, 0, table.length, 18) !== table.length) throw new Error('bad mask');
      const raw: { t0: number; n: number; off: number }[] = [];
      for (let k = 0; k < nseg; k++) {
        const t0 = table.readDoubleLE(k * 16), n = table.readUInt32LE(k * 16 + 8), off = table.readUInt32LE(k * 16 + 12);
        if (!(t0 >= 0) || n < 1 || n > 2_000_000 || off < 18 || off >= st.size) throw new Error('bad mask');
        raw.push({ t0, n, off });
      }
      raw.sort((a, b) => a.off - b.off);
      for (let k = 0; k < raw.length; k++) {
        const s = raw[k], end = k + 1 < raw.length ? raw[k + 1].off : st.size, index = readIndex(fd, s.n, s.off), base = s.off + s.n * 4;
        if (base > end || index[s.n - 1] >= end - base) throw new Error('bad mask');
        segs.push({ t0: s.t0, n: s.n, index, base, end });
      }
      segs.sort((a, b) => a.t0 - b.t0);
    }
    const o: Open = { fd, fps, w, h, segs, size: st.size };
    opens.set(p, o);
    try { fs.utimesSync(p, new Date(), new Date()) } catch { /* a data só serve para apagar máscaras velhas */ }
    return o;
  } catch {
    if (fd >= 0) { try { fs.closeSync(fd) } catch { /* já fechado */ } try { fs.unlinkSync(p) } catch { /* máscara quebrada que não deu para apagar */ } }
    return null;
  }
}

const segInfo = (o: Open) => o.segs.map(s => ({ t0: s.t0, n: s.n }));

export function matteInfo(file: string, quality: string): { fps: number; w: number; h: number; segs: { t0: number; n: number }[] } | null {
  if ((process.platform !== 'darwin' && process.platform !== 'win32') || (quality !== 'fast' && quality !== 'balanced' && quality !== 'accurate')) return null;
  const p = pathFor(file, quality); if (!p || !fs.existsSync(p)) return null;
  const o = openFile(p); return o ? { fps: o.fps, w: o.w, h: o.h, segs: segInfo(o) } : null;
}

const inflate = promisify(zlib.inflate);
const readAt = (fd: number, n: number, at: number) => new Promise<Buffer>((res, rej) => { const b = Buffer.alloc(n); fs.read(fd, b, 0, n, at, (e, got) => e ? rej(e) : got === n ? res(b) : rej(new Error('short read'))) });
/** um quadro da máscara. Lê e descompacta fora da linha principal: na reprodução são 2 ou 3 por quadro de vídeo, e o processo principal tem de seguir livre */
export async function matteFrame(file: string, quality: string, t: number): Promise<{ w: number; h: number; data: Uint8Array } | null> {
  if ((process.platform !== 'darwin' && process.platform !== 'win32') || (quality !== 'fast' && quality !== 'balanced' && quality !== 'accurate')) return null;
  const p = pathFor(file, quality); if (!p || !fs.existsSync(p)) return null;
  const o = openFile(p); if (!o) return null;
  let seg: Seg | null = null, i = -1;
  for (const s of o.segs) { const k = Math.floor((t - s.t0) * o.fps + 1e-4); if (k >= 0 && k < s.n) { seg = s; i = k; break } }
  if (!seg) return null; // fora do trecho já gerado: o quadro inteiro continua aparecendo
  const key = p + '#' + seg.t0 + '#' + i;
  const hit = lru.get(key); if (hit) { lru.delete(key); lru.set(key, hit); return { w: o.w, h: o.h, data: hit } }
  try {
    const start = seg.base + seg.index[i], end = i + 1 < seg.n ? seg.base + seg.index[i + 1] : seg.end;
    if (end < start || end > o.size) return null;
    const px = await inflate(await readAt(o.fd, end - start, start));
    if (px.length !== o.w * o.h) return null;
    lru.set(key, px); while (lru.size > 48) lru.delete(lru.keys().next().value!);
    return { w: o.w, h: o.h, data: px };
  } catch { if (opens.get(p) === o) forget(p); return null } // leitura falhou (ou o arquivo foi trocado no meio): da próxima vez abre de novo, ou segue sem máscara
}

/** apaga máscaras sem uso há 30 dias e restos de gerações interrompidas */
export function cleanMattes() {
  const d = path.join(app.getPath('userData'), 'Mattes'); if (!fs.existsSync(d)) return;
  const old = Date.now() - 30 * 864e5;
  for (const f of fs.readdirSync(d)) {
    const p = path.join(d, f);
    try { const st = fs.statSync(p); if (f.endsWith('.part') || f.endsWith('.pay') || st.mtimeMs < old) fs.rmSync(p) } catch (e) { note(e, 'APP-008') }
  }
}
/** apaga todas as máscaras agora e solta os arquivos abertos */
export function emptyMattes() {
  cancelMatte();
  for (const p of [...opens.keys()]) forget(p);
  const d = path.join(app.getPath('userData'), 'Mattes'); if (!fs.existsSync(d)) return;
  for (const f of fs.readdirSync(d)) try { fs.rmSync(path.join(d, f), { force: true }) } catch (e) { note(e, 'APP-008') }
}

class Job {
  stopped = false; ff: ChildProcess | null = null; sw: ChildProcess | null = null;
  stop() { this.stopped = true; try { this.ff?.kill('SIGTERM') } catch { /* já saiu */ } try { this.sw?.kill('SIGTERM') } catch { /* já saiu */ } }
}
let current: Job | null = null;
export function cancelMatte() { current?.stop() }
app.on('will-quit', () => { current?.stop(); for (const o of opens.values()) try { fs.closeSync(o.fd) } catch { /* já fechado */ } });

function take(chunks: Buffer[], have: { n: number }, n: number): Buffer | null {
  if (have.n < n) return null;
  const out = Buffer.allocUnsafe(n); let filled = 0;
  while (filled < n) {
    const c = chunks[0], need = n - filled;
    if (c.length <= need) { c.copy(out, filled); filled += c.length; chunks.shift() } else { c.copy(out, filled, 0, need); chunks[0] = c.subarray(need); filled += need }
  }
  have.n -= n; return out;
}

function mergeRanges(rs: [number, number][]): [number, number][] {
  const s = rs.filter(r => r[1] > r[0]).sort((a, b) => a[0] - b[0]), o: [number, number][] = [];
  for (const r of s) { const p = o[o.length - 1]; if (p && r[0] <= p[1]) p[1] = Math.max(p[1], r[1]); else o.push([r[0], r[1]]) }
  return o;
}
/** trechos de [want] que [have] ainda não cobre. Os números são índices de quadro */
function missing(have: [number, number][], want: [number, number][]): [number, number][] {
  const got = mergeRanges(have), out: [number, number][] = [];
  for (const [a, b] of mergeRanges(want)) {
    let t = a;
    for (const [s, e] of got) {
      if (e <= t) continue; if (s >= b) break;
      if (s > t) out.push([t, Math.min(s, b)]);
      t = Math.max(t, e); if (t >= b) break;
    }
    if (t < b) out.push([t, b]);
  }
  return out;
}

function scaled(i: Info) {
  let sw = i.w, sh = i.h; const long = Math.max(sw, sh);
  if (long > 960) { const s = 960 / long; sw = Math.round(sw * s); sh = Math.round(sh * s) }
  return { sw: Math.max(2, sw - (sw & 1)), sh: Math.max(2, sh - (sh & 1)) };
}

/** lê um intervalo de quadros e devolve o cinza comprimido. size fixa o tamanho de uma máscara que já existe. still: um quadro, sem fps */
function grab(job: Job, file: string, q: CutQ, i0: number, count: number, sw: number, sh: number, fps: number, size: { w: number; h: number } | null, tick: () => void, still = false, model: string | null = null): Promise<{ w: number; h: number; zs: Buffer[] } | { cancelled: true }> {
  const bin = helper(model, q, size);
  const start = still ? 0 : i0 / fps, pre = still ? 0 : Math.min(start, 1), pix = sw * sh * 4, n = still ? 1 : count;
  const args = ['-v', 'error', '-nostdin'];
  if (start - pre > 0.001) args.push('-ss', (start - pre).toFixed(6));
  args.push('-i', file);
  if (pre > 0.001) args.push('-ss', pre.toFixed(6));
  // foto: um quadro já em pé, sem linha do tempo
  const vf = still ? `scale=${sw}:${sh}:flags=bilinear,format=bgra` : `scale=${sw}:${sh}:flags=bilinear,fps=${fps.toFixed(6)}:start_time=0,format=bgra`;
  args.push('-map', '0:V:0', '-an', '-vf', vf, '-frames:v', String(n), '-f', 'rawvideo', '-');
  const hide = process.platform === 'win32' ? { windowsHide: true } : {};
  const ff = spawn(FFMPEG, args, { stdio: ['ignore', 'pipe', 'pipe'], ...hide });
  const swp = spawn(bin.cmd, bin.args, { stdio: ['pipe', 'pipe', 'pipe'], ...hide, env: bin.env });
  job.ff = ff; job.sw = swp;
  let ffErr = '', swErr = '', ffCode: number | null = null, swCode: number | null = null;
  ff.stderr!.on('data', d => { ffErr = (ffErr + d).slice(-2000) });
  swp.stderr!.on('data', d => { swErr = (swErr + d).slice(-2000) });
  const chunks: Buffer[] = []; const have = { n: 0 }; let out: Buffer<ArrayBufferLike> = Buffer.alloc(0); let writing = false, live = true;
  const queue: Buffer[] = []; let mw = 0, mh = 0, need = 0; const zs: Buffer[] = [];
  const pump = () => {
    if (writing || job.stopped) return;
    const frame = queue.shift(); if (!frame) return;
    writing = true;
    const done = () => {
      writing = false;
      if (!queue.length && ff.stdout && !ff.stdout.readableEnded && ff.stdout.isPaused()) setImmediate(() => { if (!writing && !queue.length && ff.stdout && !ff.stdout.readableEnded && ff.stdout.isPaused()) ff.stdout.resume() });
      pump();
    };
    if (swp.stdin!.write(frame)) done(); else swp.stdin!.once('drain', done);
  };
  const onRaw = (d: Buffer) => {
    if (job.stopped) return;
    chunks.push(d); have.n += d.length;
    while (true) {
      const px = take(chunks, have, pix); if (!px) break;
      const frame = Buffer.allocUnsafe(8 + pix); frame.writeUInt32LE(sw, 0); frame.writeUInt32LE(sh, 4); px.copy(frame, 8);
      queue.push(frame); if (queue.length >= 1) ff.stdout!.pause();
    }
    pump();
  };
  const onMask = (d: Buffer) => {
    if (job.stopped) return;
    out = Buffer.concat([out, d]);
    if (!need) {
      if (out.length < 4) return;
      mw = out.readUInt16LE(0); mh = out.readUInt16LE(2); out = out.subarray(4);
      if (mw < 2 || mh < 2 || mw > 4096 || mh > 4096 || (size && (mw !== size.w || mh !== size.h))) throw new Error(`bad mask size ${mw}x${mh}`);
      need = mw * mh;
    }
    while (need && out.length >= need) {
      const gray = Buffer.from(out.subarray(0, need)); out = out.subarray(need);
      zs.push(zlib.deflateSync(gray, { level: 6 })); tick();
      if (zs.length > n) zs.pop(); // o ffmpeg às vezes manda um quadro a mais
    }
    if (out.byteOffset > 65536) out = Buffer.from(out);
  };
  return new Promise((res, rej) => {
    const bad = (e: unknown) => rej(e);
    let pending = 2; const end = () => { if (--pending === 0) res(null as any) };
    ff.stdout!.on('data', onRaw);
    ff.stdout!.on('end', () => {
      if (have.n) { bad(new AvantikError('MED-010', 'truncated video frame')); return }
      const flush = () => {
        if (!live || job.stopped || swCode !== null) { try { swp.stdin!.end() } catch { /* já fechado */ } return }
        if (writing || queue.length) setImmediate(flush); else try { swp.stdin!.end() } catch { /* já fechado */ }
      };
      flush();
    });
    ff.on('error', bad); swp.on('error', bad);
    swp.stdin!.on('error', () => { /* o helper já morreu: o motivo chega no close */ });
    swp.stdout!.on('data', d => { try { onMask(d) } catch (e) { bad(e) } });
    ff.on('close', c => { ffCode = c; end() }); swp.on('close', c => { swCode = c; end() });
    if (job.stopped) job.stop();
  }).then(() => {
    if (job.stopped) return { cancelled: true as const };
    if (ffCode !== 0) throw ffError(ffErr, 'MED-010');
    if (swCode !== 0) throw new AvantikError('MED-010', swErr.trim().slice(-500) || 'mask helper failed');
    if (!zs.length || !mw || !mh) throw new AvantikError('MED-010', swErr.trim().slice(-500) || 'no mask frames');
    return { w: mw, h: mh, zs: zs.slice(0, n) };
  }).finally(() => {
    live = false;
    if (ffCode === null) try { ff.kill('SIGTERM') } catch { /* já saiu */ }
    if (swCode === null) try { swp.kill('SIGTERM') } catch { /* já saiu */ }
  });
}

function blobsOf(o: Open): { i0: number; zs: Buffer[] }[] {
  return o.segs.map(s => {
    const zs: Buffer[] = [];
    for (let i = 0; i < s.n; i++) {
      const start = s.base + s.index[i], end = i + 1 < s.n ? s.base + s.index[i + 1] : s.end, z = Buffer.alloc(end - start);
      if (end < start || fs.readSync(o.fd, z, 0, z.length, start) !== z.length) throw new AvantikError('MED-010', 'mask file unreadable');
      zs.push(z);
    }
    return { i0: Math.round(s.t0 * o.fps), zs };
  });
}

function coalesce(parts: { i0: number; zs: Buffer[] }[]) {
  const s = parts.filter(p => p.zs.length).sort((a, b) => a.i0 - b.i0), o: { i0: number; zs: Buffer[] }[] = [];
  for (const p of s) {
    const prev = o[o.length - 1];
    if (prev && p.i0 <= prev.i0 + prev.zs.length) { const skip = prev.i0 + prev.zs.length - p.i0; if (skip < p.zs.length) prev.zs.push(...p.zs.slice(Math.max(0, skip))) }
    else o.push({ i0: p.i0, zs: p.zs.slice() });
  }
  return o;
}

function writeAvkm(part: string, q: CutQ, fps: number, w: number, h: number, segs: { i0: number; zs: Buffer[] }[]) {
  const hdr = Buffer.alloc(18);
  hdr.write('AVKM', 0, 'ascii'); hdr.writeUInt8(2, 4); hdr.writeUInt8(QBYTE[q], 5); hdr.writeFloatLE(fps, 6);
  hdr.writeUInt16LE(w, 10); hdr.writeUInt16LE(h, 12); hdr.writeUInt16LE(segs.length, 14);
  const table = Buffer.alloc(segs.length * 16);
  const body: Buffer[] = [hdr, table];
  let cursor = 18 + table.length;
  segs.forEach((s, k) => {
    const index = Buffer.alloc(s.zs.length * 4); let at = 0;
    for (let i = 0; i < s.zs.length; i++) { index.writeUInt32LE(at, i * 4); at += s.zs[i].length }
    if (cursor > 0xffffffff) throw new AvantikError('MED-010', 'mask file too large');
    table.writeDoubleLE(s.i0 / fps, k * 16); table.writeUInt32LE(s.zs.length, k * 16 + 8); table.writeUInt32LE(cursor, k * 16 + 12);
    body.push(index, ...s.zs); cursor += index.length + at;
  });
  fs.writeFileSync(part, Buffer.concat(body));
}

// o que o ffmpeg lê direto. O resto (HEIC, RAW, PSD) a prévia já converte com o sips
const DIRECT = /\.(png|jpe?g|gif|webp|svg|avif|bmp)$/i;
const PHOTO = /\.(png|jpe?g|gif|webp|avif|bmp|heic|heif|tif|tiff|psd|dng|cr2|cr3|nef|arw|raf|orf|rw2|jp2|tga|exr)$/i;

export async function buildMatte(file: string, quality: string, spans: { a: number; b: number }[], tell: (pct: number) => void = () => { }): Promise<{ frames: number; w: number; h: number; fps: number; segs: { t0: number; n: number }[] } | { cancelled: true }> {
  if (process.platform !== 'darwin' && process.platform !== 'win32') throw new AvantikError('MED-010', 'person mask is not available on this system');
  const q = asQ(quality);
  const dest = pathFor(file, q); if (!dest) throw new AvantikError('MED-010', 'media missing');
  const photo = PHOTO.test(file);
  // a chave fica no arquivo original: o PNG de prévia muda de data cada vez que abre
  const src = photo && !DIRECT.test(file) ? await image(file) : file;
  const info = await probe(src);
  if (!info.video || !(info.w > 1) || !(info.h > 1)) throw new AvantikError('MED-010', photo ? 'no picture to mask' : 'no video to mask');
  // foto, ou arquivo sem duração de verdade: um quadro em t=0. Vídeo segue o trecho pedido
  const still = photo || !(info.dur > 0.05);
  if (!still && !(info.fps > 0)) throw new AvantikError('MED-010', 'no video to mask');
  const fps = still ? 1 : info.fps, dur = still ? 1 : info.dur;
  let have = fs.existsSync(dest) ? openFile(dest) : null;
  if (have && Math.abs(have.fps - fps) > 0.01) { forget(dest); try { fs.unlinkSync(dest) } catch { /* a máscara antiga não combina com este fps */ } have = null }
  const want = still ? [[0, 1] as [number, number]] : mergeRanges((Array.isArray(spans) ? spans : []).slice(0, 64).flatMap(s => {
    const a = Math.max(0, +s?.a), b = Math.min(dur, +s?.b);
    const i0 = Math.max(0, Math.floor(a * fps + 1e-4)), i1 = Math.min(Math.ceil(dur * fps - 1e-6), Math.ceil(b * fps - 1e-4));
    return i1 > i0 ? [[i0, i1] as [number, number]] : [];
  }));
  if (!want.length) throw new AvantikError('MED-010', 'no video to mask');
  const covered: [number, number][] = have ? have.segs.map(s => { const i0 = Math.round(s.t0 * have!.fps); return [i0, i0 + s.n] }) : [];
  const miss = missing(covered, want);
  const done = (o: Open) => ({ frames: o.segs.reduce((n, s) => n + s.n, 0), w: o.w, h: o.h, fps: o.fps, segs: segInfo(o) });
  if (!miss.length && have) return done(have);
  current?.stop();
  const job = new Job(); current = job;
  const tag = `${path.basename(dest, '.avkm')}-${process.pid}-${Date.now()}`;
  const part = path.join(dir(), tag + '.part');
  try {
    if (job.stopped) return { cancelled: true };
    let model: string | null = null;
    if (process.platform === 'win32') {
      try { model = await fetchModel(q === 'accurate' ? MATTE_ACCURATE : MATTE_FAST, n => tell(Math.min(12, Math.round(12 * n)))) }
      catch (e: any) { throw new AvantikError('MED-010', String(e?.message || e)) }
    }
    if (job.stopped) return { cancelled: true };
    const { sw, sh } = scaled(info);
    const parts = have ? blobsOf(have) : [];
    const total = Math.max(1, miss.reduce((n, r) => n + r[1] - r[0], 0));
    let got = 0, size = have ? { w: have.w, h: have.h } : null;
    const base = model ? 12 : 0;
    const tick = () => { const pct = Math.min(99, Math.round(base + (100 - base) * ++got / total)); tell(pct) };
    for (const [a, b] of miss) {
      if (job.stopped) return { cancelled: true };
      const g = await grab(job, src, q, a, b - a, sw, sh, fps, size, tick, still, model);
      if ('cancelled' in g) return g;
      size = { w: g.w, h: g.h };
      parts.push({ i0: a, zs: g.zs });
    }
    if (job.stopped) return { cancelled: true };
    const segs = coalesce(parts);
    if (!segs.length || !size) throw new AvantikError('MED-010', 'no mask frames');
    writeAvkm(part, q, fps, size.w, size.h, segs);
    if (job.stopped) return { cancelled: true };
    forget(dest); fs.renameSync(part, dest); tell(100);
    const o = openFile(dest); if (!o) throw new AvantikError('MED-010', 'mask file unreadable');
    return done(o);
  } catch (e) {
    if (job.stopped) return { cancelled: true };
    throw e instanceof AvantikError ? e : new AvantikError('MED-010', String((e as any)?.message || e));
  } finally {
    try { fs.rmSync(part, { force: true }) } catch { /* já foi para o lugar, ou nem chegou a existir */ }
    if (current === job) current = null;
  }
}
