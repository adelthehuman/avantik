// Preferência de posição da prévia (acima ou ao lado da timeline) e troca automática ao mudar a orientação do projeto.
export type LayoutPref = 'auto' | 'side' | 'top';

/**
 * Decide se a prévia vai para a lateral. Quando a orientação do projeto muda (horizontal ↔ vertical,
 * ou seja, H > W troca de sinal), volta para 'auto' para acompanhar o novo formato automaticamente.
 */
export function resolveLayout(pref: LayoutPref, prevTall: boolean | null, W: number, H: number): {
  pref: LayoutPref; tall: boolean; side: boolean; changedPref: boolean;
} {
  const tall = H > W;
  let next: LayoutPref = pref, changedPref = false;
  if (prevTall !== null && tall !== prevTall && next !== 'auto') { next = 'auto'; changedPref = true }
  const side = next === 'side' || (next === 'auto' && tall);
  return { pref: next, tall, side, changedPref };
}

/**
 * Preferência após clicar no botão da prévia: voltar para o lado que já é o padrão da orientação atual
 * restaura 'auto', para que futuras trocas de formato continuem alternando sozinhas.
 */
export function toggleLayout(sideNow: boolean, W: number, H: number): LayoutPref {
  const next = !sideNow, tall = H > W;
  return next === tall ? 'auto' : next ? 'side' : 'top';
}

const STD_RATIOS: [number, number, number][] = [
  [16 / 9, 1920, 1080],
  [9 / 16, 1080, 1920],
  [1, 1080, 1080],
  [4 / 5, 1080, 1350],
];
const even = (n: number) => Math.max(16, Math.round(n / 2) * 2);
/**
 * Tamanho de projeto para acompanhar a proporção da primeira mídia colocada numa timeline vazia.
 * Se o projeto já tem a mesma proporção (ex.: 4K 16:9 com vídeo 16:9), mantém o tamanho atual.
 */
export function matchAspect(mw: number, mh: number, curW: number, curH: number): [number, number] {
  if (!(mw > 0 && mh > 0)) return [curW, curH];
  const r = mw / mh, cr = curW > 0 && curH > 0 ? curW / curH : 0;
  if (cr > 0 && Math.abs(r - cr) / Math.max(r, cr) < .02) return [curW, curH];
  for (const [sr, sw, sh] of STD_RATIOS) if (Math.abs(r - sr) / Math.max(r, sr) < .03) return [sw, sh];
  if (r >= 1) {
    let w = even(1080 * r), h = 1080;
    if (w > 3840) { w = 3840; h = even(3840 / r) }
    return [w, h];
  }
  let w = 1080, h = even(1080 / r);
  if (h > 3840) { h = 3840; w = even(3840 * r) }
  return [w, h];
}
