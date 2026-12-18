// Palavras com tempo a partir do JSON do whisper-cli (-ml 1 -ojf -dtw). Sem Electron, para o teste chamar direto.
//
// Os tempos vêm do DTW (t_dtw de cada pedaço), que é estável mas atrasado. Os tempos padrão do Whisper erram
// para os dois lados quando há música (desvio de ~210 ms, medido com fala pt-BR sobre trilha). O DTW tem desvio de
// ~90 ms no começo e ~40 ms no fim. Os descontos abaixo foram medidos com o large-v3-turbo; outro modelo pede outra medida.

/** o DTW marca o primeiro pedaço da palavra ~230 ms depois de a voz começar */
export const DTW_LEAD = .23;
/** e o último pedaço ~120 ms antes de a voz acabar */
export const DTW_TAIL = .12;
/** a palavra fica na tela pelo menos isto */
const MIN_WORD = .06;

export interface Word { text: string; start: number; end: number }
interface Piece { text: string; from: number; to: number; dtw: number }

const PUNCT = /^[,.;:!?…"'”»)\]-]+$/u;

/** pedaços na ordem do arquivo. Pedaço de duração zero conta: é palavra que o Whisper pôs no mesmo instante da anterior */
function pieces(j: any): Piece[] {
  const out: Piece[] = [];
  for (const s of j?.transcription || []) for (const t of s.tokens || []) {
    const text = String(t.text ?? '');
    if (!text.trim() || /^\[_.*\]$/.test(text.trim())) continue; // [_BEG_], [_TT_…]: marcas do Whisper, não fala
    const from = Number(t.offsets?.from) / 1000, to = Number(t.offsets?.to) / 1000, dtw = Number(t.t_dtw);
    out.push({ text, from: isFinite(from) ? from : 0, to: isFinite(to) ? to : 0, dtw: isFinite(dtw) && dtw >= 0 ? dtw / 100 : -1 });
  }
  return out;
}

/**
 * Junta os pedaços em palavras: espaço no começo abre palavra nova, e pontuação vai para a anterior sem mudar o tempo
 * dela (o DTW da pontuação cai bem depois da fala). Sem DTW, usa os tempos padrão.
 */
export function wordsFrom(j: any): Word[] {
  const W: { text: string; first: Piece; last: Piece }[] = [];
  for (const p of pieces(j)) {
    const prev = W[W.length - 1], text = p.text.trim();
    if (prev && PUNCT.test(text)) { prev.text += text; continue }
    if (prev && !/^\s/u.test(p.text)) { prev.text += text; prev.last = p; continue }
    W.push({ text, first: p, last: p });
  }
  const out: Word[] = [];
  for (const w of W) {
    const dtw = w.first.dtw >= 0 && w.last.dtw >= 0;
    let start = dtw ? w.first.dtw - DTW_LEAD : w.first.from, end = dtw ? w.last.dtw + DTW_TAIL : w.last.to;
    const prev = out[out.length - 1];
    start = Math.max(0, start, prev ? prev.start : 0);
    end = Math.max(end, start + MIN_WORD);
    if (prev && prev.end > start) prev.end = Math.max(prev.start + MIN_WORD, start); // sem sobrepor a próxima
    out.push({ text: w.text, start, end });
  }
  return out;
}
