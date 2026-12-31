// Confere o histórico de versões e os kits de marca, em pastas temporárias.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { mk, normProject } from '../src/engine/model';
import { addItem, dropItem, listKits, readItem, saveKit } from '../src/library/brand';
import { adoptClips, packClips } from '../src/library/place';
import { dropVersion, favVersion, keepVersion, LAST, listVersions, moveVersions, readVersion, starVersion, versionThumb } from '../src/main/versions';

const ok = (v: unknown, m: string) => { if (!v) throw new Error(m) }, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'versions-check-'));
try {
  const f = path.join(dir, 'A', 'A.json'), doc = (n: number, pad = '') => JSON.stringify({ W: 1, n, pad, clips: Array(n).fill({ start: 0, dur: 2 }) }); fs.mkdirSync(path.dirname(f)); ok(!listVersions(f).length, 'sem histórico, lista vazia');
  const day = 864e5, t0 = new Date(2026, 5, 1, 12).getTime(); ok(keepVersion(f, doc(3), t0) && !keepVersion(f, doc(3), t0 + 5), 'igual à última não entra de novo');
  const [v] = listVersions(f); ok(v.clips === 3 && v.dur === 2 && v.at === t0 && readVersion(f, v.id) === doc(3), 'data, clipes, duração e texto iguais');
  for (let d = 1; d <= 10; d++) for (let k = 0; k < 4; k++) keepVersion(f, doc(d * 10 + k), t0 + d * day + k * 1000); const L = listVersions(f); ok(L.length === LAST + 6, 'as 20 últimas e uma por dia: ' + L.length); ok(L.at(-1)!.at === t0 && L.at(-2)!.at === t0 + day + 3000, 'de cada dia velho fica a última');
  const g = path.join(dir, 'B', 'B.json'); fs.mkdirSync(path.dirname(g)); for (let i = 0; i < 12; i++) keepVersion(g, doc(i + 1, Array.from({ length: 4000 }, () => Math.random()).join()), t0 + i, 100_000); const M = listVersions(g); ok(M.length >= 3 && M.length < 12 && M[0].clips === 12, 'o limite de espaço tira as mais velhas');
  dropVersion(g, M[0].id); ok(listVersions(g).length === M.length - 1, 'apaga uma'); let bad = false; try { readVersion(g, '../../A/A.json') } catch { bad = true } ok(bad, 'só lê versões');
  moveVersions(f, path.join(dir, 'A', 'Novo.json')); ok(!listVersions(f).length && listVersions(path.join(dir, 'A', 'Novo.json')).length === L.length, 'renomear leva o histórico');
  // favoritas: não saem nem pelo número, nem pelo espaço, nem tiram o lugar das outras
  const h = path.join(dir, 'C', 'C.json'); fs.mkdirSync(path.dirname(h)); keepVersion(h, doc(1), t0); keepVersion(h, doc(2), t0 + 1); const old = listVersions(h)[1].id; fs.writeFileSync(versionThumb(h, old), 'x'); const fid = favVersion(h, old, true); ok(listVersions(h)[1].fav && readVersion(h, fid) === doc(1) && fs.existsSync(versionThumb(h, fid)) && favVersion(h, fid, true) === fid, 'favorita, com o mesmo texto e a mesma miniatura');
  for (let i = 0; i < 40; i++) keepVersion(h, doc(3 + i), t0 + 10 + i); let H = listVersions(h); ok(H.some(v => v.id === fid) && H.filter(v => !v.fav).length === LAST, 'passa das 20 e a favorita fica'); keepVersion(h, doc(99), t0 + 100, 1); H = listVersions(h); ok(H.length === 4 && H.at(-1)!.id === fid, 'nem o limite de espaço a tira');
  const s1 = starVersion(h, doc(7)), n1 = listVersions(h).length; ok(listVersions(h)[0].id === s1 && listVersions(h)[0].fav && starVersion(h, doc(7)) === s1 && listVersions(h).length === n1, 'salvar favorita guarda o estado de agora, uma vez só'); dropVersion(h, s1);
  moveVersions(h, path.join(dir, 'C', 'D.json')); ok(listVersions(path.join(dir, 'C', 'D.json')).some(v => v.fav), 'renomear mantém a favorita'); const D = path.join(dir, 'C', 'D.json'); favVersion(D, fid, false); keepVersion(D, doc(100), t0 + 200, 1); ok(!listVersions(D).some(v => v.at === t0), 'sem a estrela, volta à regra');
  // kits
  const root = path.join(dir, 'dados'), font = path.join(dir, 'Anton.ttf'), logo = path.join(dir, 'logo.png'), boom = path.join(dir, 'boom.mp3'); for (const p of [font, logo, boom]) fs.writeFileSync(p, path.basename(p));
  let k = saveKit(root, { name: ' Cliente  X ', colors: ['#FF0000', '#ff0000', 'nada'], fonts: [{ family: 'Anton', path: font }], caption: null }); ok(k.name === 'Cliente X' && k.colors.join() === '#ff0000' && k.fonts[0].path!.startsWith(root) && fs.existsSync(k.fonts[0].path!), 'kit limpo, com a fonte copiada');
  k = saveKit(root, k); ok(fs.readdirSync(path.dirname(k.fonts[0].path!)).length === 1, 'gravar de novo não duplica a fonte');
  const P = normProject({ W: 1080, H: 1920, fps: 30, tracks: 5, atracks: 3, media: { l: { kind: 'image', name: 'logo.png', path: logo }, s: { kind: 'audio', name: 'boom', path: boom, dur: 6 } }, nests: { n: { W: 1080, H: 1920, tracks: 1, atracks: 1, vt: [], at: [], clips: [{ ...mk('image'), id: 'i', media: 'l', track: 0, start: 0, dur: 6 }] } }, clips: [{ ...mk('null'), id: 'pai', track: 4, start: 70, dur: 7 }, { ...mk('nest'), id: 'e', nest: 'n', parent: 'pai', track: 3, start: 70, dur: 6.7 }, { ...mk('audio'), id: 'b', media: 's', track: 2, start: 69.9, dur: 6.8 }] });
  const pk = packClips(P, P, ['e', 'b'], 'Encerramento'); if (typeof pk === 'string') throw new Error(pk); ok(pk.seq.clips.length === 3 && pk.media.length === 2, 'o pai vem junto, com a mídia do aninhado');
  k = await addItem(root, k.id, 'outro', pk); ok(k.items.length === 1 && k.items[0].role === 'outro' && k.items[0].paths.every(p => p.startsWith(root)), 'arquivos dentro do kit');
  const N = normProject({ W: 1080, H: 1920, fps: 30, clips: [] }), r = adoptClips(N, readItem(root, k.id, k.items[0].id)), e = r.clips.find(c => c.type === 'nest')!; ok(r.clips.length === 3 && N.nests[e.nest!] && Object.keys(N.nests).length === 1 && r.clips.some(c => c.id === e.parent) && r.clips.find(c => c.type === 'audio')!.start === 0 && e.track === 0 && Object.values(N.media).every(m => m.lib), 'volta igual, a partir do zero, com os ids novos e a mídia fora da janela');
  const kept = k.items[0].paths; k = dropItem(root, k.id, k.items[0].id); k = await addItem(root, k.id, 'logo', packClips(P, P, ['b'], 'Som') as any); ok(k.items.length === 1 && kept.every(p => fs.existsSync(p)), 'tirar do kit não apaga a mídia que um projeto pode usar'); ok(listKits(root).length === 1, 'lista');
} finally { fs.rmSync(dir, { recursive: true, force: true }) }
console.log('version and brand checks passed');
