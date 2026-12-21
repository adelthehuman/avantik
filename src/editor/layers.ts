// Predefinições das camadas de efeitos. As miniaturas do menu são desenhadas pelo próprio motor: mudou aqui, rode `node tools/fx-thumbs.mjs`.
/** nome e valores */
export const LAYERS: Record<string, [string, Record<string, any>]> = {
  vazia: ['Blank adjustment', {}], desfoque: ['Blur', { blur: 18 }], pb: ['Black and white', { gray: 1, contrast: 1.15 }],
  quente: ['Warm', { fTemp: .6, sat: 1.1, contrast: 1.05 }], frio: ['Cool', { fTemp: -.6, sat: .95, contrast: 1.05 }],
  antigo: ['Old film', { fTemp: .45, sat: .55, contrast: .92, bright: 1.05, vig: .55, grain: .4 }], cinema: ['Cinematic', { contrast: 1.2, sat: .85, fTemp: .12, vig: .4, grain: .15 }],
  vinheta: ['Vignette', { vig: .7 }], grao: ['Film grain', { grain: .5 }], brilho: ['Glow', { glow: .6 }], halacao: ['Halation', { hal: .8 }],
  filme8: ['8 mm film', { fgK: '8', fg: .6, fgC: .35, fgW: 3.5, blur: 1.5, hal: .55, halS: 26, flk: .1, flkS: 9, vig: .35, contrast: 1.08, sat: .92, fTemp: .18 }],
  filme16: ['16 mm film', { fgK: '16', fg: .5, fgW: 1.2, blur: .6, hal: .4, halS: 18, vig: .15, contrast: 1.05, sat: .96, fTemp: .08 }], filme35: ['35 mm film', { fgK: '35', fg: .5, fgW: .3, hal: .25, halS: 12, contrast: 1.03 }],
  rgb: ['RGB split', { rgb: 14 }], neon: ['Neon', { sat: 1.7, contrast: 1.2, glow: .7, rgb: 5 }],
  tremor: ['Shake', { skOn: true, skI: 18 }],
  cintilar: ['Flicker', { flk: .65, flkS: 14 }],
  vhs: ['VHS / Retro', { rgb: 6, grain: .45, scan: .55, sat: .85, contrast: 1.1, vig: .45 }],
  sonho: ['Dreamy', { glow: .65, blur: 2, bright: 1.08, sat: 1.15, fTemp: .2 }],
  noir: ['Film noir', { gray: 1, contrast: 1.55, bright: .92, vig: .75, grain: .35 }],
  sepia: ['Sepia', { sepia: .85, contrast: 1.05, vig: .4 }],
  nitidez: ['Sharpen', { sharp: .8, contrast: 1.06 }],
  cyber: ['Cyberpunk', { sat: 1.6, contrast: 1.25, hue: -22, glow: .55, rgb: 8, scan: .3 }],
  poster: ['Posterize', { post: .65, sat: 1.35, contrast: 1.2 }],
  mosaico: ['Mosaic', { mos: 40 }],
  halftone: ['Halftone', { ht: 1, htS: 12, htCol: 0 }],
  halftoneC: ['Color halftone', { ht: 1, htS: 12, htCol: 1 }],
  negativo: ['Negative', { invert: 1 }],
  barras: ['Cinema bars', { bars: .72, contrast: 1.12, sat: .92 }],
  calor: ['Heat haze', { rip: 18, ripS: 56, ripSp: 3.5, fTemp: .25 }],
  agua: ['Underwater', { disp: 28, dispS: 140, dispSp: 1.4, fTemp: -.35, sat: 1.15 }],
  olhoPeixe: ['Fisheye lens', { bulge: .65, vig: .35 }],
  vortice: ['Vortex swirl', { swirl: .55, sat: 1.15 }],
  rasgo: ['Glitch tear', { gDisp: 48, gDispS: 14, rgb: 8, scan: .25 }],
};
/** as que se mexem: a miniatura toca com o mouse em cima. Nas outras, o mouse mostra a imagem sem o efeito */
export const MOVING = new Set(['filme8', 'filme16', 'filme35', 'antigo', 'cinema', 'grao', 'tremor', 'cintilar', 'vhs', 'noir', 'calor', 'agua', 'rasgo']);
/** quadros de cada miniatura que se mexe, lado a lado no arquivo */
export const THUMB_FRAMES = 12;
