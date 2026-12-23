// Confere que salvar por cima de um .avntk nunca tira dele a mídia extraída que sumiu do cache.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { packageAvntk, projectFolder, projectHome, readAvntk, unpackProject } from '../src/main/packproj';

const ok = (v: unknown, m: string) => { if (!v) throw new Error(m) };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'avntk-check-')), packs = path.join(dir, 'Packages'), pack = path.join(dir, 'a.avntk'), clip = path.join(dir, 'clip.bin');
try {
  fs.writeFileSync(clip, 'conteudo');
  await packageAvntk(JSON.stringify({ media: { a: { path: clip } } }), pack, packs);
  const open = readAvntk(pack, packs), file = JSON.parse(open.text).media.a.path;
  ok(fs.readFileSync(file, 'utf8') === 'conteudo', 'abrir o pacote extrai a mídia');
  const before = fs.readFileSync(pack);
  fs.rmSync(packs, { recursive: true });
  const code = await packageAvntk(open.text, pack, packs).then(() => '', e => e.code);
  ok(code === 'PRJ-011', 'salvar sem a mídia extraída é recusado');
  ok(before.equals(fs.readFileSync(pack)), 'o pacote fica igual depois da recusa');
  ok(fs.existsSync(JSON.parse(readAvntk(pack, packs).text).media.a.path) && fs.existsSync(file), 'abrir de novo traz a mídia de volta');
  ok((await packageAvntk(open.text, pack, packs)).files === 1, 'com a mídia de volta, salvar funciona');
  // apagar: a pasta vai junto só quando é deste projeto
  const all = path.join(dir, 'projects'), a = path.join(all, 'A'), put = (f: string, s = '{"clips":[]}') => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, s); return f };
  const A = put(path.join(a, 'A.json')); put(path.join(a, 'A.autosave.json')); put(path.join(a, 'montagem/A.json')); put(path.join(a, 'media/x.mp4'), '12345'); put(path.join(a, 'dados.json'), '{"x":1}');
  const F = projectFolder(A, [all]); ok(F.dir === a && F.files === 5 && !F.others.length, 'pasta própria, com cópias do mesmo projeto, vai inteira');
  const loose = put(path.join(all, 'solto.json')); ok(projectFolder(loose, [all]).dir === null, 'a pasta de projetos nunca vai'); ok(projectFolder(loose, [path.join(a, 'media')]).dir === null, 'nem uma pasta que contém um lugar comum');
  put(path.join(a, 'sub/B.json')); const G = projectFolder(A, [all]); ok(G.dir === null && G.others.join() === 'B', 'com outro projeto dentro, a pasta fica');
  // salvar só pelo nome: pasta própria, sem tocar no que já existe
  const at = (n: string) => projectHome(all, n) as any; ok(at(' Meu/vídeo .json').path === path.join(all, 'Meuvídeo', 'Meuvídeo.json'), 'pasta e arquivo com o nome limpo');
  ok(at('A').exists && at('solto').exists, 'nome em uso, em pasta ou solto'); ok(at('').bad && at('..').bad && at('.oculto').bad, 'nomes que sairiam da pasta ou ficariam escondidos');
  fs.mkdirSync(path.join(all, 'vazia')); ok(at('vazia').path, 'uma pasta vazia serve'); put(path.join(all, 'fotos/x.jpg'), 'x'); ok(at('fotos').exists, 'uma pasta com outra coisa, não');
  // apagar uma pasta usada por outros: cada um ganha a própria cópia, e uma falha desfaz tudo
  const { findUses, rescue, stuck } = await import('../src/main/shared');
  const R = fs.realpathSync(dir), X = path.join(R, 'uso', 'X'), vid = put(path.join(X, 'media/ação.mp4'), 'video'), lut = put(path.join(X, 'l.cube'), 'lut'); put(path.join(X, 'X.json'));
  const proj = (n: string, extra = {}) => put(path.join(R, 'uso', n, n + '.json'), JSON.stringify({ clips: [], media: { a: { path: vid }, z: { path: '/fora.mp4' } }, luts: { l: { path: lut } }, fonts: [{ path: vid, url: 'file:///velho' }], ...extra }));
  const Y = proj('Y'), Z = proj('Z'); put(Y.replace('.json', '.autosave.json'), fs.readFileSync(Y, 'utf8')); put(path.join(R, 'uso/Y/media/ação.mp4'), 'outro'); fs.utimesSync(Y, 1000, 1000);
  const N = put(path.join(R, 'uso/N/N.json'), JSON.stringify({ clips: [], media: { a: { path: '/fora.mp4' } } })), every = [Y, Z, N, path.join(X, 'X.json')], U = findUses(X, every);
  ok(U.map(u => path.basename(u.file)).join() === 'Y.json,Z.json' && U[0].paths.length === 2, 'acha quem usa a pasta, sem contar o próprio projeto');
  ok(findUses(X, every, { file: N, paths: [lut] }).length === 3, 'o que o projeto aberto usa e ainda não salvou também conta'); ok(stuck(X, { file: null, paths: [vid] }) && !stuck(X, { file: null, paths: ['/fora.mp4'] }) && !stuck(X, { file: Y, paths: [vid] }), 'aberto sem pasta própria');
  const was = [Y, Z].map(f => fs.readFileSync(f, 'utf8')); let n = 0;
  const err = await rescue(U, () => { if (++n === 4) throw new Error('disco') }).then(() => '', e => e.message); // falha no último arquivo do segundo projeto
  ok(err === 'disco' && [Y, Z].every((f, i) => fs.readFileSync(f, 'utf8') === was[i]) && !fs.existsSync(path.join(R, 'uso/Z/media')) && fs.readdirSync(path.join(R, 'uso/Y/media')).length === 1, 'falha no meio: projetos e pastas voltam como estavam');
  const carried: string[] = [], D = await rescue(U, (_a, b) => { carried.push(b) }); fs.rmSync(X, { recursive: true });
  for (const f of [Y, Y.replace('.json', '.autosave.json'), Z]) { const J = JSON.parse(fs.readFileSync(f, 'utf8')); ok(fs.readFileSync(J.media.a.path, 'utf8') === 'video' && fs.readFileSync(J.luts.l.path, 'utf8') === 'lut' && J.media.z.path === '/fora.mp4' && J.fonts[0].url.startsWith('file:///') && !J.fonts[0].url.includes('velho'), 'com a pasta apagada, ' + path.basename(f) + ' ainda abre tudo') }
  ok(fs.readFileSync(path.join(R, 'uso/Y/media/ação.mp4'), 'utf8') === 'outro' && D.moved[Y][vid].endsWith('ação (1).mp4') && carried.length === 4, 'um arquivo diferente com o mesmo nome não é trocado'); ok(fs.statSync(Y).mtimeMs === 1000_000, 'a data do projeto fica');
  // abrir um pacote cria um projeto comum, em pasta própria
  const home = path.join(R, 'novos'), pk = path.join(R, 'Meu filme.avntk'), song = put(path.join(R, 'som.wav'), 'som'); fs.mkdirSync(home);
  await packageAvntk(JSON.stringify({ clips: [], media: { a: { path: song } }, fonts: [{ path: song }] }), pk); fs.utimesSync(pk, 2000, 2000);
  const cached = JSON.parse(readAvntk(pk, packs).text).media.a.path, auto = put(pk + '.autosave.json', JSON.stringify({ clips: [1], media: { a: { path: cached } } }));
  const u = await unpackProject(pk, home, packs, auto), J = JSON.parse(fs.readFileSync(u.path, 'utf8'));
  ok(u.path === path.join(home, 'Meu filme/Meu filme.json') && J.media.a.path === path.join(home, 'Meu filme/media/som.wav') && fs.readFileSync(J.media.a.path, 'utf8') === 'som' && fs.existsSync(J.fonts[0].path), 'pasta, projeto e mídia no lugar');
  const S = JSON.parse(fs.readFileSync(path.join(home, 'Meu filme/Meu filme.autosave.json'), 'utf8')); ok(S.clips.length === 1 && S.media.a.path === J.media.a.path && fs.statSync(u.path).mtimeMs === 2000_000, 'a cópia automática antiga vem junto e continua mais nova');
  ok(u.was.some(([a, b]) => a === cached && b === J.media.a.path), 'diz de onde cada mídia veio, para levar a máscara'); ok((await unpackProject(pk, home, packs)).path.endsWith(path.join('Meu filme 2', 'Meu filme 2.json')) && fs.existsSync(pk), 'de novo: outro projeto, e o pacote fica');
  const bad = put(path.join(R, 'ruim.avntk'), 'não é zip'); ok(await unpackProject(bad, home, packs).then(() => false, () => true) && fs.readdirSync(home).length === 2, 'pacote quebrado não deixa pasta');
  console.log('package checks passed');
} finally { fs.rmSync(dir, { recursive: true, force: true }) }
