// Painel de legendas: os textos de uma pista em lista, na ordem da timeline, como no CapCut.
// Clicar leva o cursor até a legenda; o texto se edita ali mesmo. Enter divide a legenda no cursor do texto, ⌘Enter quebra a linha dentro dela.
// A divisão usa o tempo das palavras do Whisper quando o texto ainda bate com elas; senão, divide o tempo na proporção das letras.
import type { Clip, Project } from '../engine/model';
import { captionClipName } from '../engine/textanim';

export interface CapHost {
  P: () => Project; t: () => number; sel: () => string | null; esc: (s: string) => string;
  /** seleciona o clipe e leva o cursor até o começo dele */ go: (c: Clip) => void;
  /** o texto mudou: redesenha a prévia e o inspetor, sem virar passo do desfazer */ touched: (c: Clip) => void;
  commit: () => void; toast: (s: string) => void; locked: (c: Clip) => boolean;
  /** divide em `at` (segundos da timeline) e devolve o clipe novo, já no projeto */ cut: (c: Clip, at: number) => Clip;
  /** apaga o clipe, como o Delete da timeline */ remove: (c: Clip) => void;
  /** depois de dividir: reconstrói e redesenha tudo */ rebuilt: (focus: Clip) => void;
  /** a pista passa a ser de legenda, e vai para a frente das outras */ makeCap: (track: number) => void;
  /** maiúsculas em todas as legendas da pista */ upper: (track: number, on: boolean) => void;
}

const TRASH = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.800" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>';
const mmss = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;

export function makeCaptions(X: CapHost) {
  const box = document.getElementById('caps')!, list = document.getElementById('capl')!, pick = document.getElementById('capt') as HTMLSelectElement, up = document.getElementById('capu') as HTMLButtonElement;
  const plain = document.getElementById('capn')!;
  let track = -1, sig = '', active = '';
  const texts = (P: Project) => P.clips.filter(c => c.type === 'text' && c.track >= 0 && !(c.p.num));
  /** pistas que têm texto, a mais cheia primeiro */
  function tracks() {
    const n = new Map<number, number>(); for (const c of texts(X.P())) n.set(c.track, (n.get(c.track) || 0) + 1);
    return [...n.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]).map(([k]) => k);
  }
  const rows = () => texts(X.P()).filter(c => c.track === track).sort((a, b) => a.start - b.start);
  const byId = (id: string) => X.P().clips.find(c => c.id === id);
  // a pista muda de lugar: a lista continua na mesma, seguindo um texto dela
  plain.querySelector('button')!.onclick = () => { const id = rows()[0]?.id; X.makeCap(track); track = byId(id)?.track ?? track; render(true) };

  /** o que a lista mostra; igual ao anterior, nada é redesenhado (e quem está digitando não perde o cursor) */
  const sigOf = (T: number[], L: Clip[]) => JSON.stringify([track, T, X.P().vt.map(m => [m?.name, m?.cap]), L.map(c => [c.id, c.p.text, c.start, c.dur, X.locked(c), !!c.p.upper])]);
  function render(force = false) {
    if (box.offsetParent === null) return; // painel fechado
    const T = tracks(); if (!T.includes(track)) track = T[0] ?? -1;
    const P = X.P(), L = rows(), s = sigOf(T, L);
    if (!force && s === sig) return sync(); sig = s;
    plain.hidden = !L.some(c => c.words?.length) || !!P.vt[track]?.cap;
    pick.hidden = T.length < 2; up.hidden = !L.length; up.setAttribute('aria-pressed', String(!!L.length && L.every(c => c.p.upper)));
    pick.innerHTML = T.map(k => `<option value="${k}"${k === track ? ' selected' : ''}>${X.esc(P.vt[k]?.name || 'V' + (k + 1))}</option>`).join('');
    const ed = document.activeElement?.closest?.('[data-cap]') as HTMLElement | null, keep = ed?.dataset.cap;
    list.innerHTML = L.map((c, i) => `<div class="cap${X.locked(c) ? ' lk' : ''}" data-cap="${c.id}"><span class="cn">${i + 1}</span><span class="ct">${mmss(c.start)}</span>`
      + `<div class="cx" translate="no" contenteditable="${X.locked(c) ? 'false' : 'plaintext-only'}" spellcheck="false">${X.esc(String(c.p.text))}</div>`
      + `<button class="cd ib" data-del title="Delete caption" aria-label="Delete caption">${TRASH}</button></div>`).join('')
      || '<p class="hint">No captions yet. Use Generate captions, or add text clips to a track.</p>';
    if (keep) (list.querySelector(`[data-cap="${keep}"] .cx`) as HTMLElement | null)?.focus();
    active = ''; sync();
  }
  /** destaca a legenda que está no cursor e a mantém à vista */
  function sync() {
    const t = X.t(), c = rows().find(q => t >= q.start - 1e-6 && t < q.start + q.dur - 1e-6), id = c?.id || '';
    for (const el of list.querySelectorAll<HTMLElement>('.cap')) el.classList.toggle('sel', el.dataset.cap === X.sel());
    if (id === active) return; active = id;
    for (const el of list.querySelectorAll<HTMLElement>('.cap')) el.classList.toggle('on', el.dataset.cap === id);
    const el = id && list.querySelector<HTMLElement>(`[data-cap="${id}"]`);
    if (el && !list.contains(document.activeElement)) { const r = el.getBoundingClientRect(), b = list.getBoundingClientRect(); if (r.top < b.top || r.bottom > b.bottom) el.scrollIntoView({ block: 'nearest' }) }
  }
  /** posição do cursor de texto dentro da legenda, em caracteres */
  function caret(ed: HTMLElement) {
    const s = getSelection(); if (!s || !s.rangeCount) return -1;
    const r = s.getRangeAt(0), pre = document.createRange(); pre.selectNodeContents(ed); pre.setEnd(r.startContainer, r.startOffset); return pre.toString().length;
  }
  /** o instante, em segundos desde o começo do clipe, em que a parte depois do cursor começa */
  function when(c: Clip, s: string, k: number) {
    const tok = [...s.matchAll(/\S+/g)], W = c.words;
    if (W && W.length === tok.length && W.every((w, i) => w[0] === tok[i][0])) {
      const i = tok.findIndex(m => m.index! + m[0].length > k); if (i < 0) return c.dur;
      const m = tok[i], w = W[i]; if (m.index! >= k) return w[1]; // o cursor está antes da palavra: corta onde ela começa
      return w[1] + (w[2] - w[1]) * (k - m.index!) / m[0].length; // no meio da palavra
    }
    const n = (q: string) => q.replace(/\s+/g, '').length, all = n(s) || 1; return c.dur * n(s.slice(0, k)) / all;
  }
  function split(c: Clip, ed: HTMLElement) {
    const s = ed.textContent || '', k = caret(ed), a = s.slice(0, k).trim(), b = s.slice(k).trim();
    if (k < 0 || !a || !b) { X.toast('Put the cursor where the caption splits'); return }
    const fps = X.P().fps, fr = 1 / fps, lt = Math.round(when(c, s, k) * fps) / fps;
    if (c.dur < 2 * fr - 1e-6) { X.toast('This caption is too short to split'); return }
    const at = c.start + Math.min(Math.max(lt, fr), Math.round((c.dur - fr) * fps) / fps);
    // as palavras de cada parte saem do texto: o corte, arredondado para o quadro, pode cair um pouco depois do início da palavra
    const W = c.words, tok = s.match(/\S+/g) || [], i = (s.slice(0, k).match(/\S+/g) || []).length;
    const same = !!W && W.length === tok.length && W.every((w, j) => w[0] === tok[j]), edge = !/\S/.test(s[k - 1] ?? ' ') || !/\S/.test(s[k] ?? ' ');
    const n = X.cut(c, at), d = n.start - c.start; c.p.text = a; n.p.text = b;
    c.name = captionClipName(a); n.name = captionClipName(b);
    if (same && edge) { c.words = W!.slice(0, i); n.words = W!.slice(i).map(([q, x, y]) => [q, +(x - d).toFixed(3), +(y - d).toFixed(3)]) }
    else { delete c.words; delete n.words } // dividiu no meio de uma palavra, ou o texto já não bate com as palavras
    X.rebuilt(n);
    render(true); const e2 = list.querySelector<HTMLElement>(`[data-cap="${n.id}"] .cx`);
    if (e2) { e2.focus(); const r = document.createRange(); r.setStart(e2, 0); r.collapse(true); getSelection()!.removeAllRanges(); getSelection()!.addRange(r) }
  }

  list.addEventListener('click', e => {
    const el = e.target as HTMLElement, row = el.closest('[data-cap]') as HTMLElement | null, c = row && byId(row.dataset.cap!); if (!c) return;
    if (el.closest('[data-del]')) { if (X.locked(c)) X.toast('That track is locked'); else X.remove(c); return }
    if (X.sel() !== c.id || X.t() < c.start || X.t() >= c.start + c.dur) X.go(c);
  });
  list.addEventListener('input', e => {
    const ed = e.target as HTMLElement, c = byId((ed.closest('[data-cap]') as HTMLElement).dataset.cap!); if (!c) return;
    c.p.text = ed.textContent || ''; c.name = captionClipName(c.p.text); sig = sigOf(tracks(), rows()); X.touched(c); // é a própria edição: a lista fica como está
  });
  list.addEventListener('focusout', () => X.commit());
  list.addEventListener('keydown', e => {
    const ed = e.target as HTMLElement; if (!ed.classList?.contains('cx')) return; e.stopPropagation(); // atalhos da timeline não valem enquanto se digita
    if (e.key === 'Escape') { ed.blur(); return }
    if (e.key !== 'Enter' || e.isComposing) return; e.preventDefault();
    if (e.metaKey || e.ctrlKey || e.shiftKey) { // ⌘Enter: segunda linha na mesma legenda. O texto continua um nó só, com a quebra dentro
      const s = ed.textContent || '', k = caret(ed); if (k < 0) return; const end = getSelection()!.toString().length;
      ed.textContent = s.slice(0, k) + '\n' + s.slice(k + end); const r = document.createRange(); r.setStart(ed.firstChild!, k + 1); r.collapse(true); getSelection()!.removeAllRanges(); getSelection()!.addRange(r);
      ed.dispatchEvent(new Event('input', { bubbles: true })); return;
    }
    const c = byId((ed.closest('[data-cap]') as HTMLElement).dataset.cap!); if (c) { X.commit(); split(c, ed) }
  });
  pick.onchange = () => { track = +pick.value; render(true) };
  up.onclick = () => { const L = rows(); if (L.length) X.upper(track, !L.every(c => c.p.upper)) };
  return { render, sync };
}
