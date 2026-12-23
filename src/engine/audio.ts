// Tratamento de som: equalizador, compressor, reverberação e distorção. O mesmo grafo Web Audio roda na
// prévia (ao vivo) e na exportação (OfflineAudioContext), então o que se ouve no editor é o que sai no arquivo.
// O medidor de pico é só da prévia: fica depois da soma de todos os clipes. A exportação mistura no ffmpeg.
import { dB, makeLimiter, type Master } from './master';
import type { Clip, Project } from './model';
import { kv, EQ_DEF, COMP_DEF, REV_DEF, DIST_DEF, hasRamp, rate, srcAt, span, clamp, isA, marked } from './model';
import { note } from '../errors';

export const RATE = 48000;
/** duração do micro-crossfade automático (8 ms) quando dois clipes de áudio encostam, para eliminar estalos */
export const MICRO_FADE = 0.008;
export const CH_MODES: Record<string, string> = { '': 'Stereo', mono: 'Collapse to mono (L+R)', left: 'Left as mono', right: 'Right as mono' };
/** filtro pan do FFmpeg equivalente ao chMode do grafo Web Audio */
export function channelPanFilter(mode?: string): string {
  if (mode === 'mono') return ',pan=stereo|c0=0.5*c0+0.5*c1|c1=0.5*c0+0.5*c1';
  if (mode === 'left') return ',pan=stereo|c0=c0|c1=c0';
  if (mode === 'right') return ',pan=stereo|c0=c1|c1=c1';
  return '';
}

export interface AudioFadeInfo { inDur: number; outDur: number; inEq: boolean; outEq: boolean }
/** calcula micro-crossfades (toque, 8 ms) e crossfades reais de potência constante (sobreposição) na mesma pista */
export function audioCrossfades(P: Project | null | undefined, c: Clip): AudioFadeInfo {
  const out: AudioFadeInfo = { inDur: 0, outDur: 0, inEq: false, outEq: false };
  if (!P || (c.type !== 'audio' && c.type !== 'video') || c.p.mute || marked(P, c, 'mute')) return out;
  const a = c.start, b = c.start + c.dur, au = isA(c), up = c.up?.id || '', eps = 1.5 / (P.fps || 30);
  for (const o of P.clips) {
    if (o.id === c.id || (o.type !== 'audio' && o.type !== 'video') || isA(o) !== au || o.track !== c.track || (o.up?.id || '') !== up) continue;
    if (o.p.mute || marked(P, o, 'mute')) continue;
    const oa = o.start, ob = o.start + o.dur;
    // sobreposição na entrada de c (o começou antes e termina depois de a)
    if (oa < a - 1e-5 && ob > a + 1e-5) {
      const d = Math.min(ob - a, c.dur);
      if (d > out.inDur) { out.inDur = d; out.inEq = true }
    } else if (!out.inEq && Math.abs(ob - a) <= eps) {
      out.inDur = Math.max(out.inDur, Math.min(MICRO_FADE, c.dur * 0.25));
    }
    // sobreposição na saída de c (o começa dentro de c e termina depois de b)
    if (oa > a + 1e-5 && oa < b - 1e-5 && ob > b - 1e-5) {
      const d = Math.min(b - oa, c.dur);
      if (d > out.outDur) { out.outDur = d; out.outEq = true }
    } else if (!out.outEq && Math.abs(oa - b) <= eps) {
      out.outDur = Math.max(out.outDur, Math.min(MICRO_FADE, c.dur * 0.25));
    }
  }
  return out;
}
/** ganho (0..1) do micro-fade ou crossfade de potência constante no tempo local lt */
export function crossfadeGain(cf: AudioFadeInfo, lt: number, dur: number): number {
  let g = 1;
  if (cf.inDur > 1e-5 && lt < cf.inDur) {
    const u = clamp(lt / cf.inDur, 0, 1);
    g *= cf.inEq ? Math.sin(u * Math.PI * 0.5) : u;
  }
  if (cf.outDur > 1e-5 && lt > dur - cf.outDur) {
    const u = clamp((dur - lt) / cf.outDur, 0, 1);
    g *= cf.outEq ? Math.sin(u * Math.PI * 0.5) : u;
  }
  return g;
}
/** limite de ganho da normalização (10 = 1000% = +20 dB) */
export const NORM_MAX_VOL = 10;
export type NormMode = 'lufs' | 'peak';
export interface NormTarget { mode: NormMode; target: number; /** teto de pico verdadeiro em dBFS (padrão −1 dB) */ ceiling?: number }
export interface Loudness { /** loudness integrado em LUFS, ou null se curto/silencioso */ lufs: number | null; /** pico verdadeiro em dBFS, ou null se silencioso */ peak: number | null }
export const NORM_PRESETS: Record<string, [string, NormTarget]> = {
  'lufs:-14': ['−14 LUFS (Web)', { mode: 'lufs', target: -14, ceiling: -1 }],
  'lufs:-16': ['−16 LUFS (Voice)', { mode: 'lufs', target: -16, ceiling: -1 }],
  'lufs:-23': ['−23 LUFS (Broadcast)', { mode: 'lufs', target: -23, ceiling: -1 }],
  'peak:-1': ['−1 dB peak', { mode: 'peak', target: -1 }],
  'peak:-3': ['−3 dB peak', { mode: 'peak', target: -3 }],
};
/** lê o resumo final do filtro ebur128=peak=true do FFmpeg */
export function parseEbur128(text: string): Loudness {
  const sum = text.slice(Math.max(0, text.lastIndexOf('Integrated loudness:')));
  const im = /Integrated loudness:[\s\S]*?\bI:\s*([+-]?[\d.]+)\s*LUFS[\s\S]*?Threshold:\s*([+-]?[\d.]+)\s*LUFS/.exec(sum);
  const pm = /True peak:[\s\S]*?\bPeak:\s*([+-]?[\d.]+)\s*dBFS/.exec(sum);
  const rawI = im ? +im[1] : NaN, thr = im ? +im[2] : NaN, rawP = pm ? +pm[1] : NaN;
  const lufs = isFinite(rawI) && rawI > -69.9 && isFinite(thr) && thr < 0 ? rawI : null;
  const peak = isFinite(rawP) && rawP > -90 ? rawP : null;
  return { lufs, peak };
}
/** calcula o volume linear para normalizar o clipe sem estourar o teto de pico. null quando é silêncio */
export function normalizeGain(m: Loudness, o: NormTarget): { vol: number; gainDb: number; limited: boolean; byPeak: boolean } | null {
  if (m.lufs === null && m.peak === null) return null;
  const ceil = o.ceiling ?? -1;
  if (o.mode === 'peak' || m.lufs === null) {
    if (m.peak === null) return null;
    const target = o.mode === 'peak' ? o.target : ceil;
    const vol = Math.round(clamp(Math.pow(10, (target - m.peak) / 20), 0.01, NORM_MAX_VOL) * 1000) / 1000;
    return { vol, gainDb: 20 * Math.log10(vol), limited: false, byPeak: true };
  }
  const wantDb = o.target - m.lufs;
  const maxPeakDb = m.peak !== null ? ceil - m.peak : Infinity;
  const limited = wantDb > maxPeakDb;
  const rawDb = limited ? maxPeakDb : wantDb;
  const vol = Math.round(clamp(Math.pow(10, rawDb / 20), 0.01, NORM_MAX_VOL) * 1000) / 1000;
  return { vol, gainDb: 20 * Math.log10(vol), limited, byPeak: false };
}
/** aplica o volume normalizado ao clipe; com keyframes de volume, escala a curva preservando o formato */
export function applyNormalize(c: Clip, vol: number): boolean {
  const keys = c.kf.vol;
  if (!keys?.length) { c.p.vol = vol; return true }
  const mx = Math.max(...keys.map(k => +k.v || 0));
  if (!(mx > 1e-4)) return false;
  const scale = vol / mx;
  for (const k of keys) k.v = Math.round(clamp((+k.v || 0) * scale, 0, NORM_MAX_VOL) * 1000) / 1000;
  c.p.vol = vol;
  return true;
}
/** bandas do equalizador: [tipo, prop. da frequência, prop. do ganho, prop. da largura] */
export const BANDS: [BiquadFilterType, string, string | null, string | null][] = [
  ['highpass', 'hpF', null, null], ['lowshelf', 'loF', 'loG', null], ['peaking', 'm1F', 'm1G', 'm1Q'],
  ['peaking', 'm2F', 'm2G', 'm2Q'], ['highshelf', 'hiF', 'hiG', null], ['lowpass', 'lpF', null, null],
];
export const FX_PRESETS: Record<string, [string, any]> = {
  voz: ['Clear voice', { eqOn: true, ...EQ_DEF, hpF: 85, m1F: 300, m1G: -3, m2F: 3500, m2G: 3, m2Q: .8, hiF: 10000, hiG: 2, cOn: true, cT: -24, cR: 3, cA: 8, cL: 120, cK: 6, cM: 5 }],
  podcast: ['Full podcast voice', { eqOn: true, ...EQ_DEF, hpF: 70, loF: 140, loG: 2.5, m1F: 350, m1G: -3.5, m2F: 4000, m2G: 2, hiF: 11000, hiG: 1.5, cOn: true, cT: -28, cR: 4, cA: 5, cL: 160, cK: 8, cM: 8 }],
  musica: ['Music behind voice', { eqOn: true, ...EQ_DEF, m1F: 500, m1G: -2, m1Q: .7, m2F: 2500, m2G: -6, m2Q: .7, cOn: true, cT: -26, cR: 3, cA: 20, cL: 250, cK: 10, cM: 2 }],
  grave: ['Bass boost', { eqOn: true, ...EQ_DEF, hpF: 30, loF: 100, loG: 6, m1F: 300, m1G: -2, cOn: false }],
  tel: ['Telephone', { eqOn: true, ...EQ_DEF, hpF: 400, m1F: 1500, m1G: 6, m1Q: .8, lpF: 3200, cOn: true, cT: -30, cR: 8, cA: 2, cL: 80, cK: 4, cM: 8 }],
  pico: ['Catch peaks', { cOn: true, cT: -10, cR: 20, cA: .5, cL: 60, cK: 2, cM: 0 }],
};
/** presets só do compressor (não mexem no equalizador, reverberação nem distorção) */
export const COMP_PRESETS: Record<string, [string, Record<string, number | boolean>]> = {
  voice: ['Voiceover / Dialogue', { cOn: true, cT: -22, cR: 3.5, cA: 8, cL: 120, cK: 6, cM: 4 }],
  podcast: ['Podcast / Broadcast', { cOn: true, cT: -26, cR: 5, cA: 5, cL: 150, cK: 8, cM: 7 }],
  gentle: ['Gentle glue', { cOn: true, cT: -16, cR: 2, cA: 20, cL: 220, cK: 10, cM: 2 }],
  punch: ['Punchy / Drums', { cOn: true, cT: -18, cR: 4, cA: 25, cL: 90, cK: 4, cM: 4 }],
  music: ['Background music', { cOn: true, cT: -24, cR: 3.5, cA: 15, cL: 250, cK: 10, cM: 1 }],
  limiter: ['Peak limiter', { cOn: true, cT: -6, cR: 20, cA: .5, cL: 60, cK: 2, cM: 0 }],
  heavy: ['Heavy squash', { cOn: true, cT: -32, cR: 8, cA: 3, cL: 100, cK: 4, cM: 10 }],
};
/** reverberação ou distorção realmente ligadas. Mistura ou drive em zero não muda o som e não entra no grafo. */
export function fxOn(p: any) {
  const rv = !!(p?.rvOn && +p.rvMix > 0.001 && +p.rvDecay > 0.001);
  const ds = !!(p?.dsOn && +p.dsDrive > 0.001 && +p.dsMix > 0.001);
  return { rv, ds };
}
/** segundos de cauda depois do trecho ouvido, quando a sala está ligada. O slider para em 8 s. */
export const fxTail = (c: Clip) => fxOn(c.p).rv ? clamp(+c.p.rvDecay || 0, 0.05, 8) : 0;
/** o clipe precisa passar pelo processador na exportação? */
export const needsFx = (c: Clip) => !!(c.p.eqOn || c.p.cOn || c.kf.vol?.length || fxOn(c.p).rv || fxOn(c.p).ds);

export function volumeAt(c: Clip, lt: number) {
  let v = kv(c, 'vol', lt);
  if (c.p.fi > 0 && lt < c.p.fi) v *= Math.max(0, lt) / c.p.fi;
  if (c.p.fo > 0 && lt > c.dur - c.p.fo) v *= Math.max(0, (c.dur - lt) / c.p.fo);
  return v;
}
/** fade de entrada e saída, de 0 a 1. Fora do clipe é 0: a sala recebe silêncio e a cauda segue no ganho de saída. */
export function fadeAt(c: Clip, lt: number) {
  if (!(lt >= 0) || lt >= c.dur) return 0;
  let v = 1;
  if (c.p.fi > 0 && lt < c.p.fi) v *= lt / c.p.fi;
  if (c.p.fo > 0 && lt > c.dur - c.p.fo) v *= Math.max(0, (c.dur - lt) / c.p.fo);
  return v;
}
/** volume no instante t da timeline, já com o dos aninhados em volta */
export function gain(c: Clip, t: number) { let v = 1; for (let u: Clip | undefined = c; u; u = u.up) v *= u.p.mute ? 0 : volumeAt(u, t - u.start); return v }
/**
 * Volume sem o fade deste clipe, segurado depois do fim para a cauda da sala. O fade vai para a entrada da sala;
 * os aninhados em volta continuam com o fade deles.
 */
export function gainHold(c: Clip, t: number) {
  const lt = t - c.start, held = lt <= 0 ? 0 : lt >= c.dur ? Math.max(0, c.dur - 1e-4) : lt;
  let v = c.p.mute ? 0 : +kv(c, 'vol', held);
  if (!isFinite(v)) v = 0;
  for (let u = c.up; u; u = u.up) v *= u.p.mute ? 0 : volumeAt(u, t - u.start);
  return v;
}
/** algum aninhado em volta mexe no volume? */
export const upGain = (c: Clip) => { for (let u = c.up; u; u = u.up) if ((u.p.vol ?? 1) !== 1 || u.p.fi > 0 || u.p.fo > 0 || u.kf.vol?.length) return true; return false };
/** curva do compressor: nível de entrada em dB -> redução em dB */
export function reduction(x: number, T: number, R: number, K: number) {
  const o = x - T, s = 1 - 1 / Math.max(1, R);
  if (2 * o <= -K) return 0; if (K > 0 && 2 * o < K) return s * (o + K / 2) ** 2 / (2 * K); return s * o;
}
// compressor estéreo com os dois canais ligados: a imagem não balança quando um lado é mais alto
const WORKLET = `const reduction=${reduction.toString()};
registerProcessor('compressor',class extends AudioWorkletProcessor{
constructor(o){super();this.p=o.processorOptions;this.s=0;this.y=0;this.n=0;this.mx=0;this.pk=0;this.port.onmessage=e=>{this.p=e.data}}
process(I,O){const i=I[0],o=O[0],p=this.p,a=Math.exp(-1/(sampleRate*Math.max(.05,p.cA)/1000)),r=Math.exp(-1/(sampleRate*Math.max(1,p.cL)/1000)),mk=p.cM;
if(!i.length){for(const c of o)c.fill(0);return true}
const L=i[0],R=i[1]||i[0],A=o[0],B=o[1]||o[0];
for(let k=0;k<L.length;k++){const m=Math.max(Math.abs(L[k]),Math.abs(R[k])),g=m>1e-6?reduction(20*Math.log10(m),p.cT,p.cR,p.cK):0;
this.y=Math.max(g,r*this.y+(1-r)*g);this.s=a*this.s+(1-a)*this.y;
const q=Math.pow(10,(mk-this.s)/20);const l=L[k]*q,d=R[k]*q;A[k]=l;B[k]=d;if(this.s>this.mx)this.mx=this.s;if(m>this.pk)this.pk=m}
if(p.live&&(this.n+=L.length)>1600){this.port.postMessage([this.mx,this.pk]);this.n=0;this.mx=0;this.pk=0}return true}});
const makeLimiter=${makeLimiter.toString()};
registerProcessor('master',class extends AudioWorkletProcessor{
constructor(){super();this.m={on:false};this.l=makeLimiter(sampleRate);this.n=0;this.port.onmessage=e=>{this.m=e.data}}
process(I,O){const i=I[0],o=O[0],m=this.m;if(!i.length){for(const c of o)c.fill(0);if(m.on)this.l.run(o[0],o[1],o[0],o[1],o[0].length,1,1);return true}
const L=i[0],R=i[1]||i[0];if(!m.on){o[0].set(L);o[1].set(R);return true}
this.l.run(L,R,o[0],o[1],L.length,m.gain,m.ceil);if((this.n+=L.length)>=2400){this.n=0;this.port.postMessage(this.l.take())}return true}});
registerProcessor('meter',class extends AudioWorkletProcessor{
constructor(){super();this.n=0;this.pk=0;this.hot=0}
process(I,O){const i=I[0],o=O[0],L=i&&i[0],R=(i&&i[1])||L,A=o&&o[0],B=o&&o[1];
if(!L||!A)return true;let pk=this.pk,hot=this.hot;
for(let k=0;k<L.length;k++){const l=L[k],r=R?R[k]:l;A[k]=l;if(B)B[k]=r;const m=Math.abs(l)>Math.abs(r)?Math.abs(l):Math.abs(r);if(m>pk)pk=m;if(m>=1)hot=1}
this.pk=pk;this.hot=hot;if((this.n+=L.length)>=960){this.port.postMessage([pk,hot]);this.n=0;this.pk=0;this.hot=0}return true}});`;
const loaded = new WeakMap<BaseAudioContext, Promise<void>>();
export function loadWorklet(ctx: BaseAudioContext) {
  let p = loaded.get(ctx);
  if (!p) { const u = URL.createObjectURL(new Blob([WORKLET + REV_SRC], { type: 'text/javascript' })); p = ctx.audioWorklet.addModule(u); loaded.set(ctx, p); p.finally(() => URL.revokeObjectURL(u)).catch(() => { }) } // quem chamou recebe o erro em p
  return p;
}
const compP = (p: any, live: boolean) => ({ cT: p.cT, cR: p.cR, cA: p.cA, cL: p.cL, cK: p.cK, cM: p.cM, live });
/** filtros ligados neste clipe, na ordem */
export const activeBands = (p: any) => p.eqOn ? BANDS.filter(([t, f, g]) => g ? p[g] !== 0 : t === 'highpass' ? p[f] > 10 : p[f] > 10 && p[f] < 20000) : [];
function setBand(b: BiquadFilterNode, d: (typeof BANDS)[number], p: any) {
  b.type = d[0]; b.frequency.value = Math.max(10, Math.min(RATE / 2 - 100, p[d[1]]));
  if (d[2]) b.gain.value = p[d[2]];
  b.Q.value = d[3] ? Math.max(.1, p[d[3]]) : d[2] ? 1 : -3.0103; // nos cortes, Q em dB: Butterworth
}
let curveCtx: OfflineAudioContext | null = null;
/** resposta do equalizador em dB nas frequências pedidas */
export function eqCurve(p: any, freqs: Float32Array) {
  curveCtx ||= new OfflineAudioContext(1, 1, RATE);
  const out = new Float32Array(freqs.length), m = new Float32Array(freqs.length), ph = new Float32Array(freqs.length);
  for (const d of activeBands({ ...p, eqOn: true })) { const b = curveCtx.createBiquadFilter(); setBand(b, d, p); b.getFrequencyResponse(freqs as any, m, ph); for (let i = 0; i < m.length; i++) out[i] += 20 * Math.log10(Math.max(1e-6, m[i])) }
  return out;
}

/** curva do limitador da distorção: abaixo de 0,5 é a própria amostra; acima, dobra até 0,98 e não passa disso */
const limitCurve = (() => {
  const n = 2049, c = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = i / (n - 1) * 2 - 1, a = Math.abs(x), s = x < 0 ? -1 : 1;
    const y = a <= .5 ? a : .5 + .48 * Math.tanh((a - .5) * 2.2);
    c[i] = s * Math.min(.98, y);
  }
  return c;
})();
const driveCurves = new Map<number, Float32Array<ArrayBuffer>>();
/** tanh(k·x)/tanh(k): drive 0 não chega aqui (o estágio sai do grafo). A amostra cheia continua em 1. */
function driveCurve(drive: number) {
  const q = Math.round(clamp(drive, 0, 1) * 200); let c = driveCurves.get(q); if (c) return c;
  const k = 1 + q / 200 * 24, n = 2049, norm = Math.tanh(k) || 1; c = new Float32Array(n);
  for (let i = 0; i < n; i++) { const x = i / (n - 1) * 2 - 1; c[i] = Math.tanh(k * x) / norm }
  driveCurves.set(q, c); return c;
}
const toneHz = (tone: number) => 800 * Math.pow(16000 / 800, clamp(tone, 0, 1));
/** quatro pentes por canal, em segundos, com o direito um pouco desafinado */
const COMB_L = [0.0297, 0.0371, 0.0411, 0.0437], COMB_R = [0.0311, 0.0383, 0.0424, 0.0451];
/** dois passa-tudo por canal, antes dos pentes, para espalhar um modo só */
const AP_L = [0.0113, 0.0179], AP_R = [0.0127, 0.0191], AP_G = 0.5;
/**
 * A sala roda neste processador, não em DelayNode. O nó de atraso, com retorno alto, interpola o tempo
 * e o ganho do ciclo passa de 1: a cauda cresce sozinha, como um microfone na caixa. Aqui o atraso é um
 * número inteiro de amostras e o retorno já nasce abaixo de 1. (1 − g) impede o modo de crescer; o tempo
 * até −60 dB continua o do slider. A soma sai alta o bastante para a mistura padrão se ouvir, e um joelho
 * em 0,9 só arredonda o pico que passaria de 1.
 */
const REV_SRC = `
const REV = ${JSON.stringify({ L: COMB_L, R: COMB_R, aL: AP_L, aR: AP_R, g: AP_G })};
registerProcessor('reverb', class extends AudioWorkletProcessor {
  constructor(o) {
    super();
    this.sr = sampleRate; this.apG = REV.g;
    this.combSec = [REV.L, REV.R]; this.apSec = [REV.aL, REV.aR];
    const max = Math.ceil(this.sr * 0.95) + 4, ap = Math.ceil(this.sr * 0.05) + 4;
    const mk = (cap) => ({ b: new Float32Array(cap), n: 1, i: 0, lp: 0, g: 0, a: 0 });
    this.ap = [0, 1].map(() => [mk(ap), mk(ap)]);
    this.cb = [0, 1].map(() => [mk(max), mk(max), mk(max), mk(max)]);
    this.room = -1; this.decay = -1; this.damp = -1;
    this.port.onmessage = (e) => this.apply(e.data || {});
    this.apply(o.processorOptions || {});
  }
  apply(p) {
    const room = Math.min(1, Math.max(0, +p.room || 0));
    const decay = Math.min(8, Math.max(0.05, +p.decay || 0.05));
    const damp = Math.min(1, Math.max(0, +p.damp || 0));
    if (room === this.room && decay === this.decay && damp === this.damp) return;
    this.room = room; this.decay = decay; this.damp = damp;
    const sc = 0.35 + room * 1.15, hz = 12000 * Math.pow(800 / 12000, damp);
    const a = Math.exp(-2 * Math.PI * hz / this.sr);
    for (let ch = 0; ch < 2; ch++) {
      for (let k = 0; k < 2; k++) {
        const d = this.ap[ch][k], n = Math.max(1, Math.min(d.b.length, Math.round(this.apSec[ch][k] * this.sr)));
        d.n = n; if (d.i >= n) d.i = 0;
      }
      for (let k = 0; k < 4; k++) {
        const d = this.cb[ch][k];
        let sec = this.combSec[ch][k] * sc; if (sec < 0.005) sec = 0.005; if (sec > 0.9) sec = 0.9;
        const n = Math.max(1, Math.min(d.b.length, Math.round(sec * this.sr)));
        d.n = n; if (d.i >= n) d.i = 0;
        let g = Math.exp(-6.90775527898 * (n / this.sr) / decay);
        if (g > 0.992) g = 0.992; if (!(g > 0)) g = 0;
        d.g = g; d.a = a;
      }
    }
  }
  apStep(d, x) {
    const buf = d.b[d.i], y = buf - this.apG * x;
    d.b[d.i] = x + y * this.apG; if (++d.i >= d.n) d.i = 0; return y;
  }
  combStep(d, x) {
    const delayed = d.b[d.i];
    let low = d.lp + (1 - d.a) * (delayed - d.lp);
    if (low < 1e-15 && low > -1e-15) low = 0;
    d.lp = low;
    let y = x + low * d.g;
    if (y < 1e-15 && y > -1e-15) y = 0;
    d.b[d.i] = y; if (++d.i >= d.n) d.i = 0;
    return delayed * (1 - d.g);
  }
  ease(x) {
    const a = x < 0 ? -x : x; if (a <= 0.9) return x;
    const s = x < 0 ? -1 : 1, t = Math.tanh((a - 0.9) * 2);
    return s * (0.9 + 0.08 * t);
  }
  process(inputs, outputs) {
    const oL = outputs[0] && outputs[0][0]; if (!oL) return true;
    const oR = outputs[0][1] || oL, inn = inputs[0] || [], iL = inn[0], iR = inn[1];
    for (let i = 0; i < oL.length; i++) {
      let l = iL ? iL[i] : 0, r = iR ? iR[i] : l;
      if (!Number.isFinite(l)) l = 0; if (!Number.isFinite(r)) r = 0;
      l = this.apStep(this.ap[0][0], l); l = this.apStep(this.ap[0][1], l);
      r = this.apStep(this.ap[1][0], r); r = this.apStep(this.ap[1][1], r);
      let sL = 0, sR = 0;
      for (let k = 0; k < 4; k++) { sL += this.combStep(this.cb[0][k], l); sR += this.combStep(this.cb[1][k], r); }
      oL[i] = this.ease(sL * 3.4); oR[i] = this.ease(sR * 3.4);
    }
    return true;
  }
});`;

interface Wet { input: GainNode; output: GainNode; disconnect(): void; tune(p: any): void }
/** distorção: seco em linha reta e molhado limitado. A mistura é linear, para mix 0 ser o som original. */
function makeDist(ctx: BaseAudioContext): Wet {
  const input = ctx.createGain(), dry = ctx.createGain(), wet = ctx.createGain(), sum = ctx.createGain();
  const shaper = ctx.createWaveShaper(), tone = ctx.createBiquadFilter(), lim = ctx.createWaveShaper();
  shaper.oversample = '2x'; tone.type = 'lowpass'; tone.Q.value = .707; lim.curve = limitCurve;
  input.connect(dry); dry.connect(sum); input.connect(shaper); shaper.connect(tone); tone.connect(lim); lim.connect(wet); wet.connect(sum);
  let q = -1;
  return {
    input, output: sum,
    tune(p) {
      const mix = clamp(+p.dsMix || 0, 0, 1), nq = Math.round(clamp(+p.dsDrive || 0, 0, 1) * 200);
      if (nq !== q) { q = nq; shaper.curve = driveCurve(nq / 200) }
      tone.frequency.value = toneHz(+p.dsTone || 0); dry.gain.value = 1 - mix; wet.gain.value = mix;
    },
    disconnect() { for (const n of [input, dry, shaper, tone, lim, wet, sum]) n.disconnect() },
  };
}
/** Sala no worklet. O ciclo não existe como grafo: o retorno nasce estável e a cauda fica na memória do processador. */
function makeRev(ctx: BaseAudioContext): Wet {
  const input = ctx.createGain(); input.channelCount = 2; input.channelCountMode = 'explicit';
  const dry = ctx.createGain(), wet = ctx.createGain(), sum = ctx.createGain();
  input.connect(dry); dry.connect(sum);
  let node: AudioWorkletNode | null = null, last = '';
  return {
    input, output: sum,
    tune(p) {
      const msg = { room: clamp(+p.rvRoom || 0, 0, 1), decay: clamp(+p.rvDecay || .05, .05, 8), damp: clamp(+p.rvDamp || 0, 0, 1) };
      const k = JSON.stringify(msg);
      if (!node) {
        node = new AudioWorkletNode(ctx, 'reverb', {
          numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit', processorOptions: msg,
        });
        input.connect(node); node.connect(wet); wet.connect(sum); last = k;
      } else if (k !== last) { last = k; node.port.postMessage(msg) }
      dry.gain.value = 1 - clamp(+p.rvMix || 0, 0, 1); wet.gain.value = clamp(+p.rvMix || 0, 0, 1);
    },
    disconnect() { input.disconnect(); dry.disconnect(); node?.disconnect(); wet.disconnect(); sum.disconnect() },
  };
}

/** cria roteamento de canais (mono L+R, só L ou só R nos dois ouvidos) */
function makeChRouter(ctx: BaseAudioContext, mode: string): Wet {
  const input = ctx.createGain(); input.channelCount = 2; input.channelCountMode = 'explicit';
  const sp = ctx.createChannelSplitter(2), mg = ctx.createChannelMerger(2);
  const sum = ctx.createGain(); sum.channelCount = 2; sum.channelCountMode = 'explicit';
  input.connect(sp);
  const nodes: AudioNode[] = [input, sp, mg, sum];
  if (mode === 'mono') {
    const gL = ctx.createGain(), gR = ctx.createGain();
    gL.gain.value = 0.5; gR.gain.value = 0.5;
    sp.connect(gL, 0); sp.connect(gR, 1);
    gL.connect(mg, 0, 0); gL.connect(mg, 0, 1);
    gR.connect(mg, 0, 0); gR.connect(mg, 0, 1);
    nodes.push(gL, gR);
  } else if (mode === 'left') {
    sp.connect(mg, 0, 0); sp.connect(mg, 0, 1);
  } else if (mode === 'right') {
    sp.connect(mg, 1, 0); sp.connect(mg, 1, 1);
  }
  mg.connect(sum);
  return { input, output: sum, tune() { }, disconnect() { for (const n of nodes) n.disconnect() } };
}

/** entrada -> pré-ganho (fade) -> canais (mono/L/R) -> equalizador -> compressor -> distorção -> reverberação -> volume */
export class Chain {
  out: GainNode; pre: GainNode; gr = 0; sig = ''; comp: AudioWorkletNode | null = null; bands: BiquadFilterNode[] = []; an: AnalyserNode | null = null; last = '';
  chR: Wet | null = null; ds: Wet | null = null; rv: Wet | null = null; rvFrom: AudioNode | null = null; hold: any = null; livePlay = false;
  constructor(public ctx: BaseAudioContext, public src: AudioNode, dest: AudioNode, public live: boolean) {
    this.pre = ctx.createGain(); this.pre.channelCount = 2; this.pre.channelCountMode = 'explicit'; this.src.connect(this.pre);
    this.out = ctx.createGain(); this.out.channelCount = 2; this.out.channelCountMode = 'explicit'; this.out.connect(dest);
    if (live) { this.an = ctx.createAnalyser(); this.an.fftSize = 4096; this.an.smoothingTimeConstant = .8 }
  }
  /** troca os atrasos da sala por novos, sem mexer no equalizador. Um salto ou o play depois da pausa não solta a cauda antiga. */
  flush() {
    if (!this.rv || !this.rvFrom) return;
    this.rvFrom.disconnect(this.rv.input); this.rv.output.disconnect(this.out); this.rv.disconnect();
    this.rv = makeRev(this.ctx); if (this.hold) this.rv.tune(this.hold);
    this.rvFrom.connect(this.rv.input); this.rv.output.connect(this.out);
  }
  set(p: any, worklet = true) {
    const on = fxOn(p), cm = p.chMode === 'mono' || p.chMode === 'left' || p.chMode === 'right' ? p.chMode : '';
    const key = JSON.stringify([cm, p.eqOn, p.cOn, worklet, on.ds, on.rv, ...Object.keys(EQ_DEF).map(k => p[k]), ...Object.keys(COMP_DEF).map(k => p[k]), ...Object.keys(REV_DEF).map(k => p[k]), ...Object.keys(DIST_DEF).map(k => p[k])]);
    if (key === this.last) return; this.last = key;
    const act = activeBands(p), cOn = !!(p.cOn && worklet), rvLive = !!(on.rv && worklet), sig = cm + '|' + act.map(d => d[1]).join() + '|' + cOn + '|' + on.ds + '|' + rvLive;
    if (sig !== this.sig) { // só religa os nós quando muda quem está ligado, para não estalar ao arrastar
      this.sig = sig; this.pre.disconnect(); this.chR?.disconnect(); this.chR = null; for (const b of this.bands) b.disconnect(); this.comp?.disconnect();
      this.ds?.disconnect(); this.rv?.disconnect(); this.ds = null; this.rv = null; this.rvFrom = null;
      this.bands = act.map(() => this.ctx.createBiquadFilter()); this.gr = 0;
      if (cm) this.chR = makeChRouter(this.ctx, cm);
      if (cOn && !this.comp) { this.comp = new AudioWorkletNode(this.ctx, 'compressor', { outputChannelCount: [2], processorOptions: compP(p, this.live) }); this.comp.port.onmessage = e => { this.gr = e.data[0] } }
      if (on.ds) this.ds = makeDist(this.ctx);
      if (rvLive) this.rv = makeRev(this.ctx);
      let n: AudioNode = this.pre;
      if (this.chR) { n.connect(this.chR.input); n = this.chR.output }
      for (const b of this.bands) { n.connect(b); n = b }
      if (this.an) n.connect(this.an);
      if (cOn) { n.connect(this.comp!); n = this.comp! }
      if (this.ds) { n.connect(this.ds.input); n = this.ds.output }
      if (this.rv) { this.rv.tune(p); this.rvFrom = n; n.connect(this.rv.input); n = this.rv.output } // atraso e retorno estáveis antes do som entrar
      n.connect(this.out);
    }
    act.forEach((d, i) => setBand(this.bands[i], d, p));
    this.hold = p; this.ds?.tune(p); this.rv?.tune(p);
    if (this.live) this.comp?.port.postMessage(compP(p, true));
  }
}

/** liga os elementos da prévia a um barramento só, para o medidor ouvir a mix final */
export class Rig {
  ctx: AudioContext | null = null; ok = false; chains = new WeakMap<HTMLMediaElement, Chain>();
  /** cala a prévia inteira, sem mexer no projeto: gravação de narração */
  private hush = false; get quiet() { return this.hush } set quiet(v: boolean) { this.hush = v; if (this.master) this.master.gain.value = v ? 0 : 1 }
  /** limitador da mixagem, antes do medidor. cut: quanto ele está segurando agora, em dB */ private lim: AudioWorkletNode | null = null; private mst = ''; cut = 0;
  setMaster(m?: Master) { const s = m?.on ? `${m.gain}|${m.ceil}` : ''; if (s === this.mst) return; this.mst = s; this.cut = 0; this.tellMaster() }
  private tellMaster() { const [g, c] = this.mst.split('|'); this.lim?.port.postMessage(this.mst ? { on: true, gain: dB(+g), ceil: dB(+c) } : { on: false }) }
  master: GainNode | null = null; meter: AudioWorkletNode | null = null;
  /** pico e retenção lineares da mix; clipTill é o instante em que a lâmpada apaga */
  peak = 0; hold = 0; clipTill = 0; heard = 0; mixAt = 0;
  /** cria o contexto e o barramento na primeira reprodução. O medidor entra quando o módulo carrega */
  private arm() {
    if (this.ctx) return;
    const ctx = this.ctx = new AudioContext({ sampleRate: RATE, latencyHint: 'interactive' });
    const master = ctx.createGain(); master.gain.value = this.hush ? 0 : 1; master.channelCount = 2; master.channelCountMode = 'explicit';
    master.connect(ctx.destination); this.master = master;
    loadWorklet(ctx).then(() => {
      this.ok = true; if (this.meter || this.ctx !== ctx) return;
      try {
        const node = new AudioWorkletNode(ctx, 'meter', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit' });
        node.port.onmessage = (e: MessageEvent) => {
          const pk = +e.data?.[0] || 0, now = performance.now();
          this.peak = pk; this.heard = now; if (pk > this.hold) this.hold = pk; if (e.data?.[1]) this.clipTill = now + 1500;
        };
        const lim = new AudioWorkletNode(ctx, 'master', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit' });
        lim.port.onmessage = (e: MessageEvent) => { this.cut = -20 * Math.log10(Math.max(1e-4, +e.data || 1)) };
        master.disconnect(); master.connect(lim); lim.connect(node); node.connect(ctx.destination); this.lim = lim; this.meter = node; this.tellMaster();
      } catch (e) {
        note(e, 'AUD-003'); // o medidor não entrou: devolve o barramento para a saída, senão a prévia fica muda
        try { master.disconnect(); master.connect(ctx.destination) } catch { /* a saída já estava ligada, ou o contexto fechou */ }
      }
    }, e => note(e, 'AUD-003'));
  }
  /** devolve true se o som deste elemento passa pelo barramento. O elemento capturado fica no grafo para sempre.
   * `pre` é o fade na entrada da sala; `vol` é o ganho de saída. `jump` esvazia a sala num salto grande. */
  sync(m: HTMLMediaElement, c: Clip, vol: number, playing: boolean, pre = 1, jump = false): boolean {
    let ch = this.chains.get(m);
    if (!ch) {
      if (!playing) return false; // sem contexto enquanto nada toca
      this.arm(); if (!this.ctx || !this.master) return false;
      ch = new Chain(this.ctx, this.ctx.createMediaElementSource(m), this.master, true); this.chains.set(m, ch);
      ch.pre.gain.value = pre; ch.out.gain.value = vol;
    }
    if (playing && this.ctx!.state === 'suspended') this.ctx!.resume().catch(e => note(e, 'AUD-004'));
    ch.set(c.p, this.ok);
    if ((jump || (playing && !ch.livePlay)) && fxOn(c.p).rv) ch.flush();
    ch.livePlay = playing;
    const now = this.ctx!.currentTime, gPre = playing ? pre : 0, gOut = playing ? vol : 0;
    ch.pre.gain.setTargetAtTime(gPre, now, playing ? .008 : .012);
    ch.out.gain.setTargetAtTime(gOut, now, playing ? .008 : .012);
    m.volume = 1; m.muted = false; return true;
  }
  /** pico da mix para a barra. A retenção desce até o pico; sem notícia nova, o pico zera */
  mix() {
    const now = performance.now(), dt = this.mixAt ? Math.min(.25, (now - this.mixAt) / 1000) : 0; this.mixAt = now;
    if (!this.heard || now - this.heard > 120) this.peak = 0;
    this.hold = this.peak + (this.hold - this.peak) * Math.exp(-dt / .85);
    return { peak: this.peak, hold: this.hold, clip: now < this.clipTill };
  }
  of(m?: HTMLMediaElement) { return m ? this.chains.get(m) : undefined }
  drop(m: HTMLMediaElement) { this.chains.get(m)?.out.disconnect() }
}

/** reamostra áudio estéreo 48 kHz seguindo uma rampa de velocidade `srcAt(c, lt)`.
 *  Com `vari`: variação de tom contínua (Catmull-Rom 4 pontos). Sem `vari`: mantém o tom via WSOLA com janela de Hann. */
export function resampleRamp(src: Float32Array, src0: number, len: number, t0: number, c: Clip, vari: boolean): Float32Array {
  const out = new Float32Array(len * 2), nSrc = src.length >> 1;
  if (nSrc < 2 || len <= 0) return out;
  if (vari) {
    const STR = 64, nTbl = Math.ceil(len / STR) + 1, tbl = new Float64Array(nTbl);
    for (let k = 0; k < nTbl; k++) tbl[k] = (srcAt(c, t0 + k * STR / RATE) - src0) * RATE;
    for (let i = 0; i < len; i++) {
      const q = i >> 6, f = (i & 63) / STR, pos = tbl[q] + (tbl[q + 1] - tbl[q]) * f;
      if (pos < 0 || pos >= nSrc - 1) continue;
      const idx = Math.floor(pos), u = pos - idx;
      const i0 = Math.max(0, idx - 1) * 2, i1 = idx * 2, i2 = Math.min(nSrc - 1, idx + 1) * 2, i3 = Math.min(nSrc - 1, idx + 2) * 2;
      for (let ch = 0; ch < 2; ch++) {
        const y0 = src[i0 + ch], y1 = src[i1 + ch], y2 = src[i2 + ch], y3 = src[i3 + ch];
        const c1 = .5 * (y2 - y0), c2 = y0 - 2.5 * y1 + 2 * y2 - .5 * y3, c3 = .5 * (y3 - y0) + 1.5 * (y1 - y2);
        out[i * 2 + ch] = ((c3 * u + c2) * u + c1) * u + y1;
      }
    }
    return out;
  }
  // WSOLA com janela de Hann (75% de sobreposição) para manter o tom sem efeito metálico
  const W = 2048, Hs = 512, SRCH = 128, win = new Float32Array(W), wSum = new Float32Array(len);
  for (let k = 0; k < W; k++) win[k] = .5 * (1 - Math.cos(2 * Math.PI * k / W));
  let prevIn = -1;
  for (let outPos = 0; outPos < len; outPos += Hs) {
    const ideal = Math.round((srcAt(c, t0 + (outPos + W * .5) / RATE) - src0) * RATE - W * .5);
    let inPos = ideal;
    if (prevIn >= 0) {
      const nat = prevIn + Hs;
      if (Math.abs(ideal - nat) <= 2) {
        inPos = nat;
      } else if (nat >= 0 && nat + Hs < nSrc) {
        let best = 0, bestScore = -1e30;
        for (let d = -SRCH; d <= SRCH; d += 2) {
          const cand = ideal + d;
          if (cand < 0 || cand + Hs >= nSrc) continue;
          let dot = 0, eA = 0, eB = 0;
          for (let k = 0; k < Hs; k += 8) {
            const a = src[(nat + k) * 2] + src[(nat + k) * 2 + 1];
            const b = src[(cand + k) * 2] + src[(cand + k) * 2 + 1];
            dot += a * b; eA += a * a; eB += b * b;
          }
          const score = dot / (Math.sqrt(eA * eB) + 1e-9);
          if (score > bestScore) { bestScore = score; best = d }
        }
        inPos = ideal + best;
      }
    }
    prevIn = inPos;
    const k0 = Math.max(0, -inPos), k1 = Math.min(W, len - outPos, nSrc - inPos);
    for (let k = k0; k < k1; k++) {
      const w = win[k], oi = (outPos + k) * 2, ii = (inPos + k) * 2;
      out[oi] += src[ii] * w; out[oi + 1] += src[ii + 1] * w; wSum[outPos + k] += w;
    }
  }
  for (let i = 0; i < len; i++) if (wSum[i] > 1e-6) { const inv = 1 / wSum[i]; out[i * 2] *= inv; out[i * 2 + 1] *= inv }
  return out;
}

/**
 * Processa o som de um clipe inteiro. getPcm devolve estéreo intercalado a 48 kHz; put recebe o resultado em ordem.
 * Vai em blocos de 5 minutos; cada bloco começa 3 s antes para os filtros e o compressor já chegarem estabilizados.
 * Com velocidade, o ajuste de tempo não cai igual em dois blocos: 20 ms de passagem entre um e outro evitam o estalo.
 */
export async function bake(c: Clip, getPcm: (at: number, dur: number, speed: number, vari: boolean) => Promise<Float32Array>, put: (b: Float32Array) => Promise<unknown>, P?: Project) {
  const [, sb] = span(c), heard = fxTail(c) > 0 ? Math.min(c.dur, Math.max(0, sb - c.start)) : c.dur, extra = fxTail(c), ramped = hasRamp(c);
  const cf = audioCrossfades(P, c);
  const N = Math.round((heard + extra) * RATE), BLOCK = 300 * RATE, PRE = 3 * RATE, X = !ramped && rate(c) === 1 ? 0 : RATE / 50, rv = fxOn(c.p).rv;
  let over: Float32Array | null = null;
  for (let s = 0; s < N; s += BLOCK) {
    const n = Math.min(BLOCK, N - s), pre = Math.min(s, PRE), more = Math.min(X, N - s - n), len = n + pre + more, t0 = (s - pre) / RATE;
    const ctx = new OfflineAudioContext(2, len, RATE); await loadWorklet(ctx);
    let pcm: Float32Array;
    if (ramped) {
      const s0 = Math.max(0, srcAt(c, t0) - .1), s1 = srcAt(c, t0 + len / RATE) + .15;
      const raw = await getPcm(s0, Math.max(.05, s1 - s0), 1, false);
      pcm = resampleRamp(raw, s0, len, t0, c, !!c.p.vari);
    } else {
      pcm = await getPcm(srcAt(c, t0), len / RATE, rate(c), !!c.p.vari);
    }
    const buf = ctx.createBuffer(2, len, RATE);
    const cutAt = Math.round((heard - t0) * RATE);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch), m = Math.min(len, pcm.length >> 1);
      for (let i = 0; i < m; i++) d[i] = extra > 0 && i >= cutAt ? 0 : pcm[i * 2 + ch]; // a cauda é sala, não mais arquivo
    }
    const src = ctx.createBufferSource(); src.buffer = buf;
    const C = new Chain(ctx, src, ctx.destination, false); C.set(c.p);
    {
      const k = Math.max(2, Math.round(len / RATE * 200) + 1), cv = new Float32Array(k), pv = new Float32Array(k);
      for (let i = 0; i < k; i++) {
        const lt = t0 + i / (k - 1) * len / RATE, gt = c.start + lt, cfg = crossfadeGain(cf, lt, c.dur);
        if (rv) { pv[i] = lt < 0 ? 1 : lt >= heard ? 0 : fadeAt(c, lt) * cfg; cv[i] = gainHold(c, c.start + Math.min(Math.max(lt, 0), Math.max(0, heard - 1e-4))) }
        else { pv[i] = 1; cv[i] = gain(c, gt) * cfg }
        if (!isFinite(pv[i])) pv[i] = 0; if (!isFinite(cv[i])) cv[i] = 0;
      }
      if (rv) C.pre.gain.setValueCurveAtTime(pv, 0, len / RATE);
      C.out.gain.setValueCurveAtTime(cv, 0, len / RATE);
    }
    src.start(); const r = await ctx.startRendering(), a = r.getChannelData(0), b = r.getChannelData(1), o = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { o[i * 2] = a[i + pre]; o[i * 2 + 1] = b[i + pre] }
    if (over) for (let i = 0; i < Math.min(over.length, o.length); i++) { const u = (i >> 1) / (over.length >> 1); o[i] = over[i] * (1 - u) + o[i] * u }
    over = more ? new Float32Array(more * 2) : null; if (over) for (let i = 0; i < more; i++) { over[i * 2] = a[i + pre + n]; over[i * 2 + 1] = b[i + pre + n] }
    await put(o);
  }
}
