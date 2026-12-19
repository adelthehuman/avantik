// Conferência da duração: aninhado aparado na timeline não estica a exportação com o que sobrou dentro dele. Sem Electron.
import { flat, mk, normProject, total, type Project } from '../src/engine/model';

let failed = 0;
const eq = (a: number, b: number, msg: string) => { if (Math.abs(a - b) > 1e-6) { failed++; console.error('FAIL', `${msg} (${a} !== ${b})`) } };
const seq = (clips: any[]) => ({ W: 1920, H: 1080, tracks: 1, clips });
const proj = (clips: any[], nests: any = {}) => normProject({ W: 1920, H: 1080, fps: 30, tracks: 1, clips, nests }) as Project;
const nest = (id: string, o: any) => ({ ...mk('nest', o), nest: id });

eq(total(proj([mk('rect', { start: 2, dur: 5 })])), 7, 'sem aninhado, vale o fim do último clipe');
eq(total(proj([])), 1, 'projeto vazio dura 1 s');
{
  const long = { n: seq([mk('rect', { start: 0, dur: 60 })]) };
  const P = proj([mk('rect', { start: 0, dur: 10 }), nest('n', { start: 8, dur: 2 })], long);
  eq(total(P), 10, 'na timeline, o aninhado vale pela duração dele'); eq(total(flat(P)), 10, 'aparado no fim: o que sobra dentro não conta');
  eq(total(flat(proj([nest('n', { start: 8, dur: 2, srcIn: 5 })], long))), 10, 'aparado no começo e no fim');
}
{
  const P = proj([nest('a', { start: 1, dur: 4 })], { a: seq([nest('b', { start: 1, dur: 30 })]), b: seq([mk('audio', { start: 0, dur: 90 })]) });
  eq(total(flat(P)), 5, 'aninhado dentro de aninhado, com som');
}
{
  const P = proj([nest('n', { start: 0, dur: 12 })], { n: seq([mk('rect', { start: 0, dur: 3 })]) });
  eq(total(flat(P)), 12, 'conteúdo mais curto: o aninhado mantém a duração dele');
}
console.log(failed ? `duração: ${failed} falha(s)` : 'duração: ok'); process.exit(failed ? 1 : 0);
