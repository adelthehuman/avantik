// Renderizador WebGL2 compartilhado para extrusão 3D real (texto, formas, imagens e vídeos).
// Usa um único contexto WebGL2 (evita o limite de contextos do Chromium) com Z-buffer por hardware,
// iluminação de estúdio Blinn-Phong e transferência direta para o <canvas class="x3d"> de cada clipe.
import { Clip, cropPlace, cropRect, flipAt, isMedia, SHAPES } from './model';
import { buildExtrudedMesh, buildMVP, extractContours, Mesh3D, Pt, shapeContours, VERT_STRIDE } from './mesh3d';
import { note } from '../errors';

export interface Cam3D {
  FW: number;
  FH: number;
  pp: number;
  ox: number;
  oy: number;
}

export interface Draw3DArgs {
  c: Clip;
  target: HTMLCanvasElement;
  w: number;
  h: number;
  mCenter: DOMMatrix;
  cam: Cam3D;
  /** valores animados atuais (cor, gradiente, raio, espaçamento, tamanho de fonte, wipe) */
  live: {
    fill: string;
    fill2: string;
    fill3: string;
    ang: number;
    rad: number;
    ls: number;
    size: number;
    wipe: number;
  };
  /** texto atual exibido (já com CSV / contador resolvido) */
  text?: string;
  /** fonte de mídia (vídeo/foto graduada em e.cv ou <img>) */
  mediaSrc?: HTMLCanvasElement | HTMLImageElement | null;
  srcW?: number;
  srcH?: number;
  /** revisão das fontes carregadas (refaz a malha do texto quando uma fonte termina de carregar) */
  fontRev: number;
}

interface ClipGpu {
  meshSig: string;
  texSig: string;
  drawSig: string;
  vao: WebGLVertexArrayObject;
  vbo: WebGLBuffer;
  ibo: WebGLBuffer;
  tex: WebGLTexture;
  count: number;
  uvBox: { x0: number; y0: number; w: number; h: number };
  transparentImg: boolean;
}

const VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNrm;
layout(location=2) in vec2 aUv;
layout(location=3) in float aPart;
uniform mat4 uMvp;
uniform mat4 uModel;
uniform mat3 uNormalMat;
out vec3 vWorldPos;
out vec3 vWorldNrm;
out vec2 vUv;
out float vPart;
void main() {
  vWorldPos = (uModel * vec4(aPos, 1.0)).xyz;
  vWorldNrm = normalize(uNormalMat * aNrm);
  vUv = aUv;
  vPart = aPart;
  gl_Position = uMvp * vec4(aPos, 1.0);
}`;

const FS = `#version 300 es
precision highp float;
in vec3 vWorldPos;
in vec3 vWorldNrm;
in vec2 vUv;
in float vPart;
uniform sampler2D uFront;
uniform vec3 uSideCol;
uniform vec3 uCamPos;
uniform int uBackTex;
uniform float uWipe;
out vec4 o;

vec3 shadeSolid(vec3 base, vec3 N, vec3 V) {
  // iluminação de estúdio em 3 pontos no espaço CSS (+X direita, +Y baixo, +Z frente)
  vec3 L1 = normalize(vec3(-0.42, -0.58, 0.70));
  vec3 L2 = normalize(vec3(0.68, 0.28, 0.56));
  vec3 L3 = normalize(vec3(0.30, -0.72, -0.62));
  float d1 = max(dot(N, L1), 0.0);
  float d2 = max(dot(N, L2), 0.0);
  float d3 = max(dot(N, L3), 0.0);
  vec3 H1 = normalize(L1 + V);
  vec3 H2 = normalize(L2 + V);
  float sp1 = pow(max(dot(N, H1), 0.0), 34.0);
  float sp2 = pow(max(dot(N, H2), 0.0), 18.0);
  vec3 c = base * (0.30 + 0.60 * d1 + 0.26 * d2 + 0.16 * d3) + vec3(1.0) * (0.26 * sp1 + 0.08 * sp2);
  return clamp(c, 0.0, 1.0);
}

void main() {
  if (uWipe > 0.01 && vUv.x > 1.0 - uWipe * 0.01) discard;
  vec3 N = normalize(vWorldNrm) * (gl_FrontFacing ? 1.0 : -1.0);
  vec3 V = normalize(uCamPos - vWorldPos);
  if (vPart < 0.5) {
    vec4 tx = texture(uFront, clamp(vUv, 0.0, 1.0));
    float tilt = clamp(dot(N, V), 0.0, 1.0);
    vec3 L1 = normalize(vec3(-0.42, -0.58, 0.70));
    float sp = pow(max(dot(N, normalize(L1 + V)), 0.0), 42.0) * 0.07;
    vec3 col = clamp(tx.rgb * (0.82 + 0.18 * tilt) + vec3(sp), 0.0, 1.0);
    o = vec4(col, 1.0);
  } else if (vPart < 1.5) {
    vec3 col = shadeSolid(uSideCol, N, V);
    o = vec4(col, 1.0);
  } else {
    if (uBackTex == 1) {
      vec4 tx = texture(uFront, vec2(1.0 - clamp(vUv.x, 0.0, 1.0), clamp(vUv.y, 0.0, 1.0)));
      float tilt = clamp(dot(N, V), 0.0, 1.0);
      vec3 col = clamp(tx.rgb * (0.70 + 0.30 * tilt), 0.0, 1.0);
      o = vec4(col, 1.0);
    } else {
      vec3 col = shadeSolid(uSideCol, N, V);
      o = vec4(col, 1.0);
    }
  }
}`;

function parseHexRgb(hex: string, fallback: [number, number, number] = [0.25, 0.25, 0.28]): [number, number, number] {
  const s = (hex || '').trim();
  const m6 = /^#?([0-9a-f]{6})$/i.exec(s);
  if (m6) {
    const n = parseInt(m6[1], 16);
    return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
  }
  const m3 = /^#?([0-9a-f]{3})$/i.exec(s);
  if (m3) {
    const [a, b, c] = m3[1].split('').map(q => parseInt(q + q, 16) / 255);
    return [a, b, c];
  }
  return fallback;
}

/** cria um fillStyle 2D compatível com o `--bgi` do motor (solid, linear, radial, conic, 2 ou 3 cores) */
function makeFillStyle(
  ctx: CanvasRenderingContext2D,
  p: Record<string, any>,
  live: Draw3DArgs['live'],
  x0: number,
  y0: number,
  w: number,
  h: number,
): string | CanvasGradient {
  const c1 = live.fill || p.fill || '#ffffff';
  if (p.ftype === 'solid' || !p.ftype) return c1;
  const c2 = live.fill2 || p.fill2 || c1;
  const c3 = live.fill3 || p.fill3 || c2;
  const cx = x0 + w * 0.5, cy = y0 + h * 0.5;
  let g: CanvasGradient;
  if (p.ftype === 'radial') {
    g = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.hypot(w, h) * 0.5);
    g.addColorStop(0, c1);
    if (p.use3) g.addColorStop(0.5, c3);
    g.addColorStop(1, c2);
    return g;
  }
  if (p.ftype === 'conic' && typeof ctx.createConicGradient === 'function') {
    g = ctx.createConicGradient(((live.ang ?? p.ang ?? 90) - 90) * Math.PI / 180, cx, cy);
    g.addColorStop(0, c1);
    if (p.use3) { g.addColorStop(1 / 3, c3); g.addColorStop(2 / 3, c2); }
    else g.addColorStop(0.5, c2);
    g.addColorStop(1, c1);
    return g;
  }
  const rad = ((live.ang ?? p.ang ?? 90) - 90) * Math.PI / 180;
  const dx = Math.cos(rad), dy = Math.sin(rad);
  const L = (Math.abs(dx) * w + Math.abs(dy) * h) * 0.5;
  g = ctx.createLinearGradient(cx - dx * L, cy - dy * L, cx + dx * L, cy + dy * L);
  g.addColorStop(0, c1);
  if (p.use3) g.addColorStop(0.5, c3);
  g.addColorStop(1, c2);
  return g;
}

/** aplica estilo de fonte e espaçamento no contexto 2D */
function applyTextFont(ctx: CanvasRenderingContext2D, p: Record<string, any>, size: number, ls: number) {
  const fam = String(p.font || 'Inter').replace(/"/g, '');
  ctx.font = `${p.ital ? 'italic ' : ''}${p.weight || 800} ${size}px "${fam}", system-ui, sans-serif`;
  if ('letterSpacing' in ctx) (ctx as any).letterSpacing = `${ls || 0}px`;
}

/** desenha o texto no contexto 2D alinhado com a caixa CSS (w × h) do elemento .clip */
function paintTextLines(
  ctx: CanvasRenderingContext2D,
  rawText: string,
  p: Record<string, any>,
  w: number,
  h: number,
  size: number,
  ls: number,
  ox: number,
  oy: number,
  mode: 'fill' | 'stroke' | 'both',
) {
  const txt = p.upper ? rawText.toUpperCase() : rawText;
  const lines = txt.split('\n');
  const lh = (p.lh || 1.2) * size;
  applyTextFont(ctx, p, size, ls);
  const align = p.align || 'center';
  ctx.textAlign = align === 'left' ? 'left' : align === 'right' ? 'right' : 'center';
  ctx.textBaseline = 'alphabetic';
  const m = ctx.measureText('Hg');
  const asc = m.fontBoundingBoxAscent || size * 0.8;
  const desc = m.fontBoundingBoxDescent || size * 0.2;
  const baseOff = (lh - (asc + desc)) * 0.5 + asc;
  const totalH = lines.length * lh;
  const startY = oy + (h - totalH) * 0.5;
  const drawX = align === 'left' ? ox : align === 'right' ? ox + w : ox + w * 0.5;
  const sw = +p.sw || 0;

  for (let i = 0; i < lines.length; i++) {
    const y = startY + i * lh + baseOff;
    if ((mode === 'stroke' || mode === 'both') && sw > 0) {
      ctx.lineWidth = sw;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.miterLimit = 2;
      ctx.strokeText(lines[i], drawX, y);
    }
    if (mode === 'fill' || mode === 'both') {
      ctx.fillText(lines[i], drawX, y);
    }
  }
}

/** preenche pixels transparentes adjacentes com a cor opaca vizinha para evitar borda escura no chanfro */
function bleedAlphaEdges(img: ImageData, passes = 2) {
  const { width: w, height: h, data } = img;
  const tmp = new Uint8ClampedArray(data.length);
  for (let pass = 0; pass < passes; pass++) {
    tmp.set(data);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        if (data[idx + 3] >= 200) continue;
        let r = 0, g = 0, b = 0, cnt = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const ny = y + dy; if (ny < 0 || ny >= h) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx; if (nx < 0 || nx >= w) continue;
            const ni = (ny * w + nx) * 4;
            if (data[ni + 3] >= 128) { r += data[ni]; g += data[ni + 1]; b += data[ni + 2]; cnt++; }
          }
        }
        if (cnt > 0) {
          tmp[idx] = Math.round(r / cnt);
          tmp[idx + 1] = Math.round(g / cnt);
          tmp[idx + 2] = Math.round(b / cnt);
          tmp[idx + 3] = 255;
        }
      }
    }
    data.set(tmp);
  }
}

export class Extrude3D {
  private cv: HTMLCanvasElement;
  private gl: WebGL2RenderingContext | null = null;
  private prog: WebGLProgram | null = null;
  private loc: Record<string, WebGLUniformLocation | null> = {};
  private cache = new Map<string, ClipGpu>();
  private scratch: HTMLCanvasElement;
  private sctx: CanvasRenderingContext2D;
  private contourCache = new Map<string, { loops: Pt[][]; uvBox: { x0: number; y0: number; w: number; h: number } }>();

  constructor() {
    this.cv = document.createElement('canvas');
    this.scratch = document.createElement('canvas');
    this.sctx = this.scratch.getContext('2d', { willReadFrequently: true })!;
    this.initGL();
  }

  private initGL() {
    const gl = this.cv.getContext('webgl2', {
      alpha: true,
      antialias: true,
      depth: true,
      premultipliedAlpha: true,
      preserveDrawingBuffer: true,
    });
    if (!gl) { note('WebGL2 unavailable for 3D extrusion', 'APP-005'); return; }
    this.gl = gl;

    const compile = (type: number, src: string) => {
      const sh = gl.createShader(type)!;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        note('3D shader error: ' + gl.getShaderInfoLog(sh), 'APP-005');
        gl.deleteShader(sh);
        return null;
      }
      return sh;
    };
    const vs = compile(gl.VERTEX_SHADER, VS), fs = compile(gl.FRAGMENT_SHADER, FS);
    if (!vs || !fs) return;
    const prog = gl.createProgram()!;
    gl.attachShader(prog, vs); gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs); gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      note('3D program link error: ' + gl.getProgramInfoLog(prog), 'APP-005');
      gl.deleteProgram(prog);
      return;
    }
    this.prog = prog;
    for (const k of ['uMvp', 'uModel', 'uNormalMat', 'uFront', 'uSideCol', 'uCamPos', 'uBackTex', 'uWipe']) {
      this.loc[k] = gl.getUniformLocation(prog, k);
    }
  }

  /** libera buffers GPU de um clipe específico ou de todos */
  drop(id?: string) {
    const gl = this.gl;
    if (id) {
      const g = this.cache.get(id);
      if (g && gl) this.deleteGpu(gl, g);
      this.cache.delete(id);
      return;
    }
    if (gl) for (const g of this.cache.values()) this.deleteGpu(gl, g);
    this.cache.clear();
    this.contourCache.clear();
  }

  private deleteGpu(gl: WebGL2RenderingContext, g: ClipGpu) {
    gl.deleteVertexArray(g.vao);
    gl.deleteBuffer(g.vbo);
    gl.deleteBuffer(g.ibo);
    gl.deleteTexture(g.tex);
  }

  /** extrai contornos do texto em 2× de sobreamostragem e devolve em coordenadas locais centradas */
  private textContours(c: Clip, text: string, w: number, h: number, size: number, ls: number, fontRev: number) {
    const p = c.p;
    const sw = +p.sw || 0;
    const pad = Math.ceil(Math.max(sw * 0.75, size * 0.25) + 6);
    const boxW = Math.max(4, w + pad * 2), boxH = Math.max(4, h + pad * 2);
    const key = `${text}|${p.font}|${p.weight}|${p.ital ? 1 : 0}|${p.upper ? 1 : 0}|${p.align}|${p.lh}|${size.toFixed(1)}|${ls.toFixed(1)}|${sw.toFixed(1)}|${w.toFixed(1)}x${h.toFixed(1)}|${fontRev}`;
    const hit = this.contourCache.get(key);
    if (hit) return hit;

    const maxDim = 1536;
    const os = Math.max(1, Math.min(2.25, maxDim / Math.max(boxW, boxH)));
    const cw = Math.max(4, Math.ceil(boxW * os)), ch = Math.max(4, Math.ceil(boxH * os));
    this.scratch.width = cw;
    this.scratch.height = ch;
    const ctx = this.sctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cw, ch);
    ctx.save();
    ctx.scale(os, os);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#ffffff';
    paintTextLines(ctx, text, p, w, h, size, ls, pad, pad, sw > 0 ? 'both' : 'fill');
    ctx.restore();

    const data = ctx.getImageData(0, 0, cw, ch).data;
    const alpha = new Uint8Array(cw * ch);
    for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3];

    const rawLoops = extractContours(alpha, cw, ch, 128, 0.45);
    const x0 = -w * 0.5 - pad, y0 = -h * 0.5 - pad;
    const invOs = 1 / os;
    const loops: Pt[][] = rawLoops.map(l => l.map(([px, py]): Pt => [px * invOs + x0, py * invOs + y0]));
    const uvBox = { x0, y0, w: boxW, h: boxH };

    if (this.contourCache.size >= 32) {
      const first = this.contourCache.keys().next().value;
      if (first !== undefined) this.contourCache.delete(first);
    }
    const res = { loops, uvBox };
    this.contourCache.set(key, res);
    return res;
  }

  /** extrai contorno de caminho livre apenas com traço (sem preenchimento fechado) */
  private strokePathContours(c: Clip, w: number, h: number) {
    const sw = Math.max(1, +c.p.sw || 4);
    const pad = Math.ceil(sw * 0.75 + 4);
    const boxW = Math.max(4, w + pad * 2), boxH = Math.max(4, h + pad * 2);
    const os = Math.max(1, Math.min(2, 1280 / Math.max(boxW, boxH)));
    const cw = Math.max(4, Math.ceil(boxW * os)), ch = Math.max(4, Math.ceil(boxH * os));
    this.scratch.width = cw;
    this.scratch.height = ch;
    const ctx = this.sctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cw, ch);
    ctx.save();
    ctx.scale(os, os);
    ctx.translate(pad, pad);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = sw;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const subs = c.p.path || [];
    ctx.beginPath();
    for (const s of subs) {
      if (!s.p?.length) continue;
      ctx.moveTo(s.p[0][0] * w, s.p[0][1] * h);
      for (let i = 1; i < s.p.length; i++) {
        const a = s.p[i - 1], b = s.p[i];
        ctx.bezierCurveTo(a[4] * w, a[5] * h, b[2] * w, b[3] * h, b[0] * w, b[1] * h);
      }
      if (s.c && s.p.length > 1) {
        const a = s.p[s.p.length - 1], b = s.p[0];
        ctx.bezierCurveTo(a[4] * w, a[5] * h, b[2] * w, b[3] * h, b[0] * w, b[1] * h);
        ctx.closePath();
      }
    }
    ctx.stroke();
    ctx.restore();
    const data = ctx.getImageData(0, 0, cw, ch).data;
    const alpha = new Uint8Array(cw * ch);
    for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3];
    const rawLoops = extractContours(alpha, cw, ch, 128, 0.45);
    const x0 = -w * 0.5 - pad, y0 = -h * 0.5 - pad, invOs = 1 / os;
    return {
      loops: rawLoops.map(l => l.map(([px, py]): Pt => [px * invOs + x0, py * invOs + y0])),
      uvBox: { x0, y0, w: boxW, h: boxH },
    };
  }

  /** verifica se uma imagem estática tem transparência significativa (ex.: logo PNG) e extrai os contornos dela */
  private imageContours(c: Clip, w: number, h: number, rad: number, src: HTMLCanvasElement | HTMLImageElement, srcW: number, srcH: number) {
    const uvBox = { x0: -w * 0.5, y0: -h * 0.5, w, h };
    const maxDim = 768;
    const os = Math.max(0.5, Math.min(1.5, maxDim / Math.max(w, h)));
    const cw = Math.max(4, Math.ceil(w * os)), ch = Math.max(4, Math.ceil(h * os));
    this.scratch.width = cw;
    this.scratch.height = ch;
    const ctx = this.sctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cw, ch);
    const box = cropPlace(c.p.fit || 'cover', w, h, srcW, srcH, cropRect(c.p));
    ctx.save();
    ctx.scale(os, os);
    if (rad > 0.5) {
      const r = Math.min(rad, w * 0.5, h * 0.5);
      ctx.beginPath();
      ctx.roundRect(0, 0, w, h, r);
      ctx.clip();
    }
    const fl = flipAt(c.p, box); if (fl) ctx.transform(...fl);
    ctx.drawImage(src, box.x, box.y, box.w, box.h);
    ctx.restore();

    const data = ctx.getImageData(0, 0, cw, ch).data;
    let transparentCount = 0;
    const total = cw * ch;
    for (let i = 0; i < total; i++) if (data[i * 4 + 3] < 200) transparentCount++;
    // se menos de 2% é transparente (ou quase tudo vazio), usa o bloco retangular analítico
    if (transparentCount < total * 0.02 || transparentCount > total * 0.995) {
      return { loops: shapeContours(c, w, h, rad), uvBox, transparentImg: false };
    }
    const alpha = new Uint8Array(total);
    for (let i = 0; i < total; i++) alpha[i] = data[i * 4 + 3];
    const rawLoops = extractContours(alpha, cw, ch, 128, 0.55);
    if (!rawLoops.length) return { loops: shapeContours(c, w, h, rad), uvBox, transparentImg: false };
    const invOs = 1 / os;
    return {
      loops: rawLoops.map(l => l.map(([px, py]): Pt => [px * invOs - w * 0.5, py * invOs - h * 0.5])),
      uvBox,
      transparentImg: true,
    };
  }

  /** gera a malha 3D conforme o tipo do clipe */
  private buildMesh(args: Draw3DArgs): { mesh: Mesh3D; transparentImg: boolean } {
    const { c, w, h, live, text, mediaSrc, srcW, srcH, fontRev } = args;
    const th = Math.max(0.5, +c.p.th || 0);
    const bev = Math.max(0, +c.p.thBev || 0);
    if (c.type === 'text') {
      const { loops, uvBox } = this.textContours(c, text ?? String(c.p.text || ''), w, h, live.size, live.ls, fontRev);
      return { mesh: buildExtrudedMesh(loops, uvBox, th, bev), transparentImg: false };
    }
    if (c.type === 'path' && (c.p.nofill || !(c.p.path || []).some((s: any) => s.c))) {
      const { loops, uvBox } = this.strokePathContours(c, w, h);
      return { mesh: buildExtrudedMesh(loops, uvBox, th, bev), transparentImg: false };
    }
    if (c.type === 'image' && mediaSrc && (srcW || 0) > 0 && (srcH || 0) > 0) {
      const ready = mediaSrc instanceof HTMLImageElement ? mediaSrc.complete && mediaSrc.naturalWidth > 0 : mediaSrc.width > 0;
      if (ready) {
        const res = this.imageContours(c, w, h, live.rad, mediaSrc, srcW!, srcH!);
        return { mesh: buildExtrudedMesh(res.loops, res.uvBox, th, bev), transparentImg: res.transparentImg };
      }
    }
    const loops = shapeContours(c, w, h, live.rad);
    const uvBox = { x0: -w * 0.5, y0: -h * 0.5, w, h };
    return { mesh: buildExtrudedMesh(loops, uvBox, th, bev), transparentImg: false };
  }

  /** desenha a textura da face frontal na scratch canvas e envia para a GPU */
  private uploadFrontTex(gl: WebGL2RenderingContext, tex: WebGLTexture, args: Draw3DArgs, uvBox: { x0: number; y0: number; w: number; h: number }, transparentImg: boolean) {
    const { c, w, h, live, text, mediaSrc, srcW, srcH } = args;
    const p = c.p;
    const maxDim = 1536;
    const os = Math.max(1, Math.min(2, maxDim / Math.max(uvBox.w, uvBox.h, 1)));
    const cw = Math.max(2, Math.ceil(uvBox.w * os)), ch = Math.max(2, Math.ceil(uvBox.h * os));
    this.scratch.width = cw;
    this.scratch.height = ch;
    const ctx = this.sctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cw, ch);

    if (c.type === 'text') {
      const sw = +p.sw || 0;
      const ox = -w * 0.5 - uvBox.x0, oy = -h * 0.5 - uvBox.y0;
      ctx.save();
      ctx.scale(os, os);
      if (sw > 0) {
        // fundo sólido na cor do contorno evita qualquer halo escuro na emenda com a lateral
        ctx.fillStyle = p.stroke || '#ffffff';
        ctx.fillRect(0, 0, uvBox.w, uvBox.h);
        ctx.fillStyle = makeFillStyle(ctx, p, live, ox, oy, w, h);
        paintTextLines(ctx, text ?? String(p.text || ''), p, w, h, live.size, live.ls, ox, oy, 'fill');
      } else {
        // sem contorno, a malha 3D já recorta as letras com MSAA 4×: preenche a frente toda com o gradiente/cor exato
        ctx.fillStyle = makeFillStyle(ctx, p, live, ox, oy, w, h);
        ctx.fillRect(0, 0, uvBox.w, uvBox.h);
      }
      ctx.restore();
    } else if (SHAPES.has(c.type)) {
      const sw = +p.sw || 0;
      const ox = -w * 0.5 - uvBox.x0, oy = -h * 0.5 - uvBox.y0;
      ctx.save();
      ctx.scale(os, os);
      if (c.type === 'path' && (p.nofill || !(p.path || []).some((s: any) => s.c))) {
        ctx.fillStyle = p.stroke || '#ffffff';
        ctx.fillRect(0, 0, uvBox.w, uvBox.h);
      } else {
        ctx.fillStyle = makeFillStyle(ctx, p, live, ox, oy, w, h);
        ctx.fillRect(0, 0, uvBox.w, uvBox.h);
        if (sw > 0) {
          ctx.strokeStyle = p.stroke || '#ffffff';
          ctx.lineWidth = sw;
          ctx.lineJoin = 'round';
          ctx.lineCap = 'round';
          const loops = shapeContours(c, w, h, live.rad);
          ctx.beginPath();
          for (const l of loops) {
            if (!l.length) continue;
            ctx.moveTo(l[0][0] - uvBox.x0, l[0][1] - uvBox.y0);
            for (let i = 1; i < l.length; i++) ctx.lineTo(l[i][0] - uvBox.x0, l[i][1] - uvBox.y0);
            ctx.closePath();
          }
          ctx.stroke();
        }
      }
      ctx.restore();
    } else if (isMedia(c)) {
      const ready = mediaSrc && (mediaSrc instanceof HTMLImageElement ? mediaSrc.complete && mediaSrc.naturalWidth > 0 : mediaSrc.width > 0);
      if (ready && srcW && srcH) {
        const box = cropPlace(p.fit || 'cover', w, h, srcW, srcH, cropRect(p));
        ctx.save();
        ctx.scale(os, os);
        const fl = flipAt(p, box); if (fl) { ctx.save(); ctx.transform(...fl) }
        ctx.drawImage(mediaSrc!, box.x, box.y, box.w, box.h); if (fl) ctx.restore();
        const sw = +p.sw || 0;
        if (sw > 0 && !transparentImg) {
          const r = Math.max(0, Math.min(live.rad || 0, w * 0.5, h * 0.5));
          ctx.strokeStyle = p.stroke || '#ffffff';
          ctx.lineWidth = sw * 2;
          ctx.beginPath();
          if (r > 0.5) ctx.roundRect(0, 0, w, h, r); else ctx.rect(0, 0, w, h);
          ctx.stroke();
        }
        ctx.restore();
        if (transparentImg) {
          const id = ctx.getImageData(0, 0, cw, ch);
          bleedAlphaEdges(id, 3);
          ctx.putImageData(id, 0, 0);
        }
      } else {
        ctx.fillStyle = p.thC || '#222228';
        ctx.fillRect(0, 0, cw, ch);
      }
    }

    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.scratch);
  }

  /** assinatura da geometria 3D (só reconstrói a malha se o formato, texto, espessura ou chanfro mudarem) */
  private meshSignature(args: Draw3DArgs): string {
    const { c, w, h, live, text, mediaSrc, srcW, srcH, fontRev } = args;
    const p = c.p;
    const th = (+p.th || 0).toFixed(2), bev = (+p.thBev || 0).toFixed(2);
    if (c.type === 'text') {
      return `t|${text}|${p.font}|${p.weight}|${p.ital ? 1 : 0}|${p.upper ? 1 : 0}|${p.align}|${p.lh}|${live.size.toFixed(1)}|${live.ls.toFixed(1)}|${(+p.sw || 0).toFixed(1)}|${w.toFixed(1)}x${h.toFixed(1)}|${th}|${bev}|${fontRev}`;
    }
    if (c.type === 'image') {
      const ready = mediaSrc instanceof HTMLImageElement ? (mediaSrc.complete && mediaSrc.naturalWidth > 0 ? mediaSrc.src : '0') : mediaSrc && mediaSrc.width > 0 ? `${mediaSrc.width}x${mediaSrc.height}:${p.cut ? 1 : 0}:${p.ckOn ? 1 : 0}` : '0';
      return `i|${w.toFixed(1)}x${h.toFixed(1)}|${live.rad.toFixed(1)}|${p.fit}|${p.crL},${p.crT},${p.crR},${p.crB}|${p.flipX},${p.flipY}|${srcW}x${srcH}|${ready}|${th}|${bev}`;
    }
    if (c.type === 'path') {
      return `p|${w.toFixed(1)}x${h.toFixed(1)}|${p.nofill ? 1 : 0}|${(+p.sw || 0).toFixed(1)}|${th}|${bev}|${JSON.stringify(p.path || [])}`;
    }
    if (c.type === 'poly') {
      return `y|${w.toFixed(1)}x${h.toFixed(1)}|${th}|${bev}|${JSON.stringify(p.pts || [])}`;
    }
    return `s|${c.type}|${w.toFixed(1)}x${h.toFixed(1)}|${live.rad.toFixed(1)}|${th}|${bev}`;
  }

  /** assinatura da textura da face frontal (vídeos e imagens com grade sempre atualizam ao vivo) */
  private texSignature(args: Draw3DArgs): string {
    const { c, live, text, fontRev } = args;
    if (c.type === 'video') return ''; // sempre atualiza o quadro ao vivo
    const p = c.p;
    if (c.type === 'image') {
      if (p.cut || p.ckOn || p.lut || p.gExp || p.gCon || p.gHi || p.gSh || p.gTemp || p.gTint || p.gSat) return '';
      const src = args.mediaSrc instanceof HTMLImageElement ? args.mediaSrc.src + ':' + args.mediaSrc.naturalWidth : '';
      return `im|${src}|${args.w.toFixed(1)}x${args.h.toFixed(1)}|${p.fit}|${p.crL},${p.crT},${p.crR},${p.crB}|${p.flipX},${p.flipY}|${p.stroke}|${(+p.sw || 0).toFixed(1)}|${live.rad.toFixed(1)}`;
    }
    return `fx|${p.ftype}|${live.fill}|${live.fill2}|${live.fill3}|${p.use3 ? 1 : 0}|${live.ang.toFixed(1)}|${p.stroke}|${(+p.sw || 0).toFixed(1)}|${text || ''}|${live.size.toFixed(1)}|${live.ls.toFixed(1)}|${fontRev}`;
  }

  /** renderiza o objeto 3D extrudado diretamente no canvas 2D alvo (mesma dimensão FW×FH da composição) */
  draw(args: Draw3DArgs) {
    const gl = this.gl, prog = this.prog;
    if (!gl || !prog) return;
    const { c, target, cam, mCenter, live } = args;
    const FW = Math.max(1, Math.round(cam.FW)), FH = Math.max(1, Math.round(cam.FH));
    if (this.cv.width !== FW || this.cv.height !== FH) {
      this.cv.width = FW;
      this.cv.height = FH;
    }
    if (target.width !== FW || target.height !== FH) {
      target.width = FW;
      target.height = FH;
    }

    const mSig = this.meshSignature(args);
    let gpu = this.cache.get(c.id);
    let meshRebuilt = false;

    if (!gpu || gpu.meshSig !== mSig) {
      const { mesh, transparentImg } = this.buildMesh(args);
      if (!gpu) {
        const vao = gl.createVertexArray()!;
        const vbo = gl.createBuffer()!;
        const ibo = gl.createBuffer()!;
        const tex = gl.createTexture()!;
        gpu = { meshSig: mSig, texSig: '', drawSig: '', vao, vbo, ibo, tex, count: 0, uvBox: mesh.uvBox, transparentImg };
        this.cache.set(c.id, gpu);
      } else {
        gpu.meshSig = mSig;
        gpu.texSig = '';
        gpu.drawSig = '';
        gpu.uvBox = mesh.uvBox;
        gpu.transparentImg = transparentImg;
      }
      gpu.count = mesh.indices.length;

      gl.bindVertexArray(gpu.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, gpu.vbo);
      gl.bufferData(gl.ARRAY_BUFFER, mesh.verts, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gpu.ibo);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);
      const strideBytes = VERT_STRIDE * 4;
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, strideBytes, 0);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, strideBytes, 12);
      gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, strideBytes, 24);
      gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 1, gl.FLOAT, false, strideBytes, 32);
      gl.bindVertexArray(null);
      meshRebuilt = true;
    }

    const ctx2d = target.getContext('2d')!;
    if (!gpu.count) {
      if (gpu.drawSig !== 'empty') { ctx2d.clearRect(0, 0, FW, FH); gpu.drawSig = 'empty' }
      return;
    }

    const tSig = this.texSignature(args);
    const texChanged = meshRebuilt || !tSig || gpu.texSig !== tSig;
    if (texChanged) {
      this.uploadFrontTex(gl, gpu.tex, args, gpu.uvBox, gpu.transparentImg);
      gpu.texSig = tSig;
    }

    const { mvp, model, normalMat } = buildMVP(FW, FH, cam.pp, cam.ox, cam.oy, mCenter);
    // pula redesenho WebGL2 + cópia de quadro inteiro quando o objeto 3D está parado e igual ao quadro anterior
    if (!texChanged && tSig) {
      let dSig = `${FW}x${FH}|${cam.pp.toFixed(1)},${cam.ox.toFixed(1)},${cam.oy.toFixed(1)}|${c.p.thC}|${(live.wipe || 0).toFixed(2)}`;
      for (let i = 0; i < 16; i++) dSig += ',' + mvp[i].toFixed(5);
      if (gpu.drawSig === dSig) return;
      gpu.drawSig = dSig;
    } else {
      gpu.drawSig = '';
    }
    const [sr, sg, sb] = parseHexRgb(c.p.thC, [0.48, 0.14, 0.08]);

    gl.viewport(0, 0, FW, FH);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    gl.clearColor(0, 0, 0, 0);
    gl.clearDepth(1.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    gl.useProgram(prog);
    gl.uniformMatrix4fv(this.loc.uMvp, false, mvp);
    gl.uniformMatrix4fv(this.loc.uModel, false, model);
    gl.uniformMatrix3fv(this.loc.uNormalMat, false, normalMat);
    gl.uniform3f(this.loc.uSideCol, sr, sg, sb);
    gl.uniform3f(this.loc.uCamPos, cam.ox, cam.oy, Math.max(60, cam.pp));
    gl.uniform1i(this.loc.uBackTex, isMedia(c) ? 1 : 0);
    gl.uniform1f(this.loc.uWipe, live.wipe || 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, gpu.tex);
    gl.uniform1i(this.loc.uFront, 0);

    gl.bindVertexArray(gpu.vao);
    gl.drawElements(gl.TRIANGLES, gpu.count, gl.UNSIGNED_INT, 0);
    gl.bindVertexArray(null);

    ctx2d.globalCompositeOperation = 'copy';
    ctx2d.drawImage(this.cv, 0, 0);
  }
}
