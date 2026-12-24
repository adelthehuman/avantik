// Busca, cache temporário e biblioteca offline de efeitos sonoros (SFX).
// Todas as chamadas HTTP ficam no processo principal: sem CORS e com CSP rígido no editor.
// Fontes: Starter CC0 embutido (funciona até offline), Internet Archive, Wikimedia Commons e Freesound (chave opcional).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { listFavorites, removeFavorite } from '../library/store';

export type SfxSource = 'curated' | 'archive' | 'commons' | 'freesound' | 'favorites';
export type SfxCategory = '' | 'whoosh' | 'impact' | 'ui' | 'riser' | 'glitch' | 'foley' | 'ambience' | 'cartoon';

export interface SfxItem {
  /** id único global: "<source>:<id>" */
  id: string;
  source: SfxSource;
  title: string;
  /** segundos; 0 quando desconhecido */
  dur: number;
  category: SfxCategory;
  tags: string[];
  license: string;
  cc0: boolean;
  author: string;
  /** URL de download (https://...) ou "builtin:<chave>" para o pacote CC0 embutido */
  url: string;
  /** página original para créditos/referência */
  pageUrl?: string;
  ext: string;
  /** preenchido quando já salvo offline em SfxLibrary/ */
  offline?: boolean;
  localPath?: string;
  savedAt?: number;
}

export interface SfxSearchOpts {
  query?: string;
  source?: 'all' | 'offline' | SfxSource;
  category?: SfxCategory;
  cc0Only?: boolean;
  page?: number;
}

export interface SfxSearchResult {
  items: SfxItem[];
  warnings: string[];
  hasFreesoundKey: boolean;
}

export const SFX_CATEGORIES: [SfxCategory, string][] = [
  ['', 'All'],
  ['whoosh', 'Whoosh'],
  ['impact', 'Impact'],
  ['ui', 'UI'],
  ['riser', 'Riser'],
  ['glitch', 'Glitch'],
  ['foley', 'Foley'],
  ['ambience', 'Ambience'],
  ['cartoon', 'Cartoon'],
];

const UA = 'Avantik/0.13.0 (https://github.com/adelthehuman/avantik; sound-effects-browser)';
const SEARCH_TIMEOUT = 9000;
const DOWNLOAD_TIMEOUT = 18000;
const MAX_BYTES = 25 * 1024 * 1024; // 25 MB
const ALLOWED_EXT = new Set(['mp3', 'wav', 'ogg', 'oga', 'flac', 'm4a', 'aac', 'opus']);
const ALLOWED_HOSTS = [
  'archive.org',
  'upload.wikimedia.org',
  'commons.wikimedia.org',
  'freesound.org',
  'cdn.freesound.org',
];

export const sfxCacheDir = (root: string) => path.join(root, 'SfxCache');
export const sfxLibraryDir = (root: string) => path.join(root, 'SfxLibrary');
const sfxIndexFile = (root: string) => path.join(sfxLibraryDir(root), 'index.json');
const sfxConfigFile = (root: string) => path.join(root, 'sfx-config.json');

/** valida se a URL de download pertence a um provedor permitido (evita SSRF) */
export function isAllowedSfxUrl(raw: string): boolean {
  if (raw.startsWith('builtin:')) return raw.slice(8) in BUILTIN_MAP;
  let u: URL;
  try { u = new URL(raw) } catch { return false }
  if (u.protocol !== 'https:') return false;
  const host = u.hostname.toLowerCase();
  return ALLOWED_HOSTS.some(h => host === h || host.endsWith('.' + h));
}

function safeExt(raw: string, fallback = 'mp3'): string {
  const e = raw.toLowerCase().replace(/[^a-z0-9]/g, '');
  return ALLOWED_EXT.has(e) ? e : fallback;
}

function fileHash(id: string): string {
  return crypto.createHash('sha1').update(id).digest('hex').slice(0, 16);
}

function cleanSlug(s: string): string {
  return s.replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 48) || 'sfx';
}

function isCc0License(s: string): boolean {
  const l = s.toLowerCase();
  return l.includes('cc0') || l.includes('zero') || l.includes('public domain') || l === 'pd' || l.startsWith('pd-') || l.includes('publicdomain');
}

function shortLicense(raw: string): string {
  const s = (raw || '').trim();
  const l = s.toLowerCase();
  if (!s) return 'Public';
  if (l.includes('cc0') || l.includes('/zero/')) return 'CC0';
  if (l.includes('publicdomain/mark') || l.includes('public domain') || l === 'pd' || l.startsWith('pd-')) return 'PD';
  if (l.includes('by-nc-sa')) return 'CC BY-NC-SA';
  if (l.includes('by-nc')) return 'CC BY-NC';
  if (l.includes('by-sa')) return 'CC BY-SA';
  if (l.includes('by-nd')) return 'CC BY-ND';
  if (l.includes('creativecommons.org/licenses/by') || /\bcc[\s-]*by\b/i.test(s)) return 'CC BY';
  return s.slice(0, 16);
}

function stripHtml(s: string): string {
  return s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

// ---------- configuração (chave opcional do Freesound) ----------

interface SfxConfig { freesoundKey?: string }

export function readSfxConfig(root: string): SfxConfig {
  try {
    const raw = JSON.parse(fs.readFileSync(sfxConfigFile(root), 'utf8'));
    return { freesoundKey: typeof raw?.freesoundKey === 'string' ? raw.freesoundKey.trim() : '' };
  } catch { return { freesoundKey: '' } }
}

export function writeSfxConfig(root: string, patch: Partial<SfxConfig>): { hasFreesoundKey: boolean } {
  fs.mkdirSync(root, { recursive: true });
  const cur = readSfxConfig(root);
  const next: SfxConfig = {
    freesoundKey: patch.freesoundKey !== undefined ? String(patch.freesoundKey).trim() : (cur.freesoundKey || ''),
  };
  fs.writeFileSync(sfxConfigFile(root), JSON.stringify(next, null, 2), { mode: 0o600 });
  return { hasFreesoundKey: !!next.freesoundKey };
}

// ---------- biblioteca offline (SfxLibrary/index.json) ----------

function readOfflineIndex(root: string): SfxItem[] {
  try {
    const arr = JSON.parse(fs.readFileSync(sfxIndexFile(root), 'utf8'));
    if (!Array.isArray(arr)) return [];
    const dir = sfxLibraryDir(root);
    return arr.filter((it: any) => it && typeof it.id === 'string' && typeof it.localPath === 'string')
      .map((it: any) => {
        const p = path.isAbsolute(it.localPath) ? it.localPath : path.join(dir, it.localPath);
        return { ...it, offline: true, localPath: p };
      })
      .filter(it => fs.existsSync(it.localPath!));
  } catch { return [] }
}

function writeOfflineIndex(root: string, list: SfxItem[]) {
  const dir = sfxLibraryDir(root);
  fs.mkdirSync(dir, { recursive: true });
  const compact = list.map(it => ({
    ...it,
    offline: true,
    localPath: it.localPath ? path.basename(it.localPath) : '',
  }));
  const tmp = sfxIndexFile(root) + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(compact, null, 2));
  fs.renameSync(tmp, sfxIndexFile(root));
}

/** transforma áudios favoritados na janela de mídias em itens offline no painel de sons */
function listFavoriteAudioSfx(root: string): SfxItem[] {
  try {
    return listFavorites(root)
      .filter(f => f.kind === 'audio' && !f.missing && !!f.path)
      .map(f => {
        const ext = safeExt(path.extname(f.file).replace(/^\./, '') || 'wav');
        const title = f.name.replace(/\.[^.]{1,8}$/, '') || f.name;
        return {
          id: `fav:${f.id}`,
          source: 'favorites' as SfxSource,
          title,
          dur: f.dur || 0,
          category: '' as SfxCategory,
          tags: ['favorite', 'favorites', 'offline'],
          license: 'Favorite',
          cc0: true,
          author: 'Favorites',
          url: '',
          ext,
          offline: true,
          localPath: f.path,
          savedAt: f.at || 0,
        };
      });
  } catch { return [] }
}

export function listOfflineSfx(root: string): SfxItem[] {
  const sfx = readOfflineIndex(root);
  const seenPaths = new Set(sfx.map(it => it.localPath ? path.resolve(it.localPath) : '').filter(Boolean));
  const favs = listFavoriteAudioSfx(root).filter(it => !it.localPath || !seenPaths.has(path.resolve(it.localPath)));
  return [...sfx, ...favs].sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
}

export function removeOfflineSfx(root: string, id: string): boolean {
  if (id.startsWith('fav:')) {
    removeFavorite(root, id.slice(4));
    return true;
  }
  const list = readOfflineIndex(root);
  const idx = list.findIndex(it => it.id === id);
  if (idx < 0) return false;
  const [gone] = list.splice(idx, 1);
  if (gone.localPath) {
    try { fs.unlinkSync(gone.localPath) } catch { /* arquivo já removido */ }
  }
  writeOfflineIndex(root, list);
  return true;
}

export function clearSfxCache(root: string) {
  fs.rmSync(sfxCacheDir(root), { recursive: true, force: true });
}

// ---------- pacote CC0 embutido (sintetizado em WAV 48 kHz estéreo determinístico) ----------

interface BuiltinSpec {
  key: string;
  title: string;
  dur: number;
  category: SfxCategory;
  tags: string[];
  synth: (i: number, n: number, sr: number, rng: () => number) => [number, number];
}

function makeRng(seed: number): () => number {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return (s / 0xffffffff) * 2 - 1;
  };
}

/** codifica amostras estéreo [-1, 1] em WAV 16-bit PCM 48 kHz */
export function encodeWavStereo(left: Float32Array, right: Float32Array, sr = 48000): Buffer {
  const n = Math.min(left.length, right.length);
  const dataBytes = n * 4;
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(2, 22); // estéreo
  buf.writeUInt32LE(sr, 24);
  buf.writeUInt32LE(sr * 4, 28);
  buf.writeUInt16LE(4, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataBytes, 40);
  let off = 44;
  for (let i = 0; i < n; i++) {
    const l = Math.max(-1, Math.min(1, Math.tanh(left[i])));
    const r = Math.max(-1, Math.min(1, Math.tanh(right[i])));
    buf.writeInt16LE(Math.round(l * 32767), off);
    buf.writeInt16LE(Math.round(r * 32767), off + 2);
    off += 4;
  }
  return buf;
}

/** gera WAV estéreo para qualquer som do pacote CC0 embutido */
function renderBuiltinWav(key: string): Buffer {
  const spec = BUILTIN_MAP[key];
  if (!spec) throw new Error('unknown builtin sfx: ' + key);
  const sr = 48000, n = Math.max(1, Math.round(spec.dur * sr));
  const L = new Float32Array(n), R = new Float32Array(n);
  const rng = makeRng([...key].reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7));
  // filtros simples por amostra (passa-baixa e passa-alta para moldar ruído com naturalidade)
  let lpL = 0, lpR = 0, hpL = 0, hpR = 0, prevL = 0, prevR = 0;
  for (let i = 0; i < n; i++) {
    const p = i / n;
    let [l, r] = spec.synth(i, n, sr, rng);
    // filtro dinâmico suave para whooshes, risers e chuva
    if (spec.category === 'whoosh') {
      const cut = key === 'whoosh_deep' ? (0.015 + 0.14 * Math.sin(p * Math.PI) ** 1.6)
        : key === 'whoosh_soft' ? (0.02 + 0.18 * Math.sin(p * Math.PI) ** 2)
        : key === 'whoosh_rev' ? (0.01 + 0.32 * p * p)
        : (0.03 + 0.34 * Math.sin(p * Math.PI) ** 1.3);
      lpL += (l - lpL) * cut; lpR += (r - lpR) * cut;
      l = lpL * 1.9; r = lpR * 1.9;
    } else if (key === 'riser_tension' || key === 'riser_cymbal') {
      const cut = 0.01 + 0.38 * p * p;
      lpL += (l - lpL) * cut; lpR += (r - lpR) * cut;
      hpL = 0.96 * (hpL + lpL - prevL); hpR = 0.96 * (hpR + lpR - prevR);
      prevL = lpL; prevR = lpR;
      l = key === 'riser_cymbal' ? hpL * 1.8 : lpL * 1.5;
      r = key === 'riser_cymbal' ? hpR * 1.8 : lpR * 1.5;
    } else if (key === 'amb_rain') {
      lpL += (l - lpL) * 0.09; lpR += (r - lpR) * 0.09;
      l = lpL * 1.1; r = lpR * 1.1;
    }
    // fade-in/out mínimo de 4 ms nas pontas para nunca dar estalo
    const edge = Math.min(1, i / 192, (n - 1 - i) / 192);
    L[i] = l * edge;
    R[i] = r * edge;
  }
  return encodeWavStereo(L, R, sr);
}

const TAU = Math.PI * 2;
const BUILTIN_SPECS: BuiltinSpec[] = [
  // Whooshes
  {
    key: 'whoosh_fast', title: 'Fast Whoosh', dur: 0.55, category: 'whoosh', tags: ['whoosh', 'swish', 'transition', 'air', 'fast'],
    synth: (i, n, sr, rng) => {
      const p = i / n, t = i / sr, env = Math.sin(p * Math.PI) ** 1.5;
      const pan = Math.sin((p - 0.5) * 1.4), air = rng();
      const tone = Math.sin(TAU * (180 + 260 * Math.sin(p * Math.PI)) * t) * 0.16;
      const v = (air * 0.85 + tone) * env;
      return [v * (1 - pan * 0.35), v * (1 + pan * 0.35)];
    },
  },
  {
    key: 'whoosh_deep', title: 'Deep Cinematic Whoosh', dur: 1.1, category: 'whoosh', tags: ['whoosh', 'cinematic', 'deep', 'bass', 'transition'],
    synth: (i, n, sr, rng) => {
      const p = i / n, t = i / sr, env = Math.sin(p * Math.PI) ** 1.8;
      const sub = Math.sin(TAU * (52 + 45 * Math.sin(p * Math.PI)) * t) * 0.55;
      const airL = rng() * 0.75, airR = rng() * 0.75;
      return [(sub + airL) * env, (sub + airR) * env];
    },
  },
  {
    key: 'whoosh_soft', title: 'Soft Air Swipe', dur: 0.42, category: 'whoosh', tags: ['whoosh', 'swipe', 'soft', 'ui', 'transition'],
    synth: (i, n, _sr, rng) => {
      const p = i / n, env = Math.sin(p * Math.PI) ** 2.1;
      return [rng() * env * 0.8, rng() * env * 0.8];
    },
  },
  {
    key: 'whoosh_rev', title: 'Reverse Suck-In Whoosh', dur: 0.85, category: 'whoosh', tags: ['whoosh', 'reverse', 'riser', 'transition', 'suck'],
    synth: (i, n, sr, rng) => {
      const p = i / n, t = i / sr, env = (p ** 2.4) * (p > 0.96 ? (1 - p) / 0.04 : 1);
      const tone = Math.sin(TAU * (110 + 440 * p * p) * t) * 0.25;
      return [(rng() * 0.8 + tone) * env, (rng() * 0.8 + tone) * env];
    },
  },
  // Impacts
  {
    key: 'impact_sub', title: 'Sub Bass Drop', dur: 1.6, category: 'impact', tags: ['impact', 'sub', 'bass', 'drop', 'boom', 'cinematic'],
    synth: (i, _n, sr, rng) => {
      const t = i / sr, env = Math.exp(-t * 2.2);
      const ph = TAU * (115 * (1 - Math.exp(-t * 8)) / 8 + 38 * t);
      const hit = Math.exp(-t * 48) * rng() * 0.45;
      const s = Math.sin(ph) * env * 0.95 + hit;
      return [s, s];
    },
  },
  {
    key: 'impact_boom', title: 'Cinematic Boom', dur: 2.0, category: 'impact', tags: ['impact', 'boom', 'hit', 'trailer', 'cinematic'],
    synth: (i, _n, sr, rng) => {
      const t = i / sr, env = Math.exp(-t * 1.9);
      const sub = Math.sin(TAU * (46 * t + 70 * (1 - Math.exp(-t * 14)) / 14)) * 0.85;
      const crack = Math.exp(-t * 32) * (rng() * 0.65);
      const tail = Math.exp(-t * 2.8) * (rng() * 0.22);
      return [(sub + crack + tail) * env + crack * 0.3, (sub + crack * 0.9 + tail * 1.1) * env + crack * 0.3];
    },
  },
  {
    key: 'impact_punch', title: 'Punch Thud', dur: 0.38, category: 'impact', tags: ['impact', 'punch', 'thud', 'kick', 'hit'],
    synth: (i, _n, sr, rng) => {
      const t = i / sr, env = Math.exp(-t * 14);
      const body = Math.sin(TAU * (55 * t + 180 * (1 - Math.exp(-t * 38)) / 38)) * 0.95;
      const snap = Math.exp(-t * 95) * rng() * 0.5;
      return [(body + snap) * env, (body + snap) * env];
    },
  },
  {
    key: 'impact_metal', title: 'Metallic Hit', dur: 1.35, category: 'impact', tags: ['impact', 'metal', 'clang', 'sword', 'hit'],
    synth: (i, _n, sr, rng) => {
      const t = i / sr, env = Math.exp(-t * 3.1);
      const freqs = [312, 587, 943, 1418, 2265, 3190];
      let sL = 0, sR = 0;
      for (let k = 0; k < freqs.length; k++) {
        const d = Math.exp(-t * (2.2 + k * 1.1));
        sL += Math.sin(TAU * freqs[k] * t) * d * 0.2;
        sR += Math.sin(TAU * (freqs[k] * 1.004) * t) * d * 0.2;
      }
      const strike = Math.exp(-t * 60) * rng() * 0.5;
      return [sL * env + strike, sR * env + strike];
    },
  },
  // UI
  {
    key: 'ui_click', title: 'Soft UI Click', dur: 0.09, category: 'ui', tags: ['ui', 'click', 'tap', 'button', 'interface'],
    synth: (i, _n, sr, rng) => {
      const t = i / sr, env = Math.exp(-t * 78);
      const v = (Math.sin(TAU * 1350 * t) * 0.65 + Math.sin(TAU * 2700 * t) * 0.25 + rng() * 0.15) * env;
      return [v, v];
    },
  },
  {
    key: 'ui_pop', title: 'Pop Bubble', dur: 0.16, category: 'ui', tags: ['ui', 'pop', 'bubble', 'caption', 'text'],
    synth: (i, _n, sr) => {
      const t = i / sr, env = Math.exp(-t * 28);
      const ph = TAU * (340 * t + 720 * (t * t) * 3.2);
      const v = Math.sin(ph) * env * 0.9;
      return [v, v];
    },
  },
  {
    key: 'ui_chime', title: 'Success Chime', dur: 0.75, category: 'ui', tags: ['ui', 'chime', 'success', 'ding', 'bell', 'positive'],
    synth: (i, _n, sr) => {
      const t = i / sr;
      const n1 = Math.sin(TAU * 587.33 * t) * Math.exp(-t * 6.5) * 0.45;
      const t2 = Math.max(0, t - 0.09);
      const n2 = t >= 0.09 ? (Math.sin(TAU * 880 * t2) + 0.3 * Math.sin(TAU * 1760 * t2)) * Math.exp(-t2 * 5.2) * 0.45 : 0;
      const t3 = Math.max(0, t - 0.18);
      const n3 = t >= 0.18 ? Math.sin(TAU * 1174.66 * t3) * Math.exp(-t3 * 4.5) * 0.4 : 0;
      return [n1 + n2 * 0.9 + n3 * 1.1, n1 + n2 * 1.1 + n3 * 0.9];
    },
  },
  {
    key: 'ui_bell', title: 'Notification Bell', dur: 1.1, category: 'ui', tags: ['ui', 'notification', 'bell', 'alert', 'ping'],
    synth: (i, _n, sr) => {
      const t = i / sr;
      const v = (Math.sin(TAU * 1046.5 * t) * Math.exp(-t * 4.0) + 0.4 * Math.sin(TAU * 2093 * t) * Math.exp(-t * 6.5) + 0.2 * Math.sin(TAU * 3139.5 * t) * Math.exp(-t * 9.5)) * 0.55;
      return [v, v * 0.97];
    },
  },
  {
    key: 'ui_switch', title: 'Toggle Switch', dur: 0.11, category: 'ui', tags: ['ui', 'switch', 'toggle', 'tick', 'click'],
    synth: (i, _n, sr, rng) => {
      const t = i / sr;
      const a = Math.sin(TAU * 920 * t) * Math.exp(-t * 85) * 0.65;
      const t2 = Math.max(0, t - 0.035);
      const b = t >= 0.035 ? (Math.sin(TAU * 1580 * t2) + rng() * 0.2) * Math.exp(-t2 * 95) * 0.6 : 0;
      return [a + b, a + b];
    },
  },
  {
    key: 'ui_error', title: 'Soft Error Buzz', dur: 0.36, category: 'ui', tags: ['ui', 'error', 'wrong', 'buzz', 'alert'],
    synth: (i, _n, sr) => {
      const t = i / sr;
      const p1 = t < 0.14 ? Math.exp(-t * 14) : 0;
      const p2 = t >= 0.16 ? Math.exp(-(t - 0.16) * 12) : 0;
      const s1 = (Math.sin(TAU * 195 * t) + 0.4 * Math.sin(TAU * 390 * t)) * p1 * 0.55;
      const s2 = (Math.sin(TAU * 155 * t) + 0.4 * Math.sin(TAU * 310 * t)) * p2 * 0.55;
      return [s1 + s2, s1 + s2];
    },
  },
  // Risers
  {
    key: 'riser_tension', title: 'Tension Riser (3s)', dur: 3.0, category: 'riser', tags: ['riser', 'tension', 'build', 'cinematic', 'sweep'],
    synth: (i, n, sr, rng) => {
      const p = i / n, t = i / sr, env = (p ** 1.8) * (p > 0.985 ? (1 - p) / 0.015 : 1);
      const ph = TAU * (80 * t + 360 * (t * t) / 6);
      const osc = (Math.sin(ph) * 0.45 + Math.sin(ph * 1.503) * 0.25);
      return [(osc + rng() * 0.6) * env, (osc + rng() * 0.6) * env];
    },
  },
  {
    key: 'riser_synth', title: 'Synth Sweep Up', dur: 1.5, category: 'riser', tags: ['riser', 'synth', 'sweep', 'up', 'transition'],
    synth: (i, n, sr) => {
      const p = i / n, t = i / sr, env = Math.sin(p * Math.PI * 0.95) * (p ** 0.7);
      const ph = TAU * (140 * t + 850 * (t * t) / 3);
      const vL = (Math.sin(ph) + 0.35 * Math.sin(ph * 2.005)) * env * 0.65;
      const vR = (Math.sin(ph * 1.003) + 0.35 * Math.sin(ph * 2)) * env * 0.65;
      return [vL, vR];
    },
  },
  {
    key: 'riser_cymbal', title: 'Reverse Cymbal Swell', dur: 2.2, category: 'riser', tags: ['riser', 'cymbal', 'reverse', 'swell', 'transition'],
    synth: (i, n, sr, rng) => {
      const p = i / n, t = i / sr, env = (p ** 2.6) * (p > 0.98 ? (1 - p) / 0.02 : 1);
      const shimmer = 0.75 + 0.25 * Math.sin(TAU * 7.5 * t);
      return [rng() * env * shimmer, rng() * env * shimmer];
    },
  },
  // Glitch
  {
    key: 'glitch_burst', title: 'Digital Glitch Burst', dur: 0.48, category: 'glitch', tags: ['glitch', 'digital', 'cyber', 'stutter', 'tech'],
    synth: (i, n, sr, rng) => {
      const t = i / sr, p = i / n;
      const slice = Math.floor(t * 28);
      const gate = ((slice * 2654435761) >>> 29) > 2 ? 1 : 0.12;
      const f = 180 + ((slice * 7919) % 1900);
      const sq = Math.sin(TAU * f * t) >= 0 ? 0.55 : -0.55;
      const env = gate * (1 - p * 0.35);
      return [(sq * 0.6 + rng() * 0.45) * env, (sq * 0.55 - rng() * 0.45) * env];
    },
  },
  {
    key: 'glitch_static', title: 'Static Tear', dur: 0.32, category: 'glitch', tags: ['glitch', 'static', 'tv', 'noise', 'tear'],
    synth: (i, n, sr, rng) => {
      const t = i / sr, p = i / n, env = Math.sin(p * Math.PI) ** 0.4;
      const hum = Math.sin(TAU * 60 * t) * 0.25 + Math.sin(TAU * 180 * t) * 0.15;
      const burst = Math.sin(TAU * 19 * t) > -0.2 ? 1 : 0.25;
      return [(rng() * 0.8 + hum) * env * burst, (rng() * 0.8 + hum) * env * burst];
    },
  },
  {
    key: 'glitch_data', title: 'Data Scramble', dur: 0.65, category: 'glitch', tags: ['glitch', 'data', 'computer', 'modem', 'beep', 'tech'],
    synth: (i, _n, sr) => {
      const t = i / sr, step = Math.floor(t * 22);
      const f = 420 + ((step * 521 + 137) % 17) * 145;
      const local = (t * 22) % 1;
      const env = Math.min(1, local * 18, (1 - local) * 14) * 0.65;
      const v = Math.sin(TAU * f * t) * env;
      return [v * (step % 2 ? 1 : 0.7), v * (step % 2 ? 0.7 : 1)];
    },
  },
  // Foley
  {
    key: 'foley_shutter', title: 'Camera Shutter', dur: 0.24, category: 'foley', tags: ['foley', 'camera', 'shutter', 'photo', 'snap', 'click'],
    synth: (i, _n, sr, rng) => {
      const t = i / sr;
      const c1 = (rng() * 0.85 + Math.sin(TAU * 1900 * t) * 0.35) * Math.exp(-t * 85);
      const t2 = Math.max(0, t - 0.075);
      const c2 = t >= 0.075 ? (rng() * 0.7 + Math.sin(TAU * 1250 * t2) * 0.3) * Math.exp(-t2 * 70) : 0;
      return [c1 + c2, c1 + c2];
    },
  },
  {
    key: 'foley_typewriter', title: 'Typewriter Key', dur: 0.12, category: 'foley', tags: ['foley', 'typewriter', 'keyboard', 'key', 'clack'],
    synth: (i, _n, sr, rng) => {
      const t = i / sr;
      const clack = (rng() * 0.75 + Math.sin(TAU * 2400 * t) * 0.4 + Math.sin(TAU * 620 * t) * 0.3) * Math.exp(-t * 68);
      return [clack, clack];
    },
  },
  // Ambience
  {
    key: 'amb_rain', title: 'Warm Rain Ambience', dur: 4.0, category: 'ambience', tags: ['ambience', 'rain', 'weather', 'calm', 'loop', 'background'],
    synth: (i, n, _sr, rng) => {
      const p = i / n, env = Math.min(1, p * 12, (1 - p) * 12) * 0.55;
      const drop = rng() > 0.997 ? rng() * 0.7 : 0;
      return [(rng() * 0.7 + drop) * env, (rng() * 0.7 - drop * 0.6) * env];
    },
  },
  {
    key: 'amb_vinyl', title: 'Vinyl Crackle', dur: 4.0, category: 'ambience', tags: ['ambience', 'vinyl', 'record', 'crackle', 'lofi', 'retro'],
    synth: (i, n, _sr, rng) => {
      const p = i / n, env = Math.min(1, p * 16, (1 - p) * 16);
      const hiss = rng() * 0.045;
      const r = rng();
      const pop = r > 0.9986 ? 0.65 : r < -0.999 ? -0.55 : 0;
      return [(hiss + pop) * env, (hiss + pop * 0.7) * env];
    },
  },
  // Cartoon
  {
    key: 'cartoon_boing', title: 'Cartoon Boing', dur: 0.68, category: 'cartoon', tags: ['cartoon', 'boing', 'spring', 'bounce', 'funny', 'comedy'],
    synth: (i, _n, sr) => {
      const t = i / sr, env = Math.exp(-t * 4.2);
      const ph = TAU * (210 * t + 110 * (1 - Math.exp(-t * 5)) / 5 + 12 * Math.sin(TAU * 13 * t) / (TAU * 13));
      const v = (Math.sin(ph) * 0.75 + Math.sin(ph * 2) * 0.25) * env;
      return [v, v];
    },
  },
  {
    key: 'cartoon_whistle', title: 'Slide Whistle Up', dur: 0.58, category: 'cartoon', tags: ['cartoon', 'whistle', 'slide', 'up', 'funny', 'comedy'],
    synth: (i, n, sr, rng) => {
      const p = i / n, t = i / sr, env = Math.sin(p * Math.PI) ** 0.55;
      const ph = TAU * (480 * t + 1450 * (t * t) / (2 * 0.58));
      const breath = rng() * 0.04;
      const v = (Math.sin(ph) * 0.75 + Math.sin(ph * 2) * 0.08 + breath) * env;
      return [v, v];
    },
  },
];

const BUILTIN_MAP: Record<string, BuiltinSpec> = Object.fromEntries(BUILTIN_SPECS.map(s => [s.key, s]));

export function searchCurated(query: string, category: SfxCategory): SfxItem[] {
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  return BUILTIN_SPECS.filter(s => {
    if (category && s.category !== category) return false;
    if (!words.length) return true;
    const hay = `${s.title} ${s.category} ${s.tags.join(' ')}`.toLowerCase();
    return words.every(w => hay.includes(w));
  }).map(s => ({
    id: `curated:${s.key}`,
    source: 'curated',
    title: s.title,
    dur: s.dur,
    category: s.category,
    tags: s.tags,
    license: 'CC0',
    cc0: true,
    author: 'Avantik Starter Pack',
    url: `builtin:${s.key}`,
    ext: 'wav',
  }));
}

// ---------- fetch com timeout ----------

async function fetchJson(url: string, headers: Record<string, string> = {}, timeout = SEARCH_TIMEOUT): Promise<any> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeout);
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json', ...headers }, signal: ac.signal });
    if (!r.ok) {
      const err: any = new Error(`HTTP ${r.status}`);
      err.status = r.status;
      throw err;
    }
    return await r.json();
  } finally { clearTimeout(timer) }
}

const CAT_QUERY: Record<SfxCategory, string> = {
  '': 'sound effect',
  whoosh: 'whoosh swoosh',
  impact: 'impact boom hit',
  ui: 'click pop chime ui',
  riser: 'riser sweep build',
  glitch: 'glitch static noise',
  foley: 'foley footsteps door',
  ambience: 'ambience rain wind nature',
  cartoon: 'cartoon boing comic',
};

function effectiveQuery(query: string, category: SfxCategory): string {
  const q = query.trim();
  if (q && category) return `${q} ${category}`;
  if (q) return q;
  return CAT_QUERY[category] || 'sound effect';
}

// ---------- provedor: Wikimedia Commons (sem chave) ----------

export function parseCommonsResponse(json: any, category: SfxCategory, cc0Only: boolean): SfxItem[] {
  const pages = Object.values<any>(json?.query?.pages || {});
  const out: SfxItem[] = [];
  for (const p of pages) {
    const info = p?.imageinfo?.[0];
    if (!info?.url) continue;
    const mime = String(info.mime || '').toLowerCase();
    if (!mime.startsWith('audio/') && mime !== 'application/ogg') continue;
    const ext = safeExt(path.extname(info.url).slice(1) || (mime.includes('ogg') ? 'ogg' : mime.includes('wav') ? 'wav' : 'mp3'), '');
    if (!ext) continue;
    const dur = Number(info.duration) || 0;
    if (dur > 90) continue; // ignora gravações longas/podcasts
    const meta = info.extmetadata || {};
    const licRaw = stripHtml(String(meta.LicenseShortName?.value || meta.License?.value || ''));
    const cc0 = isCc0License(licRaw);
    if (cc0Only && !cc0) continue;
    const title = String(p.title || '').replace(/^File:/i, '').replace(/\.[a-z0-9]{2,5}$/i, '').replace(/_/g, ' ').trim();
    const author = stripHtml(String(meta.Artist?.value || meta.Credit?.value || 'Wikimedia Commons')).slice(0, 60) || 'Wikimedia Commons';
    out.push({
      id: `commons:${p.pageid}`,
      source: 'commons',
      title: title || `Sound ${p.pageid}`,
      dur: Math.round(dur * 100) / 100,
      category,
      tags: [],
      license: shortLicense(licRaw),
      cc0,
      author,
      url: String(info.url),
      pageUrl: info.descriptionurl ? String(info.descriptionurl) : undefined,
      ext,
    });
  }
  return out;
}

async function searchCommons(query: string, category: SfxCategory, cc0Only: boolean, page: number): Promise<SfxItem[]> {
  const q = effectiveQuery(query, category);
  const offset = Math.max(0, (page - 1) * 16);
  const url = 'https://commons.wikimedia.org/w/api.php?' + new URLSearchParams({
    action: 'query',
    format: 'json',
    generator: 'search',
    gsrnamespace: '6',
    gsrlimit: '18',
    gsroffset: String(offset),
    gsrsearch: `filetype:audio ${q}`,
    prop: 'imageinfo',
    iiprop: 'url|size|mime|extmetadata|metadata',
  }).toString();
  const json = await fetchJson(url);
  return parseCommonsResponse(json, category, cc0Only);
}

// ---------- provedor: Internet Archive (sem chave) ----------

function parseArchiveDur(raw: any): number {
  if (typeof raw === 'number' && isFinite(raw)) return raw;
  const s = String(raw || '').trim();
  if (!s) return 0;
  if (/^\d+(\.\d+)?$/.test(s)) return +s;
  const parts = s.split(':').map(Number);
  if (parts.some(n => !isFinite(n))) return 0;
  return parts.reduce((a, b) => a * 60 + b, 0);
}

export function pickArchiveAudioFile(files: any[]): { name: string; ext: string; dur: number } | null {
  if (!Array.isArray(files)) return null;
  const rank = (ext: string) => ext === 'wav' ? 4 : ext === 'mp3' ? 3 : ext === 'ogg' ? 2 : 1;
  let best: { name: string; ext: string; dur: number; score: number } | null = null;
  for (const f of files) {
    const name = String(f?.name || '');
    if (!name || name.includes('_spectrogram') || name.startsWith('__')) continue;
    const ext = safeExt(path.extname(name).slice(1), '');
    if (!ext) continue;
    const size = Number(f.size) || 0;
    if (size > MAX_BYTES) continue;
    const dur = parseArchiveDur(f.length);
    if (dur > 90) continue; // apenas efeitos curtos
    const score = rank(ext) * 10 + (dur > 0 && dur <= 30 ? 5 : 0);
    if (!best || score > best.score) best = { name, ext, dur, score };
  }
  return best ? { name: best.name, ext: best.ext, dur: Math.round(best.dur * 100) / 100 } : null;
}

async function searchArchive(query: string, category: SfxCategory, cc0Only: boolean, page: number): Promise<SfxItem[]> {
  const cleanQ = effectiveQuery(query, category).replace(/["()[\]{}:\\]/g, ' ').trim();
  const sfxFilter = `(subject:("sound effects" OR sfx OR foley) OR title:(sound effect OR sfx OR ${cleanQ.split(/\s+/)[0] || 'sound'}))`;
  const licFilter = cc0Only ? ' AND (licenseurl:*zero* OR licenseurl:*publicdomain*)' : '';
  const q = `mediatype:audio AND ${sfxFilter} AND (${cleanQ})${licFilter}`;
  const url = 'https://archive.org/advancedsearch.php?' + new URLSearchParams({
    q,
    'fl[]': 'identifier',
    output: 'json',
    rows: '8',
    page: String(Math.max(1, page)),
  }).toString() + '&fl[]=title&fl[]=creator&fl[]=licenseurl';
  const json = await fetchJson(url);
  const docs: any[] = json?.response?.docs || [];
  if (!docs.length) return [];

  const resolved = await Promise.allSettled(docs.slice(0, 8).map(async doc => {
    const id = String(doc.identifier || '');
    if (!id) return null;
    const meta = await fetchJson(`https://archive.org/metadata/${encodeURIComponent(id)}/files`, {}, 6500);
    const picked = pickArchiveAudioFile(meta?.result);
    if (!picked) return null;
    const licRaw = String(doc.licenseurl || '');
    const cc0 = isCc0License(licRaw);
    if (cc0Only && !cc0) return null;
    const creator = Array.isArray(doc.creator) ? doc.creator[0] : doc.creator;
    return {
      id: `archive:${id}`,
      source: 'archive' as const,
      title: String(doc.title || id).trim().slice(0, 90),
      dur: picked.dur,
      category,
      tags: [],
      license: shortLicense(licRaw || 'Archive'),
      cc0,
      author: String(creator || 'Internet Archive').slice(0, 60),
      url: `https://archive.org/download/${encodeURIComponent(id)}/${picked.name.split('/').map(encodeURIComponent).join('/')}`,
      pageUrl: `https://archive.org/details/${encodeURIComponent(id)}`,
      ext: picked.ext,
    } as SfxItem;
  }));
  return resolved.filter((r): r is PromiseFulfilledResult<SfxItem | null> => r.status === 'fulfilled' && !!r.value).map(r => r.value!);
}

// ---------- provedor opcional: Freesound API v2 (com chave do usuário) ----------

export function parseFreesoundResponse(json: any, category: SfxCategory): SfxItem[] {
  const list: any[] = json?.results || [];
  const out: SfxItem[] = [];
  for (const r of list) {
    const prev = r?.previews || {};
    const url = prev['preview-hq-mp3'] || prev['preview-hq-ogg'] || prev['preview-lq-mp3'];
    if (!url || typeof url !== 'string') continue;
    const ext = url.endsWith('.ogg') ? 'ogg' : 'mp3';
    const licRaw = String(r.license || '');
    out.push({
      id: `freesound:${r.id}`,
      source: 'freesound',
      title: String(r.name || `Freesound ${r.id}`).replace(/\.[a-z0-9]{2,5}$/i, '').trim(),
      dur: Math.round((Number(r.duration) || 0) * 100) / 100,
      category,
      tags: Array.isArray(r.tags) ? r.tags.slice(0, 8).map(String) : [],
      license: shortLicense(licRaw),
      cc0: isCc0License(licRaw),
      author: String(r.username || 'Freesound'),
      url,
      pageUrl: r.url ? String(r.url) : `https://freesound.org/s/${r.id}/`,
      ext,
    });
  }
  return out;
}

async function searchFreesound(query: string, category: SfxCategory, cc0Only: boolean, page: number, apiKey: string): Promise<SfxItem[]> {
  const q = effectiveQuery(query, category);
  const filters = ['duration:[0.05 TO 60]'];
  if (cc0Only) filters.push('license:"Creative Commons 0"');
  const url = 'https://freesound.org/apiv2/search/text/?' + new URLSearchParams({
    query: q,
    fields: 'id,name,duration,tags,license,username,previews,url',
    filter: filters.join(' '),
    page_size: '20',
    page: String(Math.max(1, page)),
  }).toString();
  const json = await fetchJson(url, { Authorization: `Token ${apiKey}` });
  return parseFreesoundResponse(json, category);
}

// ---------- busca unificada ----------

export async function searchSfx(root: string, opts: SfxSearchOpts = {}): Promise<SfxSearchResult> {
  const query = String(opts.query || '').trim();
  const source = opts.source || 'all';
  const category = (opts.category || '') as SfxCategory;
  const cc0Only = opts.cc0Only !== false;
  const page = Math.max(1, Math.floor(opts.page || 1));
  const apiKey = readSfxConfig(root).freesoundKey || '';
  const offlineList = readOfflineIndex(root);
  const offlineMap = new Map(offlineList.map(it => [it.id, it]));

  const markOffline = (items: SfxItem[]) => items.map(it => {
    const saved = offlineMap.get(it.id);
    return saved ? { ...it, offline: true, localPath: saved.localPath, savedAt: saved.savedAt } : it;
  });

  if (source === 'offline') {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const filtered = listOfflineSfx(root).filter(it => {
      if (category && it.category !== category) return false;
      if (cc0Only && !it.cc0) return false;
      if (!words.length) return true;
      const hay = `${it.title} ${it.author} ${it.category} ${(it.tags || []).join(' ')}`.toLowerCase();
      return words.every(w => hay.includes(w));
    });
    return { items: filtered, warnings: [], hasFreesoundKey: !!apiKey };
  }

  const warnings: string[] = [];
  const tasks: Promise<SfxItem[]>[] = [];

  if (source === 'all' || source === 'curated') {
    if (page === 1) tasks.push(Promise.resolve(searchCurated(query, category)));
  }
  if ((source === 'all' || source === 'freesound') && apiKey) {
    tasks.push(searchFreesound(query, category, cc0Only, page, apiKey).catch((e: any) => {
      warnings.push(e?.status === 401 ? 'Freesound API key was rejected' : 'Freesound could not be reached');
      return [];
    }));
  } else if (source === 'freesound' && !apiKey) {
    warnings.push('Add a free Freesound API key in Settings to search Freesound');
  }
  if (source === 'all' || source === 'commons') {
    tasks.push(searchCommons(query, category, cc0Only, page).catch(() => {
      warnings.push('Wikimedia Commons could not be reached');
      return [];
    }));
  }
  if (source === 'all' || source === 'archive') {
    tasks.push(searchArchive(query, category, cc0Only, page).catch(() => {
      warnings.push('Internet Archive could not be reached');
      return [];
    }));
  }

  const groups = await Promise.all(tasks);
  // intercala resultados online sem duplicar ids
  const seen = new Set<string>(), merged: SfxItem[] = [];
  for (const g of groups) {
    for (const it of g) {
      if (seen.has(it.id)) continue;
      seen.add(it.id);
      merged.push(it);
    }
  }
  return { items: markOffline(merged), warnings, hasFreesoundKey: !!apiKey };
}

// ---------- download para cache temporário ou biblioteca offline ----------

async function fetchAudioBuffer(url: string): Promise<Buffer> {
  if (!isAllowedSfxUrl(url)) throw new Error('disallowed sfx url');
  if (url.startsWith('builtin:')) return renderBuiltinWav(url.slice(8));
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), DOWNLOAD_TIMEOUT);
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA }, redirect: 'follow', signal: ac.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    // revalida o destino após redirecionamento
    if (r.url && !isAllowedSfxUrl(r.url)) throw new Error('redirected to disallowed host');
    const len = Number(r.headers.get('content-length') || 0);
    if (len > MAX_BYTES) throw new Error('sfx file too large');
    const ab = await r.arrayBuffer();
    if (ab.byteLength > MAX_BYTES) throw new Error('sfx file too large');
    if (ab.byteLength < 64) throw new Error('empty sfx file');
    return Buffer.from(ab);
  } finally { clearTimeout(timer) }
}

/** garante que o efeito sonoro exista no disco (biblioteca offline ou SfxCache) e devolve o caminho local */
export async function ensureSfxFile(root: string, item: SfxItem, saveOffline = false): Promise<{ path: string; name: string; offline: boolean }> {
  const ext = safeExt(item.ext || 'mp3');
  const fileName = `${cleanSlug(item.title)}_${fileHash(item.id)}.${ext}`;
  const offlineList = readOfflineIndex(root);
  const existingOff = offlineList.find(it => it.id === item.id);

  if (existingOff?.localPath && fs.existsSync(existingOff.localPath)) {
    return { path: existingOff.localPath, name: `${item.title}.${ext}`, offline: true };
  }

  const cachePath = path.join(sfxCacheDir(root), fileName);
  const libPath = path.join(sfxLibraryDir(root), fileName);

  if (saveOffline) {
    fs.mkdirSync(sfxLibraryDir(root), { recursive: true });
    if (fs.existsSync(cachePath)) {
      fs.copyFileSync(cachePath, libPath);
    } else {
      const buf = await fetchAudioBuffer(item.url);
      const tmp = libPath + '.tmp';
      fs.writeFileSync(tmp, buf);
      fs.renameSync(tmp, libPath);
    }
    const entry: SfxItem = {
      ...item,
      ext,
      offline: true,
      localPath: libPath,
      savedAt: Date.now(),
    };
    const next = [entry, ...offlineList.filter(it => it.id !== item.id)];
    writeOfflineIndex(root, next);
    return { path: libPath, name: `${item.title}.${ext}`, offline: true };
  }

  // uso direto ou pré-escuta: baixa uma vez em SfxCache/
  if (!fs.existsSync(cachePath)) {
    fs.mkdirSync(sfxCacheDir(root), { recursive: true });
    const buf = await fetchAudioBuffer(item.url);
    const tmp = cachePath + '.tmp';
    fs.writeFileSync(tmp, buf);
    fs.renameSync(tmp, cachePath);
  }
  return { path: cachePath, name: `${item.title}.${ext}`, offline: false };
}
