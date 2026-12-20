// Confere que salvar por cima de um .avntk nunca tira dele a mídia extraída que sumiu do cache.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { packageAvntk, readAvntk } from '../src/main/packproj';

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
  console.log('package checks passed');
} finally { fs.rmSync(dir, { recursive: true, force: true }) }
