// Leitura de legendas .srt e .vtt. Só texto, sem arquivo nem tela.
import { captionClipName } from './textanim';
import { Clip, mk, onFrame } from './model';

export interface Cue { a: number; b: number; text: string }
const TIME = /^\s*(?:(\d+):)?(\d{1,2}):(\d{1,2})[,.](\d{1,3})\s*-->\s*(?:(\d+):)?(\d{1,2}):(\d{1,2})[,.](\d{1,3})/;
const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', lrm: '', rlm: '' };
const plain = (s: string) => s.replace(/\{\\[^}]*\}/g, '').replace(/<\/?(?:[a-z][^>]*|\d[\d:.]*)>/gi, '').replace(/&(#\d+|[a-z]+);/gi, (m, k: string) => k[0] === '#' ? (+k.slice(1) > 0 && +k.slice(1) < 0x110000 ? String.fromCodePoint(+k.slice(1)) : '') : ENT[k.toLowerCase()] ?? m).trim();
/** as legendas do arquivo, em ordem. Aceita SRT e VTT, com ou sem número, e tira as marcas de estilo */
export function parseSubs(src: string): Cue[] {
  const L = src.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n'), out: Cue[] = [], sec = (h: string | undefined, m: string, s: string, f: string) => +(h || 0) * 3600 + +m * 60 + +s + +f.padEnd(3, '0') / 1000;
  for (let i = 0; i < L.length; i++) {
    const m = TIME.exec(L[i]); if (!m) continue; const T: string[] = [];
    while (i + 1 < L.length && L[i + 1].trim() && !TIME.test(L[i + 1])) T.push(L[++i]);
    if (i + 1 < L.length && TIME.test(L[i + 1]) && /^\s*\d+\s*$/.test(T[T.length - 1] || '')) T.pop(); // sem linha vazia entre elas: o número é da próxima
    const a = sec(m[1], m[2], m[3], m[4]), b = sec(m[5], m[6], m[7], m[8]), text = T.map(plain).filter(Boolean).join('\n'); if (text && b > a) out.push({ a, b, text });
  }
  return out.sort((x, y) => x.a - y.a);
}
/** um texto por legenda, no estilo das do Whisper. Duas ao mesmo tempo: a primeira acaba quando a outra começa */
export function subClips(Q: Cue[], W: number, H: number, fps: number): Clip[] {
  const size = Math.max(34, Math.min(82, Math.round(H * .054))), out: Clip[] = [], f = (v: number) => Math.round(v * fps), J: { a: number; b: number; text: string }[] = [];
  for (const q of Q) { const a = f(q.a), l = J[J.length - 1]; if (l && l.a === a) { l.text += '\n' + q.text; l.b = Math.max(l.b, f(q.b)); continue } if (l && l.b > a) l.b = a; J.push({ a, b: Math.max(a + 1, f(q.b)), text: q.text }) }
  for (const q of J) { const s = onFrame(q.a / fps, fps); out.push(mk('text', { name: captionClipName(q.text), start: s, dur: +(onFrame(q.b / fps, fps) - s).toFixed(6), x: W / 2, y: H * .84, w: W * .94, h: H * .17, text: q.text, font: 'Inter', size, weight: 800, fill: '#ffffff', align: 'center', shX: 0, shY: 4, shB: 12, shC: '#000000', shA: .88 }, W, H)) }
  return out;
}
