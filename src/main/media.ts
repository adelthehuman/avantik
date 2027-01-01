// Leitura de mídia com o FFmpeg: informações, LUT de HDR para SDR, proxies para a prévia
// e quadros lidos direto do arquivo original na exportação.
import { app } from 'electron';
import { execFileSync, spawn, execFile, ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { readTrack } from './mp4';
import { Loudness, parseEbur128 } from '../engine/audio';
import { AvantikError, Code, note } from '../errors';
import { setFFmpeg } from './log';

// O app traz o próprio ffmpeg (LGPL, feito por ffmpeg/build.sh); o do sistema fica de reserva.
// AVANTIK_FFMPEG=sistema ou =embutido usa só um dos dois, para testes.
const ONLY = process.env.AVANTIK_FFMPEG || '';
const MAC = process.platform === 'darwin';
const WIN = process.platform === 'win32';
const LINUX = process.platform === 'linux';
const exe = (name: string) => WIN && !name.endsWith('.exe') ? name + '.exe' : name;
export const hideWin = WIN ? { windowsHide: true as const } : {};
const OURS = ONLY === 'sistema' ? [] : [path.join(process.resourcesPath || '', 'ffmpeg'), path.join(__dirname, '../ffmpeg/bin')];
function systemDirs(): string[] {
  if (ONLY === 'embutido') return [];
  if (MAC) return ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin'];
  if (LINUX) return [...new Set([...(process.env.PATH || '').split(path.delimiter), '/usr/local/bin', '/usr/bin', '/bin', '/snap/bin'].filter(d => d && path.isAbsolute(d)))];
  const extra = [
    process.env.ProgramData && path.join(process.env.ProgramData, 'chocolatey', 'bin'),
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links'),
    'C:\\ProgramData\\chocolatey\\bin',
  ].filter((d): d is string => !!d);
  return [...new Set([...(process.env.PATH || '').split(path.delimiter), ...extra].filter(d => d && path.isAbsolute(d)))];
}
const SYSTEM = systemDirs();
const works = (p: string) => { try { const v = /version (\S+)/.exec(execFileSync(p, ['-version'], { encoding: 'utf8', timeout: 20000, ...hideWin, stdio: ['ignore', 'pipe', 'ignore'] }))?.[1]; setFFmpeg(`${v} (${OURS.some(d => p.startsWith(d + path.sep)) ? 'bundled' : 'system'})`); return true } catch (e) { note(e, 'APP-003'); return false } };
function findBins(): [string, string] {
  for (const d of [...OURS, ...SYSTEM]) { const a = path.join(d, exe('ffmpeg')), b = path.join(d, exe('ffprobe')); if (fs.existsSync(a) && fs.existsSync(b) && works(a)) return [a, b] }
  note('no FFmpeg found', 'APP-003', 'error'); return [exe('ffmpeg'), exe('ffprobe')];
}
export const [FFMPEG, FFPROBE] = findBins();
/** x264 e x265 são GPL e não vêm no app: só há exportação sem o chip se um ffmpeg do sistema os tiver */
let soft: string | null | undefined;
export function softFFmpeg() {
  if (soft !== undefined) return soft; soft = null;
  for (const d of SYSTEM) { const p = path.join(d, exe('ffmpeg')); if (!fs.existsSync(p)) continue; try { const L = execFileSync(p, ['-v', 'error', '-encoders'], { encoding: 'utf8', timeout: 20000, ...hideWin }); if (/ libx264 /.test(L) && / libx265 /.test(L)) { soft = p; break } } catch (e) { note(e, 'APP-003') } }
  return soft;
}
type GpuVendor = 'amd' | 'nvidia' | 'intel' | 'other';
type HwKind = 'amf' | 'nvenc' | 'qsv' | 'mf' | 'vaapi';
let gpu: GpuVendor | undefined;
export function gpuVendor(): GpuVendor {
  if (gpu) return gpu;
  gpu = 'other';
  if (WIN) {
    try {
      const names = execFileSync('powershell.exe', ['-NoProfile', '-Command', '(Get-CimInstance Win32_VideoController).Name'], { encoding: 'utf8', timeout: 15000, ...hideWin }).toLowerCase();
      gpu = /radeon|\bamd\b/.test(names) ? 'amd' : /nvidia|geforce|quadro/.test(names) ? 'nvidia' : /\bintel\b|\barc\b|\buhd\b|\biris\b/.test(names) ? 'intel' : 'other';
    } catch (e) { note(e, 'APP-003') }
  } else if (LINUX) {
    try {
      const cards = fs.readdirSync('/sys/class/drm').filter(d => /^card\d+$/.test(d));
      const vendors = new Set<string>();
      for (const c of cards) {
        try { vendors.add(fs.readFileSync(`/sys/class/drm/${c}/device/vendor`, 'utf8').trim().toLowerCase()) } catch { /* placa virtual sem arquivo vendor */ }
      }
      if (vendors.has('0x10de')) gpu = 'nvidia';
      else if (vendors.has('0x1002')) gpu = 'amd';
      else if (vendors.has('0x8086')) gpu = 'intel';
    } catch { /* sem sysfs drm */ }
  }
  return gpu;
}
let vaDev: string | null | undefined;
function vaapiDevice(): string | null {
  if (vaDev !== undefined) return vaDev;
  vaDev = null;
  if (!LINUX) return null;
  try {
    const dev = fs.readdirSync('/dev/dri').filter(d => /^renderD\d+$/.test(d)).sort()[0];
    if (dev) vaDev = path.join('/dev/dri', dev);
  } catch { /* sem dispositivo DRM render */ }
  return vaDev;
}
const HW_ORDER_WIN: Record<GpuVendor, HwKind[]> = { amd: ['amf', 'qsv', 'nvenc', 'mf'], nvidia: ['nvenc', 'amf', 'qsv', 'mf'], intel: ['qsv', 'amf', 'nvenc', 'mf'], other: ['amf', 'qsv', 'nvenc', 'mf'] };
const HW_ORDER_LINUX: Record<GpuVendor, HwKind[]> = { nvidia: ['nvenc', 'vaapi'], amd: ['vaapi'], intel: ['vaapi', 'qsv'], other: ['nvenc', 'vaapi', 'qsv'] };
const HW_NAME: Record<HwKind, (c: 'h264' | 'hevc') => string> = { amf: c => c + '_amf', nvenc: c => c + '_nvenc', qsv: c => c + '_qsv', mf: c => c + '_mf', vaapi: c => c + '_vaapi' };
const WIN_CRF: Record<'h264' | 'hevc', Record<string, number>> = { h264: { baixa: 28, media: 23, alta: 18, maxima: 13 }, hevc: { baixa: 30, media: 26, alta: 21, maxima: 16 } };
const MFQ: Record<string, number> = { baixa: 40, media: 55, alta: 68, maxima: 82 };
const probedEnc = new Map<string, boolean>();
function probeEnc(name: string): boolean {
  const hit = probedEnc.get(name); if (hit !== undefined) return hit;
  try {
    if (name.endsWith('_vaapi')) {
      const dev = vaapiDevice();
      if (!dev) { probedEnc.set(name, false); return false }
      execFileSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-vaapi_device', dev, '-f', 'lavfi', '-i', 'color=black:s=256x256:r=30:d=0.1', '-vf', 'format=nv12,hwupload', '-frames:v', '2', '-c:v', name, '-qp', '24', '-f', 'null', '-'], { timeout: 30000, stdio: 'ignore' });
    } else {
      execFileSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=black:s=256x256:r=30:d=0.1', '-frames:v', '2', '-c:v', name, '-b:v', '1M', '-f', 'null', '-'], { timeout: 30000, stdio: 'ignore', ...hideWin });
    }
    probedEnc.set(name, true);
  } catch (e) { note(e, 'APP-003'); probedEnc.set(name, false) }
  return probedEnc.get(name)!;
}
function hwKind(codec: 'h264' | 'hevc'): HwKind | null {
  if (MAC) return null;
  const order = WIN ? HW_ORDER_WIN[gpuVendor()] : HW_ORDER_LINUX[gpuVendor()];
  for (const k of order) if (probeEnc(HW_NAME[k](codec))) return k;
  return null;
}
export interface EncCfg { args: string[]; bin: string; inArgs?: string[]; vfSuffix?: string }
export function codecArgs(codec: 'h264' | 'hevc', q: string, gop?: number): { args: string[]; inArgs?: string[]; vfSuffix?: string } | null {
  const kind = hwKind(codec); if (!kind) return null;
  const Q = String(WIN_CRF[codec][q] ?? WIN_CRF[codec].alta), name = HW_NAME[kind](codec), g = gop != null ? ['-g', String(gop)] : [];
  if (kind === 'amf') {
    const qual = q === 'maxima' ? 'quality' : q === 'baixa' ? 'speed' : 'balanced';
    return { args: ['-c:v', name, '-usage', 'transcoding', '-quality', qual, '-rc', 'cqp', '-qp_i', Q, '-qp_p', Q, ...g] };
  }
  if (kind === 'nvenc') return { args: ['-c:v', name, '-preset', 'p4', '-rc', 'vbr', '-cq', Q, '-b:v', '0', ...g] };
  if (kind === 'qsv') return { args: ['-c:v', name, '-global_quality', Q, ...g] };
  if (kind === 'vaapi') {
    const dev = vaapiDevice();
    if (!dev) return null;
    return { inArgs: ['-vaapi_device', dev], vfSuffix: ',format=nv12,hwupload', args: ['-c:v', name, '-qp', Q, ...g] };
  }
  return { args: ['-c:v', name, '-rate_control', 'quality', '-quality', String(MFQ[q] ?? MFQ.alta), ...g] };
}
export function winVideoArgs(codec: 'h264' | 'hevc', q: string, hw: boolean): EncCfg | null {
  const crf = String(WIN_CRF[codec][q] ?? WIN_CRF[codec].alta);
  const softArgs = ['-c:v', codec === 'hevc' ? 'libx265' : 'libx264', '-crf', crf, '-preset', q === 'maxima' ? 'slow' : 'medium', ...(codec === 'hevc' ? ['-x265-params', 'log-level=error', '-tag:v', 'hvc1'] : [])];
  if (hw) {
    const cfg = codecArgs(codec, q);
    if (cfg) { if (codec === 'hevc') cfg.args.push('-tag:v', 'hvc1'); return { ...cfg, bin: FFMPEG } }
  }
  const bin = softFFmpeg();
  if (bin) return { args: softArgs, bin };
  if (!hw) {
    const cfg = codecArgs(codec, q);
    if (cfg) { if (codec === 'hevc') cfg.args.push('-tag:v', 'hvc1'); return { ...cfg, bin: FFMPEG } }
  }
  return null;
}
export function proxyH264(q = 'alta', gop = 15): EncCfg {
  if (MAC) return { args: ['-c:v', 'h264_videotoolbox', '-q:v', '62', ...(gop ? ['-g', String(gop)] : [])], bin: FFMPEG };
  const hw = codecArgs('h264', q, gop || undefined);
  if (hw) return { ...hw, bin: FFMPEG };
  return { args: ['-c:v', 'libx264', '-crf', '21', '-preset', 'veryfast', ...(gop ? ['-g', String(gop)] : [])], bin: softFFmpeg() || FFMPEG };
}

const run = (bin: string, args: string[], opt: any = {}) => new Promise<Buffer>((res, rej) =>
  execFile(bin, args, { maxBuffer: 1 << 28, encoding: 'buffer', ...hideWin, ...opt }, (e: any, so: any, se: any) => e ? rej(e.code === 'ENOENT' ? new AvantikError('APP-003', e.message) : new Error(String(se).trim().slice(-300) || e.message)) : res(so)));
/** o que o ffmpeg escreveu, traduzido para o catálogo */
export const ffError = (text: string, code: Code, about?: string) => new AvantikError(/ENOENT/.test(text) && /spawn/.test(text) ? 'APP-003' : /No space left on device/.test(text) ? code.startsWith('EXP') ? 'EXP-006' : code : /Operation not permitted|Permission denied|Read-only file system/.test(text) ? code === 'EXP-005' ? code : code.startsWith('EXP') ? 'EXP-005' : 'MED-004' : code, (text.length > 800 ? text.slice(-800).replace(/^[^\n]*\n/, '') : text).trim() || 'no message from ffmpeg', about);
const asMedia = (code: Code) => (e: any): never => { throw e instanceof AvantikError || e?.code ? AvantikError.from(e, code) : ffError(String(e?.message || e), code) };

/* ---------- informações ---------- */
export interface Info {
  video: boolean; audio: boolean; codec: string; acodec: string; pix: string; w: number; h: number; dur: number; fps: number;
  ach: number; trc: string; matrix: string; alpha: boolean; hdr: '' | 'hlg' | 'pq'; full: boolean;
  /** quartos de volta no sentido horário, tamanho no arquivo e tempo inicial */ rot: number; sw: number; sh: number; start: number;
}
const infos = new Map<string, Promise<Info>>();
export const stamp = (f: string) => { const s = fs.statSync(f); return `${f}|${s.size}|${s.mtimeMs}` };
export function probe(file: string): Promise<Info> {
  const k = stamp(file); let p = infos.get(k);
  if (!p) { p = readInfo(file); infos.set(k, p); p.catch(() => infos.delete(k)) /* quem pediu recebe o erro; aqui só não fica guardado */ }
  return p;
}
async function readInfo(file: string): Promise<Info> {
  const J = JSON.parse(String(await run(FFPROBE, ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file]).catch(asMedia('MED-003'))));
  const v = J.streams?.find((s: any) => s.codec_type === 'video' && !s.disposition?.attached_pic), a = J.streams?.find((s: any) => s.codec_type === 'audio');
  const q = (s: string) => { const [n, d] = String(s || '0').split(/[/:]/).map(Number); return d ? n / d : n || 0 };
  const ang = +(v?.side_data_list?.find((d: any) => d.rotation !== undefined)?.rotation || 0), turns = ((Math.round(-ang / 90) % 4) + 4) % 4, rot = turns % 2 === 1;
  const sar = q(v?.sample_aspect_ratio) || 1, w0 = Math.round((v?.width || 0) * sar), h0 = v?.height || 0;
  const pix = v?.pix_fmt || '', trc = v?.color_transfer || '';
  // sem etiqueta, vale a regra usual: HD é BT.709, SD é BT.601
  const matrix = ({ bt709: 'bt709', smpte170m: 'bt601', bt470bg: 'bt601', bt2020nc: 'bt2020', bt2020c: 'bt2020', smpte240m: 'smpte240m' } as any)[v?.color_space] || (h0 >= 720 ? 'bt709' : 'bt601');
  return {
    video: !!v, audio: !!a, codec: v?.codec_name || '', acodec: a?.codec_name || '', pix, ach: a?.channels || 2, w: rot ? h0 : w0, h: rot ? w0 : h0,
    dur: +J.format?.duration || +v?.duration || +a?.duration || 0, fps: q(v?.avg_frame_rate) || q(v?.r_frame_rate) || 30, trc, matrix,
    alpha: /^(yuva|rgba|bgra|argb|abgr|gbrap|ya)/.test(pix) || v?.tags?.alpha_mode === '1', hdr: trc === 'arib-std-b67' ? 'hlg' : trc === 'smpte2084' ? 'pq' : '',
    rot: turns, sw: v?.width || 0, sh: v?.height || 0, start: +J.format?.start_time || 0,
    full: v?.color_range === 'pc' || pix.startsWith('yuvj'),
  };
}

/* ---------- LUT de HDR para SDR ---------- */
export const cache = () => { const d = path.join(app.getPath('userData'), 'Proxies'); fs.mkdirSync(d, { recursive: true }); return d };
/**
 * 3D LUT: BT.2020 HLG ou PQ -> BT.709. Os números da curva foram ajustados com vídeos HDR de iPhone,
 * tendo como referência a conversão do próprio macOS (diferença média abaixo de 2 níveis em 255).
 */
function lutText(kind: 'hlg' | 'pq') {
  const N = kind === 'pq' ? 65 : 49, GAIN = 1.3965, OOTF = .9165, KNEE = .0275, ENC = .5006, MIX = .5, um = (GAIN - KNEE) / (1 - KNEE);
  const hlg = (e: number) => { const a = .17883277, b = 1 - 4 * a, c = .5 - a * Math.log(4 * a); return e <= .5 ? e * e / 3 : (Math.exp((e - c) / a) + b) / 12 };
  const pq = (e: number) => { const m1 = 2610 / 16384, m2 = 2523 / 32, c1 = 3424 / 4096, c2 = 2413 / 128, c3 = 2392 / 128, p = e ** (1 / m2); return 10000 * (Math.max(p - c1, 0) / (c2 - c3 * p)) ** (1 / m1) };
  const lum = (c: number[]) => Math.max(1e-9, .2627 * c[0] + .678 * c[1] + .0593 * c[2]);
  const tone = (x: number) => { if (x <= KNEE) return x; const u = Math.min(um, (x - KNEE) / (1 - KNEE)); return KNEE + (1 - KNEE) * u * (1 + u / (um * um)) / (1 + u) };
  const out = [`LUT_3D_SIZE ${N}`];
  for (let b = 0; b < N; b++) for (let g = 0; g < N; g++) for (let r = 0; r < N; r++) {
    let c = [r, g, b].map(v => v / (N - 1));
    if (kind === 'hlg') c = c.map(hlg);
    else { c = c.map(v => Math.min(1, pq(v) / 1000)); const k = lum(c) ** (1 / 1.2 - 1); c = c.map(v => v * k) } // PQ: volta para a luz da cena (tela de 1000 nits) e segue igual
    const k = lum(c) ** (OOTF - 1) * GAIN; c = c.map(v => v * k);
    const m = Math.max(...c, 1e-9), km = tone(m) / m; c = c.map(v => MIX * tone(v) + (1 - MIX) * v * km);
    const o = [1.6605 * c[0] - .5876 * c[1] - .0728 * c[2], -.1246 * c[0] + 1.1329 * c[1] - .0083 * c[2], -.0182 * c[0] - .1006 * c[1] + 1.1187 * c[2]];
    const Y = .2126 * o[0] + .7152 * o[1] + .0722 * o[2], lo = Math.min(...o), hi = Math.max(...o);
    let s = 1; if (lo < 0) s = Y / Math.max(1e-9, Y - lo); if (hi > 1) s = Math.min(s, Math.max(0, (1 - Y) / Math.max(1e-9, hi - Y))); // fora do BT.709: dessatura em vez de cortar
    out.push(o.map(v => (Math.min(1, Math.max(0, Y + (v - Y) * s)) ** ENC).toFixed(6)).join(' '));
  }
  return out.join('\n') + '\n';
}
const LUTV = 2;
export const hdrLut = (kind: 'hlg' | 'pq') => fs.readFileSync(path.join(cache(), lutFile(kind)), 'utf8');
function lutFile(kind: 'hlg' | 'pq') { const n = `hdr-${kind}-v${LUTV}.cube`, f = path.join(cache(), n); if (!fs.existsSync(f)) fs.writeFileSync(f, lutText(kind)); return n }

/** filtros que levam o vídeo para RGB no tamanho pedido, com a matriz certa e o LUT quando é HDR */
export function toRGB(i: Info, w: number, h: number, flags = 'bicubic', raw = false) {
  const s = `scale=${w}:${h}:flags=${flags}+accurate_rnd+full_chroma_int` + (/rgb|bgr|gbr/.test(i.pix) ? '' : `:in_color_matrix=${i.matrix}:in_range=${i.full ? 'pc' : 'tv'}`);
  if (raw) return `${s},format=${i.alpha ? 'gbrap16le' : 'gbrp16le'}`; // sem cor aplicada: o shader faz o resto
  return i.hdr ? `${s},format=gbrp10le,lut3d=file=${lutFile(i.hdr)}:interp=tetrahedral` : `${s},format=${i.alpha ? 'gbrap' : 'gbrp'}`;
}
// os vpx com transparência só mostram o canal alfa com o decodificador da libvpx
export const decIn = (i: Info) => i.alpha && (i.codec === 'vp9' || i.codec === 'vp8') ? ['-c:v', i.codec === 'vp9' ? 'libvpx-vp9' : 'libvpx']
  : !i.alpha && i.w * i.h > 2.5e6 && ['hevc', 'h264', 'prores'].includes(i.codec)
    ? (process.platform === 'darwin' ? ['-hwaccel', 'videotoolbox'] : WIN && (i.codec === 'hevc' || i.codec === 'h264') ? ['-hwaccel', 'd3d11va'] : [])
    : [];

/* ---------- proxies ---------- */
let active = 0; const queue: (() => void)[] = [];
async function slot<T>(f: () => Promise<T>): Promise<T> { if (active >= 2) await new Promise<void>(r => queue.push(r)); active++; try { return await f() } finally { active--; queue.shift()?.() } }
const jobs = new Map<string, { p: Promise<string>; tell: Set<(n: number) => void> }>();
export const procs = new Set<ChildProcess>();
app.on('will-quit', () => { for (const p of procs) p.kill('SIGKILL') });

/** o Chromium toca este arquivo como está? */
export function direct(file: string, i: Info) {
  const ext = path.extname(file).toLowerCase();
  if (!i.video) return ['mp3', 'aac', 'flac', 'vorbis', 'opus'].includes(i.acodec) && /\.(mp3|m4a|aac|flac|ogg|opus|wav|mp4|webm)$/.test(ext) || (i.acodec === 'pcm_s16le' && ext === '.wav');
  if (i.hdr || !['.mp4', '.m4v', '.mov', '.webm'].includes(ext)) return false;
  if (i.audio && !['aac', 'mp3', 'opus', 'vorbis', 'flac'].includes(i.acodec)) return false;
  return (i.codec === 'h264' && /^yuvj?420p$/.test(i.pix)) || ['vp8', 'vp9', 'av1'].includes(i.codec);
}
/** arquivo leve para a prévia */
export interface PlayOpts { /** converte mesmo que o original sirva */ force?: boolean; /** mantém o HDR no proxy, para o LUT entrar ao vivo */ keepHdr?: boolean }
export async function playable(file: string, tell: (pct: number) => void = () => { }, o: PlayOpts = {}): Promise<string> {
  const i = await probe(file), heavy = Math.min(i.w, i.h) > 1088 && !i.alpha;
  if (direct(file, i) && !heavy && !o.force) return file; const keep = !!o.keepHdr && !!i.hdr;
  const key = createHash('sha1').update(`6|${LUTV}|false|${keep}||${stamp(file)}`).digest('hex').slice(0, 20);
  const out = path.join(cache(), key + (i.alpha ? '.webm' : i.video ? '.mp4' : '.m4a'));
  if (fs.existsSync(out)) { const n = new Date(); fs.utimesSync(out, n, n); return out }
  let j = jobs.get(key);
  if (!j) { const t = new Set<(n: number) => void>(); j = { p: slot(() => encode(file, i, out, keep, n => t.forEach(f => f(n)))), tell: t }; jobs.set(key, j); j.p.finally(() => { if (jobs.get(key) === j) jobs.delete(key) }).catch(() => { }) }
  j.tell.add(tell); return j.p;
}
async function encode(file: string, i: Info, out: string, keep: boolean, tell: (n: number) => void) {
  const tmp = out.replace(/(\.\w+)$/, '.parcial$1'), k = Math.min(1, 1080 / Math.min(i.w, i.h)), ev = (v: number) => Math.max(2, Math.round(v * k / 2) * 2);
  const h264 = i.video && !i.alpha ? proxyH264('alta', 15) : null;
  const vfTail = !keep && h264?.vfSuffix ? h264.vfSuffix : '';
  const vid = !i.video ? ['-vn'] : ['-map', '0:V:0', '-vf', `${toRGB(i, ev(i.w), ev(i.h), 'bilinear')},scale=out_color_matrix=bt709:out_range=tv,setsar=1,format=${i.alpha ? 'yuva420p' : 'yuv420p'},setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709${vfTail}` /* sem isto o proxy herda a etiqueta HDR e o Chromium converte de novo */,
    ...(i.alpha ? ['-c:v', 'libvpx-vp9', '-crf', '28', '-b:v', '0', '-row-mt', '1', '-deadline', 'realtime', '-cpu-used', '6', '-auto-alt-ref', '0'] : h264!.args),
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv', '-fps_mode', 'passthrough'];
  const args = ['-y', '-v', 'error', '-nostats', '-progress', 'pipe:1', ...(!keep && h264?.inArgs ? h264.inArgs : []), ...decIn(i), '-i', file, ...vid, '-map', '0:a:0?', ...(i.alpha ? ['-c:a', 'libopus'] : ['-c:a', 'aac', '-b:a', '192k']), ...(i.alpha ? [] : ['-movflags', '+faststart']), tmp];
  let bin = h264?.bin || FFMPEG;
  await new Promise<void>((res, rej) => {
    if (keep && MAC) { // proxy HDR: H.265 de 10 bits, sem mexer na cor
      const a = args.indexOf('-vf'), b = args.indexOf('-colorspace');
      args.splice(a, b - a, '-vf', `scale=${ev(i.w)}:${ev(i.h)}:flags=bilinear,setsar=1,format=p010le`, '-c:v', 'hevc_videotoolbox', '-profile:v', 'main10', '-q:v', '60', '-g', '15', '-tag:v', 'hvc1');
      args[args.indexOf('-colorspace') + 1] = 'bt2020nc'; args[args.indexOf('-color_primaries') + 1] = 'bt2020'; args[args.indexOf('-color_trc') + 1] = i.hdr === 'pq' ? 'smpte2084' : 'arib-std-b67';
    } else if (keep) {
      const x265 = softFFmpeg();
      if (x265) {
        bin = x265;
        const a = args.indexOf('-vf'), b = args.indexOf('-colorspace');
        args.splice(a, b - a, '-vf', `scale=${ev(i.w)}:${ev(i.h)}:flags=bilinear,setsar=1,format=yuv420p10le`, '-c:v', 'libx265', '-crf', '23', '-preset', 'veryfast', '-x265-params', 'log-level=error', '-g', '15', '-tag:v', 'hvc1');
        args[args.indexOf('-colorspace') + 1] = 'bt2020nc'; args[args.indexOf('-color_primaries') + 1] = 'bt2020'; args[args.indexOf('-color_trc') + 1] = i.hdr === 'pq' ? 'smpte2084' : 'arib-std-b67';
      }
    }
    const ff = spawn(bin, args, { cwd: cache(), ...hideWin }); procs.add(ff); let err = '';
    ff.stdout.on('data', d => { const m = /out_time_us=(\d+)/.exec(String(d)); if (m && i.dur) tell(Math.min(99, Math.round(+m[1] / 1e4 / i.dur))) });
    ff.stderr.on('data', d => err += d); ff.on('error', rej);
    ff.on('close', c => { procs.delete(ff); c === 0 ? res() : rej(ffError(err, 'MED-005')) });
  });
  fs.renameSync(tmp, out); return out;
}
/** apaga as cópias de prévia agora. Quem estava gerando uma cópia é interrompido */
export function emptyCache() {
  for (const p of procs) try { p.kill('SIGKILL') } catch { /* já saiu */ }
  jobs.clear();
  for (const h of files.values()) h.then(x => x.close()).catch(() => { }); files.clear();
  const d = path.join(app.getPath('userData'), 'Proxies');
  fs.rmSync(d, { recursive: true, force: true });
  fs.rmSync(path.join(app.getPath('userData'), 'convertidos'), { recursive: true, force: true });
  fs.mkdirSync(d, { recursive: true });
}
/** apaga proxies sem uso há 30 dias e restos de conversões interrompidas */
export function cleanCache() {
  fs.rmSync(path.join(app.getPath('userData'), 'convertidos'), { recursive: true, force: true }); // cache da versão anterior
  const d = cache(), old = Date.now() - 30 * 864e5;
  for (const f of fs.readdirSync(d)) { const p = path.join(d, f); try { if (f.includes('.parcial') || (!f.endsWith('.cube') && fs.statSync(p).mtimeMs < old)) fs.rmSync(p, { recursive: true }) } catch (e) { note(e, 'APP-008') } }
}
/** índice do vídeo para a prévia em tempo real; outros contêineres (MKV, TS…) são só reempacotados, sem recodificar */
export async function track(file: string) {
  const i = await probe(file); if (!i.video || i.alpha || !['h264', 'hevc'].includes(i.codec)) return null;
  let src = file, T = /\.(mp4|m4v|mov|3gp|qt)$/i.test(file) ? await readTrack(file) : null, start = i.start;
  if (!T) {
    src = path.join(cache(), createHash('sha1').update('mux1|' + stamp(file)).digest('hex').slice(0, 20) + '.mp4');
    if (!fs.existsSync(src)) { const tmp = src.replace('.mp4', '.parcial.mp4'); try { await slot(() => run(FFMPEG, ['-y', '-v', 'error', '-i', file, '-map', '0:V:0', '-c', 'copy', ...(i.codec === 'hevc' ? ['-tag:v', 'hvc1'] : []), tmp])) } catch (e) { note(e, 'MED-006'); return null } fs.renameSync(tmp, src) } else { const n = new Date(); fs.utimesSync(src, n, n) }
    T = await readTrack(src); start = 0; if (!T) return null;
  }
  if (start) for (let k = 0; k < T.pts.length; k++) T.pts[k] -= start;
  const space = { matrix: ({ bt601: 'smpte170m', bt2020: 'bt2020-ncl' } as any)[i.matrix] || 'bt709', primaries: i.hdr ? 'bt2020' : 'bt709', transfer: i.hdr === 'hlg' ? 'hlg' : i.hdr === 'pq' ? 'pq' : 'bt709', fullRange: i.full };
  return { path: src, codec: T.codec, desc: T.desc, off: T.off, size: T.size, pts: T.pts, key: T.key, sw: T.w, sh: T.h, w: i.w, h: i.h, rot: i.rot, hdr: i.hdr, deep: /10|12/.test(i.pix), space };
}
/** só o som do vídeo, para tocar junto com os quadros */
export async function sound(file: string): Promise<string | null> {
  const i = await probe(file); if (!i.audio) return null; const out = path.join(cache(), createHash('sha1').update('snd1|' + stamp(file)).digest('hex').slice(0, 20) + '.m4a');
  if (fs.existsSync(out)) { const n = new Date(); fs.utimesSync(out, n, n); return out }
  const tmp = out.replace('.m4a', `.parcial${Date.now()}.m4a`); await slot(() => run(FFMPEG, ['-y', '-v', 'error', '-i', file, '-map', '0:a:0', '-vn', ...(i.acodec === 'aac' ? ['-c', 'copy'] : ['-c:a', 'aac', '-b:a', '192k']), tmp])); fs.renameSync(tmp, out); return out;
}
const files = new Map<string, Promise<fs.promises.FileHandle>>();
export async function readAt(file: string, off: number, len: number) {
  let h = files.get(file); if (!h) { if (files.size > 24) { const [k, v] = [...files][0]; files.delete(k); setTimeout(() => v.then(x => x.close()).catch(() => { }), 5000) } files.set(file, h = fs.promises.open(file, 'r')); h.catch(() => files.delete(file)) }
  const b = Buffer.allocUnsafeSlow(len), r = await (await h).read(b, 0, len, off); if (r.bytesRead !== len) throw new AvantikError('MED-009', `read ${r.bytesRead} of ${len} bytes`); return b;
}
/** primeiro quadro, para mostrar algo enquanto o proxy não fica pronto */
export async function poster(file: string): Promise<string> {
  const i = await probe(file), k = Math.min(1, 960 / Math.max(i.w, i.h)), b = await run(FFMPEG, ['-v', 'error', ...decIn(i), '-i', file, '-map', '0:V:0', '-frames:v', '1', '-vf', toRGB(i, Math.round(i.w * k), Math.round(i.h * k)), '-c:v', i.alpha ? 'png' : 'mjpeg', '-q:v', '3', '-f', 'image2pipe', '-'], { cwd: cache() });
  return `data:image/${i.alpha ? 'png' : 'jpeg'};base64,` + b.toString('base64');
}
/** tira de miniaturas para a timeline */
export async function thumbs(file: string) {
  const i = await probe(file), dur = i.dur || 1, n = Math.max(1, Math.min(80, Math.ceil(dur))), step = dur / n, w = Math.max(2, Math.round(56 * i.w / i.h));
  const b = await run(FFMPEG, ['-v', 'error', ...(dur > 60 ? ['-skip_frame', 'nokey'] : []), ...decIn(i), '-i', file, '-map', '0:V:0', '-vf', `fps=${(1 / step).toFixed(5)}:round=up,${toRGB(i, w, 56, 'bilinear')},tile=${n}x1`, '-frames:v', '1', '-c:v', 'mjpeg', '-q:v', '5', '-f', 'image2pipe', '-'], { cwd: cache() });
  return b.length ? { url: 'data:image/jpeg;base64,' + b.toString('base64'), n, step } : null;
}
/** HEIC, TIFF, RAW e outros: vira PNG pelo próprio macOS */
export async function image(file: string): Promise<string> {
  if (/\.(png|jpe?g|gif|webp|svg|avif|bmp)$/i.test(file)) return file;
  const out = path.join(cache(), createHash('sha1').update('img|' + stamp(file)).digest('hex').slice(0, 20) + '.png');
  if (!fs.existsSync(out)) {
    const conv = MAC
      ? run('/usr/bin/sips', ['-s', 'format', 'png', '--matchTo', '/System/Library/ColorSync/Profiles/sRGB Profile.icc', file, '--out', out]).then(() => { if (!fs.existsSync(out)) throw new AvantikError('MED-008', 'sips made no file') }, asMedia('MED-008')) // o sips às vezes falha e sai com sucesso
      : run(FFMPEG, ['-y', '-v', 'error', '-i', file, '-frames:v', '1', out]).then(() => { if (!fs.existsSync(out)) throw new AvantikError('MED-008', 'ffmpeg made no file') }, asMedia('MED-008'));
    await conv;
  }
  else { const n = new Date(); fs.utimesSync(out, n, n) }
  return out;
}

/** filtro para estéreo a 48 kHz. O ffmpeg baixa 3 dB do mono; o navegador não, então o mono é copiado para os dois lados */
export const stereo = (i: Info) => (i.ach === 1 ? 'pan=stereo|c0=c0|c1=c0,' : '') + 'aformat=sample_rates=48000:channel_layouts=stereo';
/** filtros da velocidade, com vírgula no começo, depois de `stereo`. O atempo mantém o tom; acima de 2x ele pularia amostras, então vai em duas etapas */
export function tempo(v: number, vari: boolean) {
  if (v === 1) return ''; if (vari) return `,asetrate=${Math.round(48000 * v)},aresample=48000`;
  const n = v > 2 || v < .5 ? 2 : 1; return `,atempo=${(v ** (1 / n)).toFixed(8)}`.repeat(n);
}
/** som decodificado (float, estéreo intercalado) para o equalizador e o compressor */
export async function pcm(file: string, at: number, dur: number, speed = 1, vari = false): Promise<Buffer> {
  // começa meio segundo antes e corta no ponto: o primeiro instante depois de um salto sai sujo (AAC). Em MP3 o salto não é exato, então lê do começo
  const i = await probe(file), ss = i.acodec === 'mp3' ? 0 : Math.max(0, at - .5);
  return run(FFMPEG, ['-v', 'error', ...(ss ? ['-ss', ss.toFixed(6)] : []), '-i', file, '-map', '0:a:0', '-af', `atrim=start=${(at - ss).toFixed(6)}:duration=${(dur * speed).toFixed(6)},asetpts=PTS-STARTPTS,${stereo(i)}${tempo(speed, vari)}${speed === 1 ? '' : `,atrim=duration=${dur.toFixed(6)}`},aformat=sample_fmts=flt`, '-f', 'f32le', '-'], { maxBuffer: 2 ** 31 - 1 });
}
/** encadeia atempo em estágios [0.5, 2.0] para qualquer velocidade (0.1x a 10x) na sincronização de áudio */
function syncTempoFilter(v: number, vari: boolean): string {
  if (!(v > 0) || Math.abs(v - 1) < 1e-4) return '';
  if (vari) return `,asetrate=${Math.round(48000 * v)}`;
  const stages: string[] = [];
  let rem = v;
  while (rem > 2) { stages.push('atempo=2'); rem /= 2 }
  while (rem < 0.5) { stages.push('atempo=0.5'); rem /= 0.5 }
  if (Math.abs(rem - 1) > 1e-4) stages.push(`atempo=${rem.toFixed(8)}`);
  return stages.length ? ',' + stages.join(',') : '';
}
/** som mono leve (4 kHz float32) no tempo da timeline, respeitando velocidade/varispeed, para sincronizar clipes por áudio */
export async function syncPcm(file: string, at: number, dur: number, speed = 1, vari = false, sr = 4000): Promise<Buffer | null> {
  const i = await probe(file);
  if (!i.audio) return null;
  const start = Math.max(0, at || 0);
  const sp = Math.max(0.1, Math.min(10, speed || 1));
  const outDur = Math.max(0.05, dur || 0.05);
  const srcDur = Math.max(0.05, outDur * sp);
  const ss = i.acodec === 'mp3' ? 0 : Math.max(0, start - 0.5);
  const af = `atrim=start=${(start - ss).toFixed(6)}:duration=${srcDur.toFixed(6)},asetpts=PTS-STARTPTS,aformat=sample_rates=48000:channel_layouts=mono${syncTempoFilter(sp, vari)},aresample=${sr}${Math.abs(sp - 1) < 1e-4 ? '' : `,atrim=duration=${outDur.toFixed(6)}`},aformat=sample_fmts=flt:channel_layouts=mono`;
  return run(FFMPEG, ['-v', 'error', ...(ss ? ['-ss', ss.toFixed(6)] : []), '-i', file, '-map', '0:a:0', '-af', af, '-f', 'f32le', '-'], { maxBuffer: 256 * 1024 * 1024 });
}
/** mede loudness integrado (LUFS) e pico verdadeiro (dBFS) do trecho usado pelo clipe */
export async function loudness(file: string, at: number, dur: number): Promise<Loudness> {
  const i = await probe(file); if (!i.audio) return { lufs: null, peak: null };
  const start = Math.max(0, at || 0), len = Math.max(0.01, dur || Math.max(0.01, (i.dur || 0) - start));
  const ss = i.acodec === 'mp3' ? 0 : Math.max(0, start - .5);
  const af = `atrim=start=${(start - ss).toFixed(6)}:duration=${len.toFixed(6)},asetpts=PTS-STARTPTS,${stereo(i)},ebur128=peak=true`;
  return ebur([...(ss ? ['-ss', ss.toFixed(6)] : []), '-i', file, '-map', '0:a:0', '-vn', '-af', af]);
}
/** o mesmo, de um som bruto (f32, estéreo, 48 kHz) */
export const loudnessRaw = (file: string) => ebur(['-f', 'f32le', '-ar', '48000', '-ac', '2', '-i', file, '-af', 'ebur128=peak=true']);
function ebur(args: string[]): Promise<Loudness> {
  return new Promise<Loudness>((res, rej) => {
    const ff = spawn(FFMPEG, ['-nostdin', '-hide_banner', ...args, '-f', 'null', '-'], { ...hideWin });
    procs.add(ff); let err = '';
    ff.stderr.on('data', d => { err = (err + d).slice(-8192) });
    ff.on('error', (e: any) => { procs.delete(ff); rej(e.code === 'ENOENT' ? new AvantikError('APP-003', e.message) : e) });
    ff.on('close', c => { procs.delete(ff); c === 0 ? res(parseEbur128(err)) : rej(ffError(err, 'AUD-007')) });
  });
}

/* ---------- quadros do original, para a exportação ---------- */
/** ffmpeg numa linha de execução à parte (pipe.ts): um aviso por quadro, em vez de um a cada 64 KB */
export class Pipe {
  private w: Worker; private pid = 0; private killed = false; err = ''; code: number | null = null; closed: Promise<number>; private fin!: (c: number) => void;
  onframe: (b: Uint8Array) => void = () => { }; private wrote: (() => void)[] = [];
  constructor(args: string[], o: { size?: number; ahead?: number; cwd?: string; bin?: string } = {}) {
    this.closed = new Promise(r => { this.fin = r });
    const end = (c: number) => { if (this.code !== null) return; this.code = c; pipes.delete(this); this.fin(c); for (const f of this.wrote.splice(0)) f() };
    this.w = new Worker(path.join(__dirname, 'pipe.js'), { workerData: { bin: o.bin || FFMPEG, args, cwd: o.cwd, size: o.size || 0, ahead: o.ahead || 3 } }); pipes.add(this);
    this.w.on('message', m => { if (m.frame) this.onframe(m.frame); else if (m.wrote) this.wrote.shift()?.(); else if (m.pid) { this.pid = m.pid; if (this.killed) this.kill() } else if (m.end) { this.err += m.err; end(m.code) } });
    this.w.on('error', (e: any) => { this.err += e.message; end(1) }); this.w.on('exit', () => end(1));
  }
  next() { if (this.code === null) this.w.postMessage('next') }
  /** entrega um quadro ao codificador; resolve quando ele foi aceito */
  write(b: Uint8Array) { if (this.code !== null) return Promise.resolve(); return new Promise<void>(r => { this.wrote.push(r); this.w.postMessage(b) }) }
  finish() { if (this.code === null) this.w.postMessage('end') }
  kill() { this.killed = true; if (this.pid && this.code === null) try { process.kill(this.pid, 'SIGKILL') } catch { /* já tinha terminado */ } }
}
const pipes = new Set<Pipe>();
app.on('will-quit', () => { for (const p of pipes) p.kill() });

/** decodificar no chip, quando vale a pena. `av1`: a resposta de av1Chip */
export const chipIn = (i: Info, av1: boolean) => (['hevc', 'h264'].includes(i.codec) && i.sw * i.sh > 9e5) || av1 ? (process.platform === 'darwin' ? ['-hwaccel', 'videotoolbox'] : WIN ? ['-hwaccel', 'd3d11va'] : []) : [];
const av1 = new Map<string, Promise<boolean>>();
/**
 * Este Mac decodifica este AV1 no chip? Só os mais novos têm essa parte, e sem ela o ffmpeg para em vez de usar o processador.
 * Por isso um quadro do próprio arquivo é lido antes, uma vez só.
 */
export const av1Chip = (file: string, i: Info) => {
  if (process.platform !== 'darwin' || i.codec !== 'av1' || i.sw * i.sh <= 9e5) return Promise.resolve(false);
  let r = av1.get(file); if (r) return r;
  r = run(FFMPEG, ['-v', 'error', '-xerror', '-hwaccel', 'videotoolbox', '-hwaccel_output_format', 'videotoolbox_vld', '-i', file, '-map', '0:V:0', '-an', '-frames:v', '1', '-f', 'null', '-']).then(() => true, () => false); // recusa é resposta: fica no processador
  av1.set(file, r); return r;
};

/** entrega os quadros em RGBA, em ordem, já na cadência do vídeo exportado (ou na cadência nativa da mídia em rampas de velocidade) */
export class Frames {
  w: number; h: number; /** os quadros saem como o decodificador entrega (NV12 ou P010, sem girar); a cor fica com a placa de vídeo */ yuv: boolean;
  /** no modo rampa, entrega quadros da mídia original em srcFps a partir de src0 */ readonly ramped: boolean; readonly src0: number; readonly srcFps: number;
  private ff: Pipe; private q: Uint8Array[] = []; private n = -1; private cur: Uint8Array | null = null; private end = false; private told = false; private wake: (() => void) | null = null;
  constructor(private file: string, i: Info, o: { at: number; /** decodificar no chip, já conferido por av1Chip */ chip?: boolean; /** em segundos da timeline */ dur: number; fps: number; scale: number; raw?: boolean; speed?: number; ramp?: { srcEnd: number } }) {
    const k = Math.min(1, o.scale), yuv = this.yuv = /^(yuvj?420p|yuv420p10le)$/.test(i.pix) && i.sw === (i.rot % 2 ? i.h : i.w) && i.sh === (i.rot % 2 ? i.w : i.h) && i.sw % 2 === 0 && i.sh % 2 === 0, deep = i.pix.includes('10'); this.w = Math.max(2, Math.round(i.w * k)); this.h = Math.max(2, Math.round(i.h * k));
    // começa um pouco antes e desconta, para o quadro que já estava na tela no ponto de corte aparecer
    const ss = Math.max(0, o.at - .25), d = o.at - ss + .001;
    const ev = (v: number) => Math.max(2, Math.round(v / 2) * 2); if (yuv) { this.w = k < 1 ? ev(i.sw * k) : i.sw; this.h = k < 1 ? ev(i.sh * k) : i.sh }
    const col = yuv ? `${this.w === i.sw && this.h === i.sh ? '' : `scale=${this.w}:${this.h}:flags=lanczos+accurate_rnd,`}format=${deep ? 'p010le' : 'nv12'}` : `${toRGB(i, this.w, this.h, 'lanczos', o.raw)},format=${o.raw ? 'rgba64le' : 'rgba'}`;
    this.ramped = !!o.ramp; this.src0 = o.at; this.srcFps = this.ramped ? Math.max(1, Math.min(120, i.fps || o.fps)) : o.fps;
    const frames = this.ramped ? Math.max(1, Math.ceil(Math.max(0, o.ramp!.srcEnd - o.at) * this.srcFps) + 2) : Math.max(1, Math.round(o.dur * o.fps));
    const pts = this.ramped || !o.speed || o.speed === 1 ? `PTS-${d.toFixed(6)}/TB` : `(PTS-${d.toFixed(6)}/TB)/${o.speed}`;
    const hwDec = chipIn(i, !!o.chip);
    this.ff = new Pipe(['-v', 'error', ...(yuv ? ['-noautorotate', ...hwDec] : decIn(i)), '-ss', ss.toFixed(6), '-i', file, '-map', '0:V:0', '-an', '-vf', `setpts=${pts},fps=${this.srcFps}:round=up:start_time=0,${col}`, '-frames:v', String(frames), '-f', 'rawvideo', '-'],
      { size: yuv ? this.w * this.h * 3 / 2 * (deep ? 2 : 1) : this.w * this.h * (o.raw ? 8 : 4), ahead: 4, cwd: cache() });
    this.ff.onframe = b => { this.q.push(b); this.wake?.() };
    this.ff.closed.then(() => { this.end = true; this.wake?.() });
  }
  private async next() {
    while (!this.q.length && !this.end) await new Promise<void>(r => { this.wake = r }); this.wake = null;
    if (!this.q.length) { if (!this.cur) throw ffError(this.ff.err, 'EXP-007', path.basename(this.file)); if (this.ff.err && !this.told) { this.told = true; note(ffError(this.ff.err, 'EXP-007')) } return } // acabou: segura o último quadro
    this.cur = this.q.shift()!; this.ff.next();
  }
  async get(n: number) { while (this.n < n) { await this.next(); this.n++ } return this.cur! }
  close() { this.ff.kill() }
}
