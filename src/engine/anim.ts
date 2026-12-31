// Motor de animação do Avantik. Cada propriedade animada é uma trilha de trechos (de um valor a outro,
// com uma curva). O valor num instante depende só desse instante, nunca do caminho até ele: tocar,
// pular na timeline e exportar em partes dão sempre o mesmo quadro.

export type Ease = (x: number) => number;
export type Val = number | string;

const rd = (v: number) => Math.round(v * 1e7) / 1e7;
const n5 = (v: number) => Math.round(v * 1e5) / 1e5 || 0;

/** a curva ao contrário: a saída de um efeito é a entrada dele de trás para a frente */
export const flip = (f: Ease): Ease => x => 1 - f(1 - x);
const pow = (n: number): Ease => x => x ** n;
export const powIn = pow, powOut = (n: number) => flip(pow(n));
/** troca de valor em degraus iguais */
export const steps = (n: number): Ease => x => Math.min(n, Math.floor(x * (n + 1))) / n;

/* ---------- cores ---------- */
const seen = new Map<string, number[] | null>(); let pen: CanvasRenderingContext2D | null = null;
function rgb(s: string): number[] | null {
  const was = seen.get(s); if (was !== undefined) return was; let c: number[] | null = null;
  if (typeof CSS !== 'undefined' && CSS.supports('color', s)) {
    pen ||= document.createElement('canvas').getContext('2d')!; pen.fillStyle = '#000'; pen.fillStyle = s; const q = String(pen.fillStyle), m = q.match(/[\d.]+/g);
    c = q[0] === '#' ? [1, 3, 5].map(i => parseInt(q.slice(i, i + 2), 16)).concat(1) : m && m.length >= 3 ? [+m[0], +m[1], +m[2], m[3] === undefined ? 1 : +m[3]] : null;
  }
  seen.set(s, c); return c;
}
function mix(a: Val, b: Val, u: number): Val {
  if (typeof a === 'number' && typeof b === 'number') return a + (b - a) * u;
  const x = rgb(String(a)), y = rgb(String(b)); if (!x || !y) return u < 1 ? a : b;
  const q = x.map((v, i) => v + (y[i] - v) * u); return `rgba(${q.slice(0, 3).map(v => Math.max(0, Math.min(255, Math.round(v)))).join()},${n5(Math.max(0, Math.min(1, q[3])))})`;
}

/* ---------- trilhas ---------- */
type Seg = { a: number; b: number; v0: Val; v1: Val; f: Ease };
export class Track {
  private L: Seg[] = []; private cross = false; a = Infinity; b = -Infinity;
  constructor(private base: Val | undefined) { }
  add(v0: Val, v1: Val, at: number, d: number, f: Ease) {
    const s = { a: rd(at), b: rd(at + d), v0, v1, f }, L = this.L; let i = L.length; while (i && L[i - 1].a > s.a) i--;
    L.splice(i, 0, s); this.a = Math.min(this.a, s.a); this.b = Math.max(this.b, s.b);
    this.cross ||= (i > 0 && L[i - 1].b > s.a) || (i < L.length - 1 && s.b > L[i + 1].a);
  }
  /** trecho que manda no instante t: o que começou por último entre os que estão correndo; se nenhum está, o último a terminar */
  private pick(t: number): Seg | null {
    const L = this.L; let lo = 0, hi = L.length; while (lo < hi) { const m = (lo + hi) >> 1; if (L[m].a <= t) lo = m + 1; else hi = m }
    if (!lo) return null; const s = L[lo - 1]; if (t < s.b || !this.cross) return s;
    let end = s; for (let i = lo - 2; i >= 0; i--) { if (t < L[i].b) return L[i]; if (L[i].b > end.b) end = L[i] } return end;
  }
  at(t: number): Val | undefined { const s = this.pick(t); return !s ? this.base : t >= s.b ? s.v1 : mix(s.v0, s.v1, s.f((t - s.a) / (s.b - s.a))) }
  /** em movimento, inclusive ao passar por um keyframe: o elemento é desenhado do mesmo jeito do começo ao fim */
  busy(t: number) { if (t <= this.a || t >= this.b) return false; const s = this.pick(t); return !!s && t < s.b }
}

/* ---------- elementos ---------- */
const TF = new Set(['x', 'y', 'z', 'rotation', 'rotationX', 'rotationY', 'scale']);
const DEF: Record<string, number> = { scale: 1, opacity: 1 };
/** os valores atuais de um elemento e como escrevê-los na tela */
export class Node {
  v: Record<string, Val | undefined> = {}; private dirty = false; private live = false;
  /** tremor somado na hora de desenhar. Não entra em v, então não acumula nem substitui keyframe */
  private jx = 0; private jy = 0; private jr = 0;
  /** mid: x e y apontam para o centro do elemento; own: propriedades com escrita própria */
  constructor(public el: Element, private mid = false, private own: Record<string, (v: Val) => void> = {}) { }
  /** deslocamento do tremor, em pixels e graus. Zero desenha a mesma transformação de antes */
  nudge(x: number, y: number, r: number) {
    const a = n5(x), b = n5(y), c = n5(r);
    if (a === this.jx && b === this.jy && c === this.jr) return;
    this.jx = a; this.jy = b; this.jr = c; this.dirty = true;
  }
  num(k: string) { const v = parseFloat(String(this.v[k] ?? DEF[k] ?? 0)); return isFinite(v) ? v : 0 }
  set(vars: Record<string, Val | undefined>) { for (const k in vars) this.put(k, vars[k]); this.flush(); return this }
  put(k: string, v: Val | undefined) {
    if (this.v[k] === v) return; this.v[k] = v; if (TF.has(k)) { this.dirty = true; return }
    if (this.own[k]) { if (v !== undefined) this.own[k](v); return }
    const S = (this.el as HTMLElement).style, s = v === undefined ? '' : typeof v === 'number' ? String(n5(v)) : v;
    if (k.startsWith('--')) S.setProperty(k, s); else if (k === 'wipe') { // com fundo no texto (textbg.ts), o corte começa e acaba na borda da caixa
      const x = +S.getPropertyValue('--wx') || 0, y = +S.getPropertyValue('--wy') || 0;
      S.clipPath = s && (x || y ? `inset(${-y}em calc(${s}% + ${n5((+s / 50 - 1) * x)}em) ${-y}em ${-x}em)` : `inset(0% ${s}% 0% 0%)`);
    }
    else (S as any)[k] = s && (k === 'width' || k === 'height' || k === 'fontSize') ? s + 'px' : s;
  }
  /** em movimento o elemento ganha camada própria na placa de vídeo, o que deixa a prévia lisa */
  moving(on: boolean) { if (on !== this.live) { this.live = on; this.dirty = true } }
  flush() {
    if (!this.dirty) return; this.dirty = false; const g = (k: string) => n5(this.num(k)), z = g('z');
    const x = n5(this.num('x') + this.jx), y = n5(this.num('y') + this.jy), rot = n5(this.num('rotation') + this.jr);
    let s = (this.mid ? 'translate(-50%, -50%) ' : '') + (z || this.live ? `translate3d(${x}px, ${y}px, ${z}px)` : `translate(${x}px, ${y}px)`);
    if (rot) s += ` rotate(${rot}deg)`;
    for (const [k, f] of [['rotationY', 'rotateY'], ['rotationX', 'rotateX']]) if (g(k)) s += ` ${f}(${g(k)}deg)`;
    if (g('scale') !== 1) s += ` scale(${g('scale')})`; (this.el as HTMLElement).style.transform = s;
  }
}

/** as animações de um clipe */
export class Reel {
  private T = new Map<Node, Map<string, Track>>(); private F: ((t: number) => void)[] = []; private a = Infinity; private b = -Infinity; private last = NaN;
  /** passos no tempo de verdade, que não esperam a animação em menos quadros */
  private live = { F: [] as ((t: number) => void)[], a: Infinity, b: -Infinity, last: NaN };
  add(n: Node, k: string, v0: Val, v1: Val, at: number, d: number, f: Ease) {
    let M = this.T.get(n); if (!M) this.T.set(n, M = new Map()); let q = M.get(k); if (!q) M.set(k, q = new Track(n.v[k]));
    q.add(v0, v1, at, d, f); this.a = Math.min(this.a, q.a); this.b = Math.max(this.b, q.b);
  }
  /** passo livre, chamado enquanto t passa pelo trecho [a, b] */
  step(a: number, b: number, f: (t: number) => void) { this.F.push(f); this.a = Math.min(this.a, rd(a)); this.b = Math.max(this.b, rd(b)) }
  /** o mesmo, mas chamado sempre com o tempo real (visibilidade, e tremor que vem de outra camada) */
  stepLive(a: number, b: number, f: (t: number) => void) { const L = this.live; L.F.push(f); L.a = Math.min(L.a, rd(a)); L.b = Math.max(L.b, rd(b)) }
  /** t0: instante da animação; real: o da timeline. Só diferem num clipe que anima em menos quadros */
  seek(t0: number, real = t0) {
    this.pose(t0); const L = this.live, t = rd(real), l = L.last; if (l === t || (l < L.a && t < L.a) || (l >= L.b && t >= L.b)) return; L.last = t; for (const f of L.F) f(t);
  }
  private pose(t0: number) {
    const t = rd(t0), l = this.last; if (l === t || (l < this.a && t < this.a) || (l >= this.b && t >= this.b)) return; this.last = t; // parado: antes de tudo ou depois de tudo
    for (const [n, M] of this.T) { let on = false; for (const [k, q] of M) { n.put(k, q.at(t)); if (!on && TF.has(k)) on = q.busy(t) } n.moving(on); n.flush() }
    for (const f of this.F) f(t);
  }
}

/** os mesmos movimentos em números, para saber a posição em instantes que não são o da tela */
export class Pose {
  private T = new Map<string, Track>();
  constructor(private base: Record<string, number>) { }
  add(k: string, v0: number, v1: number, at: number, d: number, f: Ease) { let q = this.T.get(k); if (!q) this.T.set(k, q = new Track(this.base[k])); q.add(v0, v1, at, d, f) }
  at(t: number): Record<string, number> { const o = { ...this.base }, u = rd(t); for (const [k, q] of this.T) o[k] = q.at(u) as number; return o }
}
