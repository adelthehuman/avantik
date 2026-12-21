// Barras de cor, tom e chuvisco: os padrões e os limites. Os arquivos são feitos em src/main/bars.ts e src/main/static.ts.
export type BarsKind = 'hd' | 'sd' | 'ebu' | 'full';
/** nome no menu e no arquivo */
export const BARS: Record<BarsKind, [string, string]> = { hd: ['SMPTE HD (RP 219)', 'SMPTE HD'], sd: ['SMPTE (classic 4:3)', 'SMPTE'], ebu: ['EBU 75%', 'EBU 75'], full: ['Full field 100%', '100'] };
/** níveis do tom, em dBFS de pico */
export const TONES = [-20, -18, -12];
/** o arquivo do tom tem pelo menos isto, para o clipe poder crescer */
export const TONE_MIN = 60, BARS_MAX = 600;
/** o chuvisco também sai mais comprido que o pedido. Vídeo de ruído pesa: o limite é menor */
export const STATIC_MIN = 20, STATIC_MAX = 120;
