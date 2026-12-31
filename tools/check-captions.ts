// Conferência das pistas de legenda (capsUp), das maiúsculas e dos novos pedidos MCP. Sem Electron.
import { capsUp, mk, normProject } from '../src/engine/model';
import { backBox, hasBack, outline } from '../src/engine/textbg';
import { TOOLS, checkArgs, checkProp } from '../src/mcp/spec';

let failed = 0;
const ok = (cond: unknown, msg: string) => { if (!cond) { failed++; console.error('FAIL', msg) } };
const eq = (a: unknown, b: unknown, msg: string) => ok(JSON.stringify(a) === JSON.stringify(b), `${msg} (${JSON.stringify(a)} !== ${JSON.stringify(b)})`);

// pista de legenda no meio sobe para o topo; as outras mantêm a ordem
{
  const a = mk('rect', { track: 0, name: 'a' }), b = mk('text', { track: 1, name: 'leg' }), c = mk('rect', { track: 2, name: 'c' }), s = mk('audio', { track: 0, name: 'som' });
  const S = { tracks: 3, vt: [{}, { cap: true, name: 'Captions' }, { name: 'Fundo' }], clips: [a, b, c, s] };
  ok(capsUp(S), 'capsUp muda quando a legenda não está no topo');
  eq([a.track, b.track, c.track, s.track], [0, 2, 1, 0], 'clipes seguem as pistas; áudio não muda');
  eq(S.vt.map(m => m.name || ''), ['', 'Fundo', 'Captions'], 'nomes seguem as pistas');
  ok(!capsUp(S), 'capsUp não muda o que já está certo');
}
// duas pistas de legenda: ficam no topo, na mesma ordem entre elas
{
  const S = { tracks: 4, vt: [{ cap: true, name: 'L1' }, {}, { cap: true, name: 'L2' }, {}], clips: [] };
  capsUp(S); eq(S.vt.map(m => m.name || '-'), ['-', '-', 'L1', 'L2'], 'duas pistas de legenda');
}
// abrir o projeto já corrige a ordem, também dentro de aninhados
{
  const P = normProject({ W: 1080, H: 1920, tracks: 2, vt: [{ cap: true }, {}], clips: [{ ...mk('text', { track: 0 }) }], nests: { n1: { W: 1080, H: 1920, tracks: 2, vt: [{ cap: true }, {}], clips: [] } } });
  ok(P.tracks === 4 && P.vt[3]?.cap && !P.vt[0]?.cap, 'normProject põe a legenda no topo');
  eq(P.clips[0].track, 3, 'o texto vai junto');
  ok(P.nests.n1.vt[3]?.cap, 'dentro do aninhado também');
}
// pista de legenda sem a marca: vira sozinha só quando a imagem não muda
{
  const t = (o: any = {}) => ({ ...mk('text', { track: 0, start: 0, dur: 2, y: 1250, size: 68, lh: 1 }), ...o }), line = (y: number, o: any = {}) => ({ ...mk('rect', { track: 1, start: 0, dur: 9, y, h: 6 }), ...o });
  const w = { words: [['a', 0, 1]] }, go = (clips: any[], m: any = {}) => normProject({ W: 1080, H: 1920, tracks: 2, vt: [m, {}], clips }), is = (P: any) => { const c = P.clips.find((q: any) => q.type === 'text'); return !!P.vt[c.track]?.cap };
  ok(is(go([t(w), line(1197)])), 'do Whisper, com uma linha longe, vira CC'); ok(!is(go([t(w), line(1250)])), 'com algo por cima, não'); ok(!is(go([t(w), { ...mk('fx', { track: 1, start: 0, dur: 9 }) }])), 'com efeito por cima, não');
  ok(is(go([t(w), line(1250, { start: 5 })])), 'em outro momento, vira'); ok(!is(go([t(), t({ start: 3 })], { name: 'Legendas' })), 'só texto é pista comum, com qualquer nome'); ok(!is(go([t(w)], { cap: false })), 'Make regular track fica');
  const Q = normProject({ W: 1080, H: 1920, tracks: 3, vt: [{ cap: true }, {}, {}], clips: [t(), mk('rect', { track: 1, tmTrack: 2, tmMode: 'alpha' }), mk('rect', { track: 2 })] }); eq(Q.clips[1].p.tmTrack, Q.clips[2].track, 'a máscara acompanha a pista quando a legenda sobe');
}
// maiúsculas: propriedade de texto, só booleana
{
  eq(checkProp('text', 'upper', true), ['upper', true], 'upper aceito em texto');
  let refused = false; try { checkProp('rect', 'upper', true) } catch { refused = true } ok(refused, 'upper recusado fora de texto');
  ok(mk('text').p.upper === false, 'upper começa desligado');
}
// os pedidos novos existem e o esquema confere os argumentos
{
  const names = TOOLS.map(t => t.name);
  for (const n of ['make_person_mask', 'transcribe_captions', 'detach_audio', 'set_project', 'set_tracks', 'save_preset']) ok(names.includes(n), `ferramenta ${n}`);
  const st = TOOLS.find(t => t.name === 'set_tracks')!;
  checkArgs(st.inputSchema, { tracks: [{ track: 'V3', caption: true }] });
  let bad = false; try { checkArgs(st.inputSchema, { tracks: [{ track: 'V3', caption: 'yes' }] }) } catch { bad = true } ok(bad, 'caption precisa ser booleano');
  const ad = TOOLS.find(t => t.name === 'add_clips')!;
  checkArgs(ad.inputSchema, { clips: [{ type: 'path', start: 0, d: 'M0 0 L10 0 L5 8 Z' }] });
}

// fundo do texto: desligado por padrão, valores fora do limite corrigidos ao abrir, e medidas da caixa
{
  eq(mk('text').p.tbg, '', 'texto novo sai sem fundo'); eq(checkProp('text', 'tbg', 'line'), ['tbg', 'line'], 'fundo aceito pelo MCP');
  let bad = false; try { checkProp('rect', 'tbg', 'line') } catch { bad = true } ok(bad, 'fundo só em texto');
  const q = normProject({ W: 1080, H: 1920, clips: [mk('text', { tbg: 'xyz', tbgC: 'red', tbgR: 9, tbgY: -9 })] }).clips[0].p; eq([q.tbg, q.tbgC, q.tbgR, q.tbgY], ['', '#000000', 1, -.5], 'fundo inválido é corrigido');
  const b = backBox({ lh: 1.2, tbgX: .4, tbgY: .1, tbgR: 1 }), far = backBox({ lh: 2, tbgX: .4, tbgY: .1, tbgR: 1 });
  ok(Math.abs(b.r - .7) < 1e-9 && Math.abs(b.y + .1) < 1e-9 && b.x === -.4, 'cantos em 100% fazem uma pílula'); ok(far.y > 0 && far.r === b.r, 'mais entrelinha separa as caixas sem mudar o tamanho delas');
  const arcs = (d: string) => [...d.matchAll(/A[\d.]+ [\d.]+ 0 0 (\d)/g)].map(q => q[1]).join(''), row = (w: number, y: number, h = 1.1) => ({ x0: -w / 2, x1: w / 2, y0: y, y1: y + h });
  eq(arcs(outline([row(4, 0)], .3)), '1111', 'uma linha: quatro cantos de fora');
  const two = outline([row(8, 0), row(4, 1)], .3); eq([...arcs(two)].sort().join(''), '00111111', 'larga e estreita: seis cantos de fora e dois de dentro'); eq(two.split('Z').length - 1, 1, 'as duas linhas são um contorno só');
  eq(arcs(outline([row(4, 0), row(4, 1)], .3)), '1111', 'linhas da mesma largura não deixam emenda'); eq(outline([row(8, 0), row(4, 2)], .3).split('Z').length - 1, 2, 'linhas separadas ficam em duas caixas');
  ok(!/NaN|Infinity/.test(outline([row(8, 0), row(7.99, 1), row(2, 2), row(8, 3)], .7)), 'degraus pequenos não quebram o contorno');
  ok(hasBack(mk('text', { tbg: 'box' })) && !hasBack(mk('text', { tbg: 'box', tPath: 'arc' })) && !hasBack(mk('text', { tbg: 'box', th: 20 })), 'sem fundo em caminho e em 3D');
}

if (failed) { console.error(`${failed} caption checks failed`); process.exit(1) }
console.log('caption checks passed');
