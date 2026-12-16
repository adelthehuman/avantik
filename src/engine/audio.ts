// Tratamento de som: equalizador e compressor. O mesmo grafo Web Audio roda na prévia (ao vivo)
// e na exportação (OfflineAudioContext), então o que se ouve no editor é o que sai no arquivo.
import type { Clip } from './model';
import { kv, EQ_DEF, COMP_DEF, rate, srcAt } from './model';
import { note } from '../errors';

export const RATE = 48000;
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
/** o clipe precisa passar pelo processador na exportação? */
export const needsFx = (c: Clip) => !!(c.p.eqOn || c.p.cOn || c.kf.vol?.length);

export function volumeAt(c: Clip, lt: number) {
  let v = kv(c, 'vol', lt);
  if (c.p.fi > 0 && lt < c.p.fi) v *= Math.max(0, lt) / c.p.fi;
  if (c.p.fo > 0 && lt > c.dur - c.p.fo) v *= Math.max(0, (c.dur - lt) / c.p.fo);
  return v;
}
/** volume no instante t da timeline, já com o dos aninhados em volta */
export function gain(c: Clip, t: number) { let v = 1; for (let u: Clip | undefined = c; u; u = u.up) v *= u.p.mute ? 0 : volumeAt(u, t - u.start); return v }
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
if(p.live&&(this.n+=L.length)>1600){this.port.postMessage([this.mx,this.pk]);this.n=0;this.mx=0;this.pk=0}return true}});`;
const loaded = new WeakMap<BaseAudioContext, Promise<void>>();
export function loadWorklet(ctx: BaseAudioContext) {
  let p = loaded.get(ctx);
  if (!p) { const u = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' })); p = ctx.audioWorklet.addModule(u); loaded.set(ctx, p); p.finally(() => URL.revokeObjectURL(u)).catch(() => { }) } // quem chamou recebe o erro em p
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

/** entrada -> equalizador -> compressor -> volume */
export class Chain {
  out: GainNode; gr = 0; sig = ''; comp: AudioWorkletNode | null = null; bands: BiquadFilterNode[] = []; an: AnalyserNode | null = null; last = '';
  constructor(public ctx: BaseAudioContext, public src: AudioNode, dest: AudioNode, public live: boolean) {
    this.out = ctx.createGain(); this.out.channelCount = 2; this.out.channelCountMode = 'explicit'; this.out.connect(dest);
    if (live) { this.an = ctx.createAnalyser(); this.an.fftSize = 4096; this.an.smoothingTimeConstant = .8 }
  }
  set(p: any, worklet = true) {
    const key = JSON.stringify([p.eqOn, p.cOn, worklet, ...Object.keys(EQ_DEF).map(k => p[k]), ...Object.keys(COMP_DEF).map(k => p[k])]);
    if (key === this.last) return; this.last = key;
    const act = activeBands(p), cOn = p.cOn && worklet, sig = act.map(d => d[1]).join() + '|' + cOn;
    if (sig !== this.sig) { // só religa os nós quando muda quem está ligado, para não estalar ao arrastar
      this.sig = sig; this.src.disconnect(); for (const b of this.bands) b.disconnect(); this.comp?.disconnect();
      this.bands = act.map(() => this.ctx.createBiquadFilter()); this.gr = 0;
      if (cOn && !this.comp) { this.comp = new AudioWorkletNode(this.ctx, 'compressor', { outputChannelCount: [2], processorOptions: compP(p, this.live) }); this.comp.port.onmessage = e => { this.gr = e.data[0] } }
      let n: AudioNode = this.src; for (const b of this.bands) { n.connect(b); n = b }
      if (this.an) n.connect(this.an);
      if (cOn) { n.connect(this.comp!); n = this.comp! }
      n.connect(this.out);
    }
    act.forEach((d, i) => setBand(this.bands[i], d, p));
    if (this.live) this.comp?.port.postMessage(compP(p, true));
  }
}

/** liga os elementos de áudio e vídeo da prévia ao grafo, só quando o clipe precisa */
export class Rig {
  ctx: AudioContext | null = null; ok = false; chains = new WeakMap<HTMLMediaElement, Chain>();
  /** devolve true se o som deste elemento passa por aqui */
  sync(m: HTMLMediaElement, c: Clip, vol: number, playing: boolean): boolean {
    let ch = this.chains.get(m);
    if (!ch) {
      if (!playing || !(needsFx(c) || vol > 1)) return false;
      if (!this.ctx) { this.ctx = new AudioContext({ sampleRate: RATE, latencyHint: 'interactive' }); loadWorklet(this.ctx).then(() => { this.ok = true }, e => { note(e, 'AUD-003') }) }
      ch = new Chain(this.ctx, this.ctx.createMediaElementSource(m), this.ctx.destination, true); this.chains.set(m, ch); ch.out.gain.value = vol;
    }
    if (playing && this.ctx!.state === 'suspended') this.ctx!.resume().catch(e => note(e, 'AUD-004'));
    ch.set(c.p, this.ok); ch.out.gain.setTargetAtTime(vol, this.ctx!.currentTime, .008);
    m.volume = 1; m.muted = false; return true;
  }
  of(m?: HTMLMediaElement) { return m ? this.chains.get(m) : undefined }
  drop(m: HTMLMediaElement) { this.chains.get(m)?.out.disconnect() }
}

/**
 * Processa o som de um clipe inteiro. getPcm devolve estéreo intercalado a 48 kHz; put recebe o resultado em ordem.
 * Vai em blocos de 5 minutos; cada bloco começa 3 s antes para os filtros e o compressor já chegarem estabilizados.
 * Com velocidade, o ajuste de tempo não cai igual em dois blocos: 20 ms de passagem entre um e outro evitam o estalo.
 */
export async function bake(c: Clip, getPcm: (at: number, dur: number, speed: number, vari: boolean) => Promise<Float32Array>, put: (b: Float32Array) => Promise<unknown>) {
  const N = Math.round(c.dur * RATE), BLOCK = 300 * RATE, PRE = 3 * RATE, X = rate(c) === 1 ? 0 : RATE / 50; let tail: Float32Array | null = null;
  for (let s = 0; s < N; s += BLOCK) {
    const n = Math.min(BLOCK, N - s), pre = Math.min(s, PRE), more = Math.min(X, N - s - n), len = n + pre + more, t0 = (s - pre) / RATE;
    const ctx = new OfflineAudioContext(2, len, RATE); await loadWorklet(ctx);
    const pcm = await getPcm(srcAt(c, t0), len / RATE, rate(c), !!c.p.vari), buf = ctx.createBuffer(2, len, RATE);
    for (let ch = 0; ch < 2; ch++) { const d = buf.getChannelData(ch), m = Math.min(len, pcm.length >> 1); for (let i = 0; i < m; i++) d[i] = pcm[i * 2 + ch] }
    const src = ctx.createBufferSource(); src.buffer = buf;
    const C = new Chain(ctx, src, ctx.destination, false); C.set(c.p);
    { const k = Math.max(2, Math.round(len / RATE * 200) + 1), cv = new Float32Array(k); for (let i = 0; i < k; i++) cv[i] = gain(c, c.start + t0 + i / (k - 1) * len / RATE); C.out.gain.setValueCurveAtTime(cv, 0, len / RATE) }
    src.start(); const r = await ctx.startRendering(), a = r.getChannelData(0), b = r.getChannelData(1), o = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { o[i * 2] = a[i + pre]; o[i * 2 + 1] = b[i + pre] }
    if (tail) for (let i = 0; i < Math.min(tail.length, o.length); i++) { const u = (i >> 1) / (tail.length >> 1); o[i] = tail[i] * (1 - u) + o[i] * u }
    tail = more ? new Float32Array(more * 2) : null; if (tail) for (let i = 0; i < more; i++) { tail[i * 2] = a[i + pre + n]; tail[i * 2 + 1] = b[i + pre + n] }
    await put(o);
  }
}
