// Confere que trechos podem ir direto do decodificador ao codificador, e quais têm de passar pela página.
import { Clip, flat, mk, normProject } from '../src/engine/model';
import { directRuns, Src } from '../src/engine/direct';

let bad = 0; const ok = (v: boolean, s: string) => { if (v) console.log('ok   ' + s); else { bad++; console.error('FALHOU ' + s) } };
const S: Src = { w: 3840, h: 2160, sw: 3840, sh: 2160, rot: 0, pix: 'yuv420p', matrix: 'bt709', full: false, hdr: '', alpha: false };
const v = (start: number, dur: number, x: any = {}) => mk('video', { media: 'm', start, dur, w: 1920, h: 1080, ...x });
const runs = (clips: Clip[], s: Partial<Src> = {}, P: any = {}, W = 1920, H = 1080, items = true) => directRuns(flat(normProject({ W: 1920, H: 1080, fps: 30, tracks: 6, clips, media: { m: { kind: 'video', name: 'm', w: 3840, h: 2160 }, i: { kind: 'image', name: 'i' } }, ...P } as any)), 0, 300, 30, W, H, () => ({ ...S, ...s }), { min: 30, items });
const txt = (r: ReturnType<typeof runs>) => r.map(x => `${x.a}-${x.b}${x.items.length ? '+' : ''}`).join(' ');
const is = (L: Clip[], want: string, s: string, ...a: any[]) => { const g = txt((runs as any)(L, ...a)); ok(g === want, s + (g === want ? '' : `: saiu "${g}"`)) };

is([v(0, 10)], '0-300', 'vídeo limpo vai inteiro');
is([v(0, 4), v(4, 6)], '0-120 120-300', 'um trecho por clipe');
is([v(0, 10), mk('text', { start: 2, dur: 2, track: 2 })], '0-300+', 'texto por cima conta como elemento');
is([v(0, 10), mk('text', { start: 2, dur: 2, track: 2 })], '0-60 120-300', 'sem elementos, o texto fica com a página', {}, {}, 1920, 1080, false);
is([v(0, 10), v(3, 3, { track: 1 })], '0-90 90-180 180-300', 'B-roll que cobre o quadro esconde o de baixo');
is([v(0, 10), mk('text', { start: 0, dur: 10, track: 1 }), v(3, 3, { track: 2 })], '0-90+ 90-180 180-300+', 'texto atrás do B-roll não aparece');
is([v(0, 10, { track: 2 }), mk('fx', { start: 0, dur: 10, track: 1 })], '0-300', 'camada de efeito atrás do vídeo não conta');
is([v(0, 10), mk('fx', { start: 4, dur: 2, track: 3 })], '0-120 180-300', 'camada de efeito por cima fica com a página');
is([v(0, 10), v(2, 2, { track: 3, w: 400, h: 225 })], '0-60 120-300', 'vídeo pequeno por cima fica com a página');
for (const [k, val] of [['scale', 1.1], ['op', .5], ['rot', 1], ['blur', 2], ['gExp', .2], ['crL', .1], ['flipX', true], ['rad', 10], ['cut', true], ['stab', true], ['freeze', true], ['lut', 'x'], ['x', 900], ['blend', 'screen'], ['novaPropriedade', 1]] as [string, any][]) is([v(0, 10, { [k]: val })], '', `vídeo com ${k} fica com a página`);
is([v(0, 10, { vol: .3, eqOn: true })], '0-300', 'o som não muda a imagem');
is([v(0, 10, { kf: { scale: [{ t: 0, v: 1 }, { t: 1, v: 1.2 }] } })], '', 'keyframe de escala fica com a página');
is([v(0, 10, { kf: { vol: [{ t: 0, v: 1 }, { t: 1, v: 0 }] } })], '0-300', 'keyframe de volume pode');
is([v(0, 10, { inA: { k: 'fade', d: 1 } })], '31-300', 'a entrada animada fica com a página');
is([v(0, 10, { outA: { k: 'fade', d: 1 } })], '0-269', 'a saída animada fica com a página');
{ const b = v(5, 5); b.trans = { k: 'fade', d: 1 }; const g = runs([v(0, 5), b]); ok(g.length === 2 && g[0].b < 136 && g[1].a >= 165, 'a transição fica com a página') }
{ const c = v(0, 10); c.speed = 2; is([c], '', 'velocidade diferente fica com a página') }
for (const [s, n] of [[{ hdr: 'hlg' }, 'HDR'], [{ matrix: 'bt601' }, 'BT.601'], [{ full: true }, 'faixa completa'], [{ rot: 1 }, 'vídeo girado'], [{ pix: 'yuv420p10le' }, '10 bits'], [{ w: 1280, h: 720, sw: 1280, sh: 720 }, 'vídeo menor que o quadro'], [{ w: 4096, sw: 4096 }, 'outra proporção']] as [Partial<Src>, string][]) is([v(0, 10)], '', `${n} fica com a página`, s);
for (const [k, val] of [['blend', 'multiply'], ['css', 'color:red'], ['tmTrack', 0], ['rx', 20]] as [string, any][]) is([v(0, 10), mk('text', { start: 0, dur: 10, track: 2, [k]: val })], '', `texto com ${k} fica com a página`);
{
  const m = mk('rect', { start: 1, dur: 8, track: 2, mb: true, kf: { x: [{ t: 0, v: -300 }, { t: 1, v: 960 }, { t: 7, v: 960 }, { t: 8, v: 2300 }] } });
  is([v(0, 10), m], '0-30 62-238+ 270-300', 'com motion blur, só o trecho parado vai direto');
  is([v(0, 10), mk('rect', { start: 1, dur: 8, track: 2, mb: true, kf: { x: [{ t: 0, v: 0 }, { t: 8, v: 900 }] } })], '0-30 270-300', 'com motion blur e sempre em movimento, fica com a página');
  is([v(0, 10), mk('text', { start: 0, dur: 10, track: 2, mb: true, txLoop: 'wave' })], '', 'texto em movimento contínuo com motion blur fica com a página');
}
is([v(0, 10), mk('image', { start: 0, dur: 10, track: 2, media: 'i' })], '0-300+', 'logo por cima');
is([v(0, .5), v(.5, 9.5)], '15-300', 'trecho curto demais fica com a página');
is([v(0, 10)], '', 'estilo escrito à mão desliga o caminho', {}, { css: '.x{}' });
process.exit(bad ? 1 : 0);
