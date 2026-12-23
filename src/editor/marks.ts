// Marcadores e trecho in/out na régua da timeline, e as áreas seguras das redes por cima da prévia (só na tela: nunca no vídeo exportado).
import type { Marker, Project } from '../engine/model';
import { addMark, dropMarks, ioRange, MARK_COLORS, setIo } from '../engine/marks';
import { isTall, outside, zoneFor, ZONES } from '../engine/safe';

type Item = { label: string; kbd?: string; run: () => void } | 'sep';
interface Ctx {
  P(): Project; t(): number; pps(): number; total(): number; esc(s: any): string; toast(s: string): void; commit(): void; menu(x: number, y: number, items: Item[]): void; key(id: 'markAdd' | 'markIn' | 'markOut' | 'markClear'): string;
  dialog(title: string, body: (Node | string)[], btns: [string, () => void, boolean?][]): void; closeDlg(): void;
  drag(e: PointerEvent, mv: (ev: PointerEvent) => void, up: (ev: PointerEvent) => void): void; /** instante sob o x, com o ímã, sem grudar no próprio marcador */ timeAt(x: number, skip?: string): number;
  /** leva o cursor, parando a reprodução */ go(t: number): void;
  /** escala da prévia, e os cantos dos textos que aparecem agora, em pixels do projeto */ ks(): number; texts(): number[][][];
}
const COLORS: Record<string, string> = { yellow: 'Yellow', red: 'Red', green: 'Green', blue: 'Blue', purple: 'Purple', white: 'White' };
const TICK = '✓ ';
export function makeMarks(X: Ctx) {
  const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!, ticks = $('#ticks'), box = $('#mks'), lines = $('#mklns'), safe = $('#safe');
  let color = 'yellow';
  /** redesenha a régua e as linhas que descem pelas pistas */
  function draw() {
    const P = X.P(), z = X.pps(), M = P.marks || [], r = ioRange(P, X.total());
    box.innerHTML = (r ? `<i class="iob" style="left:${r[0] * z}px;width:${(r[1] - r[0]) * z}px"></i>` : '')
      + M.map(m => `<b class="mkr" data-mk="${X.esc(m.id)}" style="left:${m.t * z}px;--mc:${MARK_COLORS[m.color]}" title="${X.esc(m.name) || 'Marker'}" translate="${m.name ? 'no' : 'yes'}">${m.name ? `<span translate="no">${X.esc(m.name)}</span>` : ''}</b>`).join('');
    lines.innerHTML = M.map(m => `<i style="left:${m.t * z}px;--mc:${MARK_COLORS[m.color]}"></i>`).join('')
      + (r ? `<u style="left:0;width:${r[0] * z}px"></u><u style="left:${r[1] * z}px;width:${Math.max(0, X.total() - r[1]) * z}px"></u>` : '');
  }
  const done = () => { X.commit(); draw() };
  function add(t = X.t()) { const { mark, fresh } = addMark(X.P(), t, { color }); if (!fresh) return edit(mark); done() }
  function edit(m: Marker) {
    const name = document.createElement('input'), pick = document.createElement('div'); name.maxLength = 200; name.value = m.name; name.placeholder = 'Marker name'; name.spellcheck = false; let c = m.color;
    pick.className = 'mkc'; pick.setAttribute('role', 'radiogroup'); const paint = () => { pick.innerHTML = Object.keys(MARK_COLORS).map(k => `<button type="button" role="radio" aria-checked="${k === c}" data-c="${k}" title="${COLORS[k]}" aria-label="${COLORS[k]}" style="--mc:${MARK_COLORS[k]}"></button>`).join('') }; paint();
    pick.onclick = e => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-c]'); if (b) { c = b.dataset.c!; paint() } };
    const live = () => X.P().marks?.find(q => q.id === m.id), ok = () => { X.closeDlg(); const q = live(); if (!q) return; q.name = name.value.trim(); q.color = color = c; done() };
    name.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); ok() } });
    X.dialog('Marker', [name, pick], [['Delete', () => { X.closeDlg(); dropMarks(X.P(), [m.id]); done() }], ['Cancel', X.closeDlg], ['OK', ok, true]]); name.focus(); name.select();
  }
  function range(side: 'a' | 'b', t = X.t()) { setIo(X.P(), side, t); done(); const r = X.P().io; if (r && !ioRange(X.P(), X.total())) X.toast('The marked range covers the whole video') }
  function clear() { if (!X.P().io) { X.toast('No range is marked'); return } delete X.P().io; done() }
  const at = (e: Event) => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-mk]'); return b ? X.P().marks?.find(m => m.id === b.dataset.mk) : undefined };
  /** clique na régua: true quando era num marcador */
  function press(e: PointerEvent): boolean {
    const m = at(e); if (!m) return false; if (e.button) return true; const t0 = m.t; let moved = false;
    X.drag(e, ev => { if (!moved && Math.abs(ev.clientX - e.clientX) < 4) return; moved = true; m.t = X.timeAt(ev.clientX, m.id); draw() }, () => {
      if (!moved) { X.go(m.t); return } const P = X.P(), other = P.marks!.find(q => q !== m && Math.abs(q.t - m.t) < .5 / P.fps); if (other) { m.t = t0; X.toast('There is already a marker there') } P.marks!.sort((a, b) => a.t - b.t); done();
    });
    return true;
  }
  ticks.addEventListener('dblclick', e => { const m = at(e); if (m) edit(m) });
  /** menu da régua ou do marcador. false: o clique não foi na régua */
  function context(e: MouseEvent): boolean {
    if (!(e.target as HTMLElement).closest('#ticks')) return false; const m = at(e), P = X.P(), t = X.timeAt(e.clientX);
    X.menu(e.clientX, e.clientY, [...(m ? [{ label: 'Edit marker…', run: () => edit(m) }, { label: 'Delete marker', run: () => { dropMarks(P, [m.id]); done() } }] as Item[] : [{ label: 'Add marker', kbd: X.key('markAdd'), run: () => add(t) }] as Item[]),
      ...(P.marks?.length ? [{ label: 'Delete all markers', run: () => { delete P.marks; done() } }] as Item[] : []), 'sep',
      { label: 'Start of the range here', kbd: X.key('markIn'), run: () => range('a', m?.t ?? t) }, { label: 'End of the range here', kbd: X.key('markOut'), run: () => range('b', m?.t ?? t) }, ...(P.io ? [{ label: 'Clear the range', kbd: X.key('markClear'), run: clear }] as Item[] : [])]);
    return true;
  }

  // ---------- áreas seguras ----------
  let zone = localStorage.getItem('safe') || '', sig = ''; if (zone && !ZONES[zone]) zone = '';
  const btn = $<HTMLButtonElement>('#bsafe');
  function set(k: string) { zone = k; localStorage.setItem('safe', k); overlay() }
  btn.onclick = () => {
    const P = X.P(), r = btn.getBoundingClientRect(), row = (k: string, l: string): Item => ({ label: (k === zone ? TICK : '') + l, run: () => set(k) });
    X.menu(r.left, r.top - 8 - 32 * (isTall(P.W, P.H) ? 5 : 2), isTall(P.W, P.H) ? [row('', 'Off'), 'sep', ...Object.entries(ZONES).map(([k, z]) => row(k, z.name))] : [row('', 'Off'), 'sep', { label: (zone ? TICK : '') + 'Title margins', run: () => set(zone || 'reels') }]);
  };
  function overlay() {
    const P = X.P(), z = zoneFor(zone, P.W, P.H), k = X.ks(); safe.hidden = !z; btn.setAttribute('aria-pressed', String(!!z)); if (!z) { sig = ''; return }
    const bad = X.texts().filter(p => outside(z, P.W, P.H, p)), W = P.W * k, H = P.H * k, s = [zone, W.toFixed(1), H.toFixed(1), bad.length && JSON.stringify(bad.map(b => b.map(q => q.map(Math.round))))].join(); if (s === sig) return; sig = s;
    const x = z.left * W, y = z.top * H, w = W - x - z.right * W, h = H - y - z.bottom * H;
    safe.innerHTML = `<svg width="100%" height="100%"><path fill-rule="evenodd" d="M0 0H${W}V${H}H0ZM${x} ${y}V${y + h}H${x + w}V${y}Z"/><rect x="${x}" y="${y}" width="${w}" height="${h}"/>${bad.map(b => `<polygon points="${b.map(q => q.map(v => (v * k).toFixed(1)).join()).join(' ')}"/>`).join('')}</svg>${bad.length ? `<p>${bad.length > 1 ? `${bad.length} texts outside the safe area` : 'Text outside the safe area'}</p>` : ''}`;
  }
  return { draw, add, edit, range, clear, press, context, overlay };
}
