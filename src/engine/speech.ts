// Fala na timeline: onde cada palavra cai, o que é pausa, repetição ou "hum", e que trecho cortar para tirar palavras.
// Só contas, sem arquivo nem tela. O painel (transcript.ts) e o MCP usam as mesmas funções.
//
// O tempo das palavras vem do Whisper e erra até uns 90 ms. Por isso a pausa é medida no som (volume a cada 10 ms):
// o intervalo entre duas palavras só conta como pausa onde o som está mesmo baixo, então risada, música e fala que o
// Whisper não ouviu não são cortadas.
import { Clip, clamp, ltAtSrc, srcAt } from './model';

export interface Raw { text: string; start: number; end: number }
/** o que se sabe de um arquivo: as palavras, a língua e o volume em dB a cada 10 ms */
export interface Heard { words: Raw[]; lang: string; env: ArrayLike<number>; /** a língua que a pessoa escolheu ao transcrever */ asked?: string }
/** palavra na timeline, em segundos. `run` conta os trechos de fala sem buraco entre os clipes */
export interface Word { text: string; a: number; b: number; clip: string; run: number }
export type Kind = 'pause' | 'repeat' | 'filler';
/** trecho sugerido para corte. `after` é o índice da palavra anterior (-1: antes da primeira); em repetição e hesitação, `from` e `to` são as palavras que saem */
export interface Piece { kind: Kind; a: number; b: number; len: number; after: number; from?: number; to?: number }
export interface Run { a: number; b: number }

const STEP = .01, E = 1e-4;
/** faixa de valores aceitos: pausa mínima e quanto dela fica */
export const PAUSE_MIN = [.2, 5] as const, PAUSE_KEEP = [0, 1] as const;

/** palavras dos clipes na ordem da timeline. Uma palavra cortada ao meio fica com o clipe que tem a maior parte dela */
export function lineUp(clips: Clip[], heard: (c: Clip) => Heard | undefined): { words: Word[]; runs: Run[] } {
  const L = [...clips].sort((x, y) => x.start - y.start), words: Word[] = [], runs: Run[] = []; let end = -1;
  for (const c of L) {
    const h = heard(c); if (!h || c.p.freeze) continue; const s0 = c.srcIn || 0, s1 = srcAt(c, c.dur), mine: Word[] = [];
    for (const w of h.words) {
      const text = String(w.text ?? '').trim(); if (!text || Math.min(w.end, s1) - Math.max(w.start, s0) < (w.end - w.start) / 2) continue;
      const at = (s: number) => clamp(c.start + ltAtSrc(c, Math.max(0, s - s0)), c.start, c.start + c.dur), a = at(w.start), b = at(w.end); if (b > a + E) mine.push({ text, a, b, clip: c.id, run: 0 });
    }
    if (!mine.length) continue; // clipe sem fala (encerramento, trilha): nada dele vira pausa
    if (c.start > end + .02 || !runs.length) runs.push({ a: c.start, b: c.start + c.dur }); else runs[runs.length - 1].b = Math.max(runs[runs.length - 1].b, c.start + c.dur);
    end = runs[runs.length - 1].b; for (const w of mine) words.push({ ...w, run: runs.length - 1 });
  }
  words.sort((x, y) => x.a - y.a); return { words, runs };
}

const pct = (V: number[], p: number) => V.length ? V[Math.min(V.length - 1, Math.floor(V.length * p))] : -90;
const levelOf = new WeakMap<Heard, number>();
/** abaixo deste volume é silêncio. Fica entre o fundo do arquivo e a fala; com música alta por baixo da voz não sobra espaço, e nada é silêncio */
export function quietLevel(h: Heard): number {
  const hit = levelOf.get(h); if (hit !== undefined) return hit;
  const talk: number[] = [], all = Array.from(h.env).sort((a, b) => a - b); for (const w of h.words) for (let i = Math.floor(w.start / STEP); i < w.end / STEP && i < h.env.length; i++) talk.push(h.env[i]);
  talk.sort((a, b) => a - b); const speech = pct(talk, .5), floor = pct(all, .1), v = Math.min(speech - 9, Math.max(floor + 6, speech - 20)); levelOf.set(h, v); return v;
}

/** volume num instante da timeline, em dB acima do limite de silêncio (negativo: silêncio) */
function meter(clips: Clip[], heard: (c: Clip) => Heard | undefined) {
  const L = clips.map(c => ({ c, h: heard(c) })).filter((q): q is { c: Clip; h: Heard } => !!q.h && !q.c.p.freeze).sort((x, y) => x.c.start - y.c.start); let k = 0;
  return (t: number): number => {
    const on = (i: number) => !!L[i] && t >= L[i].c.start - E && t < L[i].c.start + L[i].c.dur; if (!on(k)) k = L.findIndex((_q, i) => on(i)); if (k < 0) { k = 0; return 99 }
    const { c, h } = L[k], i = Math.floor(srcAt(c, t - c.start) / STEP); return i < h.env.length ? h.env[Math.max(0, i)] - quietLevel(h) : -99;
  };
}

/** as pausas mais longas que `min` segundos; de cada uma, `keep` segundos ficam */
export function pauses(W: { words: Word[]; runs: Run[] }, clips: Clip[], heard: (c: Clip) => Heard | undefined, min: number, keep: number): Piece[] {
  const at = meter(clips, heard), out: Piece[] = [], { words, runs } = W, half = keep / 2;
  for (let r = 0; r < runs.length; r++) {
    const I = words.map((w, i) => ({ w, i })).filter(q => q.w.run === r); if (!I.length) continue;
    for (let k = 0; k <= I.length; k++) {
      const p = I[k - 1], n = I[k], x = p ? p.w.b : runs[r].a, y = n ? n.w.a : runs[r].b; if (y - x < min * .5) continue;
      // o fim de uma palavra pode ter sido marcado tarde, e o começo da outra, cedo: procura um pouco para dentro das duas
      const lo = p ? Math.max(p.w.a, x - .15) : x, hi = n ? Math.min(n.w.b, y + .15) : y; let s = -1, loud = 0, last = 0;
      const close = (e: number) => {
        if (s >= 0 && e - s >= min - E) { const edgeA = !p && s <= x + .05, edgeB = !n && e >= y - .05, a = edgeA ? x : s + half, b = edgeB ? y : e - half; if (b - a > .05) out.push({ kind: 'pause', a, b, len: e - s, after: p ? p.i : I[0].i - 1 }) } s = -1;
      };
      for (let t = lo; t < hi; t += STEP) if (at(t + STEP / 2) < 0) { if (s < 0) s = t; loud = 0; last = t + STEP } else if (s >= 0 && (loud += STEP) > .08) close(last); // um estalo curto não divide a pausa
      close(last);
    }
  }
  return out;
}

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
/** palavras que se repetem de propósito */
const TWICE = new Set(['não', 'sim', 'muito', 'muita', 'bem', 'mais', 'no', 'yes', 'very', 'really', 'never', 'nunca']);
/** a pessoa recomeçou a frase: a mesma sequência de palavras logo depois. Sai a primeira vez */
export function repeats(words: Word[]): Piece[] {
  const K = words.map(w => norm(w.text)), out: Piece[] = [];
  for (let i = 0; i < K.length; i++) {
    if (!K[i]) continue; let hit = 0;
    for (let n = Math.min(12, K.length - i - 1); n >= 1 && !hit; n--) for (let j = i + n; j <= i + n + (n >= 3 ? 5 : 0) && j + n <= K.length; j++) {
      if (words[j].run !== words[i].run || words[j].a - words[i + n - 1].b > 3) break; if (n === 1 && (TWICE.has(K[i]) || /\d/.test(K[i]))) continue;
      let same = true; for (let k = 0; k < n && same; k++) same = K[i + k] === K[j + k]; if (same) { hit = j; break }
    }
    if (hit) { out.push({ kind: 'repeat', ...spanOf(words, i, hit - 1), after: i - 1, from: i, to: hit - 1 }); i = hit - 1 }
  }
  return out;
}
const HUM = /^(h+[ãa]+n*|a+h+n+|a+h*[mn]+h*|h+u+m+|u+h+m*|h+m+|m{2,}|e+h+|é{2,}h*)$/, HUM_EN = /^(u+m+|e+r+m*)$/;
/** "hã", "hum", "é…". Em português "um" e "é" são palavras, e ficam. O Whisper costuma nem escrever estes sons */
export function fillers(words: Word[], lang: string): Piece[] {
  const out: Piece[] = []; words.forEach((w, i) => { const k = norm(w.text); if (HUM.test(k) && k !== 'ha' || (lang === 'en' && HUM_EN.test(k))) out.push({ kind: 'filler', ...spanOf(words, i, i), after: i - 1, from: i, to: i }) }); return out;
}

/** que trecho da timeline tirar para as palavras i..j sumirem. Entre as que sobram fica um respiro de até 0,2 s */
export function spanOf(words: Word[], i: number, j: number, runs?: Run[], at?: (t: number) => number): { a: number; b: number; len: number } {
  const w = words[i], z = words[j], p = words[i - 1]?.run === w.run ? words[i - 1] : null, n = words[j + 1]?.run === z.run ? words[j + 1] : null;
  let a = p ? p.b + Math.min(Math.max(0, w.a - p.b) / 2, .1) : runs ? runs[w.run].a : w.a, b = n ? n.a - Math.min(Math.max(0, n.a - z.b) / 2, .1) : runs ? runs[z.run].b : z.b;
  if (at) { // leva o corte para o ponto mais baixo do som ali perto. Na palavra que fica, entra até 40 ms, e nunca mais de um quarto dela: numa palavra curta, 40 ms já seriam metade
    const low = (t: number, lo: number, hi: number) => { let best = t, v = at(t); for (let q = Math.max(lo, t - .06); q <= Math.min(hi, t + .06); q += STEP) { const d = at(q); if (d < v - 1) { v = d; best = q } } return best };
    if (p) a = low(a, p.b - Math.min(.04, (p.b - p.a) / 4), w.a + (w.b - w.a) / 4); if (n) b = low(b, z.b - (z.b - z.a) / 4, n.a + Math.min(.04, (n.b - n.a) / 4));
  }
  // uma palavra de dois quadros precisa de folga, ou o arredondamento para quadros deixa metade dela
  if (p && w.b - w.a < .1) a = Math.min(a, w.a - .025); if (n && z.b - z.a < .1) b = Math.max(b, z.b + .025);
  if (b < a + .01) { a = w.a; b = z.b } return { a, b, len: b - a };
}
export const meterOf = meter;

/** trechos em ordem, sem sobreposição, no quadro e com pelo menos um quadro. O corte nunca passa do pedido */
export function tidyRanges(R: { a: number; b: number }[], fps: number): [number, number][] {
  const out: [number, number][] = [];
  for (const q of R.map((r): [number, number] => [Math.ceil(r.a * fps - 1e-3) / fps, Math.floor(r.b * fps + 1e-3) / fps]).filter(r => r[1] - r[0] > .5 / fps).sort((x, y) => x[0] - y[0])) { const l = out[out.length - 1]; if (l && q[0] <= l[1] + E) l[1] = Math.max(l[1], q[1]); else out.push(q) }
  return out;
}
/** parágrafos para ler: quebra numa pausa grande, num buraco ou no fim de uma frase depois de umas 25 palavras. Devolve o índice da primeira palavra de cada um */
export function paragraphs(words: Word[]): number[] {
  const out: number[] = []; let n = 0;
  words.forEach((w, i) => { const p = words[i - 1]; if (!p || p.run !== w.run || w.a - p.b > 1.2 || (n >= 25 && /[.!?…]["”']?$/.test(p.text)) || n >= 90) { out.push(i); n = 0 } n++ }); return out;
}
