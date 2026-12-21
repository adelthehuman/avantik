// Painel Transcript: a fala de uma pista em texto. Selecionar palavras e apagar corta o vídeo, em todas as pistas.
// Também acha pausas, repetições e "hum": marca no texto, a pessoa escolhe, e o corte sai num passo só do desfazer.
import { Clip, isA, Project } from '../engine/model';
import { fillers, Heard, Kind, lineUp, meterOf, paragraphs, pauses, Piece, repeats, Run, spanOf, tidyRanges, Word } from '../engine/speech';

export interface ScriptHost {
  P: () => Project; t: () => number; esc: (s: string) => string; toast: (s: string) => void;
  /** leva o cursor a este instante */ go: (t: number) => void;
  /** clipes com som desta pista que a pessoa ouve, na ordem */ talkers: (track: string) => Clip[];
  /** o que já foi transcrito do arquivo do clipe; undefined enquanto não se sabe, null se nunca foi */ heard: (c: Clip) => Heard | null | undefined;
  /** transcreve o que falta */ listen: (L: Clip[], lang: string) => Promise<void>;
  /** corta os trechos de todas as pistas. false: não deu, e a pessoa já foi avisada */ cut: (R: [number, number][], lead: (c: Clip) => boolean) => boolean;
}
const LANGS: [string, string][] = [['pt', 'Portuguese'], ['auto', 'Detect automatically'], ['en', 'English'], ['es', 'Spanish'], ['fr', 'French'], ['de', 'German'], ['it', 'Italian'], ['ja', 'Japanese'], ['ko', 'Korean'], ['zh', 'Chinese'], ['ru', 'Russian']];
const mmss = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;
const num = (k: string, d: number, lo: number, hi: number) => { const v = parseFloat(localStorage.getItem(k) || ''); return v >= lo && v <= hi ? v : d };
export const trackName = (P: Project, k: string) => { const i = +k.slice(1) - 1; return (k[0] === 'A' ? P.at : P.vt)[i]?.name || k };
/** pistas com clipes de som, a que tem mais fala possível primeiro: mais tempo e mais clipes. Trilha é um clipe só, e perde */
export function talkTracks(P: Project, talkers: (k: string) => Clip[]): string[] {
  const all = [...Array(P.tracks).keys()].map(i => 'V' + (i + 1)).concat([...Array(P.atracks).keys()].map(i => 'A' + (i + 1)));
  return all.map(k => { const L = talkers(k); return { k, n: L.length, s: L.reduce((q, c) => q + c.dur, 0) + Math.min(20, L.length) } }).filter(q => q.n).sort((a, b) => b.s - a.s).map(q => q.k);
}
export const onTrack = (k: string) => (c: Clip) => (isA(c) ? 'A' : 'V') + (c.track + 1) === k;

export function makeTranscript(X: ScriptHost) {
  const $ = <T extends HTMLElement>(q: string) => document.querySelector<T>(q)!, box = $('#script'), list = $('#scrl'), pick = $<HTMLSelectElement>('#scrt'), foot = $('#scrf'), tools = $('#scrg');
  let track = '', sig = '', words: Word[] = [], runs: Run[] = [], marks: Piece[] = [], review = false, on = -1, busy = false, sel: [number, number] | null = null; const flip = new Set<string>();
  let min = num('pauseMin', .5, .2, 5), keep = num('pauseKeep', .2, 0, 1);
  const kinds: Record<Kind, boolean> = { pause: true, filler: true, repeat: true };
  const heard = (c: Clip) => X.heard(c) || undefined, idOf = (g: Piece) => `${g.kind}${g.a.toFixed(2)}`;
  /** repetição começa desligada: às vezes é de propósito */
  const chosen = (g: Piece) => kinds[g.kind] && (g.kind === 'repeat') === flip.has(idOf(g)), picked = () => marks.filter(chosen);

  function render(force = false) {
    if (box.offsetParent === null) return; const P = X.P(), T = talkTracks(P, X.talkers); if (!T.includes(track)) track = T.find(k => X.talkers(k).some(heard)) || T[0] || '';
    const L = track ? X.talkers(track) : [], know = L.map(c => { const h = X.heard(c); return h === undefined ? 0 : h ? h.words.length + 1 : -1 });
    const s = JSON.stringify([track, T, review, min, keep, kinds, busy, P.vt.map(m => m?.name), P.at.map(m => m?.name), know, L.map(c => [c.id, c.start, c.dur, c.srcIn, c.speed, c.ramp, c.p.freeze])]);
    if (!force && s === sig) return sync(); sig = s; const top = list.scrollTop;
    ({ words, runs } = lineUp(L, heard)); const lang = L.map(heard).find(h => h)?.lang || '';
    marks = review && words.length ? [...pauses({ words, runs }, L, heard, min, keep), ...fillers(words, lang), ...repeats(words)].sort((a, b) => a.a - b.a) : [];
    pick.hidden = T.length < 2; pick.innerHTML = T.map(k => `<option value="${k}"${k === track ? ' selected' : ''}>${X.esc(trackName(P, k))}</option>`).join('');
    const missing = L.filter((_c, i) => know[i] === -1), wait = know.includes(0);
    let h = '';
    if (!L.length) h = '<p class="hint">Add a video or audio clip with speech to the timeline first.</p>';
    else if (missing.length) h = `<div class="scrask"><p>${words.length ? 'Some clips were not transcribed yet.' : 'Turn the speech into text, then cut the video by deleting words.'}</p><div class="f w"><label for="scrlang">Spoken language</label><select id="scrlang">${LANGS.map(([v, n]) => `<option value="${v}"${v === (localStorage.getItem('speechLang') || 'pt') ? ' selected' : ''}>${n}</option>`).join('')}</select></div><button type="button" class="pri" id="scrgo"${busy ? ' disabled' : ''}>Transcribe</button><p class="hint">It runs on this computer. Nothing is uploaded.</p></div>`;
    else if (wait) h = '<p class="hint">Reading the transcript…</p>'; else if (!words.length) h = '<p class="hint">No speech was found on this track.</p>';
    list.innerHTML = h + body(); list.scrollTop = top; tools.hidden = !words.length; sel = null; on = -1; bar(); toolbar(); sync();
  }
  function body() {
    if (!words.length) return ''; const at = new Set(paragraphs(words)), pause = new Map<number, Piece[]>(), over = new Map<number, Piece>();
    for (const g of marks) if (g.kind === 'pause') { const k = pause.get(g.after) || []; k.push(g); pause.set(g.after, k) } else if (kinds[g.kind]) for (let i = g.from!; i <= g.to!; i++) if (!over.has(i)) over.set(i, g);
    const chip = (i: number) => !kinds.pause ? '' : (pause.get(i) || []).map(g => `<button type="button" class="pz${chosen(g) ? ' on' : ''}" data-g="${marks.indexOf(g)}" aria-pressed="${chosen(g)}">${g.len.toFixed(1)}s</button> `).join('');
    let h = chip(-1);
    words.forEach((w, i) => { if (at.has(i)) h += `${i ? '</p>' : ''}<p><span class="ct" data-w="${i}">${mmss(w.a)}</span>`; const g = over.get(i); h += `<span class="w${g ? ' mk' + (chosen(g) ? ' on' : '') : ''}" data-w="${i}"${g ? ` data-g="${marks.indexOf(g)}"` : ''}>${X.esc(w.text)}</span> ` + chip(i) });
    return `<div class="scrw" translate="no">${h}</p></div>`;
  }
  function toolbar() {
    const n = (k: Kind) => marks.filter(g => g.kind === k).length, row = (k: Kind, l: string) => `<label class="sck"><input type="checkbox" data-kind="${k}"${kinds[k] ? ' checked' : ''}><span>${l}</span><b>${n(k)}</b></label>`;
    tools.innerHTML = !review ? '<button type="button" id="scrfind">Find pauses and repeats</button>'
      : `<div class="scrn"><label>Pauses longer than<input type="number" id="scrmin" min="0.2" max="5" step="0.1" value="${min}"></label><label>Keep<input type="number" id="scrkeep" min="0" max="1" step="0.05" value="${keep}"></label></div>${row('pause', 'Pauses')}${row('filler', 'Hesitations')}${row('repeat', 'Repeated words')}<p class="hint">Click a mark in the text to include it or leave it out. Repeated words start left out, because some are on purpose.</p>`;
  }
  /** barra de baixo: o que está selecionado, ou o que a busca vai tirar */
  function bar() {
    const G = review ? picked() : [];
    if (sel) { const q = rangeOf(sel); foot.innerHTML = `<span>${sel[1] - sel[0] + 1} word${sel[1] > sel[0] ? 's' : ''} · ${(q.b - q.a).toFixed(1)} s</span><button type="button" class="pri" id="scrcut">Cut words</button>` }
    else if (review) { const s = tidyRanges(G, X.P().fps).reduce((m, r) => m + r[1] - r[0], 0); foot.innerHTML = `<button type="button" id="scrno">Cancel</button><span>${s.toFixed(1)} s</span><button type="button" class="pri" id="scrall"${G.length ? '' : ' disabled'}>Cut ${G.length} piece${G.length === 1 ? '' : 's'}</button>` }
    else foot.innerHTML = ''; foot.hidden = !foot.innerHTML;
  }
  const rangeOf = ([i, j]: [number, number]) => spanOf(words, i, j, runs, meterOf(X.talkers(track), heard));
  function cut(R: { a: number; b: number }[]): boolean {
    const Q = tidyRanges(R, X.P().fps); if (!Q.length) { X.toast('Nothing to cut'); return false } const lead = onTrack(track), s = Q.reduce((m, r) => m + r[1] - r[0], 0);
    if (!X.cut(Q, lead)) return false; getSelection()?.removeAllRanges(); sel = null; X.toast(`${s.toFixed(1)} s removed`); render(true); return true;
  }
  const cutSel = () => { if (sel) cut([rangeOf(sel)]) };

  function sync() {
    const t = X.t(); let i = -1; for (let a = 0, b = words.length - 1; a <= b;) { const m = (a + b) >> 1; if (words[m].a <= t + 1e-6) { i = m; a = m + 1 } else b = m - 1 } if (i >= 0 && t > words[i].b + .4) i = -1;
    if (i === on) return; on = i; list.querySelector('.w.now')?.classList.remove('now'); const el = i < 0 ? null : list.querySelector<HTMLElement>(`.w[data-w="${i}"]`); if (!el) return; el.classList.add('now');
    if (sel || list.matches(':hover')) return; const r = el.getBoundingClientRect(), b = list.getBoundingClientRect(); if (r.top < b.top + 8 || r.bottom > b.bottom - 8) list.scrollTop += r.top - b.top - b.height / 3;
  }
  document.addEventListener('selectionchange', () => {
    if (box.offsetParent === null) return; const s = getSelection(), was = sel; sel = null;
    if (s && !s.isCollapsed && s.rangeCount && list.contains(s.getRangeAt(0).commonAncestorContainer)) { const r = s.getRangeAt(0), W = [...list.querySelectorAll<HTMLElement>('.w')].filter(e => { if (!r.intersectsNode(e)) return false; const q = document.createRange(); q.selectNodeContents(e); return r.compareBoundaryPoints(Range.END_TO_START, q) < 0 && r.compareBoundaryPoints(Range.START_TO_END, q) > 0 }); if (W.length) sel = [+W[0].dataset.w!, +W[W.length - 1].dataset.w!] }
    if (String(was) !== String(sel)) bar();
  });
  list.addEventListener('click', e => {
    const el = e.target as HTMLElement; if (el.id === 'scrgo') { void go(); return } if (sel) return;
    const g = el.closest<HTMLElement>('[data-g]'); if (g) { const id = idOf(marks[+g.dataset.g!]); if (!flip.delete(id)) flip.add(id); const top = list.scrollTop; render(true); list.scrollTop = top; return }
    const w = el.closest<HTMLElement>('[data-w]'); if (w) X.go(words[+w.dataset.w!].a);
  });
  list.addEventListener('change', e => { const el = e.target as HTMLSelectElement; if (el.id === 'scrlang') localStorage.setItem('speechLang', el.value) });
  async function go() { if (busy) return; busy = true; const L = X.talkers(track).filter(c => X.heard(c) === null); try { await X.listen(L, localStorage.getItem('speechLang') || 'pt') } finally { busy = false; render(true) } }
  // Delete com palavras selecionadas é daqui, e não da timeline; Esc desfaz a seleção
  addEventListener('keydown', e => {
    if (!sel || box.offsetParent === null || document.querySelector('#dlg.on, #err.on') || (e.target as HTMLElement).closest?.('input, select, textarea, [contenteditable]')) return;
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopImmediatePropagation(); cutSel() } else if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); getSelection()?.removeAllRanges() }
  }, true);
  foot.addEventListener('pointerdown', e => e.preventDefault()); // clicar no botão não pode desfazer a seleção
  foot.addEventListener('click', e => { const id = (e.target as HTMLElement).id; if (id === 'scrcut') cutSel(); else if (id === 'scrno') { review = false; render(true) } else if (id === 'scrall') { const G = picked(), was = [...flip]; review = false; flip.clear(); if (!cut(G)) { review = true; was.forEach(k => flip.add(k)) } } });
  tools.addEventListener('click', e => { if ((e.target as HTMLElement).id === 'scrfind') { review = true; flip.clear(); render(true) } });
  tools.addEventListener('change', e => {
    const el = e.target as HTMLInputElement; if (el.dataset.kind) kinds[el.dataset.kind as Kind] = el.checked;
    else { const v = parseFloat(el.value); if (el.id === 'scrmin' && isFinite(v)) { min = Math.min(5, Math.max(.2, v)); localStorage.setItem('pauseMin', String(min)) } if (el.id === 'scrkeep' && isFinite(v)) { keep = Math.min(1, Math.max(0, v)); localStorage.setItem('pauseKeep', String(keep)) } } render(true);
  });
  pick.onchange = () => { track = pick.value; flip.clear(); render(true) };
  return { render, sync, track: () => track, reset() { track = ''; review = false; flip.clear(); sig = '' } };
}
