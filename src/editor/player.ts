// Prévia de vídeo em tempo real: decodifica o arquivo original na placa (WebCodecs), aplica a cor no shader
// e entrega cada quadro no canvas do clipe. O tempo quem manda é a timeline.
import type { Clip } from '../engine/model';
import { clamp, hasRamp, rate, speedAt } from '../engine/model';
import { Painter, Cube, isGraded, gradeAt } from '../engine/grade';
import { drawSteady, Fix } from '../engine/stab';
import { punchMatte } from '../engine/matte';

export interface Vid { path: string; codec: string; desc: Uint8Array; off: Float64Array; size: Uint32Array; pts: Float64Array; key: Uint8Array; sw: number; sh: number; w: number; h: number; rot: number; hdr: '' | 'hlg' | 'pq'; deep: boolean; space: VideoColorSpaceInit }
export const config = (v: Vid): VideoDecoderConfig => ({ codec: v.codec, description: v.desc as any, codedWidth: v.sw, codedHeight: v.sh, colorSpace: v.space });
type Read = (path: string, off: number, len: number) => Promise<Uint8Array>;

/** um ponto de leitura dentro de um vídeo */
class Source {
  cur: VideoFrame | null = null; curP = -1; drops = 0; dead = false;
  private N: number; private pres: Uint32Array; private order: Uint32Array; private pp: Float64Array; private dec: VideoDecoder | null = null;
  private frames: VideoFrame[] = []; private flying = new Set<number>(); private next = 0; private alive = false; private flushing = false; private epoch = 0;
  private goal = -1; private met = true; private pend = -1; private playing = false; /** arrastando o cursor: mostra o quadro completo mais perto antes do exato */ private skim = false; private peeked = false;
  private ranges: { a: number; b: number; off: number; d: Uint8Array }[] = []; private loading = new Set<number>();
  constructor(public v: Vid, private read: Read, private shown: () => void, private fail: (e: unknown) => void) {
    const N = this.N = v.size.length, o = Array.from({ length: N }, (_, i) => i).sort((a, b) => v.pts[a] - v.pts[b] || a - b);
    this.order = Uint32Array.from(o); this.pres = new Uint32Array(N); o.forEach((s, p) => this.pres[s] = p); this.pp = Float64Array.from(o, s => v.pts[s]);
  }
  /** instante do quadro mostrado, em segundos do arquivo */ time() { return this.curP >= 0 ? this.pp[this.curP] : 0 }
  /** quadro que está na tela no tempo t: o último que já começou */
  at(t: number) { let lo = 0, hi = this.N - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (this.pp[m] <= t + .0015) lo = m; else hi = m - 1 } return lo }
  private keyOf(w: number) { let k = this.order[w]; while (k > 0 && !(this.v.key[k] && this.pres[k] <= w)) k--; return k }
  private restarts(w: number) { const s = this.order[w]; return !this.alive || this.flushing && !this.flying.has(w) || (s < this.next && !this.flying.has(w)) || this.keyOf(w) > this.next }
  want(t: number, playing: boolean, skim = false) {
    if (this.dead) return; const w = this.at(t); this.playing = playing; this.skim = skim && !playing;
    if (w === this.curP) { this.goal = w; this.met = true; this.pend = -1; this.pump(); return }
    let hit: VideoFrame | null = null;
    if (w > this.curP || this.frames.some(f => f.timestamp === w)) while (this.frames.length && this.frames[0].timestamp <= w) { if (hit) { hit.close(); this.drops++ } hit = this.frames.shift()! }
    if (hit) { const p = hit.timestamp; this.show(hit); if (p === w) { this.goal = w; this.met = true; this.pend = -1; this.pump(); return } }
    if (w === this.goal && !this.met) { this.pend = -1; this.pump(); return }
    if (this.restarts(w)) {
      if (!this.met && this.alive && !(this.skim && this.peeked)) { this.pend = w; this.pump(); return } // termina o salto em andamento antes de começar outro: arrastar mostra quadros no caminho. Se ele já mostrou o quadro completo mais perto, pode ser largado
      this.restart(w);
    }
    this.goal = w; this.met = false; this.pend = -1; this.pump();
  }
  private restart(w: number) {
    for (const f of this.frames) f.close(); this.frames = []; this.flying.clear(); this.flushing = false; this.peeked = false; this.next = this.keyOf(w); this.epoch++;
    try {
      if (!this.dec || this.dec.state === 'closed') { this.dec = new VideoDecoder({ output: f => this.out(f), error: e => this.die(e) }); this.dec.addEventListener('dequeue', () => this.pump()) } else this.dec.reset();
      this.dec.configure(config(this.v)); this.alive = true;
    } catch (e: any) { this.die(e) }
  }
  /** o cursor já passou deste clipe: larga o salto pela metade, para a placa cuidar só do que aparece */
  drop() { if (this.dead || this.met || !this.alive || !this.dec || this.dec.state !== 'configured') return; this.epoch++; this.dec.reset(); this.alive = false; this.flushing = false; this.flying.clear(); this.met = true; this.goal = this.pend = -1 }
  private show(f: VideoFrame) { this.cur?.close(); this.cur = f; this.curP = f.timestamp; this.shown() }
  private out(f: VideoFrame) {
    const p = f.timestamp; for (const q of this.flying) if (q <= p) this.flying.delete(q);
    if (!this.met) {
      if (p < this.goal) this.peek(f); // quadros entre o anterior completo e o alvo do salto
      else { this.met = true; this.show(f); if (this.pend >= 0) { const w = this.pend; this.pend = -1; if (w !== p) { if (this.restarts(w)) this.restart(w); this.goal = w; this.met = false } } }
    } else this.frames.push(f);
    this.pump();
  }
  /** no caminho de um salto. Arrastando, o primeiro quadro já aparece, se estiver mais perto do alvo do que o da tela: num arquivo com um quadro completo a cada segundo ou dois,
   *  quase todo o tempo iria para quadros que ninguém vê. Num arraste lento para trás o da tela está mais perto, e nada pisca */
  private peek(f: VideoFrame) {
    const p = f.timestamp, goal = this.pend >= 0 ? this.pend : this.goal;
    if (!this.skim || this.peeked || (this.curP >= 0 && Math.abs(this.pp[p] - this.pp[goal]) >= Math.abs(this.pp[this.curP] - this.pp[goal]))) return f.close();
    this.peeked = true; this.show(f); if (this.pend < 0) return;
    const w = this.pend; this.pend = -1; if (this.restarts(w)) this.restart(w); this.goal = w;
  }
  private bytes(i: number) {
    const o = this.v.off[i], n = this.v.size[i], r = this.ranges.find(r => o >= r.off && o + n <= r.off + r.d.length);
    if (r) { const last = r.b; if (last + 1 < this.N && i > r.a + (r.b - r.a) * .5) this.load(last + 1); return r.d.subarray(o - r.off, o - r.off + n) }
    this.load(i); return null;
  }
  private load(i: number) {
    const { off, size } = this.v, o = off[i]; if (this.ranges.some(r => o >= r.off && o + size[i] <= r.off + r.d.length) || this.loading.has(i)) return;
    let b = i; while (b + 1 < this.N && off[b + 1] >= off[b] && off[b + 1] + size[b + 1] - o < 3e6) b++;
    this.loading.add(i); this.read(this.v.path, o, off[b] + size[b] - o).then(d => { this.loading.delete(i); if (this.dead) return; this.ranges.push({ a: i, b, off: o, d }); if (this.ranges.length > 6) this.ranges.shift(); this.pump() }, e => this.die(e));
  }
  private pump() {
    const d = this.dec; if (!this.alive || !d || d.state !== 'configured' || this.flushing) return;
    while (this.next < this.N && d.decodeQueueSize < 6 && (!this.met || (this.playing && this.frames.length + this.flying.size < 10))) {
      const b = this.bytes(this.next); if (!b) return; const p = this.pres[this.next];
      try { d.decode(new EncodedVideoChunk({ type: this.v.key[this.next] ? 'key' : 'delta', timestamp: p, data: b as any })) } catch (e: any) { return this.die(e) }
      this.flying.add(p); this.next++;
    }
    if (this.next >= this.N && this.flying.size) { // fim do arquivo: solta os últimos quadros
      this.flushing = true; const ep = this.epoch; d.flush().then(() => { if (ep !== this.epoch) return; this.alive = false; this.flushing = false; this.flying.clear(); if (!this.met) { this.met = true; if (this.pend >= 0) { const w = this.pend; this.pend = -1; this.restart(w); this.goal = w; this.met = false; this.pump() } } }, () => { }); // interrompido por um salto; erro de verdade chega em die
    }
  }
  private die(e: unknown) { if (this.dead) return; this.close(); this.fail(e) }
  close() { this.dead = true; for (const f of this.frames) f.close(); this.frames = []; this.cur?.close(); this.cur = null; try { this.dec?.close() } catch { /* depois de um erro o decodificador já se fechou */ } this.ranges = [] }
}

export interface VItem { c: Clip; cv: HTMLCanvasElement; media?: HTMLMediaElement; img?: HTMLImageElement; t: number; lt: number; show: boolean; w: number; h: number; after?: () => void }
/** máscara já na memória. undefined quer dizer que ainda está a caminho: o quadro antigo fica */
export interface MattePx { w: number; h: number; px: Uint8Array; i: number }
interface Host { vid(mediaId: string): Vid | null; /** correção da estabilização para o quadro de `src` segundos */ steady(c: Clip, src: number): Fix | null; lut(id: string): Cube | null; hdrLut(k: 'hlg' | 'pq'): Cube | null; read: Read; fail(mediaId: string, e: unknown): void; flow?(c: Clip): { vid: Vid; t0: number } | null; matte(c: Clip, srcTime: number, playing: boolean): MattePx | null | undefined }
interface St { it: VItem; /** começo do arquivo que está sendo lido, no tempo da mídia (fluxo óptico) */ t0: number; src?: Source; vid?: Vid; sig: string; used: number; off: number; hook?: HTMLMediaElement }
const STEPS = [.1, .15, .2, .25, .33, .42, .5, .6, .75, 1];

export class VideoHost {
  view = 1; /** qualidade da prévia: teto do tamanho desenhado, em partes do quadro do projeto (1, 1/2, 1/4) */ cap = 1; /** o cursor está sendo arrastado */ skim = false; /** velocidade da timeline na prévia, para a folga do som não disparar saltos em 2× */ clock = 1; painter = new Painter(); private playing = false; private hold: OffscreenCanvas | null = null; private st = new Map<string, St>();
  constructor(private H: Host) { setInterval(() => { const n = performance.now(); for (const [id, s] of this.st) if (n - s.used > 2500 && !s.it.cv.isConnected) { s.src?.close(); this.st.delete(id) } else if (n - s.used > 2500 && s.src && !s.it.show) { s.src.close(); s.src = undefined } }, 1000) }
  rt(id: string | null) { return !!id && !!this.H.vid(id) }
  sync(items: VItem[], playing: boolean) {
    this.playing = playing; const now = performance.now(), on = new Set(items.map(i => i.c.id));
    for (const [id, s] of this.st) if (!on.has(id)) { s.it.show = false; if (this.skim) s.src?.drop() }
    for (const it of items) {
      let s = this.st.get(it.c.id); if (!s) this.st.set(it.c.id, s = { it, t0: 0, sig: '', used: now, off: 0 });
      if (s.it.cv !== it.cv) s.sig = ''; s.it = it; s.used = now;
      if (it.img) { this.paint(s); continue }
      const fl = it.c.p.optFlow && (rate(it.c) < 1 - 1e-3 || hasRamp(it.c)) ? this.H.flow?.(it.c) : null;
      const v = fl?.vid || this.H.vid(it.c.media || '');
      if (!v) { // formatos que só o elemento de vídeo toca (WebM com transparência): usa o quadro atual dele. Sem índice, um leitor antigo não pode falhar em cima da mídia nova
        if (s.src) { s.src.close(); s.src = undefined; s.vid = undefined; s.sig = '' }
        const m = it.media as HTMLVideoElement; if (m && s.hook !== m) { s.hook = m; const S = s; for (const ev of ['seeked', 'loadeddata']) m.addEventListener(ev, () => { S.sig = ''; this.paint(S) }) }
        this.paint(s); continue;
      }
      if (s.vid !== v || !s.src || s.src.dead) { if (s.src?.dead && s.vid === v) continue; s.src?.close(); s.vid = v; s.sig = ''; const S = s, id = it.c.media!; s.src = new Source(v, this.H.read, () => this.paint(S), e => this.H.fail(id, e)) }
      // o som tem relógio próprio: a imagem acompanha o som do clipe para a fala não descolar (nunca em quadro congelado)
      let t = it.t; const m = it.media;
      if (!it.c.p.freeze && playing && it.show && m && !m.paused && m.readyState > 2) { const d = m.currentTime - it.t; if (Math.abs(d) < .25 * Math.max(1, speedAt(it.c, it.lt) * this.clock)) s.off += (d - s.off) * .08; t += s.off } else s.off = 0;
      s.t0 = fl?.t0 || 0; s.src.want(Math.max(0, t - s.t0), playing && !it.c.p.freeze, this.skim); this.paint(s);
    }
  }
  /** encerra decodificadores e descarta os quadros do projeto anterior */
  reset() { for (const s of this.st.values()) s.src?.close(); this.st.clear(); this.hold = null; this.playing = false }
  /** redesenha tudo (LUT carregado, tamanho da janela) */
  repaint() { for (const s of this.st.values()) { s.sig = ''; this.paint(s) } }
  /** pinta o quadro mostrado como sai do arquivo: só a conversão de HDR, sem cor, máscara nem estabilização. null: o quadro da playhead ainda não chegou */
  async plain(c: Clip, img?: HTMLImageElement): Promise<ImageData | null> {
    for (let n = 0; n < 60; n++) {
      let src: any = null, sw = 0, sh = 0, W = 0, H = 0, rot = 0, hdr: Vid['hdr'] = '', deep = false; const s = img ? undefined : this.st.get(c.id);
      if (img) { if (img.complete && img.naturalWidth) { src = img; sw = W = img.naturalWidth; sh = H = img.naturalHeight } }
      else if (s?.vid && s.src?.cur) { const v = s.vid, late = Math.max(0, s.it.t - s.t0) - s.src.time(); if (late > -.02 && late < .12) { src = s.src.cur; sw = v.sw; sh = v.sh; W = v.w; H = v.h; rot = v.rot; hdr = v.hdr; deep = v.deep } }
      else if (s && !s.vid && s.it.media?.tagName === 'VIDEO') { const m = s.it.media as HTMLVideoElement; if (m.readyState > 1 && m.videoWidth && !m.seeking) { src = m; sw = W = m.videoWidth; sh = H = m.videoHeight } }
      const hl = hdr ? this.H.hdrLut(hdr) : null;
      if (src && (!hdr || hl)) {
        const k = Math.min(1, 3840 / Math.max(W, H)), w = Math.max(2, Math.round(W * k)), h = Math.max(2, Math.round(H * k)), b = this.painter.paint(src, { w, h, sw, sh, rot, hdr, hdrLut: hl, grade: null, deep });
        if (b) { const x = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!; x.drawImage(b, 0, 0); b.close(); return x.getImageData(0, 0, w, h) }
      }
      await new Promise(r => setTimeout(r, 50));
    }
    return null;
  }
  private paint(s: St) {
    const { it } = s, c = it.c; if (!it.show) return;
    let src: any, sw = 0, sh = 0, W = 0, H = 0, rot = 0, hdr: Vid['hdr'] = '', deep = false, id: any;
    if (it.img) { src = it.img; if (!it.img.complete || !it.img.naturalWidth) return; sw = W = it.img.naturalWidth; sh = H = it.img.naturalHeight; id = it.img.src }
    else if (s.vid && s.src?.cur) { const v = s.vid; src = s.src.cur; sw = v.sw; sh = v.sh; W = v.w; H = v.h; rot = v.rot; hdr = v.hdr; deep = v.deep; id = s.src.curP }
    else if (!s.vid && it.media?.tagName === 'VIDEO') { const m = it.media as HTMLVideoElement; if (m.readyState < 2 || !m.videoWidth || m.seeking) return; src = m; sw = W = m.videoWidth; sh = H = m.videoHeight; id = m.currentTime }
    else return;
    const need = Math.max(it.w / W, it.h / H) * Math.min(this.view * 1.1, this.cap), k = STEPS.find(q => q >= need) || 1, w = clamp(Math.round(W * k), 2, 8192), h = clamp(Math.round(H * k), 2, 8192);
    const g = isGraded(c) ? gradeAt(c, it.lt) : null, lut = g && c.p.lut ? this.H.lut(c.p.lut) : null, hl = hdr ? this.H.hdrLut(hdr) : null; if (hdr && !hl) return;
    const F = it.img ? null : this.H.steady(c, s.vid && s.src?.cur ? s.src.time() + s.t0 : it.media?.currentTime ?? it.t);
    // a máscara entra antes do bitmaprenderer: depois da transferência o canvas 2D não existe mais
    const want = (c.type === 'video' || c.type === 'image') && !!c.p.cut, mask = want ? this.H.matte(c, it.t, this.playing) : null; if (want && mask === undefined) return;
    const sig = `${id}|${w}x${h}|${g ? Object.values(g).join() : ''}|${c.p.lut}${!!lut}|${mask ? mask.i : '-'}|${F ? F.join() : ''}`; if (sig === s.sig) return;
    const b = this.painter.paint(src, { w, h, sw, sh, rot, hdr, hdrLut: hl, grade: g, lut, deep }); if (!b) return; s.sig = sig;
    let out = b;
    if (mask) {
      const oc = this.hold ||= new OffscreenCanvas(w, h); if (oc.width !== w || oc.height !== h) { oc.width = w; oc.height = h }
      const x = oc.getContext('2d')!; x.globalCompositeOperation = 'copy'; x.drawImage(b, 0, 0); b.close(); punchMatte(x, w, h, mask.px, mask.w, mask.h); out = oc.transferToImageBitmap();
    }
    if (F) { const oc = this.hold ||= new OffscreenCanvas(w, h); if (oc.width !== w || oc.height !== h) { oc.width = w; oc.height = h } drawSteady(oc.getContext('2d')!, out, w, h, F); out.close(); out = oc.transferToImageBitmap() }
    if (it.cv.width !== w || it.cv.height !== h) { it.cv.width = w; it.cv.height = h }
    it.cv.getContext('bitmaprenderer')!.transferFromImageBitmap(out); it.cv.dataset.on = '1'; if (it.cv.style.backgroundImage) it.cv.style.backgroundImage = ''; it.after?.();
  }
  drops() { let n = 0; for (const s of this.st.values()) n += s.src?.drops || 0; return n }
  frameOf(id: string) { return this.st.get(id)?.src?.curP ?? -1 }
}
