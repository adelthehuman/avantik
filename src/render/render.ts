// Página escondida que o processo principal usa para renderizar o vídeo quadro a quadro.
import { Engine } from '../engine/engine';
import { Painter, parseCube, Cube, isGraded, gradeAt } from '../engine/grade';
import { bake } from '../engine/audio';
import { normProject, Project } from '../engine/model';

const api = (window as any).api;
let mark: HTMLElement, eng: Engine, P: Project, painter: Painter | null = null;
const cubes: Record<string, Cube> = {};
const hdrCube = async (k: string) => cubes['hdr:' + k] ||= parseCube(await api.hdrLut(k));
const raf2 = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));

(window as any).__init = async (json: string, row?: number, transparent?: boolean, kx = 1, ky = 1) => {
  const J = JSON.parse(json), play: Record<string, string> = {};
  for (const [id, m] of Object.entries<any>(J.media || {})) if (m.path) play[id] = api.fileUrl(m.play || m.path);
  P = normProject(J);
  for (const c of P.clips) if (c.p.lut && P.luts[c.p.lut]) cubes[c.p.lut] ||= parseCube(await api.readText(P.luts[c.p.lut].path));
  const root = document.getElementById('root')!;
  eng = new Engine(root, { row, canvas: true, mediaUrl: id => play[id] || P.media[id]?.url || null });
  eng.build(P);
  // resolução maior ou menor que a do projeto: redesenha vetorialmente, não amplia pixels
  if (kx !== 1 || ky !== 1) { root.style.transformOrigin = '0 0'; root.style.transform = `scale(${kx},${ky})` }
  if (transparent) root.style.background = 'transparent';
  mark = document.createElement('div'); mark.style.cssText = 'position:fixed;left:0;bottom:0;width:64px;height:4px;display:flex;z-index:2147483647;background:#000'; mark.innerHTML = '<i style="flex:0 0 4px"></i>'.repeat(16); document.body.append(mark);
  await document.fonts.ready;
  await Promise.all([...root.querySelectorAll('img'), ...eng.images()].map(m => m.decode().catch(() => { })));
  await raf2();
  return true;
};
/** trata o som de um clipe e entrega ao processo principal */
(window as any).__bake = (id: string, file: string) => bake(P.clips.find(c => c.id === id)!, (at, d) => api.pcm(file, at, d), b => api.baked(b)).then(() => true);
/** desenha o quadro i (tempo t): animações e vídeos lidos do arquivo original */
(window as any).__seek = async (t: number, i: number) => {
  const L = eng.canvases(t), F = await Promise.all(L.map(({ c, img }) => img ? null : api.frame(c.id, i)));
  for (const h of ['hlg', 'pq']) if (F.some(f => f?.hdr === h)) await hdrCube(h);
  // daqui em diante sem esperas: animação, vídeos e marcador mudam juntos
  eng.render(t); L.forEach(({ c, cv, img }, k) => {
    const f = F[k], Y = f?.yuv, side = Y && Y.rot % 2 === 1, w = img ? img.naturalWidth : side ? f.h : f.w, h = img ? img.naturalHeight : side ? f.w : f.h;
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h }
    const x = cv.getContext('2d', { willReadFrequently: true })!; // na memória: o quadro já está pronto quando a tela é capturada
    if (!isGraded(c) && !Y) { x.putImageData(new ImageData(new Uint8ClampedArray(f.data.buffer, f.data.byteOffset, w * h * 4), w, h), 0, 0); eng.painted(c.id); return }
    // o mesmo shader da prévia converte o quadro do decodificador e aplica HDR, ajustes e LUT
    const hdr = f?.hdr || '', hdrLut = hdr ? cubes['hdr:' + hdr] : null; painter ||= new Painter();
    const d16 = () => f.data.byteOffset % 2 ? new Uint16Array(f.data.slice().buffer) : new Uint16Array(f.data.buffer, f.data.byteOffset, f.data.byteLength / 2);
    const src = img || (Y ? { yuv: Y.deep ? d16() : f.data, w: f.w, h: f.h, matrix: Y.matrix, full: Y.full } : { data: f.data.byteOffset % 2 ? new Uint16Array(f.data.slice().buffer) : new Uint16Array(f.data.buffer, f.data.byteOffset, w * h * 4), w, h });
    const b = painter.paint(src as any, { w, h, sw: f?.w || w, sh: f?.h || h, rot: Y ? Y.rot : 0, hdr, hdrLut, grade: isGraded(c) ? gradeAt(c, t - c.start) : null, lut: cubes[c.p.lut] || null }); if (!b) throw new Error('the graphics card did not respond');
    x.globalCompositeOperation = 'copy'; x.drawImage(b, 0, 0); b.close(); eng.painted(c.id);
  });
  for (let q = 0; q < 16; q++) (mark.children[q] as HTMLElement).style.background = (i % 65535 + 1) >> q & 1 ? '#fff' : '#000';
  await new Promise(r => requestAnimationFrame(r)); // a captura confere o marcador antes de aceitar o quadro
  return true;
};
