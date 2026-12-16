// Índice de um MP4/MOV com H.264 ou H.265: onde está cada quadro no arquivo original, para decodificar na placa de vídeo
// sem converter nada. Devolve null quando o arquivo foge do comum (fragmentado, várias edições): aí entra a cópia leve.
import fs from 'node:fs';

export interface Track { codec: string; desc: Uint8Array; w: number; h: number; off: Float64Array; size: Uint32Array; pts: Float64Array; key: Uint8Array }
type Box = { t: string; s: number; e: number };

export async function readTrack(file: string): Promise<Track | null> {
  const fh = await fs.promises.open(file, 'r');
  try {
    const len = (await fh.stat()).size, h = Buffer.alloc(16); let moov: Buffer | null = null;
    for (let p = 0; p + 8 <= len;) {
      await fh.read(h, 0, 16, p); let n = h.readUInt32BE(0); const t = h.toString('latin1', 4, 8), hd = n === 1 ? 16 : 8;
      if (n === 1) n = Number(h.readBigUInt64BE(8)); else if (n === 0) n = len - p;
      if (n < hd) return null; if (t === 'moof') return null;
      if (t === 'moov') { if (n > 3e8) return null; moov = Buffer.alloc(n - hd); await fh.read(moov, 0, n - hd, p + hd); break }
      p += n;
    }
    return moov && parse(moov);
  } finally { await fh.close() }
}
function parse(B: Buffer): Track | null {
  const kids = (s: number, e: number) => { const o: Box[] = []; while (s + 8 <= e) { let n = B.readUInt32BE(s), hd = 8; if (n === 1) { n = Number(B.readBigUInt64BE(s + 8)); hd = 16 } else if (n === 0) n = e - s; if (n < hd || s + n > e) break; o.push({ t: B.toString('latin1', s + 4, s + 8), s: s + hd, e: s + n }); s += n } return o };
  const at = (b: Box | undefined, ...path: string[]) => { for (const t of path) b = b && kids(b.s, b.e).find(x => x.t === t); return b };
  const top: Box = { t: '', s: 0, e: B.length }, mvhd = at(top, 'mvhd'); if (!mvhd || at(top, 'mvex')) return null;
  const mts = B.readUInt32BE(mvhd.s + (B[mvhd.s] ? 20 : 12));
  for (const trak of kids(0, B.length).filter(b => b.t === 'trak')) {
    const hdlr = at(trak, 'mdia', 'hdlr'); if (!hdlr || B.toString('latin1', hdlr.s + 8, hdlr.s + 12) !== 'vide') continue;
    const stbl = at(trak, 'mdia', 'minf', 'stbl'), mdhd = at(trak, 'mdia', 'mdhd')!, stsd = at(stbl, 'stsd'); if (!stbl || !stsd) return null;
    const ts = B.readUInt32BE(mdhd.s + (B[mdhd.s] ? 20 : 12)); if (B.readUInt32BE(stsd.s + 4) !== 1) return null;
    const ent = kids(stsd.s + 8, stsd.e)[0]; if (!ent || !['avc1', 'avc3', 'hvc1', 'hev1'].includes(ent.t)) return null;
    const cfg = kids(ent.s + 78, ent.e).find(b => b.t === (ent.t[0] === 'a' ? 'avcC' : 'hvcC')); if (!cfg) return null;
    const d = new Uint8Array(B.subarray(cfg.s, cfg.e)), hx = (n: number) => n.toString(16).padStart(2, '0');
    let codec = `${ent.t}.${hx(d[1])}${hx(d[2])}${hx(d[3])}`;
    if (ent.t[0] === 'h') {
      let f = (d[2] << 24 | d[3] << 16 | d[4] << 8 | d[5]) >>> 0, r = 0; for (let i = 0; i < 32; i++) { r = (r << 1 | f & 1) >>> 0; f >>>= 1 }
      const c = [...d.subarray(6, 12)]; while (c.length && !c[c.length - 1]) c.pop();
      codec = [ent.t, ['', 'A', 'B', 'C'][d[1] >> 6] + (d[1] & 31), r.toString(16).toUpperCase(), (d[1] & 32 ? 'H' : 'L') + d[12], ...c.map(v => v.toString(16).toUpperCase())].join('.');
    }
    // lista de edição: atraso inicial e ponto de partida
    let shift = 0; const elst = at(trak, 'edts', 'elst');
    if (elst) {
      const v = B[elst.s], n = B.readUInt32BE(elst.s + 4); let p = elst.s + 8, real = 0;
      for (let i = 0; i < n; i++) { const dur = v ? Number(B.readBigUInt64BE(p)) : B.readUInt32BE(p), mt = v ? Number(B.readBigInt64BE(p + 8)) : B.readInt32BE(p + 4); p += v ? 20 : 12; if (mt === -1) { if (real) continue; shift += dur / mts } else { if (real++) return null; shift -= mt / ts } }
    }
    const T = Object.fromEntries(kids(stbl.s, stbl.e).map(b => [b.t, b])), u = (p: number) => B.readUInt32BE(p);
    if (!T.stsz || !T.stts || !T.stsc || !(T.stco || T.co64)) return null;
    const N = u(T.stsz.s + 8), fixed = u(T.stsz.s + 4); if (!N) return null;
    const size = new Uint32Array(N), off = new Float64Array(N), pts = new Float64Array(N), key = new Uint8Array(N);
    for (let i = 0; i < N; i++) size[i] = fixed || u(T.stsz.s + 12 + i * 4);
    let i = 0, dts = 0; for (let k = 0, n = u(T.stts.s + 4); k < n; k++) { const c = u(T.stts.s + 8 + k * 8), dl = u(T.stts.s + 12 + k * 8); for (let j = 0; j < c && i < N; j++) { pts[i++] = dts; dts += dl } }
    if (T.ctts) { i = 0; for (let k = 0, n = u(T.ctts.s + 4); k < n; k++) { const c = u(T.ctts.s + 8 + k * 8), o = B.readInt32BE(T.ctts.s + 12 + k * 8); for (let j = 0; j < c && i < N; j++) pts[i++] += o } }
    for (i = 0; i < N; i++) pts[i] = pts[i] / ts + shift;
    if (T.stss) for (let k = 0, n = u(T.stss.s + 4); k < n; k++) key[u(T.stss.s + 8 + k * 4) - 1] = 1; else key.fill(1);
    const co = T.stco || T.co64, nc = u(co.s + 4), ns = u(T.stsc.s + 4); i = 0;
    for (let k = 0; k < ns; k++) {
      const a = u(T.stsc.s + 8 + k * 12), per = u(T.stsc.s + 12 + k * 12), b = k + 1 < ns ? u(T.stsc.s + 20 + k * 12) : nc + 1;
      for (let c = a; c < b; c++) { let o = T.co64 ? Number(B.readBigUInt64BE(co.s + 8 + (c - 1) * 8)) : u(co.s + 8 + (c - 1) * 4); for (let j = 0; j < per && i < N; j++) { off[i] = o; o += size[i++] } }
    }
    if (i !== N || !key.includes(1)) return null;
    return { codec, desc: d, w: B.readUInt16BE(ent.s + 24), h: B.readUInt16BE(ent.s + 26), off, size, pts, key };
  }
  return null;
}
