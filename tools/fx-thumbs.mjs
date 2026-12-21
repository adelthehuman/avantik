// Desenha as miniaturas do menu de efeitos (static/fx) com o motor do app, sobre tools/fx-thumbs/scene.svg.
// Um projeto só, com um segundo para cada efeito, exportado como qualquer outro. Uso: node build.mjs && node tools/fx-thumbs.mjs
import { build } from 'esbuild';
import { execFileSync as run } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const W = 600, H = 400, dir = mkdtempSync(path.join(tmpdir(), 'fx-thumbs-')), ff = path.resolve('ffmpeg/bin/ffmpeg'), out = path.resolve('static/fx');
try {
  await build({ stdin: { contents: "export * from './src/editor/layers'; export { mk } from './src/engine/model'", resolveDir: process.cwd(), loader: 'ts' }, bundle: true, format: 'esm', platform: 'node', outfile: path.join(dir, 'l.mjs'), logLevel: 'error' });
  const { LAYERS, MOVING, THUMB_FRAMES: N, mk } = await import(pathToFileURL(path.join(dir, 'l.mjs'))), K = Object.keys(LAYERS), mov = path.join(dir, 'a.mov');
  const base = mk('image', { name: 'scene', dur: K.length }, W, H); Object.assign(base, { id: 'base', media: 'm', track: 0, start: 0 }); Object.assign(base.p, { x: W / 2, y: H / 2, w: W, h: H });
  const layers = K.map((k, i) => { const c = mk('fx', { name: k, dur: 1 }, W, H); Object.assign(c, { id: 'f' + i, track: 1, start: i }); Object.assign(c.p, LAYERS[k][1]); return c });
  // nitidez: sobre a imagem limpa não se nota. Um detalhe um pouco desfocado, com a camada só na metade direita: antes e depois
  const s = K.indexOf('nitidez'), soft = structuredClone(base), line = mk('rect', { name: 'line', dur: 1 }, W, H); Object.assign(soft, { id: 'soft', track: 1, start: s, dur: 1 }); Object.assign(soft.p, { blur: 1.6, scale: 2.1, y: H / 2 + 20 }); Object.assign(line, { id: 'line', track: 3, start: s }); Object.assign(line.p, { x: W / 2, y: H / 2, w: 5, h: H, fill: '#ffffff', r: 0 });
  layers.forEach(c => { c.track = 2 }); Object.assign(layers[s].p, { x: W * .75, w: W / 2 });
  // grão: numa miniatura ele sumiria. O tamanho sobe igual nos três, e a diferença entre 8, 16 e 35 mm continua a de verdade
  layers.forEach(c => { if (c.p.fg > 0) { c.p.fgS = 4.6; c.p.fg *= 1.3 } });
  // halação: de perto, no branco do logo sobre o fundo escuro
  const near = structuredClone(base); Object.assign(near, { id: 'near', track: 1, start: K.indexOf('halacao'), dur: 1 }); Object.assign(near.p, { scale: 2.1, y: H / 2 + 20 });
  writeFileSync(path.join(dir, 'p.json'), JSON.stringify({ W, H, fps: 24, bg: '#000000', tracks: 4, atracks: 1, vt: [], at: [], media: { m: { name: 'scene.svg', kind: 'image', path: path.resolve('tools/fx-thumbs/scene.svg'), w: 1200, h: 800 } }, clips: [base, soft, line, near, ...layers] }));
  run('npx', ['electron', '.', `--user-data-dir=${path.join(dir, 'ud')}`, '--render', path.join(dir, 'p.json'), mov, '--codec', 'prores4444'], { stdio: ['ignore', 'ignore', 'inherit'] });
  mkdirSync(out, { recursive: true });
  K.forEach((k, i) => run(ff, ['-v', 'error', '-y', '-ss', String(i), '-i', mov, '-vf', `scale=240:160:flags=lanczos${MOVING.has(k) ? `,fps=${N},tile=${N}x1` : ''}`, '-frames:v', '1', '-q:v', MOVING.has(k) ? '6' : '3', '-pix_fmt', 'yuvj444p', path.join(out, k + '.jpg')]));
  // tremor parado: três posições somadas, como uma foto tremida
  const at = String(K.indexOf('tremor')), pick = n => `select='eq(n,${n})',scale=240:160:flags=lanczos,setpts=0`;
  run(ff, ['-v', 'error', '-y', '-ss', at, '-i', mov, '-filter_complex', `[0:v]split=3[a][b][c];[a]${pick(3)}[x];[b]${pick(9)}[y];[c]${pick(15)}[z];[x][y]blend=all_expr='(A+B)/2'[w];[w][z]blend=all_expr='A*0.67+B*0.33'`, '-frames:v', '1', '-q:v', '3', '-pix_fmt', 'yuvj444p', path.join(out, 'tremor-0.jpg')]);
  console.log(`${K.length} miniaturas em static/fx`);
} finally { rmSync(dir, { recursive: true, force: true }) }
