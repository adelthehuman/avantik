// Compila o app: processo principal, ponte, editor e renderizador.
import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';

mkdirSync('dist', { recursive: true });
const common = { bundle: true, sourcemap: true, logLevel: 'warning', target: 'chrome140' };
const [, , , , mcp] = await Promise.all([
  build({ ...common, entryPoints: ['src/main/main.ts'], outfile: 'dist/main.js', platform: 'node', format: 'cjs', external: ['electron'], target: 'node22' }),
  build({ ...common, entryPoints: ['src/main/pipe.ts'], outfile: 'dist/pipe.js', platform: 'node', format: 'cjs', target: 'node22' }),
  build({ ...common, entryPoints: ['src/main/stab-work.ts'], outfile: 'dist/stab-work.js', platform: 'node', format: 'cjs', target: 'node22' }),
  build({ ...common, entryPoints: ['src/main/preload.ts'], outfile: 'dist/preload.js', platform: 'node', format: 'cjs', external: ['electron'], target: 'node22' }),
  build({ ...common, entryPoints: ['src/mcp/bridge.ts'], metafile: true, outfile: 'dist/mcp.js', platform: 'node', format: 'cjs', target: 'node22', define: { VERSION: JSON.stringify(JSON.parse(readFileSync('package.json', 'utf8')).version) } }),
  build({ ...common, entryPoints: ['src/editor/app.ts'], outfile: 'dist/editor.js', format: 'iife' }),
  build({ ...common, entryPoints: ['src/render/render.ts'], outfile: 'dist/render.js', format: 'iife' }),
]);
cpSync('static', 'dist', { recursive: true });
if (process.platform === 'win32' || process.platform === 'linux') {
  cpSync('assets/icon.png', 'dist/icon.png');
  await Promise.all(['matte-win', 'voice-win', 'track-win', 'flow-win'].map(name =>
    build({ ...common, entryPoints: [`src/main/${name}.ts`], outfile: `dist/${name}.js`, platform: 'node', format: 'cjs', external: ['onnxruntime-node'], target: 'node22' }),
  ));
}
if (process.platform === 'darwin') await build({ ...common, entryPoints: ['src/main/voice-rof.ts'], outfile: 'dist/voice-rof.js', platform: 'node', format: 'cjs', external: ['onnxruntime-node'], target: 'node22' }); // a voz isolada
// máscara de pessoa e rastreamento (Vision) e separação de voz (AUSoundIsolation): os helpers vão junto com o dist, e o pack copia tudo
if (process.platform === 'darwin') for (const [name, what] of [['matte', 'o recorte de pessoa (MED-010)'], ['track', 'o rastreamento (MED-011)'], ['voice', 'a separação de voz (AUD-006)'], ['flow', 'o fluxo óptico (MED-012)']]) {
  const r = spawnSync('swiftc', ['-O', '-target', 'arm64-apple-macos27.2', '-o', `dist/${name}`, `tools/${name}.swift`], { stdio: 'inherit' });
  // sem as ferramentas de linha de comando do Xcode o app sai igual, só sem esses recursos
  if (r.error?.code === 'ENOENT') { console.warn(`swiftc não encontrado: ${what} fica de fora. Instale com xcode-select --install`); break }
  else if (r.error || r.status) { console.error(r.error || 'swiftc falhou'); process.exit(r.status || 1) }
}
// licenças das bibliotecas que foram para dentro do mcp.js: têm de acompanhar o app
const libs = [...new Set(Object.keys(mcp.metafile.inputs).map(f => /^.*node_modules\/(?:@[^/]+\/)?[^/]+/.exec(f)?.[0]).filter(Boolean))].sort();
writeFileSync('dist/mcp-licenses.txt', libs.map(d => {
  const p = JSON.parse(readFileSync(d + '/package.json', 'utf8')), f = readdirSync(d).find(n => /^licen[cs]e/i.test(n)); if (!f) throw new Error('sem arquivo de licença: ' + d);
  return `${p.name} ${p.version} (${p.license})\n\n${readFileSync(`${d}/${f}`, 'utf8').trim()}\n`;
}).join('\n' + '-'.repeat(72) + '\n\n'));
console.log('build ok');
