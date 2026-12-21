// Cronômetro: o tempo decorrido desde o começo do clipe, em segundos de verdade. Só contas: não usa o fps nem conta quadros.
import { Clip, clamp } from './model';

export const CLOCK_FMT: Record<string, string> = { auto: 'Automatic (0:00)', ms: 'MM:SS', hms: 'HH:MM:SS', s: 'Seconds only' };
const LIM = 359999; // 99:59:59
/** folga de 0,01 ms: o instante de um quadro vem arredondado, e 0,99999999 s já é 1 s */
const EPS = .01;

/** "1:30", "90", "1:02:03.5" ou "0:10,250" em segundos. null: não é um tempo */
export function parseClock(s: string): number | null {
  const L = String(s).trim().replace(',', '.').split(':'); if (L.length > 3 || !L.every((x, i) => (i === L.length - 1 ? /^(\d+(\.\d*)?|\.\d+)$/ : /^\d+$/).test(x))) return null;
  return clamp(+L.reduce((a, x) => a * 60 + +x, 0).toFixed(3), 0, LIM);
}
/** milissegundos inteiros no formato pedido */
export function clockText(ms: number, o: { fmt?: string; ms?: boolean; dot?: string }): string {
  const neg = ms < 0, a = Math.abs(Math.round(ms)), z = (n: number, d = 2) => String(n).padStart(d, '0'), S = Math.floor(a / 1000), h = Math.floor(S / 3600), m = Math.floor(S / 60) % 60, s = S % 60;
  const body = o.fmt === 's' ? String(S) : o.fmt === 'hms' ? `${z(h)}:${z(m)}:${z(s)}` : o.fmt === 'ms' ? `${z(Math.floor(S / 60))}:${z(s)}` : h ? `${h}:${z(m)}:${z(s)}` : `${m}:${z(s)}`;
  return (neg ? '-' : '') + body + (o.ms ? (o.dot === ',' ? ',' : '.') + z(a % 1000, 3) : '');
}
/** o tempo mostrado no tempo local do clipe, em milissegundos inteiros. Para trás e só com segundos, cada número fica um segundo inteiro na tela, como numa contagem regressiva: o 10 aparece primeiro, e o 0 só quando o tempo acaba */
export function clockMs(c: Clip, lt: number): number {
  const p = c.p, el = Math.max(0, (isFinite(lt) ? lt : 0) - (+p.nAt || 0)) * 1000, base = (+p.nBase || 0) * 1000;
  if (!p.nBack) { const v = Math.floor(base + el + EPS); return p.nMs ? v : Math.floor(v / 1000) * 1000 }
  let v = base - el; if (p.nStop !== false) v = Math.max(0, v);
  return (p.nMs ? Math.ceil(v - EPS) : Math.ceil((v - EPS) / 1000) * 1000) || 0;
}
export const isClock = (c: Clip) => c.type === 'text' && !!c.p.num && c.p.nMode === 'timer';
export const clockOf = (c: Clip, lt: number) => String(c.p.nPre ?? '') + clockText(clockMs(c, lt), { fmt: c.p.nFmt, ms: c.p.nMs, dot: c.p.nDot }) + String(c.p.nSuf ?? '');
/** o clipe perdeu `d` segundos do começo por uma divisão: o cronômetro continua de onde estava */
export function clockOn(c: Clip, d: number) {
  if (!isClock(c) || !(d > 0)) return; const p = c.p, w = Math.min(+p.nAt || 0, d), k = p.nBack ? -1 : 1;
  p.nAt = +((+p.nAt || 0) - w).toFixed(6); const b = +((+p.nBase || 0) + k * (d - w)).toFixed(6); p.nBase = p.nBack && p.nStop !== false ? Math.max(0, b) : b;
}
