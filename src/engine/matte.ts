// Aplica a máscara de pessoa em cima do quadro já em pé, no canvas 2D.
// A prévia e a exportação chamam esta função, então as duas ficam iguais.
// 255 na máscara é pessoa. O fundo fica transparente e deixa ver o que está atrás.

let scratch: OffscreenCanvas | null = null;
let pixels: ImageData | null = null;

export function punchMatte(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, w: number, h: number, mask: Uint8Array, mw: number, mh: number) {
  if (mw < 2 || mh < 2 || mask.length < mw * mh || w < 1 || h < 1) return;
  if (!scratch) scratch = new OffscreenCanvas(mw, mh);
  if (scratch.width !== mw || scratch.height !== mh) { scratch.width = mw; scratch.height = mh; pixels = null }
  const m = scratch.getContext('2d', { willReadFrequently: true }); if (!m) return;
  if (!pixels || pixels.width !== mw || pixels.height !== mh) pixels = m.createImageData(mw, mh);
  const d = pixels.data;
  for (let i = 0, n = mw * mh; i < n; i++) d[i * 4 + 3] = mask[i];
  m.putImageData(pixels, 0, 0);
  ctx.save();
  ctx.globalCompositeOperation = 'destination-in';
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(scratch, 0, 0, w, h);
  ctx.restore();
}
