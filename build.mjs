// Compila o app: processo principal, ponte, editor e renderizador.
import { build } from 'esbuild';
import { cpSync, mkdirSync } from 'node:fs';

mkdirSync('dist', { recursive: true });
const common = { bundle: true, sourcemap: true, logLevel: 'warning', target: 'chrome140' };
await Promise.all([
  build({ ...common, entryPoints: ['src/main/main.ts'], outfile: 'dist/main.js', platform: 'node', format: 'cjs', external: ['electron'], target: 'node22' }),
  build({ ...common, entryPoints: ['src/main/pipe.ts'], outfile: 'dist/pipe.js', platform: 'node', format: 'cjs', target: 'node22' }),
  build({ ...common, entryPoints: ['src/main/preload.ts'], outfile: 'dist/preload.js', platform: 'node', format: 'cjs', external: ['electron'], target: 'node22' }),
  build({ ...common, entryPoints: ['src/editor/app.ts'], outfile: 'dist/editor.js', format: 'iife' }),
  build({ ...common, entryPoints: ['src/render/render.ts'], outfile: 'dist/render.js', format: 'iife' }),
]);
cpSync('static', 'dist', { recursive: true });
console.log('build ok');
