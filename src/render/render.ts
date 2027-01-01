// Página escondida que o processo principal usa para renderizar o vídeo quadro a quadro.
import { Engine } from '../engine/engine';
import { Painter, parseCube, Cube, isGraded, gradeAt } from '../engine/grade';
import { bake } from '../engine/audio';
import { flat, holdLt, liveSpan, normProject, Project, srcAt } from '../engine/model';
import { punchMatte } from '../engine/matte';
import { drawSteady, stabAt } from '../engine/stab';
import { AvantikError, bridge, note, setSink } from '../errors';

const api = bridge((window as any).api); setSink((e, l) => { api.log(e.toFault(), l, []) }); // os nomes do projeto o processo principal já conhece
/** o executeJavaScript só devolve a mensagem de um erro: aqui ele volta como dado, com código */
const safe = (f: (...a: any[]) => any) => async (...a: any[]) => { try { return await f(...a) } catch (e) { return { fault: AvantikError.from(e, 'EXP-002').toFault() } } };
let mark: HTMLElement, eng: Engine, P: Project, painter: Painter | null = null, flat2: OffscreenCanvas | null = null;
const cubes: Record<string, Cube> = {};
const hdrCube = async (k: string) => cubes['hdr:' + k] ||= parseCube(await api.hdrLut(k));
const raf2 = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));

(window as any).__init = safe(async (json: string, row?: number, transparent?: boolean, kx = 1, ky = 1) => {
  const J = JSON.parse(json), play: Record<string, string> = {};
  for (const [id, m] of Object.entries<any>(J.media || {})) if (m.path) play[id] = api.fileUrl(m.play || m.path);
  const src = normProject(J); P = flat(src); // o motor recebe o original: é ele quem abre os aninhados
  for (const c of P.clips) if (c.p.lut && P.luts[c.p.lut]) cubes[c.p.lut] ||= parseCube(await api.readLUT(P.luts[c.p.lut].path));
  const root = document.getElementById('root')!;
  eng = new Engine(root, { row, canvas: true, mediaUrl: id => play[id] || P.media[id]?.url || null });
  eng.build(src);
  // resolução maior ou menor que a do projeto: redesenha vetorialmente, não amplia pixels
  if (kx !== 1 || ky !== 1) { root.style.transformOrigin = '0 0'; root.style.transform = `scale(${kx},${ky})` }
  if (transparent) root.style.background = 'transparent';
  mark = document.createElement('div'); mark.style.cssText = 'position:fixed;left:0;bottom:0;width:64px;height:4px;display:flex;z-index:2147483647;background:#000'; mark.innerHTML = '<i style="flex:0 0 4px"></i>'.repeat(16); document.body.append(mark);
  for (const f of await eng.loadFonts()) note(`font not loaded for the export: ${f}`, 'IMP-006');
  const bad = new Set<string>(), nameOf = (src: string) => Object.entries(P.media).find(([id, m]) => play[id] === src || m.url === src)?.[1].name || 'image';
  await Promise.all([...root.querySelectorAll('img'), ...eng.images()].map(m => m.decode().catch(e => { if (m.naturalWidth) return; bad.add(nameOf(m.src)); note(e, 'EXP-010') })));
  await raf2();
  return [...bad];
});
/** trata o som de um clipe e entrega ao processo principal */
(window as any).__bake = safe((id: string, file: string) => bake(P.clips.find(c => c.id === id)!, (at, d, sp, vari) => api.pcm(file, at, d, sp, vari), b => api.baked(b), P).then(() => true));
/** desenha o quadro i (tempo t): animações e vídeos lidos do arquivo original */
const personMask = (c: { type: string; p: any; media: string | null }, t: number) => {
  if ((c.type !== 'video' && c.type !== 'image') || !c.p.cut || (c.p.cutQ !== 'fast' && c.p.cutQ !== 'balanced' && c.p.cutQ !== 'accurate')) return null;
  const file = P.media[c.media || '']?.path; if (!file) return null;
  // foto: a máscara é o quadro em t=0, em qualquer instante da timeline
  const at = c.type === 'image' ? 0 : srcAt(c as any, holdLt(c as any, t, P.fps));
  return api.matteFrame(file, c.p.cutQ, at);
};
let only = new Set<string>(), seen: string | null = null;
/** elementos que ficam na tela, um por linha do DOM: se o texto é o mesmo, a imagem é a mesma */
const look = (t: number) => { let s = ''; for (const e of eng.els.values()) if (only.has(e.c.id)) { const [a, b] = liveSpan(P, e.c); if (t >= a - 1e-5 && t < b - 1e-5) s += topOf(e.V).outerHTML + '\n' } return s };
const topOf = (el: HTMLElement) => { const root = document.getElementById('root')!; while (el.parentElement && el.parentElement !== root) el = el.parentElement; return el };
/** caminho direto (direct.ts): daqui em diante só estes elementos aparecem, e a próxima imagem é sempre nova */
(window as any).__only = safe(async (ids: string[]) => { only = new Set(ids); seen = null; for (const e of eng.els.values()) topOf(e.V).style.display = only.has(e.c.id) ? '' : 'none'; return true });
/** anda de `i` até `b` e para no primeiro quadro em que os elementos mudam, com o marcador em `tag`. `none`: não há nada na tela */
(window as any).__still = safe(async (i: number, b: number, fps: number, tag: number) => {
  for (; i < b; i++) {
    const t = i / fps; eng.render(t); const s = look(t); if (s === seen) continue; seen = s;
    if (s) { for (let q = 0; q < 16; q++) (mark.children[q] as HTMLElement).style.background = tag >> q & 1 ? '#fff' : '#000'; await new Promise(r => requestAnimationFrame(r)) }
    return { i, none: !s };
  }
  return { i: b, none: true };
});
/** quadros de vídeo pedidos antes da hora, enquanto o anterior é capturado */
const ahead = new Map<string, Promise<any>>();
const frameOf = (id: string, i: number) => { const k = id + '|' + i, p = ahead.get(k); if (!p) return api.frame(id, i); ahead.delete(k); return p };
/** `next`: instante do quadro seguinte, ou -1 quando este é o último do trecho */
(window as any).__seek = safe(async (t: number, i: number, next = -1) => {
  const L = eng.canvases(t), both = await Promise.all(L.map(({ c, img }) => Promise.all([img ? null : frameOf(c.id, i), personMask(c, t)])));
  const F = both.map(b => b[0]), M = both.map(b => b[1]);
  for (const h of ['hlg', 'pq']) if (F.some(f => f?.hdr === h)) await hdrCube(h);
  // daqui em diante sem esperas: animação, vídeos e marcador mudam juntos
  eng.render(t); L.forEach(({ c, cv, img }, k) => {
    const f = F[k], Y = f?.yuv, side = Y && Y.rot % 2 === 1, w = img ? img.naturalWidth : side ? f.h : f.w, h = img ? img.naturalHeight : side ? f.w : f.h;
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h }
    const x = cv.getContext('2d', c.p.cut ? { willReadFrequently: true } : undefined)!; // leitura CPU só quando há recorte de pessoa
    const punch = () => {
      const m = M[k]; if (m?.data) punchMatte(x, w, h, m.data, m.w, m.h);
      const F = img ? null : stabAt(P.media[c.media || ''], c, f.at); if (!F) return; // por último: a máscara de pessoa anda junto com a imagem
      flat2 ||= new OffscreenCanvas(w, h); if (flat2.width !== w || flat2.height !== h) { flat2.width = w; flat2.height = h } const q = flat2.getContext('2d')!; q.globalCompositeOperation = 'copy'; q.drawImage(cv, 0, 0); drawSteady(x, flat2, w, h, F);
    };
    if (!img && !isGraded(c) && !Y) { x.putImageData(new ImageData(new Uint8ClampedArray(f.data.buffer, f.data.byteOffset, w * h * 4), w, h), 0, 0); punch(); eng.painted(c.id); return }
    // o mesmo shader da prévia converte o quadro do decodificador e aplica HDR, ajustes e LUT
    const hdr = f?.hdr || '', hdrLut = hdr ? cubes['hdr:' + hdr] : null; painter ||= new Painter();
    const d16 = () => f.data.byteOffset % 2 ? new Uint16Array(f.data.slice().buffer) : new Uint16Array(f.data.buffer, f.data.byteOffset, f.data.byteLength / 2);
    const src = img || (Y ? { yuv: Y.deep ? d16() : f.data, w: f.w, h: f.h, matrix: Y.matrix, full: Y.full } : { data: f.data.byteOffset % 2 ? new Uint16Array(f.data.slice().buffer) : new Uint16Array(f.data.buffer, f.data.byteOffset, w * h * 4), w, h });
    const b = painter.paint(src as any, { w, h, sw: f?.w || w, sh: f?.h || h, rot: Y ? Y.rot : 0, hdr, hdrLut, grade: isGraded(c) ? gradeAt(c, holdLt(c, t)) : null, lut: cubes[c.p.lut] || null }); if (!b) throw new AvantikError('APP-005', 'context lost');
    x.globalCompositeOperation = 'copy'; x.drawImage(b, 0, 0); b.close(); punch(); eng.painted(c.id);
  });
  for (let q = 0; q < 16; q++) (mark.children[q] as HTMLElement).style.background = (i % 65535 + 1) >> q & 1 ? '#fff' : '#000';
  if (next >= 0) for (const { c, img } of eng.canvases(next)) if (!img) { const p = api.frame(c.id, i + 1); p.catch(() => { }) /* quem desenhar o quadro recebe o erro */; ahead.set(c.id + '|' + (i + 1), p) }
  await new Promise(r => requestAnimationFrame(r)); // a captura confere o marcador antes de aceitar o quadro
  return true;
});
