// Halação do filme: a luz forte atravessa a película, bate no fundo e volta, e expõe de novo a camada vermelha em volta dela.
// Por isso o halo é vermelho por fora, alaranjado junto da luz, só nasce das altas luzes e não tinge o miolo, que já está branco.
import { clamp } from './model';

const Q = '1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 0 0 0 0 1';
/** luz forte -> halo largo (vermelho) + halo curto (laranja) -> sem o miolo -> somado à imagem. O alfa volta a 1 depois de cada desfoque (na borda ele cai, e o halo viraria uma linha clara) e no fim é o da imagem */
export const HL_BODY = `<feColorMatrix in="IN" values="0.4 0.45 0.15 0 0 0.4 0.45 0.15 0 0 0.4 0.45 0.15 0 0 0 0 0 1 0" result="hl0"/><feComponentTransfer in="hl0" result="hlM"><feFuncR class="hlT" type="table" tableValues="0 0"/></feComponentTransfer><feColorMatrix in="hlM" values="${Q}" result="hlG"/>`
  + `<feGaussianBlur class="hlB" in="hlG" stdDeviation="24" edgeMode="duplicate" result="hlw"/><feColorMatrix class="hlW" in="hlw" values="${Q}" result="hlwc"/>`
  + `<feGaussianBlur class="hlS" in="hlG" stdDeviation="7" edgeMode="duplicate" result="hlt"/><feColorMatrix class="hlN" in="hlt" values="${Q}" result="hltc"/>`
  + `<feBlend in="hlwc" in2="hltc" mode="screen" result="hlh"/><feColorMatrix in="hlG" values="-0.8 0 0 0 1 0 -0.8 0 0 1 0 0 -0.8 0 1 0 0 0 0 1" result="hlC"/><feBlend in="hlh" in2="hlC" mode="multiply" result="hlo"/><feBlend in="IN" in2="hlo" mode="screen" result="hlf"/><feComposite in="hlf" in2="IN" operator="in" result="OUT"/>`;

/** força, raio em pixels, a partir de que luz (0 a 1) e cor (0 vermelho, 1 laranja) em atributos do filtro */
export function halationParams(hal: number, size: number, from: number, warm: number, u = 1) {
  const a = clamp(+hal || 0, 0, 2), s = clamp(isFinite(+size) ? +size : 24, Math.min(1, u), 200 * Math.max(1, u)), t = clamp(isFinite(+from) ? +from : .7, 0, .98), h = clamp(+warm || 0, 0, 1), hi = Math.min(1, t + .28), n = 32;
  const table = Array.from({ length: n + 1 }, (_, i) => { const u = clamp((i / n - t) / (hi - t), 0, 1); return +(u * u * (3 - 2 * u)).toFixed(4) }).join(' ');
  const tint = (r: number, g: number, b: number) => [r, g, b].map(v => `${+(v * a).toFixed(4)} 0 0 0 0`).join(' ') + ' 0 0 0 0 1';
  return { table, wide: s, tight: +(s * .3).toFixed(2), wideC: tint(1.25, .1 + .38 * h, .03 + .04 * h), tightC: tint(.95, .22 + .42 * h, .05 + .08 * h) };
}
