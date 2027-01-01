// Efeitos novos da camada, só contas: mapa de tons (duas ou mais cores no lugar do claro e escuro) e vazamento de luz.
// O valor depende só do instante, como tudo no motor.

/** paletas do mapa de tons: do preto ao branco, em cores igualmente espaçadas */
export const TONES: Record<string, [string, string[]]> = {
  sunset: ['Sunset', ['#1b0b3a', '#8a1f6a', '#ff6a3d', '#ffe9a8']],
  ocean: ['Ocean', ['#04122b', '#0d5c7d', '#3cc6c0', '#effff6']],
  berry: ['Berry and mint', ['#2a0845', '#c0266c', '#8df0cf']],
  blueprint: ['Blueprint', ['#06215c', '#1f5fc4', '#f2f8ff']],
  gold: ['Black and gold', ['#080604', '#7a5416', '#ffe2a0']],
  night: ['Night vision', ['#010a02', '#0f6b1f', '#a8ffa0']],
  thermal: ['Thermal', ['#05003d', '#5b0ec4', '#e0222f', '#ffb000', '#ffffe0']],
  red: ['Red room', ['#090000', '#a80a0a', '#ffd6cc']],
};
/** as três tabelas do filtro SVG (vermelho, verde e azul) de uma paleta */
export function toneTables(k: string): [string, string, string] {
  const L = (TONES[k] || TONES.sunset)[1].map(h => parseInt(h.slice(1), 16)), t = (s: number) => L.map(n => ((n >> s & 255) / 255).toFixed(4)).join(' ');
  return [t(16), t(8), t(0)];
}
export const EDGES: Record<string, string> = { neon: 'Neon lines', ink: 'Ink on paper' };

/** manchas de luz quente que atravessam o quadro. amount de 0 a 1; speed 0 deixa a luz parada */
export function leakCss(amount: number, speed: number, lt: number): string {
  const a = Math.max(0, Math.min(1, amount)); if (a <= 0) return 'none'; const u = lt * speed, s = (f: number, p: number) => Math.sin(u * f + p), n = (v: number) => v.toFixed(2);
  const spot = (x: number, y: number, w: number, h: number, c: string, o: number) => `radial-gradient(ellipse ${n(w)}% ${n(h)}% at ${n(x)}% ${n(y)}%,rgba(${c},${(o * a).toFixed(3)}) 0%,rgba(${c},${(o * a * .45).toFixed(3)}) 45%,rgba(${c},0) 100%)`;
  return [
    spot(4 + 16 * s(.7, 0), 30 + 22 * s(.45, 1), 42 + 8 * s(.9, 2), 85, '255,122,40', .72 + .2 * s(1.3, .4)),
    spot(98 + 12 * s(.55, 2.2), 72 + 20 * s(.6, .3), 34 + 8 * s(.8, 1), 70, '255,52,84', .6 + .2 * s(1.1, 2)),
    spot(60 + 34 * s(.33, 4), -6, 48, 34, '255,214,120', .5 + .25 * s(.95, 3.1)),
  ].join(',');
}
