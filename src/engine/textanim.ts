// Animações de texto puras e determinísticas: entrada/saída por letra ou palavra, loops contínuos e ritmo por palavra.
// Sem DOM: roda igual na prévia, na exportação e nos testes unitários.
import { Clip, clamp, EF, ltAtSrc, mk, srcAt } from './model';

/** presets de entrada/saída exclusivos de texto (além dos presets gerais de PRESETS) */
export const TEXT_CHAR_IO = new Set(['type', 'charPop', 'charRise', 'charDrop', 'charBlur', 'charWave', 'charSwing']);
export const TEXT_WORD_IO = new Set(['wordPop', 'wordRise', 'wordBlur']);
export const TEXT_WHOLE_IO = new Set(['tracking', 'glitchTxt']);
export const TEXT_ONLY_PRESETS = new Set([...TEXT_CHAR_IO, ...TEXT_WORD_IO, ...TEXT_WHOLE_IO]);

export const TEXT_LOOPS: Record<string, string> = {
  '': 'None',
  float: 'Float',
  pulse: 'Pulse',
  bounce: 'Bounce',
  wiggle: 'Wiggle',
  sway: 'Pendulum sway',
  wave: 'Wave letters',
  charBounce: 'Bouncing letters',
  neon: 'Neon pulse',
  rainbow: 'Color cycle',
  jitter: 'Hand-drawn jitter',
};
export const TEXT_CHAR_LOOPS = new Set(['wave', 'charBounce']);

export const WORD_ANIMS: Record<string, string> = {
  '': 'None',
  active: 'Highlight active word',
  karaoke: 'Karaoke fill',
  pill: 'Highlight box',
  pop: 'Pop active word',
  bounce: 'Bounce active word',
  reveal: 'Word by word',
  fadeWord: 'Fade word by word',
  single: 'One word at a time',
  glow: 'Glow active word',
  underline: 'Underline active word',
};

export interface TextCombo {
  label: string;
  inA?: { k: string; d: number };
  outA?: { k: string; d: number };
  p: Partial<{ txLoop: string; txLoopS: number; txLoopA: number; wdAnim: string; wdCol: string; wdBg: string; wdS: number }>;
}

/** curva do pop rápido de legenda: 0,72 → 1,08 na metade (linear) → 1,0 no fim (linear) */
export const quickPopEase = (x: number) => x <= .5 ? (18 / 7) * x : (9 / 7) - (4 / 7) * (x - .5);

/** combinações prontas de entrada, saída, loop e animação por palavra */
export const TEXT_COMBOS: Record<string, TextCombo> = {
  captionQuickPop: { label: 'Caption quick pop', inA: { k: 'quickPop', d: .133 }, outA: { k: 'none', d: .2 }, p: { txLoop: '', wdAnim: '' } },
  captionPop: { label: 'Caption pop', inA: { k: 'wordPop', d: .35 }, outA: { k: 'fade', d: .2 }, p: { txLoop: '', wdAnim: 'pop', wdCol: '#ffd23f', wdS: 1 } },
  captionPill: { label: 'Caption pill', inA: { k: 'fade', d: .2 }, outA: { k: 'fade', d: .2 }, p: { txLoop: '', wdAnim: 'pill', wdCol: '#ffffff', wdBg: '#875bff', wdS: 1 } },
  karaokeGlow: { label: 'Karaoke glow', inA: { k: 'fade', d: .25 }, outA: { k: 'fade', d: .25 }, p: { txLoop: '', wdAnim: 'glow', wdCol: '#38ef7d', wdS: 1 } },
  oneWord: { label: 'One-word punch', inA: { k: 'none', d: .3 }, outA: { k: 'none', d: .2 }, p: { txLoop: '', wdAnim: 'single', wdCol: '#ffd23f', wdS: 1.15 } },
  wordByWord: { label: 'Word by word', inA: { k: 'none', d: .3 }, outA: { k: 'fade', d: .2 }, p: { txLoop: '', wdAnim: 'reveal', wdCol: '#ffd23f', wdS: 1 } },
  cinematic: { label: 'Cinematic title', inA: { k: 'tracking', d: .8 }, outA: { k: 'blurIn', d: .6 }, p: { txLoop: 'float', txLoopS: .7, txLoopA: .8, wdAnim: '' } },
  typewriter: { label: 'Typewriter', inA: { k: 'type', d: .8 }, outA: { k: 'fade', d: .3 }, p: { txLoop: '', wdAnim: '' } },
  waveBounce: { label: 'Wave letters', inA: { k: 'charRise', d: .6 }, outA: { k: 'charBlur', d: .4 }, p: { txLoop: 'wave', txLoopS: 1.1, txLoopA: 1, wdAnim: '' } },
  neonSign: { label: 'Neon flicker', inA: { k: 'glitchTxt', d: .45 }, outA: { k: 'fade', d: .3 }, p: { txLoop: 'neon', txLoopS: 1.2, txLoopA: 1, wdAnim: '' } },
  handDrawn: { label: 'Hand-drawn', inA: { k: 'charPop', d: .5 }, outA: { k: 'charDrop', d: .4 }, p: { txLoop: 'jitter', txLoopS: 1, txLoopA: 1, wdAnim: '' } },
};

/** o texto precisa de spans por palavra ou por letra? */
export function textSplitMode(c: Clip): 'none' | 'word' | 'char' {
  if (c.type !== 'text' || c.p.num) return 'none';
  if (TEXT_CHAR_IO.has(c.inA.k) || TEXT_CHAR_IO.has(c.outA.k) || TEXT_CHAR_LOOPS.has(c.p.txLoop || '')) return 'char';
  if (TEXT_WORD_IO.has(c.inA.k) || TEXT_WORD_IO.has(c.outA.k) || !!c.p.wdAnim) return 'word';
  return 'none';
}

export function hasTextAnim(c: Clip): boolean {
  if (c.type !== 'text' || c.p.num) return false;
  return textSplitMode(c) !== 'none' || TEXT_WHOLE_IO.has(c.inA.k) || TEXT_WHOLE_IO.has(c.outA.k) || !!c.p.txLoop;
}

export interface Token { text: string; wordIdx: number }
/** quebra o texto em palavras e espaços/quebras de linha, preservando o layout exato */
export function tokenizeWords(text: string): Token[] {
  const out: Token[] = [];
  let idx = 0;
  for (const m of text.matchAll(/(\S+|\s+)/g)) {
    const s = m[0];
    if (/^\s+$/.test(s)) out.push({ text: s, wordIdx: -1 });
    else out.push({ text: s, wordIdx: idx++ });
  }
  return out;
}

/** devolve o intervalo [início, fim] em segundos locais para cada palavra do texto.
 *  Quando o clipe tem tempos do Whisper (`c.words`), usa os tempos reais da fala; senão distribui pela duração do clipe. */
export function wordTimings(c: Clip, words: string[]): [number, number][] {
  const n = words.length;
  if (!n) return [];
  const dur = Math.max(.05, c.dur || 1);
  if (Array.isArray(c.words) && c.words.length === n) {
    return c.words.map(([, a, b], i) => {
      const s = clamp(+a || 0, 0, dur);
      const nextS = i + 1 < n ? clamp(+c.words![i + 1][1] || dur, s, dur) : dur;
      const e = Math.max(s + .02, Math.min(dur, Math.max(+b || s + .05, s + .02), Math.max(nextS, +b || 0)));
      return [s, e];
    });
  }
  // se o texto foi editado depois do Whisper, respeita o trecho [início, fim] falado
  const t0 = Array.isArray(c.words) && c.words.length ? clamp(+c.words[0][1] || 0, 0, dur * .8) : 0;
  const t1 = Array.isArray(c.words) && c.words.length ? clamp(+c.words[c.words.length - 1][2] || dur, t0 + .05, dur) : dur;
  const span = Math.max(.05, t1 - t0);
  const weights = words.map(w => Math.max(2, w.replace(/[^\p{L}\p{N}]/gu, '').length));
  const sum = weights.reduce((a, b) => a + b, 0) || n;
  let cur = t0;
  return weights.map((w, i) => {
    const d = span * (w / sum);
    const a = cur, b = i === n - 1 ? t1 : cur + d;
    cur = b;
    return [a, Math.max(a + .01, b)];
  });
}

export interface UnitPose { op: number; dx: number; dy: number; s: number; rot: number; blur: number }
const UNIT_IDLE: UnitPose = { op: 1, dx: 0, dy: 0, s: 1, rot: 0, blur: 0 };

/** progresso escalonado [0, 1] do item `idx` de `total` durante a janela [0, 1] da entrada ou saída */
function staggerP(u: number, isIn: boolean, idx: number, total: number): number {
  const n = Math.max(1, total);
  const order = isIn ? idx : n - 1 - idx;
  const win = n === 1 ? 1 : Math.min(.55, Math.max(.22, 1.8 / (n + 1)));
  const start = n === 1 ? 0 : (1 - win) * (order / (n - 1));
  const raw = clamp((u - start) / win, 0, 1);
  return isIn ? raw : 1 - raw;
}

/** pose de entrada ou saída de uma letra (.ch) ou palavra (.wd) em u ∈ [0, 1] */
export function unitIO(kind: string, u: number, isIn: boolean, idx: number, total: number): UnitPose {
  if (kind === 'type') {
    const n = Math.max(1, total);
    const k = isIn ? (u <= 0 ? 0 : Math.min(n, Math.ceil(u * n - 1e-6))) : Math.max(0, n - Math.ceil(u * n - 1e-6));
    return { ...UNIT_IDLE, op: idx < k ? 1 : 0 };
  }
  const p = staggerP(clamp(u, 0, 1), isIn, idx, total);
  if (p >= 1 - 1e-6) return UNIT_IDLE;
  if (p <= 1e-6) {
    if (kind === 'charPop' || kind === 'wordPop') return { op: 0, dx: 0, dy: 0, s: .2, rot: 0, blur: 0 };
    if (kind === 'charRise' || kind === 'wordRise') return { op: 0, dx: 0, dy: .55, s: 1, rot: 0, blur: 0 };
    if (kind === 'charDrop') return { op: 0, dx: 0, dy: -.65, s: 1, rot: 0, blur: 0 };
    if (kind === 'charBlur' || kind === 'wordBlur') return { op: 0, dx: 0, dy: 0, s: 1.18, rot: 0, blur: 14 };
    if (kind === 'charWave') return { op: 0, dx: 0, dy: .45, s: .85, rot: -10, blur: 0 };
    if (kind === 'charSwing') return { op: 0, dx: 0, dy: .15, s: .9, rot: -26, blur: 0 };
    return UNIT_IDLE;
  }
  const eOut = EF.out(p), eBack = EF.back(p), eBnc = EF.bounce(p);
  if (kind === 'charPop' || kind === 'wordPop') return { op: clamp(p * 3.2, 0, 1), dx: 0, dy: 0, s: .2 + .8 * eBack, rot: 0, blur: 0 };
  if (kind === 'charRise' || kind === 'wordRise') return { op: clamp(p * 2.2, 0, 1), dx: 0, dy: (1 - eOut) * .55, s: 1, rot: 0, blur: 0 };
  if (kind === 'charDrop') return { op: clamp(p * 3, 0, 1), dx: 0, dy: -(1 - eBnc) * .65, s: 1, rot: 0, blur: 0 };
  if (kind === 'charBlur' || kind === 'wordBlur') return { op: eOut, dx: 0, dy: 0, s: 1 + (1 - eOut) * .18, rot: 0, blur: (1 - eOut) * 14 };
  if (kind === 'charWave') {
    const wave = Math.sin((1 - p) * Math.PI * 1.35) * (1 - p);
    return { op: clamp(p * 2.5, 0, 1), dx: 0, dy: wave * .45 + (1 - eOut) * .2, s: .85 + .15 * eOut, rot: -10 * (1 - eOut), blur: 0 };
  }
  if (kind === 'charSwing') return { op: clamp(p * 2.6, 0, 1), dx: 0, dy: (1 - eOut) * .15, s: .9 + .1 * eBack, rot: -26 * (1 - eBack), blur: 0 };
  return UNIT_IDLE;
}

/** hash determinístico em [-1, 1] para glitch e tremor desenhado à mão */
const hash1 = (n: number) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return (x - Math.floor(x)) * 2 - 1 };

export interface WholeIO { op: number; dx: number; lsEm: number; blur: number; skew: number }
/** presets de entrada/saída de texto inteiro (tracking, glitch) em u ∈ [0, 1] */
export function wholeIO(kind: string, u: number, isIn: boolean): WholeIO {
  const p = isIn ? clamp(u, 0, 1) : 1 - clamp(u, 0, 1);
  if (p >= 1 - 1e-6) return { op: 1, dx: 0, lsEm: 0, blur: 0, skew: 0 };
  if (kind === 'tracking') {
    const e = EF.out(p);
    return { op: clamp(p * 2, 0, 1), dx: 0, lsEm: (1 - e) * .42, blur: (1 - e) * 4, skew: 0 };
  }
  if (kind === 'glitchTxt') {
    if (p <= 1e-6) return { op: 0, dx: 0, lsEm: 0, blur: 0, skew: 0 };
    const step = Math.floor(p * 14), mag = (1 - p);
    const dx = hash1(step * 3.1) * 28 * mag;
    const skew = hash1(step * 7.3) * 18 * mag;
    const op = hash1(step * 11.7) > -.55 || p > .65 ? clamp(p * 2.2, 0, 1) : .15;
    return { op, dx, lsEm: 0, blur: mag * 2, skew };
  }
  return { op: 1, dx: 0, lsEm: 0, blur: 0, skew: 0 };
}

export interface LoopPose { dx: number; dy: number; s: number; rot: number; op: number; glow: number; hue: number }
/** loop contínuo determinístico aplicado sobre o bloco de texto inteiro */
export function textLoopAt(kind: string, lt: number, speed = 1, amp = 1): LoopPose {
  const idle: LoopPose = { dx: 0, dy: 0, s: 1, rot: 0, op: 1, glow: 0, hue: 0 };
  if (!kind || TEXT_CHAR_LOOPS.has(kind)) return idle;
  const sp = clamp(+speed || 1, .2, 5), a = clamp(isFinite(+amp) ? +amp : 1, 0, 2);
  if (a <= 1e-5) return idle;
  const ph = Math.max(0, lt) * sp * Math.PI * 2;
  if (kind === 'float') return { ...idle, dy: Math.sin(ph * .45) * 14 * a };
  if (kind === 'pulse') return { ...idle, s: 1 + Math.sin(ph * .8) * .08 * a };
  if (kind === 'bounce') {
    const b = Math.abs(Math.sin(ph * .75));
    return { ...idle, dy: -b * 22 * a, s: 1 + (1 - b) * .04 * a };
  }
  if (kind === 'wiggle') return { ...idle, rot: Math.sin(ph * 1.4) * 5.5 * a, dy: Math.cos(ph * 2.8) * 3 * a };
  if (kind === 'sway') return { ...idle, dx: Math.sin(ph * .4) * 18 * a, rot: Math.sin(ph * .4) * 4 * a };
  if (kind === 'neon') {
    const f = .5 + .5 * Math.sin(ph * 1.2) + .22 * hash1(Math.floor(lt * 16 * sp));
    return { ...idle, op: clamp(1 - .28 * a * (1 - clamp(f, 0, 1)), .35, 1), glow: clamp(f, .15, 1.3) * 16 * a };
  }
  if (kind === 'rainbow') return { ...idle, hue: (Math.max(0, lt) * 120 * sp * a) % 360 };
  if (kind === 'jitter') {
    const f = Math.floor(Math.max(0, lt) * 10 * sp);
    return { ...idle, dx: hash1(f * 1.7) * 4 * a, dy: hash1(f * 3.9) * 4 * a, rot: hash1(f * 6.1) * 2.2 * a };
  }
  return idle;
}

/** loop contínuo por letra (.ch) */
export function charLoopAt(kind: string, lt: number, speed: number, amp: number, idx: number): { dy: number; s: number; rot: number } {
  if (!TEXT_CHAR_LOOPS.has(kind)) return { dy: 0, s: 1, rot: 0 };
  const sp = clamp(+speed || 1, .2, 5), a = clamp(isFinite(+amp) ? +amp : 1, 0, 2);
  if (a <= 1e-5) return { dy: 0, s: 1, rot: 0 };
  const ph = Math.max(0, lt) * sp * Math.PI * 2 - idx * .55;
  if (kind === 'wave') return { dy: Math.sin(ph * .85) * .16 * a, s: 1, rot: Math.cos(ph * .85) * 4 * a };
  if (kind === 'charBounce') {
    const w = Math.max(0, Math.sin(ph * .95));
    return { dy: -(w * w) * .24 * a, s: 1 + w * .1 * a, rot: 0 };
  }
  return { dy: 0, s: 1, rot: 0 };
}

export interface WordPose { show: boolean; op: number; dy: number; s: number; color: string; bg: string; glow: string; underline: string }
/** pose de uma palavra no tempo local `lt`, dado seu intervalo [start, end] */
export function wordPoseAt(kind: string, lt: number, start: number, end: number, amp: number, col: string, bg: string): WordPose {
  const idle: WordPose = { show: true, op: 1, dy: 0, s: 1, color: '', bg: '', glow: '', underline: '' };
  if (!kind) return idle;
  const a = clamp(isFinite(+amp) ? +amp : 1, .2, 2);
  const active = lt >= start - 1e-4 && lt < end + 1e-4;
  const past = lt >= end;
  const dur = Math.max(.04, end - start);
  const u = clamp((lt - start) / Math.min(.22, dur), 0, 1);

  if (kind === 'active') return active ? { ...idle, color: col } : idle;
  if (kind === 'karaoke') return active || past ? { ...idle, color: col } : idle;
  if (kind === 'pill') {
    if (!active) return idle;
    const pop = 1 + (1 - EF.out(u)) * .06 * a;
    return { ...idle, color: col, bg, s: pop };
  }
  if (kind === 'pop') {
    if (!active) return idle;
    const s = 1 + .22 * a * EF.back(u);
    return { ...idle, color: col, s };
  }
  if (kind === 'bounce') {
    if (!active) return idle;
    const jump = Math.sin(u * Math.PI) * .22 * a;
    return { ...idle, color: col, dy: -jump, s: 1 + .14 * a * Math.sin(u * Math.PI) };
  }
  if (kind === 'reveal') {
    if (lt < start - 1e-4) return { ...idle, op: 0, s: .7 };
    const e = EF.back(u);
    return { ...idle, op: clamp(u * 4, 0, 1), s: .7 + .3 * e, color: active ? col : '' };
  }
  if (kind === 'fadeWord') {
    if (lt < start - 1e-4) return { ...idle, op: 0, dy: .28 };
    const e = EF.out(u);
    return { ...idle, op: e, dy: (1 - e) * .28 };
  }
  if (kind === 'single') {
    if (!active) return { ...idle, show: false, op: 0 };
    const e = EF.back(u);
    return { ...idle, show: true, op: clamp(u * 5, 0, 1), s: .65 + .35 * e * (1 + .08 * (a - 1)), color: col };
  }
  if (kind === 'glow') {
    if (!active) return idle;
    const r = Math.round(14 * a);
    return { ...idle, color: col, glow: `0 0 ${r}px ${col}, 0 0 ${r * 2}px ${col}` };
  }
  if (kind === 'underline') {
    if (!active) return idle;
    return { ...idle, color: col, underline: col };
  }
  return idle;
}

export interface TimedWord { text: string; a: number; b: number; clipId?: string }

/** nome do clipe de legenda derivado do próprio texto (uma linha, até 48 caracteres) */
export function captionClipName(text: string): string {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  if (!s) return 'Caption';
  return s.length > 48 ? s.slice(0, 47).trimEnd() + '…' : s;
}

/** projeta as palavras transcritas de um arquivo para o intervalo na timeline do clipe (aceita velocidade fixa e rampa) */
export function mapClipWords(c: Clip, rawWords: { text: string; start: number; end: number }[]): TimedWord[] {
  const src0 = c.srcIn || 0, src1 = srcAt(c, c.dur), lower = c.start, upper = c.start + c.dur;
  const out: TimedWord[] = [];
  for (const w of rawWords) {
    const text = String(w.text ?? '').trim();
    if (!text || w.end <= src0 + 1e-4 || w.start >= src1 - 1e-4) continue;
    const a = clamp(c.start + ltAtSrc(c, Math.max(0, w.start - src0)), lower, upper);
    const b = clamp(c.start + ltAtSrc(c, Math.max(0, w.end - src0)), lower, upper);
    if (b > a + 1e-4) out.push({ text, a, b, clipId: c.id });
  }
  return out;
}

/** agrupa palavras da timeline (de um clipe ou do projeto inteiro) em clipes de legenda sem sobreposição */
export function groupCaptionWords(wordsIn: TimedWord[], W: number, H: number, fps: number): Clip[] {
  const sorted = [...wordsIn].filter(w => w.text && w.b > w.a + 1e-4).sort((x, y) => x.a - y.a || x.b - y.b);
  const words: TimedWord[] = [];
  for (const w of sorted) {
    const prev = words[words.length - 1];
    if (prev && w.a < prev.b) {
      // evita palavras duplicadas no mesmo instante (ex.: dois clipes sobrepostos)
      if (Math.abs(w.a - prev.a) < 0.08 && w.text.toLowerCase() === prev.text.toLowerCase()) continue;
      prev.b = Math.max(prev.a + 0.03, w.a);
    }
    words.push({ ...w });
  }
  if (!words.length) return [];

  const size = clamp(Math.round(H * .054), 34, 82), maxChars = Math.min(40, Math.max(22, Math.floor(W / (size * .58))));
  const groups: { text: string; a: number; b: number; w: TimedWord[] }[] = [];
  let line: TimedWord[] = [];
  const flush = () => { if (line.length) { groups.push({ text: line.map(w => w.text).join(' '), a: line[0].a, b: line[line.length - 1].b, w: line }); line = [] } };
  for (const w of words) {
    const prev = line[line.length - 1], current = line.map(q => q.text).join(' ');
    const pause = prev ? w.a - prev.b : 0;
    const sentence = !!prev && (/[.!?…]$/.test(prev.text) || /^\p{Lu}/u.test(w.text));
    const cutGap = !!prev && prev.clipId !== w.clipId && pause > .12;
    if (prev && (sentence || cutGap || pause > .48 || line.length >= 6 || current.length + 1 + w.text.length > maxChars || w.b - line[0].a > 3.1)) flush();
    line.push(w);
  }
  flush();

  // não deixa uma palavra sozinha numa legenda; nome próprio no fim pode ficar
  for (let i = 0; i < groups.length;) {
    if (groups[i].text.trim().split(/\s+/).length > 1) { i++; continue }
    if (i === groups.length - 1 && /^\p{Lu}/u.test(groups[i].text)) { i++; continue }
    const left = groups[i - 1], here = groups[i], right = groups[i + 1];
    if (left && left.text.length + 1 + here.text.length <= maxChars && here.b - left.a <= 3.8 && here.a - left.b < .6) { left.text += ' ' + here.text; left.b = here.b; left.w = [...left.w, ...here.w]; groups.splice(i, 1); continue }
    if (right && here.text.length + 1 + right.text.length <= maxChars && right.b - here.a <= 3.8 && right.a - here.b < .6) { right.text = here.text + ' ' + right.text; right.a = here.a; right.w = [...here.w, ...right.w]; groups.splice(i, 1); continue }
    i++;
  }

  const clips: Clip[] = [];
  for (let i = 0; i < groups.length; i++) {
    const g = groups[i], next = groups[i + 1];
    const a = Math.round(g.a * fps);
    let b = Math.max(a + 1, Math.round(g.b * fps));
    if (next) {
      const na = Math.round(next.a * fps);
      if (b > na && na > a) b = na;
    }
    const q0 = mk('text', { name: captionClipName(g.text), start: a / fps, dur: (b - a) / fps, x: W / 2, y: H * .84, w: W * .94, h: H * .17, text: g.text, font: 'Inter', size, weight: 800, fill: '#ffffff', align: 'center', shX: 0, shY: 4, shB: 12, shC: '#000000', shA: .88 }, W, H);
    q0.words = g.w.map(w => [w.text, +(w.a - a / fps).toFixed(3), +(w.b - a / fps).toFixed(3)]);
    clips.push(q0);
  }
  return clips;
}
