// Conferência dos presets de Look e Color, das categorias de efeitos e da capa. Só contas.
import { LAYER_CATS, LAYERS, MOVING } from '../src/editor/layers';
import { applyPreset, CLIP_LOOKS, COLOR_LOOKS, presetOf, SHADOWS, type Where } from '../src/editor/looks';
import { BASE, flat, mk, normProject, span, total } from '../src/engine/model';
import { coverBack, COVER_ID, coverSeq, refitCover, swapLayers } from '../src/engine/cover';
import { leakCss, TONES, toneTables } from '../src/engine/tones';
import { PT } from '../src/i18n/pt';

let bad = 0; const ok = (v: unknown, m: string) => { if (v) console.log('ok  ', m); else { bad++; console.error('ERRO', m) } };
const cats = LAYER_CATS.flatMap(c => c[1]);
ok(cats.length === new Set(cats).size && cats.length === Object.keys(LAYERS).length && cats.every(k => LAYERS[k]), 'cada efeito está em uma categoria, e só uma');
ok([...MOVING].every(k => LAYERS[k]) && Object.values(LAYERS).every(([, v]) => Object.keys(v).every(k => k in BASE)), 'os efeitos só usam ajustes que existem');
const names = [...LAYER_CATS.map(c => c[0]), ...Object.values(LAYERS).map(l => l[0]), ...[...COLOR_LOOKS, ...CLIP_LOOKS, ...SHADOWS].flatMap(([g, L]) => [g, ...Object.values(L).map(l => l[0])])];
ok(names.every(n => PT[n] !== undefined), 'todos os nomes têm tradução: ' + names.filter(n => PT[n] === undefined).join(', '));
for (const [w, L, type] of [['color', COLOR_LOOKS, 'video'], ['color', COLOR_LOOKS, 'fx'], ['look', CLIP_LOOKS, 'image'], ['shadow', SHADOWS, 'text']] as const) {
  const wrong: string[] = []; for (const id of L.flatMap(g => Object.keys(g[1]))) { const c = mk(type); applyPreset(c, w as Where, id); if (presetOf(c, w as Where) !== id || Object.keys(c.p).some(k => !(k in BASE) && !(k in mk(type).p))) wrong.push(id) }
  ok(!wrong.length, `presets de ${w} em ${type} são reconhecidos depois de aplicados ${wrong}`);
}
{ const c = mk('video'); c.p.lut = 'x'; c.kf.gExp = [{ t: 0, v: 1 }] as any; c.p.ckOn = true; ok(presetOf(c, 'color') === null, 'com keyframe não há preset'); applyPreset(c, 'color', 'teal'); ok(c.p.lut === 'x' && c.p.ckOn && !c.kf.gExp, 'o preset de cor deixa LUT e chroma, e tira os keyframes que esconderiam'); applyPreset(c, 'color', ''); ok(presetOf(c, 'color') === '' && c.p.gCon === 0, 'None volta ao normal') }
ok(Object.keys(TONES).every(k => toneTables(k).every(t => t.split(' ').every(n => +n >= 0 && +n <= 1))) && leakCss(0, 1, 2) === 'none' && leakCss(.5, 1, 2) === leakCss(.5, 1, 2), 'mapa de tons e vazamento de luz');
// capa
const base = { W: 1080, H: 1920, fps: 30, media: { m: { kind: 'image', name: 'x', path: '/x', w: 1600, h: 900 } }, clips: [mk('rect', { dur: 2 })] }, P = (cover: any, more = {}) => normProject(JSON.parse(JSON.stringify({ ...base, cover, ...more })));
ok(!P(undefined).cover && !P({ show: true }).cover && !('cover' in P(undefined)), 'projeto sem capa não ganha campo');
const nests = { [COVER_ID]: coverSeq(1080, 1920, [coverBack('m', base.media.m, 1080, 1920), mk('text', { text: 'Oi', dur: 4, track: 1 }, 1080, 1920)]) };
ok(flat(P({}, { nests })).clips.length === 1, 'sem "Show in timeline" a capa não entra no vídeo');
const F = flat(P({ show: true }, { nests })), v = F.clips.filter(c => c.type === 'image' || c.type === 'text' || c.type === 'nest');
ok(v.length >= 2 && v.every(c => span(c)[0] === 0 && Math.abs(span(c)[1] - 1 / 30) < 1e-6), 'a capa dura um quadro');
ok(total(F) === 2 && nests[COVER_ID].clips[0].p.w >= 1080 && nests[COVER_ID].clips[0].p.h >= 1920, 'a foto preenche o quadro, e a duração não muda');
{ const Q = P({ media: 'm', show: true, text: 'Oi', z: 2, x: 1 }), L = Q.nests[COVER_ID].clips; ok(Q.cover!.show && L.length === 2 && L[1].p.text === 'Oi' && L[0].p.scale === 2 && L[0].p.x > 540 && !('media' in Q.cover!), 'a capa da primeira forma vira camadas') }
ok(!P({ media: 'sumiu', show: true }).cover, 'capa antiga sem imagem some');
{ const Q = JSON.parse(JSON.stringify(nests[COVER_ID])); refitCover(Q, { W: 1920, H: 1080, media: base.media as any }); ok(Q.W === 1920 && Q.clips[0].p.w >= 1920 && Q.clips[0].p.h >= 1080 && Q.clips[0].p.x === 960 && Math.abs(Q.clips[1].p.x - 960) < 1, 'a capa acompanha o formato do projeto') }
{ const Q = JSON.parse(JSON.stringify(nests[COVER_ID])); Q.vt = [{ name: 'a' }]; Q.clips[0].p.tmTrack = 1; swapLayers(Q, 0, 1); ok(Q.clips[0].track === 1 && Q.clips[1].track === 0 && Q.vt[1].name === 'a' && Q.clips[0].p.tmTrack === 0, 'trocar camadas leva o nome e o molde') }
if (bad) process.exit(1); console.log('look and cover checks passed');
