// Confere a fala na timeline: palavras nos clipes, pausas medidas no som, repetições, hesitações e o corte com as legendas junto.
import { cutPieces } from '../src/editor/cut';
import { mk, normProject } from '../src/engine/model';
import { fillers, Heard, lineUp, meterOf, pauses, repeats, spanOf, tidyRanges } from '../src/engine/speech';

const ok = (v: unknown, m: string) => { if (!v) throw new Error(m) }, near = (a: number, b: number, e = .03) => Math.abs(a - b) <= e;
const say = (s: string) => s.split('|').map(q => { const [text, a, b] = q.split('@'); return { text, start: +a, end: +b } });
/** som falso: -20 dB onde há fala, -60 no resto; `loud` são ruídos sem palavra */
const heard = (words: Heard['words'], len: number, loud: [number, number][] = [], lang = 'pt'): Heard => ({ words, lang, env: Array.from({ length: len * 100 }, (_v, i) => [...words.map(w => [w.start, w.end]), ...loud].some(([a, b]) => i / 100 >= a && i / 100 < b) ? -20 : -60) });
const clip = (o: any) => Object.assign(mk(o.type || 'video', {}, 1080, 1920), { media: 'm', track: 0, srcIn: 0, ...o });

const W = say('Bom@1@1.3|dia,@1.3@1.7|gente.@1.75@2.2|Hoje@4.2@4.5|eu@4.5@4.6|quero@4.6@4.9|eu@5@5.1|quero@5.1@5.4|falar@5.4@5.9|hã@7@7.2|muito@8.4@8.7|muito@8.7@9|bem.@9@9.4'), H = heard(W, 12);
const A = clip({ id: 'a', start: 0, dur: 12 }), one = lineUp([A], () => H); ok(one.words.length === 13 && one.runs.length === 1, 'todas as palavras, um trecho só');
const p = pauses(one, [A], () => H, .5, .2); ok(p.length === 5, 'começo, três pausas e fim: ' + p.length); ok(near(p[1].a, 2.3) && near(p[1].b, 4.1) && near(p[1].len, 2), 'fica 0,1 s de cada lado'); ok(p[0].a === 0 && near(p[4].b, 12), 'o silêncio das pontas sai até a borda');
const noisy = heard(W, 12, [[2.4, 4]]); ok(!pauses(lineUp([A], () => noisy), [A], () => noisy, .5, .2).some(q => q.a > 2 && q.b < 4.2), 'riso ou música sem palavra não é pausa');
const late = { ...H, words: H.words.map((w, i) => i === 2 ? { ...w, end: 2.34 } : w) }; ok(near(pauses(lineUp([A], () => late), [A], () => late, .5, .2)[1].a, 2.3, .06), 'a pausa segue o som, e não a marca atrasada da palavra');
const r = repeats(one.words); ok(r.length === 1 && r[0].from === 4 && r[0].to === 5, 'eu quero, eu quero: sai a primeira; muito muito fica'); ok(fillers(one.words, 'pt').length === 1 && !fillers(lineUp([A], () => heard(say('um@1@2|é@2@3'), 4)).words, 'pt').length, 'hã sai; um e é são palavras'); ok(fillers(lineUp([A], () => heard(say('um@1@2'), 4)).words, 'en').length === 1, 'em inglês, um é hesitação');
// clipes: cortado, acelerado e um sem fala no fim
const B = clip({ id: 'b', start: 0, dur: 1, srcIn: 4, speed: 2 }), C = clip({ id: 'c', start: 1, dur: 1, srcIn: 1 }), Z = clip({ id: 'z', start: 2, dur: 5, media: 'fim' }), none = heard([], 5);
const two = lineUp([Z, C, B], c => c.id === 'z' ? none : H); ok(two.words[0].text === 'Hoje' && near(two.words[0].a, .1) && near(two.words[0].b, .25), 'velocidade 2x'); ok(two.runs.length === 1 && two.runs[0].b === 2 && !pauses(two, [B, C, Z], c => c.id === 'z' ? none : H, .3, 0).some(q => q.b > 2), 'encerramento sem fala não vira pausa');
// palavras curtas: o corte não come a vizinha, e a palavra de dois quadros sai inteira
const S = say('casa@1@1.4|e@1.4@1.46|o@1.46@1.52|mar@1.52@1.9'), low = { ...heard(S, 3), env: Array.from({ length: 300 }, (_v, i) => i < 100 || i >= 190 ? -60 : i === 142 || i === 143 || i === 148 || i === 149 ? -45 : -20) }, sh = lineUp([A], () => low), mt = meterOf([A], () => low);
const e1 = spanOf(sh.words, 1, 1, sh.runs, mt); ok(e1.a <= 1.375 + 1e-6 && e1.a >= 1.3 && e1.b >= 1.46, `o "e" sai inteiro: ${e1.a} ${e1.b}`); const m1 = spanOf(sh.words, 3, 3, sh.runs, mt); ok(m1.a >= 1.52 - .015 - 1e-6, `o "o" perde no máximo um quarto: ${m1.a}`);
// corte: vídeo, segunda pista e legenda
const P = normProject({ W: 1080, H: 1920, fps: 30, tracks: 2, media: { m: { kind: 'video', name: 'm', path: '/m.mp4', dur: 12 } }, vt: [{}, { cap: true }], clips: [A, { ...clip({ id: 't', type: 'text', start: 4.2, dur: 1.7, track: 1, media: null }), p: { ...mk('text').p, text: 'Hoje eu quero\neu quero falar' }, words: [['Hoje', 0, .3], ['eu', .3, .4], ['quero', .4, .7], ['eu', .8, .9], ['quero', .9, 1.2], ['falar', 1.2, 1.7]] }] });
const at = meterOf([A], () => H), s = spanOf(one.words, 4, 5, one.runs, at); ok(s.a >= 4.44 && s.a <= 4.56 && s.b >= 4.9 && s.b <= 5.04, 'o corte não entra nas palavras vizinhas'); const R = tidyRanges([s, { a: 6.1, b: 6.9 }, { a: 6.8, b: 6.95 }], 30); ok(R.length === 2, 'trechos que se tocam viram um');
const q = cutPieces(P, R, { reparent: () => { } }), t = P.clips.find(c => c.id === 't')!; ok(t.p.text === 'Hoje\neu quero falar' && t.words!.length === 4, 'a legenda perde as palavras cortadas: ' + JSON.stringify(t.p.text)); ok(near(t.words![1][1], .8 - (R[0][1] - R[0][0]), .04), 'e as outras mudam de tempo');
ok(near(P.clips.filter(c => c.type === 'video').reduce((m, c) => Math.max(m, c.start + c.dur), 0), 12 - q.cut, .001) && P.clips.filter(c => c.type === 'video').length === 3, 'o vídeo encurta o que foi cortado');
const after = lineUp(P.clips.filter(c => c.type === 'video'), () => H).words.map(w => w.text).join(' '); ok(after === 'Bom dia, gente. Hoje eu quero falar hã muito muito bem.', after);
const P2 = normProject({ ...P, clips: [clip({ id: 'a', start: 0, dur: 12 }), { ...clip({ id: 't2', type: 'text', start: 7, dur: .3, track: 1, media: null }), p: { ...mk('text').p, text: 'hã' }, words: [['hã', 0, .2]] }] }); cutPieces(P2, [[6.9, 7.25]], { reparent: () => { } }); ok(!P2.clips.some(c => c.id === 't2'), 'legenda sem palavra some');
// câmera muda e microfone gravado à parte: cortam no mesmo ponto
const P3 = normProject({ W: 1080, H: 1920, fps: 30, clips: [clip({ id: 'cam', media: 'cam', start: 0, dur: 12 }), clip({ id: 'mic', type: 'audio', media: 'mic', start: 0, dur: 12 })] }); cutPieces(P3, [[4, 6]], { lead: c => c.type === 'audio', reparent: () => { } });
const at6 = (ty: string) => P3.clips.find(c => c.type === ty && c.start === 4)!; ok(P3.clips.length === 4 && at6('video').srcIn === 6 && at6('audio').srcIn === 6 && at6('video').dur === at6('audio').dur, 'câmera e microfone continuam juntos');
console.log('speech checks passed');
