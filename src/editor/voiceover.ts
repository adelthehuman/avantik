// Narração: grava o microfone enquanto a timeline toca e põe o clipe numa pista de áudio, no instante em que a gravação começou.
import { Clip, mk, onFrame, Project } from '../engine/model';
import { AvantikError, note } from '../errors';
import { api, showError } from './faults';

interface Ctx {
  P(): Project; epoch(): number; t(): number; playing(): boolean; play(): void; pause(): void; /** cala ou devolve o som da prévia */ hush(on: boolean): void; esc(s: any): string; toast(s: string): void;
  dialog(title: string, body: (Node | string)[], btns: [string, () => void, boolean?][], onClose: () => void): void; closeDlg(): void;
  /** guarda o arquivo na janela de mídias e devolve o id */ register(f: { path: string; name: string; kind: string }): Promise<string | null>; /** pista de áudio livre */ track(c: Clip): number; placed(c: Clip): void;
}
// em blocos de 2048 amostras, com o instante da primeira
const WORKLET = `registerProcessor('mic',class extends AudioWorkletProcessor{constructor(){super();this.b=new Float32Array(2048);this.n=0;this.t=0;this.port.onmessage=()=>{this.send();this.port.postMessage(0)}}
send(){if(this.n)this.port.postMessage([this.t,this.b.slice(0,this.n)]);this.n=0}
process(I){const x=I[0]&&I[0][0];if(x){if(!this.n)this.t=currentTime;this.b.set(x,this.n);this.n+=x.length;if(this.n>=2048)this.send()}return true}})`;
interface Mic { stream: MediaStream; ctx: AudioContext; node: AudioWorkletNode; lag: number; peak: number }

export function makeVoiceover(X: Ctx) {
  const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!, btn = $<HTMLButtonElement>('#bvoice'), hud = $('#vorec');
  let mic: Mic | null = null, live: { id: string; stop(): void; state: 'count' | 'rec' | 'end' } | null = null, wantDev = localStorage.getItem('mic') || '', gen = 0;
  const shut = (m: Mic | null) => { if (!m) return; for (const k of m.stream.getTracks()) k.stop(); m.node.port.onmessage = null; m.ctx.close().catch(e => note(e, 'AUD-010')); if (mic === m) mic = null };
  async function openMic(dev: string): Promise<Mic> {
    if (!await api.micAccess()) throw new AvantikError('AUD-010', 'microphone access denied');
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { ...(dev ? { deviceId: { ideal: dev } } : {}), channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    const ctx = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' }), url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }));
    try { await ctx.audioWorklet.addModule(url) } catch (e) { for (const k of stream.getTracks()) k.stop(); void ctx.close(); throw e } finally { URL.revokeObjectURL(url) }
    const node = new AudioWorkletNode(ctx, 'mic', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, channelCountMode: 'explicit' }), mute = ctx.createGain(); mute.gain.value = 0;
    ctx.createMediaStreamSource(stream).connect(node); node.connect(mute); mute.connect(ctx.destination); if (ctx.state === 'suspended') await ctx.resume();
    return { stream, ctx, node, lag: +((stream.getAudioTracks()[0].getSettings() as any).latency) || 0, peak: 0 };
  }
  const peakOf = (x: Float32Array) => { let p = 0; for (let i = 0; i < x.length; i++) { const v = Math.abs(x[i]); if (v > p) p = v } return p };
  /** janela com o microfone e o nível dele. O botão Record começa a contagem */
  async function ask() {
    if (live) { live.stop(); return } if (X.playing()) X.pause(); const my = ++gen, box = document.createElement('div'); let going = false;
    box.innerHTML = `<div class="f w"><label for="vodev">Microphone</label><select id="vodev"><option>Opening the microphone…</option></select></div><div class="volv" aria-hidden="true"><i></i></div><label class="opt"><input type="checkbox" id="vomute"${localStorage.getItem('voMute') !== '0' ? ' checked' : ''}> Mute the preview while recording</label><p class="hint">Recording starts at the playhead after a count of three. Press Space or Esc to stop. With headphones on, you can leave the preview sound playing.</p>`;
    const sel = box.querySelector('select')!, bar = box.querySelector<HTMLElement>('.volv i')!, mute = box.querySelector<HTMLInputElement>('#vomute')!; sel.disabled = true;
    const hear = (m: Mic) => { m.node.port.onmessage = e => { if (e.data) { m.peak = Math.max(m.peak * .8, peakOf(e.data[1])); bar.style.width = Math.max(0, Math.min(100, (20 * Math.log10(m.peak + 1e-6) + 60) / 60 * 100)) + '%' } } };
    const go = (on: boolean) => { const b = $<HTMLButtonElement>('#dlgA .pri'); if (b) b.disabled = !on }; // sem microfone aberto, não há o que gravar
    const load = async () => {
      go(false); shut(mic); let m: Mic; try { m = await openMic(wantDev) } catch (e) { if (my === gen) { X.closeDlg(); showError(e, 'AUD-010') } return }
      if (my !== gen || going) { shut(m); return } mic = m; hear(m); const now = m.stream.getAudioTracks()[0].getSettings().deviceId, L = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput' && d.deviceId !== 'communications');
      if (my !== gen) return; sel.innerHTML = L.map((d, i) => `<option translate="no" value="${X.esc(d.deviceId)}"${d.deviceId === now ? ' selected' : ''}>${X.esc(d.label || 'Microphone ' + (i + 1))}</option>`).join(''); sel.disabled = false; go(true);
    };
    sel.onchange = () => { wantDev = sel.value; localStorage.setItem('mic', wantDev); sel.disabled = true; void load() };
    X.dialog('Record a voiceover', [box], [['Cancel', X.closeDlg], ['Record', () => { if (!mic) return; going = true; localStorage.setItem('voMute', mute.checked ? '1' : '0'); const m = mic, quiet = mute.checked; X.closeDlg(); void record(m, quiet) }, true]], () => { gen++; if (!going) shut(mic) });
    await load();
  }
  const show = (s: string, cls: string) => { hud.hidden = !s; hud.className = cls; hud.querySelector('b')!.textContent = s };
  async function record(m: Mic, quiet: boolean) {
    const P = X.P(), ep = X.epoch(), from = onFrame(Math.round(X.t() * P.fps) / P.fps, P.fps); let id: string, line: Promise<unknown> = Promise.resolve(), bad: unknown = null, first = -1, n = 0, halt = () => { }, lost = false;
    try { id = await api.recStart(m.ctx.sampleRate) } catch (e) { shut(m); showError(e, 'AUD-011'); return }
    const me = live = { id, state: 'count' as 'count' | 'rec' | 'end', stop: () => { me.state = 'end'; halt() } }, over = () => me.state === 'end'; btn.setAttribute('aria-pressed', 'true');
    let drained = () => { };
    m.node.port.onmessage = e => {
      if (!e.data) { drained(); return } const [at, x] = e.data as [number, Float32Array], b = new Int16Array(x.length); if (first < 0) first = at; n += x.length; for (let i = 0; i < x.length; i++) b[i] = Math.max(-1, Math.min(1, x[i])) * 32767;
      line = line.then(() => bad ? undefined : api.recWrite(id, new Uint8Array(b.buffer))).catch(e => { bad ||= e; me.stop() });
    };
    m.stream.getAudioTracks()[0].onended = () => { lost = true; me.stop() };
    const wait = (ms: number) => new Promise<void>(r => { const T = setTimeout(r, ms); halt = () => { clearTimeout(T); r() } });
    for (let k = 3; k > 0 && !over(); k--) { show(String(k), 'count'); await wait(700) }
    // o microfone já grava desde a contagem: o clipe começa no ponto do arquivo em que a timeline passou por `from`
    let zero = 0, till = 0;
    if (!over()) {
      me.state = 'rec'; X.hush(quiet); X.play(); zero = m.ctx.currentTime; const t0 = performance.now(); let set = false;
      await new Promise<void>(r => { halt = r; const tick = () => { if (over()) return; if (!X.playing() || X.epoch() !== ep) { me.stop(); return } if (!set && X.t() > from + .15) { set = true; zero = m.ctx.currentTime - (X.t() - from) } const s = (performance.now() - t0) / 1000; show(`${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`, 'rec'); requestAnimationFrame(tick) }; tick() });
      till = m.ctx.currentTime; if (X.playing()) X.pause(); X.hush(false);
    }
    show('', ''); const took = till - zero; await Promise.race([new Promise<void>(r => { drained = r; m.node.port.postMessage(0) }), new Promise(r => setTimeout(r, 400))]); await line; const rate = m.ctx.sampleRate; shut(m); live = null; btn.setAttribute('aria-pressed', 'false');
    let f: { path: string; name: string; kind: string } | null = null; try { f = await api.recEnd(id, took > .1 && !bad) } catch (e) { bad ||= e }
    if (bad) { showError(bad, 'AUD-011'); return } if (!f) { X.toast('Recording canceled'); return } if (X.epoch() !== ep) { X.toast('The project changed, so the recording was not added'); return }
    const mid = await X.register(f); if (!mid || X.epoch() !== ep) return; const Q = X.P(), srcIn = Math.max(0, zero - first + m.lag), have = n / rate - srcIn, dur = onFrame(Math.floor(Math.min(took, have) * Q.fps) / Q.fps, Q.fps); if (dur < 1 / Q.fps) { X.toast('Recording canceled'); return }
    const c = mk('audio', { name: 'Voiceover', media: mid, start: from, dur }, Q.W, Q.H); c.srcIn = +srcIn.toFixed(6); c.track = X.track(c); X.placed(c); X.toast(lost ? 'The microphone was disconnected. What was recorded is on the timeline' : 'Voiceover added');
  }
  hud.querySelector('button')!.onclick = () => live?.stop();
  // durante a gravação, o teclado só serve para parar
  addEventListener('keydown', e => { if (!live) return; e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat && (e.key === ' ' || e.key === 'Escape' || e.key === 'Enter')) live.stop() }, true);
  btn.onclick = () => { void ask() };
  return { ask, on: () => live?.state === 'rec', busy: () => !!live, stop: () => live?.stop() };
}
