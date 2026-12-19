// Prévia de um vídeo da janela de mídias. A imagem sai do mesmo leitor da timeline (player.ts) e o som, do arquivo só de som
// que o app separa: o elemento de vídeo não abre todos os formatos, e esse arquivo, sozinho, não tem imagem.
import { Clip } from '../engine/model';
import type { Vid, VideoHost } from './player';

const PLAY = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 5v14l12-7z"/></svg>', PAUSE = '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>';
const SPK = '<path d="M4 9.5v5h3.500l4.500 4v-13l-4.500 4z" fill="currentColor"/>', LOUD = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">${SPK}<path d="M15.500 9a4 4 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11"/></svg>`, HUSH = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">${SPK}<path d="M16 9.500l5 5M21 9.500l-5 5"/></svg>`;
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export class Reel {
  readonly el = document.createElement('div');
  playing = true;
  private t = 0; private last = 0; private raf = 0; private shown = ''; private audio: HTMLAudioElement | null = null; private url = '';
  private cv: HTMLCanvasElement; private bar: HTMLInputElement; private btn: HTMLButtonElement; private mute: HTMLButtonElement; private time: HTMLElement;

  constructor(readonly vid: Vid, private c: Clip, private dur: number, private host: VideoHost, private bad: (e: unknown) => void) {
    this.el.className = 'reel';
    this.el.innerHTML = `<canvas></canvas><div class="rc"><button type="button" class="ib" data-go aria-label="Play or pause"></button><input type="range" min="0" max="${dur}" step="any" value="0" aria-label="Position"><span class="rt"></span><button type="button" class="ib" data-mute hidden></button></div>`;
    const q = <T extends Element>(s: string) => this.el.querySelector(s) as T;
    this.cv = q('canvas'); this.bar = q('input'); this.btn = q('[data-go]'); this.mute = q('[data-mute]'); this.time = q('.rt');
    this.btn.onclick = this.cv.onclick = () => this.toggle();
    this.bar.oninput = () => this.seek(+this.bar.value);
    this.mute.onclick = () => { if (this.audio) { this.audio.muted = !this.audio.muted; this.face() } };
    this.face(); this.raf = requestAnimationFrame(this.tick);
  }
  /** o som fica pronto depois da imagem: entra no ponto em que ela está */
  sound(url?: string) {
    if (!url || url === this.url) return; this.url = url; this.audio?.pause();
    const a = this.audio = new Audio(url); a.onerror = () => { if (this.audio !== a) return; this.audio = null; this.face(); this.bad(a.error?.message || 'audio') };
    a.onloadedmetadata = () => { if (this.audio !== a) return; a.currentTime = Math.min(this.t, a.duration || 0); this.start() };
    this.face();
  }
  private start() { const a = this.audio; if (a && this.playing && a.paused && this.t < (a.duration || 0) - .05) void a.play().catch(() => { /* pausado logo depois do play: o relógio próprio segue */ }) }
  toggle() {
    this.playing = !this.playing; this.last = 0;
    if (this.playing) { if (this.t >= this.dur - .05) this.seek(0); this.start() } else this.audio?.pause();
    this.face();
  }
  private seek(v: number) { this.t = Math.max(0, Math.min(this.dur, v)); const a = this.audio; if (a && a.readyState) { a.currentTime = Math.min(this.t, a.duration || 0); this.start() } }
  private face() {
    this.btn.innerHTML = this.playing ? PAUSE : PLAY; const a = this.audio; this.mute.hidden = !a;
    if (a) { this.mute.innerHTML = a.muted ? HUSH : LOUD; this.mute.setAttribute('aria-label', a.muted ? 'Unmute' : 'Mute') }
  }
  // corre também parado: o tamanho da janela e a cor do HDR podem mudar ou chegar depois
  private tick = (now: number) => {
    this.raf = requestAnimationFrame(this.tick); const a = this.audio;
    if (this.playing) {
      if (a && !a.paused && !a.ended && a.readyState > 2) { if (!a.seeking) this.t = a.currentTime } // o som manda no tempo; sem som, o relógio da tela
      else if (this.last) this.t += (now - this.last) / 1000;
      if (this.t >= this.dur) { this.t = this.dur; this.playing = false; a?.pause(); this.face() }
    }
    this.last = now;
    const r = this.cv.getBoundingClientRect(), k = Math.min(r.width / this.vid.w, r.height / this.vid.h); this.host.view = devicePixelRatio || 1;
    this.host.sync([{ c: this.c, cv: this.cv, t: this.t, lt: 0, show: true, w: this.vid.w * k, h: this.vid.h * k }], this.playing);
    this.bar.value = String(this.t); const s = `${clock(this.t)} / ${clock(this.dur)}`; if (s !== this.shown) this.time.textContent = this.shown = s;
  };
  close() { cancelAnimationFrame(this.raf); this.playing = false; const a = this.audio; this.audio = null; if (a) { a.pause(); a.removeAttribute('src'); a.load() } this.host.reset(); this.el.remove() }
}
