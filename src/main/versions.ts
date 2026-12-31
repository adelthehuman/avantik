// Histórico de versões: cada vez que o projeto é salvo, uma cópia compactada do JSON vai para .versions/<nome>/, ao lado dele.
// Só o JSON, sem mídia: costuma ocupar de 2 a 50 KB. Sem Electron: é conferido em tools/check-versions.ts.
import fs from 'node:fs';
import path from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';

export interface Version { id: string; at: number; bytes: number; clips: number; dur: number; /** favorita: a limpeza automática não apaga */ fav: boolean }
/** as últimas ficam todas; das mais velhas, a última de cada dia. Nunca mais que isto, em número e em bytes, sem contar as favoritas, que ficam sempre */
export const LAST = 20, DAYS = 40, BYTES = 20e6;
const NAME = /^(\d{12,14})-(\d+)-(\d+)(-fav)?\.json\.gz$/;
export const versionsDir = (file: string) => path.join(path.dirname(file), '.versions', path.basename(file).replace(/\.json$/i, ''));

export function listVersions(file: string): Version[] {
  const dir = versionsDir(file); let L: string[] = []; try { L = fs.readdirSync(dir) } catch (e: any) { if (e.code !== 'ENOENT') throw e }
  return L.flatMap(f => { const m = NAME.exec(f); return m ? [{ id: f, at: +m[1], bytes: fs.statSync(path.join(dir, f)).size, clips: +m[2], dur: +m[3] / 1000, fav: !!m[4] }] : [] }).sort((a, b) => b.at - a.at);
}
const at = (file: string, id: string) => { if (!NAME.test(id)) throw new Error('bad version id'); return path.join(versionsDir(file), id) };
export const readVersion = (file: string, id: string) => gunzipSync(fs.readFileSync(at(file, id))).toString('utf8');
export const versionThumb = (file: string, id: string) => at(file, id).replace(/(-fav)?\.json\.gz$/, '.jpg');
export function dropVersion(file: string, id: string) { fs.rmSync(at(file, id), { force: true }); fs.rmSync(versionThumb(file, id), { force: true }) }

/** marca ou desmarca como favorita. A marca fica no nome do arquivo, e assim acompanha o projeto. Devolve o novo id */
export function favVersion(file: string, id: string, on: boolean): string {
  const from = at(file, id), to = id.replace(/(-fav)?\.json\.gz$/, on ? '-fav.json.gz' : '.json.gz'); if (to !== id) fs.renameSync(from, at(file, to)); return to;
}

/** guarda este estado já como favorito. Se ele já é a versão mais nova, só marca */
export function starVersion(file: string, text: string): string { keepVersion(file, text); const v = listVersions(file)[0]; return v.fav ? v.id : favVersion(file, v.id, true) }

/** guarda este texto. Igual à versão mais nova, não guarda de novo. Devolve se guardou */
export function keepVersion(file: string, text: string, when = Date.now(), cap = BYTES): boolean {
  const J = JSON.parse(text), Q = J.proj || J; if (!Array.isArray(Q.clips)) return false;
  const L = listVersions(file); if (L[0] && readVersion(file, L[0].id) === text) return false;
  const dir = versionsDir(file), end = Q.clips.reduce((m: number, c: any) => Math.max(m, (+c.start || 0) + (+c.dur || 0)), 0); let t = Math.round(when); while (L.some(v => v.at === t)) t++;
  fs.mkdirSync(dir, { recursive: true }); const to = path.join(dir, `${t}-${Q.clips.length}-${Math.round(end * 1000)}.json.gz`), tmp = to + '.tmp';
  try { fs.writeFileSync(tmp, gzipSync(text, { level: 9 })); fs.renameSync(tmp, to) } catch (e) { fs.rmSync(tmp, { force: true }); throw e }
  prune(file, cap); return true;
}
function prune(file: string, cap: number) {
  const day = (t: number) => new Date(t).toDateString(), seen = new Set<string>(); let days = 0, sum = 0;
  listVersions(file).filter(v => !v.fav).forEach((v, i) => {
    let keep = i < LAST; if (!keep && !seen.has(day(v.at)) && days < DAYS) { keep = true; days++ } seen.add(day(v.at));
    if (keep && i >= 3 && sum + v.bytes > cap) keep = false; if (keep) sum += v.bytes; else dropVersion(file, v.id);
  });
}
/** o projeto mudou de nome: o histórico vai junto */
export function moveVersions(from: string, to: string) { const a = versionsDir(from), b = versionsDir(to); if (a === b || !fs.existsSync(a)) return; if (fs.existsSync(b) && a.toLowerCase() !== b.toLowerCase()) fs.renameSync(b, `${b}.${Date.now()}`); // sobra de outro projeto que teve este nome: sai do caminho, sem apagar
  fs.renameSync(a, b) }
