// Áreas que a interface de cada rede cobre num vídeo vertical, em fração do quadro. Só ajuda na prévia: nunca entra no vídeo exportado.
export interface Zone { name: string; top: number; bottom: number; left: number; right: number }
/** Reels ads: margens da Meta para anúncios (14%, 35%, 6%). Shorts: margens do Google (288, 672, 48 e 192 px em 1080×1920). Reels e TikTok sem anúncio não têm número oficial: são aproximados */
export const ZONES: Record<string, Zone> = {
  reels: { name: 'Instagram Reels', top: 250 / 1920, bottom: 340 / 1920, left: 65 / 1080, right: 120 / 1080 },
  reelsAds: { name: 'Reels ads', top: .14, bottom: .35, left: .06, right: .06 },
  tiktok: { name: 'TikTok', top: 130 / 1920, bottom: 370 / 1920, left: 60 / 1080, right: 140 / 1080 },
  shorts: { name: 'YouTube Shorts', top: 288 / 1920, bottom: 672 / 1920, left: 48 / 1080, right: 192 / 1080 },
};
/** nos outros formatos, a margem clássica de títulos */
export const TITLE: Zone = { name: 'Title safe', top: .05, bottom: .05, left: .05, right: .05 };
export const isTall = (W: number, H: number) => Math.abs(W / H - 9 / 16) < .02;
export const zoneFor = (k: string, W: number, H: number): Zone | null => !k ? null : isTall(W, H) ? ZONES[k] || null : TITLE;
/** os cantos (em pixels do projeto) saem da área livre? Dois pixels de folga */
export const outside = (z: Zone, W: number, H: number, pts: number[][]) => pts.some(([x, y]) => x < z.left * W - 2 || x > W - z.right * W + 2 || y < z.top * H - 2 || y > H - z.bottom * H + 2);
