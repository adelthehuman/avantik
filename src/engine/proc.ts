// Animação procedural determinística: comportamentos paramétricos empilháveis
// e avaliador seguro de expressões matemáticas (sem eval nem new Function).

export type ProcKind = 'float' | 'orbit' | 'pendulum' | 'bounce' | 'spin' | 'pulse' | 'wiggle' | 'blink' | 'scroll';
export type ProcAxis = 'x' | 'y' | 'both';

export interface ProcItem {
  id: string;
  kind: ProcKind;
  speed: number;
  amp: number;
  phase: number;
  axis?: ProcAxis;
  seed?: number;
  on?: boolean;
}

export interface ProcMeta {
  label: string;
  defSpeed: number;
  defAmp: number;
  ampLabel: string;
  ampMax: number;
  hasAxis?: boolean;
}

export const PROC_KINDS: Record<ProcKind, ProcMeta> = {
  float:    { label: 'Float',    defSpeed: 0.5, defAmp: 24,  ampLabel: 'Amplitude (px)', ampMax: 300, hasAxis: true },
  orbit:    { label: 'Orbit',    defSpeed: 0.4, defAmp: 80,  ampLabel: 'Radius (px)',    ampMax: 500 },
  pendulum: { label: 'Pendulum', defSpeed: 0.6, defAmp: 20,  ampLabel: 'Angle (°)',      ampMax: 180 },
  bounce:   { label: 'Bounce',   defSpeed: 1.0, defAmp: 60,  ampLabel: 'Height (px)',    ampMax: 400 },
  spin:     { label: 'Spin',     defSpeed: 0.25, defAmp: 1,  ampLabel: 'Direction',      ampMax: 4 },
  pulse:    { label: 'Pulse',    defSpeed: 1.0, defAmp: 12,  ampLabel: 'Strength (%)',   ampMax: 100 },
  wiggle:   { label: 'Wiggle',   defSpeed: 2.0, defAmp: 20,  ampLabel: 'Amplitude (px)', ampMax: 300, hasAxis: true },
  blink:    { label: 'Blink',    defSpeed: 2.0, defAmp: 100, ampLabel: 'Depth (%)',      ampMax: 100 },
  scroll:   { label: 'Scroll',   defSpeed: 1.0, defAmp: 120, ampLabel: 'Speed (px/s)',   ampMax: 1000, hasAxis: true },
};

export const EXPR_PROPS: Record<string, string> = {
  x: 'X', y: 'Y', rot: 'Rotation', scale: 'Scale', op: 'Opacity',
  rx: 'Tilt (X)', ry: 'Turn (Y)', z: 'Depth', blur: 'Blur',
};

const TAU = Math.PI * 2;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** ruído 1D suave determinístico (mesmo valor em prévia e exportação, em qualquer ordem de busca) */
function hash1(n: number, seed: number): number {
  let x = (Math.imul(n | 0, 374761393) + Math.imul(seed | 0, 668265263)) | 0;
  x = Math.imul(x ^ (x >>> 13), 1274126177) | 0;
  return (((x ^ (x >>> 16)) >>> 0) / 2147483647.5) - 1;
}

export function smoothNoise(x: number, seed = 1): number {
  const i = Math.floor(x), f = x - i;
  const u = f * f * (3 - 2 * f);
  const a = hash1(i, seed), b = hash1(i + 1, seed);
  return a + (b - a) * u;
}

export interface ProcDelta {
  dx: number; dy: number; drot: number; scaleMul: number; opMul: number;
}

/** avalia a pilha de comportamentos procedurais no tempo local lt */
export function evalProc(items: ProcItem[] | undefined, lt: number): ProcDelta {
  let dx = 0, dy = 0, drot = 0, scaleMul = 1, opMul = 1;
  if (!items || !items.length) return { dx, dy, drot, scaleMul, opMul };
  for (let idx = 0; idx < items.length; idx++) {
    const it = items[idx];
    if (!it || it.on === false) continue;
    const sp = +it.speed || 0, amp = +it.amp || 0, ph = (+it.phase || 0) * TAU;
    const th = lt * sp * TAU + ph;
    const ax = it.axis || 'y';
    const seed = (it.seed || (idx + 1) * 17) | 0;
    switch (it.kind) {
      case 'float':
        if (ax === 'x') dx += Math.sin(th) * amp;
        else if (ax === 'both') { dx += Math.sin(th * 0.73 + 0.8) * amp * 0.7; dy += Math.sin(th) * amp }
        else dy += Math.sin(th) * amp;
        break;
      case 'orbit':
        dx += Math.cos(th) * amp;
        dy += Math.sin(th) * amp;
        break;
      case 'pendulum':
        drot += Math.sin(th) * amp;
        break;
      case 'bounce': {
        const u = Math.abs(Math.sin(lt * sp * Math.PI + (+it.phase || 0) * Math.PI));
        dy -= u * amp;
        break;
      }
      case 'spin': {
        const dir = amp < 0 ? -1 : 1;
        drot += (lt * sp * 360 * dir) + (+it.phase || 0) * 360;
        break;
      }
      case 'pulse':
        scaleMul *= Math.max(0.01, 1 + Math.sin(th) * (amp * 0.01));
        break;
      case 'wiggle': {
        const u = lt * Math.max(0, sp) + (+it.phase || 0) * 10;
        if (ax === 'x') dx += smoothNoise(u, seed) * amp;
        else if (ax === 'y') dy += smoothNoise(u, seed + 31) * amp;
        else { dx += smoothNoise(u, seed) * amp; dy += smoothNoise(u, seed + 31) * amp }
        break;
      }
      case 'blink': {
        const depth = clamp(amp * 0.01, 0, 1);
        const w = 0.5 + 0.5 * Math.sin(th);
        opMul *= 1 - depth * (1 - w);
        break;
      }
      case 'scroll': {
        const dist = (lt + (+it.phase || 0)) * sp * amp;
        if (ax === 'y') dy += dist;
        else if (ax === 'both') { dx += dist; dy += dist }
        else dx += dist;
        break;
      }
    }
  }
  return { dx, dy, drot, scaleMul, opMul };
}

export function normProc(raw: any): ProcItem[] | undefined {
  if (!Array.isArray(raw) || !raw.length) return undefined;
  const out: ProcItem[] = [];
  for (const it of raw) {
    if (!it || typeof it.kind !== 'string' || !(it.kind in PROC_KINDS)) continue;
    const k = it.kind as ProcKind, m = PROC_KINDS[k];
    const sp = +it.speed, am = +it.amp, ph = +it.phase;
    const ax: ProcAxis = it.axis === 'x' || it.axis === 'y' || it.axis === 'both' ? it.axis : (k === 'scroll' ? 'x' : k === 'wiggle' ? 'both' : 'y');
    out.push({
      id: typeof it.id === 'string' && it.id ? it.id.slice(0, 24) : Math.random().toString(36).slice(2, 9),
      kind: k,
      speed: isFinite(sp) ? clamp(sp, -50, 50) : m.defSpeed,
      amp: isFinite(am) ? clamp(am, -5000, 5000) : m.defAmp,
      phase: isFinite(ph) ? clamp(ph, -100, 100) : 0,
      ...(m.hasAxis ? { axis: ax } : {}),
      ...(it.seed != null && isFinite(+it.seed) ? { seed: Math.max(1, Math.round(+it.seed)) } : {}),
      ...(it.on === false ? { on: false } : {}),
    });
  }
  return out.length ? out : undefined;
}

/* ---------- parser seguro de expressões matemáticas (zero eval) ---------- */

type Tok = { t: 'num' | 'id' | 'op'; v: string };
type Ast =
  | { k: 'num'; v: number }
  | { k: 'var'; n: string }
  | { k: 'un'; op: string; a: Ast }
  | { k: 'bin'; op: string; a: Ast; b: Ast }
  | { k: 'ter'; c: Ast; a: Ast; b: Ast }
  | { k: 'call'; fn: string; args: Ast[] };

export interface ExprEnv {
  t: number; T: number; dur: number; fps: number; val: number; p: number; w: number; h: number;
}

const CONSTS: Record<string, number> = { PI: Math.PI, pi: Math.PI, TAU, tau: TAU, E: Math.E };
const VARS = new Set(['t', 'T', 'dur', 'fps', 'val', 'p', 'w', 'h']);
const FUNCS: Record<string, (a: number[], env: ExprEnv) => number> = {
  sin: a => Math.sin(a[0] ?? 0),
  cos: a => Math.cos(a[0] ?? 0),
  tan: a => Math.tan(a[0] ?? 0),
  asin: a => Math.asin(clamp(a[0] ?? 0, -1, 1)),
  acos: a => Math.acos(clamp(a[0] ?? 0, -1, 1)),
  atan: a => Math.atan(a[0] ?? 0),
  atan2: a => Math.atan2(a[0] ?? 0, a[1] ?? 1),
  abs: a => Math.abs(a[0] ?? 0),
  sign: a => Math.sign(a[0] ?? 0),
  min: a => (a.length ? Math.min(...a) : 0),
  max: a => (a.length ? Math.max(...a) : 0),
  clamp: a => clamp(a[0] ?? 0, a[1] ?? 0, a[2] ?? 1),
  floor: a => Math.floor(a[0] ?? 0),
  ceil: a => Math.ceil(a[0] ?? 0),
  round: a => Math.round(a[0] ?? 0),
  fract: a => { const x = a[0] ?? 0; return x - Math.floor(x) },
  mod: a => { const m = a[1] ?? 1; return m === 0 ? 0 : (((a[0] ?? 0) % m) + m) % m },
  sqrt: a => Math.sqrt(Math.max(0, a[0] ?? 0)),
  pow: a => Math.pow(a[0] ?? 0, a[1] ?? 1),
  exp: a => Math.exp(clamp(a[0] ?? 0, -40, 40)),
  log: a => Math.log(Math.max(1e-9, a[0] ?? 1)),
  mix: a => { const u = a[2] ?? 0; return (a[0] ?? 0) + ((a[1] ?? 0) - (a[0] ?? 0)) * u },
  lerp: a => { const u = a[2] ?? 0; return (a[0] ?? 0) + ((a[1] ?? 0) - (a[0] ?? 0)) * u },
  step: a => ((a[1] ?? 0) >= (a[0] ?? 0) ? 1 : 0),
  smoothstep: a => {
    const e0 = a[0] ?? 0, e1 = a[1] ?? 1, x = a[2] ?? 0;
    const u = clamp((x - e0) / (Math.abs(e1 - e0) < 1e-9 ? 1 : e1 - e0), 0, 1);
    return u * u * (3 - 2 * u);
  },
  saw: a => { const x = a[0] ?? 0; return 2 * (x - Math.floor(x + 0.5)) },
  tri: a => { const x = a[0] ?? 0; return 1 - 4 * Math.abs(Math.round(x - 0.25) - (x - 0.25)) },
  noise: a => smoothNoise(a[0] ?? 0, Math.round(a[1] ?? 1)),
  wiggle: (a, env) => smoothNoise((a[2] ?? env.t) * (a[0] ?? 2), Math.round(a[3] ?? 7)) * (a[1] ?? 20),
};

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) { i++; continue }
    if (/[0-9.]/.test(ch)) {
      const m = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(src.slice(i));
      if (!m) throw new Error(`Invalid number at position ${i + 1}`);
      out.push({ t: 'num', v: m[0] }); i += m[0].length; continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i))!;
      out.push({ t: 'id', v: m[0] }); i += m[0].length; continue;
    }
    const two = src.slice(i, i + 2);
    if (two === '<=' || two === '>=' || two === '==' || two === '!=' || two === '&&' || two === '||') {
      out.push({ t: 'op', v: two }); i += 2; continue;
    }
    if ('+-*/%^()?,:<>!'.includes(ch)) { out.push({ t: 'op', v: ch }); i++; continue }
    throw new Error(`Unexpected character "${ch}"`);
  }
  return out;
}

export function parseExpr(src: string): Ast {
  const toks = tokenize(src.trim());
  if (!toks.length) throw new Error('Empty expression');
  let i = 0;
  const peek = () => toks[i], eat = (v?: string) => { const tk = toks[i]; if (!tk || (v && tk.v !== v)) throw new Error(v ? `Expected "${v}"` : 'Unexpected end of expression'); i++; return tk };

  const parseTer = (): Ast => {
    let c = parseOr();
    if (peek()?.v === '?') { eat('?'); const a = parseTer(); eat(':'); const b = parseTer(); return { k: 'ter', c, a, b } }
    return c;
  };
  const parseOr = (): Ast => { let a = parseAnd(); while (peek()?.v === '||') { eat(); a = { k: 'bin', op: '||', a, b: parseAnd() } } return a };
  const parseAnd = (): Ast => { let a = parseCmp(); while (peek()?.v === '&&') { eat(); a = { k: 'bin', op: '&&', a, b: parseCmp() } } return a };
  const parseCmp = (): Ast => {
    let a = parseAdd();
    while (peek() && ['<', '<=', '>', '>=', '==', '!='].includes(peek().v)) { const op = eat().v; a = { k: 'bin', op, a, b: parseAdd() } }
    return a;
  };
  const parseAdd = (): Ast => { let a = parseMul(); while (peek()?.v === '+' || peek()?.v === '-') { const op = eat().v; a = { k: 'bin', op, a, b: parseMul() } } return a };
  const parseMul = (): Ast => { let a = parsePow(); while (peek()?.v === '*' || peek()?.v === '/' || peek()?.v === '%') { const op = eat().v; a = { k: 'bin', op, a, b: parsePow() } } return a };
  const parsePow = (): Ast => { let a = parseUn(); if (peek()?.v === '^') { eat('^'); return { k: 'bin', op: '^', a, b: parsePow() } } return a };
  const parseUn = (): Ast => { if (peek()?.v === '-' || peek()?.v === '+' || peek()?.v === '!') { const op = eat().v; return { k: 'un', op, a: parseUn() } } return parsePrim() };
  const parsePrim = (): Ast => {
    const tk = peek(); if (!tk) throw new Error('Unexpected end of expression');
    if (tk.t === 'num') { eat(); return { k: 'num', v: parseFloat(tk.v) } }
    if (tk.v === '(') { eat('('); const e = parseTer(); eat(')'); return e }
    if (tk.t === 'id') {
      eat();
      if (peek()?.v === '(') {
        if (!(tk.v in FUNCS)) throw new Error(`Unknown function "${tk.v}"`);
        eat('('); const args: Ast[] = [];
        if (peek()?.v !== ')') { args.push(parseTer()); while (peek()?.v === ',') { eat(','); args.push(parseTer()) } }
        eat(')');
        return { k: 'call', fn: tk.v, args };
      }
      if (tk.v in CONSTS) return { k: 'num', v: CONSTS[tk.v] };
      if (!VARS.has(tk.v)) throw new Error(`Unknown variable "${tk.v}"`);
      return { k: 'var', n: tk.v };
    }
    throw new Error(`Unexpected token "${tk.v}"`);
  };

  const ast = parseTer();
  if (i < toks.length) throw new Error(`Unexpected token "${toks[i].v}"`);
  return ast;
}

const astCache = new Map<string, Ast | string>();
function getAst(src: string): Ast | string {
  const key = src.trim();
  const hit = astCache.get(key); if (hit !== undefined) return hit;
  try {
    const ast = parseExpr(key);
    if (astCache.size > 400) astCache.clear();
    astCache.set(key, ast);
    return ast;
  } catch (e: any) {
    const msg = String(e?.message || 'Invalid expression');
    astCache.set(key, msg);
    return msg;
  }
}

/** valida uma expressão; devolve null se válida, ou a mensagem de erro */
export function checkExpr(src: string): string | null {
  if (!src || !src.trim()) return null;
  const r = getAst(src);
  return typeof r === 'string' ? r : null;
}

function runAst(n: Ast, env: ExprEnv): number {
  switch (n.k) {
    case 'num': return n.v;
    case 'var': return (env as any)[n.n] ?? 0;
    case 'un': { const v = runAst(n.a, env); return n.op === '-' ? -v : n.op === '!' ? (v ? 0 : 1) : v }
    case 'ter': return runAst(n.c, env) ? runAst(n.a, env) : runAst(n.b, env);
    case 'call': return FUNCS[n.fn](n.args.map(a => runAst(a, env)), env);
    case 'bin': {
      if (n.op === '&&') return runAst(n.a, env) && runAst(n.b, env) ? 1 : 0;
      if (n.op === '||') return runAst(n.a, env) || runAst(n.b, env) ? 1 : 0;
      const a = runAst(n.a, env), b = runAst(n.b, env);
      switch (n.op) {
        case '+': return a + b;
        case '-': return a - b;
        case '*': return a * b;
        case '/': return Math.abs(b) < 1e-12 ? 0 : a / b;
        case '%': return Math.abs(b) < 1e-12 ? 0 : a % b;
        case '^': return Math.pow(a, b);
        case '<': return a < b ? 1 : 0;
        case '<=': return a <= b ? 1 : 0;
        case '>': return a > b ? 1 : 0;
        case '>=': return a >= b ? 1 : 0;
        case '==': return Math.abs(a - b) < 1e-9 ? 1 : 0;
        case '!=': return Math.abs(a - b) >= 1e-9 ? 1 : 0;
      }
    }
  }
  return 0;
}

/** avalia a expressão no ambiente dado; se inválida ou não-finita, devolve env.val */
export function evalExpr(src: string, env: ExprEnv): number {
  const r = getAst(src);
  if (typeof r === 'string') return env.val;
  const v = runAst(r, env);
  return isFinite(v) ? v : env.val;
}

export function normExpr(raw: any): Record<string, string> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!(k in EXPR_PROPS) || typeof v !== 'string') continue;
    const s = v.trim().slice(0, 240);
    if (s) out[k] = s;
  }
  return Object.keys(out).length ? out : undefined;
}
