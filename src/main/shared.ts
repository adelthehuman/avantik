// Apagar um projeto sem estragar os outros: o que outro projeto usa de dentro da pasta é copiado antes para a pasta media/ dele,
// e o arquivo dele passa a apontar para a cópia. Se qualquer passo falhar, tudo volta como estava. Sem Electron: é conferido em tools/check-package.ts.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { AvantikError } from '../errors';
import { isAvntk, isInsideDir } from './packproj';

export interface Use { file: string; paths: string[] }
/** projeto aberto agora: na memória ele pode usar arquivos que o disco ainda não mostra */
export interface OpenNow { file: string | null; paths: string[] }
export type Moved = Record<string, string>;

const real = (p: string) => { try { return fs.realpathSync(p) } catch { return '' } /* não existe */ };
const assets = (J: any): { path?: string; url?: string }[] => { const Q = J?.proj || J || {}; return [...Object.values<any>(Q.media || {}), ...Object.values<any>(Q.luts || {}), ...(Array.isArray(Q.fonts) ? Q.fonts : [])].filter(m => m && typeof m.path === 'string') };
const autoOf = (f: string) => f.replace(/\.json$/i, '') + '.autosave.json';
/** só o que existe: caminho que já não abria não fica pior */
const inside = (dir: string, L: string[]) => [...new Set(L)].filter(p => { const r = path.isAbsolute(p) && real(p); return !!r && isInsideDir(r, dir) });

/** quais projetos de fora usam arquivos de dentro da pasta */
export function findUses(folder: string, projects: string[], open?: OpenNow): Use[] {
  const dir = real(folder) || folder, out: Use[] = [];
  for (const file of new Set(projects)) {
    const at = real(file); if (!at || isAvntk(file) || isInsideDir(at, dir)) continue; let L: string[] = [];
    for (const f of [file, autoOf(file)]) {
      if (f !== file && !fs.existsSync(f)) continue; let text = '';
      try { text = fs.readFileSync(f, 'utf8'); L.push(...assets(JSON.parse(text)).map(m => m.path!)) }
      catch (e) { if (!text || text.includes(path.basename(folder))) throw AvantikError.from(e, 'PRJ-014', path.basename(f)) } // não dá para saber o que ele usa: melhor não apagar
    }
    if (open?.file === file) L.push(...open.paths); L = inside(dir, L); if (L.length) out.push({ file, paths: L });
  }
  return out;
}
/** o projeto aberto usa a pasta, mas não tem uma pasta própria para receber as cópias */
export const stuck = (folder: string, open?: OpenNow) => !!open && (!open.file || isAvntk(open.file)) && inside(real(folder) || folder, open.paths).length > 0;

async function same(a: string, b: string): Promise<boolean> {
  const x = fs.statSync(a), y = fs.statSync(b); if (!y.isFile() || x.size !== y.size) return false;
  const A = await fs.promises.open(a, 'r'), size = 4 << 20, p = Buffer.alloc(size), q = Buffer.alloc(size);
  try { const B = await fs.promises.open(b, 'r'); try { for (let at = 0; at < x.size;) { const n = (await A.read(p, 0, size, at)).bytesRead, m = (await B.read(q, 0, size, at)).bytesRead; if (!n || n !== m || !p.subarray(0, n).equals(q.subarray(0, m))) return false; at += n } return true } finally { await B.close() } } finally { await A.close() }
}
function write(file: string, text: string, st: fs.Stats) {
  const to = fs.realpathSync(file), tmp = to + '.tmp'; fs.accessSync(to, fs.constants.W_OK);
  try { fs.writeFileSync(tmp, text); fs.renameSync(tmp, to); fs.utimesSync(to, st.atime, st.mtime) } catch (e) { fs.rmSync(tmp, { force: true }); throw e } // a data fica: a recuperação compara com ela
}

/** copia e aponta. `carry` leva junto o que é guardado pelo caminho do arquivo (a máscara de pessoa) */
export async function rescue(uses: Use[], carry: (from: string, to: string) => Promise<void> | void): Promise<{ moved: Record<string, Moved>; undo(): void }> {
  const moved: Record<string, Moved> = {}, made: string[] = [], dirs: string[] = [], wrote: { file: string; text: string; st: fs.Stats }[] = [];
  const undo = () => {
    let bad: unknown = null; for (const w of wrote.reverse()) try { write(w.file, w.text, w.st) } catch (e) { bad = e }
    if (bad) throw bad; // um projeto ainda aponta para as cópias: elas ficam
    for (const f of made) fs.rmSync(f, { force: true }); for (const d of dirs) try { fs.rmdirSync(d) } catch { /* algo mais entrou nela: fica */ }
  };
  try {
    for (const u of uses) {
      const box = path.join(path.dirname(fs.realpathSync(u.file)), 'media'), M: Moved = moved[u.file] = {}; if (!fs.existsSync(box)) { fs.mkdirSync(box); dirs.push(box) }
      for (const src of u.paths) {
        const ext = path.extname(src), stem = path.basename(src, ext); let to = path.join(box, stem + ext), have = false;
        for (let i = 1; fs.existsSync(to); i++) { if (await same(src, to)) { have = true; break } to = path.join(box, `${stem} (${i})${ext}`) }
        if (!have) {
          made.push(to); const st = fs.statSync(src); await fs.promises.copyFile(src, to, fs.constants.COPYFILE_EXCL | fs.constants.COPYFILE_FICLONE); // no mesmo disco APFS não ocupa espaço a mais
          if (fs.statSync(to).size !== st.size) throw new Error('incomplete copy'); fs.utimesSync(to, st.atime, st.mtime);
        }
        await carry(src, to); M[src] = to;
      }
      for (const f of [u.file, autoOf(u.file)]) {
        if (!fs.existsSync(f)) continue; const text = fs.readFileSync(f, 'utf8'), st = fs.statSync(f), J = JSON.parse(text); let any = false;
        for (const m of assets(J)) { const to = M[m.path!]; if (to) { m.path = to; if (m.url) m.url = pathToFileURL(to).href; any = true } }
        if (any) { wrote.push({ file: f, text, st }); write(f, JSON.stringify(J, null, 1), st) }
      }
    }
    return { moved, undo };
  } catch (e) { undo(); throw e }
}
