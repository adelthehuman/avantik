// Presets, favoritos, recentes e preferências da janela. Sem Electron, para o teste chamar direto.
// A mídia do preset fica em preset-media, com o nome pelo conteúdo. A favorita fica em favorite-media, com o nome original.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { AvantikError } from '../errors';
import type { PresetDoc, PresetIn } from './place';

export interface PresetInfo { id: string; name: string; description: string; category: string; at: number; thumb: string; clips: number; media: number }
export interface FavItem { id: string; name: string; file: string; kind: 'image' | 'video' | 'audio'; sha1: string; dur?: number; w?: number; h?: number; original?: string; at: number }
export interface RecentMedia { path: string; name: string; kind: string; at: number; dur?: number; w?: number; h?: number }
export interface Workspace { trackH?: string; pps?: number; poolOn?: boolean; graphOn?: boolean; libTab?: string; openSecs?: string[]; tab?: string; lay?: string; pvw?: number; linkOn?: boolean; packOn?: boolean; snapOn?: boolean; poolSort?: string; poolList?: boolean; /** tamanho dos painéis, em px. 0 = o original */ panels?: Record<string, number> }

const extOf = (file: string) => { const e = path.extname(file).toLowerCase(); return /^\.[a-z0-9]{1,8}$/.test(e) ? e : '' };
const safeName = (name: string) => { const b = path.basename(name).replace(/[^\w.\- ()[\]]+/g, '_').replace(/^\.+/, '').slice(0, 80); return b && b !== '.' && b !== '..' ? b : 'file' };
const pid = () => Math.random().toString(36).slice(2, 10);
const okId = (id: string) => /^[a-z0-9]{4,16}$/.test(id);

export function dirs(root: string) {
  const d = {
    root, presets: path.join(root, 'presets'), media: path.join(root, 'preset-media'), fav: path.join(root, 'favorite-media'),
    manifest: path.join(root, 'preset-media', 'manifest.json'), favIndex: path.join(root, 'favorite-media', 'index.json'),
    recentMedia: path.join(root, 'recent-media.json'), recentPresets: path.join(root, 'recent-presets.json'), workspace: path.join(root, 'workspace.json'),
  };
  fs.mkdirSync(d.presets, { recursive: true }); fs.mkdirSync(d.media, { recursive: true }); fs.mkdirSync(d.fav, { recursive: true }); return d;
}
const inside = (dir: string, file: string) => { const a = path.resolve(dir), b = path.resolve(file); return b === a || b.startsWith(a + path.sep) };
function writeJson(file: string, data: unknown) {
  const tmp = file + '.part'; fs.writeFileSync(tmp, JSON.stringify(data)); fs.renameSync(tmp, file);
}
function readJson<T>(file: string, fallback: T): T {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch (e: any) { if (e.code === 'ENOENT') return fallback; throw new AvantikError('APP-009', path.basename(file)) }
}
function sha1(file: string): Promise<string> {
  return new Promise((res, rej) => {
    const h = crypto.createHash('sha1'), s = fs.createReadStream(file);
    s.on('error', rej); s.on('data', d => h.update(d)); s.on('end', () => res(h.digest('hex')));
  });
}
function copyAtomic(src: string, dest: string) {
  const tmp = dest + '.part';
  try { fs.copyFileSync(src, tmp); fs.renameSync(tmp, dest) } catch (e) { fs.rmSync(tmp, { force: true }); throw e }
}
const clip = (s: unknown, n: number) => String(s || '').trim().slice(0, n);
const filesOf = (doc: any): string[] => {
  const o = new Set<string>();
  for (const m of Object.values<any>(doc.media || {})) if (m?.file) o.add(m.file);
  for (const f of doc.fonts || []) if (f?.file) o.add(f.file);
  for (const l of Object.values<any>(doc.luts || {})) if (l?.file) o.add(l.file);
  return [...o].filter(f => typeof f === 'string' && !f.includes('/') && !f.includes('\\') && f !== '.' && f !== '..' && !f.endsWith('.part'));
};

interface Manifest { files: Record<string, { sha1: string; bytes: number; refs?: string[] }> }
function manifest(d: ReturnType<typeof dirs>): Manifest { return readJson(d.manifest, { files: {} }) }

/** apaga mídia de preset que nenhum preset restante cita, e que o projeto aberto também não usa */
export function rebuildManifest(root: string, keep: string[] = [], prune = true): string[] {
  const d = dirs(root), old = manifest(d), files = new Map<string, { sha1: string; bytes: number; refs: Set<string> }>();
  for (const name of fs.readdirSync(d.presets)) {
    if (!name.endsWith('.json')) continue; let doc: any;
    try { doc = JSON.parse(fs.readFileSync(path.join(d.presets, name), 'utf8')) } catch { continue }
    const id = okId(doc.id) ? doc.id : name.replace(/\.json$/, '');
    for (const file of filesOf(doc)) {
      const e = files.get(file) || { sha1: old.files[file]?.sha1 || '', bytes: old.files[file]?.bytes || 0, refs: new Set<string>() };
      e.refs.add(id); files.set(file, e);
    }
  }
  const held = new Set(keep.filter(Boolean).map(p => path.resolve(p))), removed: string[] = [];
  for (const name of fs.readdirSync(d.media)) {
    if (name === 'manifest.json' || name.endsWith('.part')) continue;
    const abs = path.join(d.media, name); if (!inside(d.media, abs) || files.has(name) || held.has(path.resolve(abs))) continue;
    if (!prune) { files.set(name, { sha1: old.files[name]?.sha1 || '', bytes: old.files[name]?.bytes || 0, refs: new Set() }); continue }
    fs.rmSync(abs, { force: true }); removed.push(name);
  }
  const out: Manifest = { files: {} };
  for (const [name, e] of files) if (fs.existsSync(path.join(d.media, name))) out.files[name] = { sha1: e.sha1, bytes: e.bytes, refs: [...e.refs] };
  writeJson(d.manifest, out); return removed;
}

async function ingest(d: ReturnType<typeof dirs>, src: string, man: Manifest, staged: string[]): Promise<string> {
  if (!src || !fs.existsSync(src)) throw new AvantikError('APP-010', path.basename(src || 'media'));
  const hash = await sha1(src), st = fs.statSync(src);
  for (const [name, info] of Object.entries(man.files)) if (info.sha1 === hash && fs.existsSync(path.join(d.media, name))) return name;
  const name = hash.slice(0, 16) + extOf(src), dest = path.join(d.media, name);
  if (!fs.existsSync(dest)) { copyAtomic(src, dest); staged.push(dest) }
  man.files[name] = { sha1: hash, bytes: st.size, refs: man.files[name]?.refs || [] }; return name;
}

/** prune = false: a mídia que nenhum preset cita continua na pasta (kits de marca) */
export async function savePreset(root: string, input: PresetIn, prune = true): Promise<PresetInfo> {
  const d = dirs(root), name = clip(input?.name, 120); if (!name) throw new AvantikError('APP-009', 'preset needs a name');
  const man = manifest(d), staged: string[] = [], media: PresetDoc['media'] = {}, fonts: PresetDoc['fonts'] = [], luts: PresetDoc['luts'] = {};
  try {
    for (const m of input.media || []) {
      if (!m.path) throw new AvantikError('APP-010', m.name || 'media');
      const file = await ingest(d, m.path, man, staged);
      media[m.id] = { kind: m.kind as any, name: m.name, path: file, ...(m.dur ? { dur: m.dur } : {}), ...(m.w ? { w: m.w, h: m.h } : {}) };
    }
    for (const f of input.fonts || []) fonts.push(f.path ? { family: f.family, path: await ingest(d, f.path, man, staged) } : { family: f.family });
    for (const l of input.luts || []) luts[l.id] = { name: l.name, path: await ingest(d, l.path, man, staged) };
    let id = pid(); while (fs.existsSync(path.join(d.presets, id + '.json'))) id = pid();
    const stored = {
      v: 1, id, name, description: clip(input.description, 500), category: clip(input.category, 60), at: Date.now(),
      thumb: String(input.thumb || '').slice(0, 20000), root: input.root, clip: input.clip, seq: input.seq, nests: input.nests || {},
      media: Object.fromEntries(Object.entries(media).map(([k, m]) => [k, { ...m, file: m.path }])),
      fonts: fonts.map(f => ({ family: f.family, ...(f.path ? { file: f.path } : {}) })),
      luts: Object.fromEntries(Object.entries(luts).map(([k, l]) => [k, { name: l.name, file: l.path }])),
    };
    for (const m of Object.values<any>(stored.media)) delete m.path;
    writeJson(path.join(d.presets, id + '.json'), stored); rebuildManifest(root, [], prune); return infoOf(stored);
  } catch (e) {
    for (const f of staged) if (inside(d.media, f)) fs.rmSync(f, { force: true });
    throw e instanceof AvantikError ? e : AvantikError.from(e, 'APP-009');
  }
}

function infoOf(doc: any): PresetInfo {
  const clips = (doc.seq?.clips?.length || 0) + Object.values<any>(doc.nests || {}).reduce((n, q) => n + (q.clips?.length || 0), 0);
  return { id: doc.id, name: doc.name, description: doc.description || '', category: doc.category || '', at: doc.at || 0, thumb: doc.thumb || '', clips, media: Object.keys(doc.media || {}).length };
}
export function listPresets(root: string): PresetInfo[] {
  const d = dirs(root), out: PresetInfo[] = [];
  for (const name of fs.readdirSync(d.presets)) {
    if (!name.endsWith('.json')) continue;
    try { const doc = JSON.parse(fs.readFileSync(path.join(d.presets, name), 'utf8')); if (okId(doc.id)) out.push(infoOf(doc)) } catch { /* um json quebrado não esconde os outros */ }
  }
  return out.sort((a, b) => b.at - a.at);
}
/** devolve o preset com caminhos absolutos. Arquivo citado que sumiu impede o uso */
export function readPreset(root: string, id: string): PresetDoc {
  if (!okId(id)) throw new AvantikError('APP-010', id);
  const d = dirs(root), file = path.join(d.presets, id + '.json');
  if (!fs.existsSync(file)) throw new AvantikError('APP-010', id);
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  const miss = filesOf(doc).filter(f => !fs.existsSync(path.join(d.media, f)));
  if (miss.length) throw new AvantikError('APP-010', miss[0]);
  const abs = (f: string) => path.join(d.media, f);
  const media: PresetDoc['media'] = {};
  for (const [k, m] of Object.entries<any>(doc.media || {})) media[k] = { kind: m.kind, name: m.name, path: abs(m.file), dur: m.dur, w: m.w, h: m.h };
  return {
    id: doc.id, name: doc.name, description: doc.description || '', category: doc.category || '', at: doc.at || 0, thumb: doc.thumb || '', root: doc.root,
    clip: doc.clip, seq: doc.seq, nests: doc.nests || {}, media,
    fonts: (doc.fonts || []).map((f: any) => ({ family: f.family, ...(f.file ? { path: abs(f.file) } : {}) })),
    luts: Object.fromEntries(Object.entries<any>(doc.luts || {}).map(([k, l]) => [k, { name: l.name, path: abs(l.file) }])),
  };
}
export function duplicatePreset(root: string, id: string): PresetInfo {
  readPreset(root, id); const d = dirs(root); let nid = pid(); while (fs.existsSync(path.join(d.presets, nid + '.json'))) nid = pid();
  const raw = JSON.parse(fs.readFileSync(path.join(d.presets, id + '.json'), 'utf8'));
  raw.id = nid; raw.name = clip(raw.name + ' copy', 120); raw.at = Date.now();
  writeJson(path.join(d.presets, nid + '.json'), raw); rebuildManifest(root); return infoOf(raw);
}
export function deletePreset(root: string, id: string, keep: string[] = []): { removed: string[] } {
  if (!okId(id)) throw new AvantikError('APP-010', id);
  const file = path.join(dirs(root).presets, id + '.json'); if (!fs.existsSync(file)) throw new AvantikError('APP-010', id);
  fs.rmSync(file); return { removed: rebuildManifest(root, keep) };
}

function favRead(d: ReturnType<typeof dirs>): FavItem[] { const j = readJson<{ items: FavItem[] }>(d.favIndex, { items: [] }); return Array.isArray(j.items) ? j.items : [] }
function favWrite(d: ReturnType<typeof dirs>, items: FavItem[]) { writeJson(d.favIndex, { items }) }
const unique = (dir: string, name: string) => {
  const safe = safeName(name); if (!fs.existsSync(path.join(dir, safe))) return safe;
  const ext = path.extname(safe), base = safe.slice(0, safe.length - ext.length);
  for (let i = 2; i < 1000; i++) { const n = `${base}-${i}${ext}`; if (!fs.existsSync(path.join(dir, n))) return n }
  return pid() + ext;
};

export async function addFavorite(root: string, src: { path: string; name: string; kind: string; dur?: number; w?: number; h?: number }): Promise<FavItem> {
  const d = dirs(root); if (!src?.path || !fs.existsSync(src.path)) throw new AvantikError('APP-010', src?.name || 'media');
  if (src.kind !== 'image' && src.kind !== 'video' && src.kind !== 'audio') throw new AvantikError('APP-009', 'unsupported media');
  const hash = await sha1(src.path), items = favRead(d), hit = items.find(i => i.sha1 === hash && fs.existsSync(path.join(d.fav, i.file)));
  if (hit) return hit;
  const fromHere = inside(d.fav, src.path);
  let file = fromHere ? path.basename(src.path) : unique(d.fav, src.name || path.basename(src.path));
  if (!fromHere) copyAtomic(src.path, path.join(d.fav, file));
  const item: FavItem = { id: pid(), name: clip(src.name || file, 180) || file, file, kind: src.kind, sha1: hash, dur: src.dur, w: src.w, h: src.h, original: fromHere ? undefined : path.resolve(src.path), at: Date.now() };
  try { favWrite(d, [item, ...items]) } catch (e) { if (!fromHere && !items.some(i => i.file === file)) fs.rmSync(path.join(d.fav, file), { force: true }); throw e instanceof AvantikError ? e : AvantikError.from(e, 'APP-009') }
  return item;
}
export function listFavorites(root: string): (FavItem & { path: string; missing?: boolean })[] {
  const d = dirs(root);
  return favRead(d).map(i => ({ ...i, path: path.join(d.fav, i.file), missing: !fs.existsSync(path.join(d.fav, i.file)) }));
}
function unlinkFav(d: ReturnType<typeof dirs>, file: string, items: FavItem[]) {
  if (items.some(i => i.file === file)) return; const abs = path.join(d.fav, file);
  if (inside(d.fav, abs)) fs.rmSync(abs, { force: true });
}
export function removeFavorite(root: string, id: string): void {
  const d = dirs(root), items = favRead(d), gone = items.find(i => i.id === id); if (!gone) return;
  const left = items.filter(i => i.id !== id); favWrite(d, left); unlinkFav(d, gone.file, left);
}
export function clearFavorites(root: string): void {
  const d = dirs(root), items = favRead(d); favWrite(d, []);
  for (const i of items) unlinkFav(d, i.file, []);
}

const touchList = <T,>(file: string, next: T[], max: number) => { writeJson(file, next.slice(0, max)) };
export function touchRecentMedia(root: string, item: RecentMedia): void {
  const d = dirs(root), cur = readJson<{ items: RecentMedia[] }>(d.recentMedia, { items: [] }).items || [];
  const row = { path: item.path, name: item.name, kind: item.kind, at: Date.now(), dur: item.dur, w: item.w, h: item.h };
  touchList(d.recentMedia, [row, ...cur.filter(x => x.path !== item.path)], 30);
}
export function listRecentMedia(root: string): (RecentMedia & { missing?: boolean })[] {
  const items = readJson<{ items: RecentMedia[] }>(dirs(root).recentMedia, { items: [] }).items || [];
  return items.map(i => ({ ...i, missing: !i.path || !fs.existsSync(i.path) }));
}
export function removeRecentMedia(root: string, file: string): void {
  const d = dirs(root), cur = readJson<{ items: RecentMedia[] }>(d.recentMedia, { items: [] }).items || [];
  writeJson(d.recentMedia, { items: cur.filter(x => x.path !== file) });
}
export function touchRecentPreset(root: string, id: string): void {
  if (!okId(id)) return; const d = dirs(root), cur = readJson<{ ids: string[] }>(d.recentPresets, { ids: [] }).ids || [];
  writeJson(d.recentPresets, { ids: [id, ...cur.filter(x => x !== id)].slice(0, 8) });
}
export function listRecentPresets(root: string): { id: string; name: string }[] {
  const ids = readJson<{ ids: string[] }>(dirs(root).recentPresets, { ids: [] }).ids || [];
  const all = new Map(listPresets(root).map(p => [p.id, p.name]));
  return ids.filter(id => all.has(id)).map(id => ({ id, name: all.get(id)! }));
}
export function readWorkspace(root: string): Workspace { return readJson(dirs(root).workspace, {}) }
export function writeWorkspace(root: string, w: Workspace): void {
  const o: Workspace = {};
  if (w.trackH === 'compact' || w.trackH === 'normal' || w.trackH === 'expanded' || w.trackH === '') o.trackH = w.trackH;
  if (typeof w.pps === 'number' && isFinite(w.pps)) o.pps = Math.max(2, Math.min(400, w.pps));
  if (typeof w.poolOn === 'boolean') o.poolOn = w.poolOn;
  if (typeof w.graphOn === 'boolean') o.graphOn = w.graphOn;
  if (typeof w.libTab === 'string') o.libTab = w.libTab.slice(0, 20);
  if (Array.isArray(w.openSecs)) o.openSecs = w.openSecs.filter(s => typeof s === 'string').slice(0, 40);
  if (typeof w.tab === 'string') o.tab = w.tab.slice(0, 20);
  if (typeof w.lay === 'string') o.lay = w.lay.slice(0, 20);
  if (typeof w.pvw === 'number' && isFinite(w.pvw)) o.pvw = w.pvw;
  if (typeof w.linkOn === 'boolean') o.linkOn = w.linkOn;
  if (typeof w.packOn === 'boolean') o.packOn = w.packOn;
  if (typeof w.snapOn === 'boolean') o.snapOn = w.snapOn;
  if (typeof w.poolList === 'boolean') o.poolList = w.poolList;
  if (w.panels && typeof w.panels === 'object') o.panels = Object.fromEntries(['left', 'insp', 'tl', 'graph'].map(k => [k, +w.panels![k]] as const).filter(([, v]) => v > 0 && v < 1e4).map(([k, v]) => [k, Math.round(v)]));
  if (w.poolSort === 'added' || w.poolSort === 'newest' || w.poolSort === 'name' || w.poolSort === 'namez' || w.poolSort === 'type' || w.poolSort === 'dur') o.poolSort = w.poolSort;
  writeJson(dirs(root).workspace, o);
}
