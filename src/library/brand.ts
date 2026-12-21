// Kits de marca, um por cliente: cores, fontes, o estilo da legenda e grupos de clipes prontos (logo, encerramento, elementos).
// Cada kit é uma pasta em brand-kits/<id>/, com kit.json, fonts/ e uma biblioteca de presets só dele. Sem Electron.
import fs from 'node:fs';
import path from 'node:path';
import { AvantikError } from '../errors';
import type { PresetDoc, PresetIn } from './place';
import { listPresets, readPreset, savePreset } from './store';

export type Role = 'logo' | 'outro' | 'element';
export interface CapStyle { p: Record<string, any>; inA: any; outA: any; W: number; H: number }
export interface KitItem { id: string; name: string; role: Role; thumb: string; clips: number; image: string; paths: string[] }
export interface Kit { id: string; name: string; at: number; colors: string[]; fonts: { family: string; path?: string }[]; caption: CapStyle | null; items: KitItem[] }
export type KitIn = Pick<Kit, 'name' | 'colors' | 'fonts' | 'caption'> & { id?: string };

const okId = (id: unknown): id is string => typeof id === 'string' && /^[a-z0-9]{4,16}$/.test(id);
export const kitDir = (root: string, id: string) => { if (!okId(id)) throw new AvantikError('APP-011', 'bad kit id'); return path.join(root, 'brand-kits', id) };
const text = (s: unknown, n: number) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

export function readKit(root: string, id: string): Kit {
  const dir = kitDir(root, id), J = JSON.parse(fs.readFileSync(path.join(dir, 'kit.json'), 'utf8'));
  const items = listPresets(dir).reverse().map((p): KitItem => {
    let paths: string[] = [], image = ''; try { const M = Object.values(readPreset(dir, p.id).media); paths = M.map(m => m.path); image = M.find(m => m.kind === 'image')?.path || '' } catch { /* falta um arquivo: aparece na lista, e usar explica o que houve */ }
    return { id: p.id, name: p.name, role: p.category === 'logo' || p.category === 'outro' ? p.category : 'element', thumb: p.thumb, clips: p.clips, image, paths };
  });
  return { id, name: text(J.name, 80) || 'Untitled', at: J.at || 0, colors: Array.isArray(J.colors) ? J.colors : [], fonts: (J.fonts || []).map((f: any) => ({ family: f.family, ...(f.file ? { path: path.join(dir, 'fonts', path.basename(f.file)) } : {}) })), caption: J.caption || null, items };
}
export function listKits(root: string): Kit[] {
  let L: string[] = []; try { L = fs.readdirSync(path.join(root, 'brand-kits')) } catch (e: any) { if (e.code !== 'ENOENT') throw e }
  return L.filter(okId).flatMap(id => { try { return [readKit(root, id)] } catch { return [] } /* kit quebrado não esconde os outros */ }).sort((a, b) => a.name.localeCompare(b.name));
}
/** cria ou grava por cima. As fontes são copiadas para o kit; as que saíram dele continuam no disco, porque um projeto pode estar usando */
export function saveKit(root: string, k: KitIn): Kit {
  const name = text(k.name, 80); if (!name) throw new AvantikError('APP-011', 'kit needs a name');
  const id = k.id || Math.random().toString(36).slice(2, 10).padEnd(6, '0'), dir = kitDir(root, id), box = path.join(dir, 'fonts'); if (k.id && !fs.existsSync(dir)) throw new AvantikError('APP-011', 'the kit is gone');
  fs.mkdirSync(box, { recursive: true });
  const fonts = (k.fonts || []).slice(0, 30).map(f => {
    if (!f.path) return { family: text(f.family, 120) }; const src = path.resolve(f.path); if (path.dirname(src) === path.resolve(box)) return { family: f.family, file: path.basename(src) };
    if (!fs.existsSync(src)) return { family: f.family }; const ext = path.extname(src), stem = path.basename(src, ext).slice(0, 60); let file = stem + ext;
    for (let i = 2; fs.existsSync(path.join(box, file)) && !fs.readFileSync(path.join(box, file)).equals(fs.readFileSync(src)); i++) file = `${stem} ${i}${ext}`;
    if (!fs.existsSync(path.join(box, file))) fs.copyFileSync(src, path.join(box, file)); return { family: f.family, file };
  });
  const J = { v: 1, id, name, at: Date.now(), colors: [...new Set((k.colors || []).filter(c => /^#[0-9a-f]{6}$/i.test(c)).map(c => c.toLowerCase()))].slice(0, 24), fonts, caption: k.caption || null };
  const f = path.join(dir, 'kit.json'), tmp = f + '.part'; fs.writeFileSync(tmp, JSON.stringify(J)); fs.renameSync(tmp, f); return readKit(root, id);
}
export async function addItem(root: string, id: string, role: Role, input: PresetIn): Promise<Kit> {
  const dir = kitDir(root, id); if (!fs.existsSync(path.join(dir, 'kit.json'))) throw new AvantikError('APP-011', 'the kit is gone');
  await savePreset(dir, { ...input, category: role }, false); return readKit(root, id);
}
export const readItem = (root: string, id: string, item: string): PresetDoc => readPreset(kitDir(root, id), item);
/** tira da lista. A mídia fica na pasta do kit: um projeto pronto pode estar usando */
export function dropItem(root: string, id: string, item: string): Kit { if (!okId(item)) throw new AvantikError('APP-011', 'bad item id'); fs.rmSync(path.join(kitDir(root, id), 'presets', item + '.json'), { force: true }); return readKit(root, id) }
