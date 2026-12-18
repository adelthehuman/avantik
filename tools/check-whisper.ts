// Conferência das palavras do Whisper (src/main/words.ts). Não roda o Whisper.
import { DTW_LEAD, DTW_TAIL, wordsFrom } from '../src/main/words';

let failed = 0;
const ok = (cond: unknown, msg: string) => { if (!cond) { failed++; console.error('FAIL', msg) } };
const near = (a: number, b: number, msg: string, tol = 1e-6) => ok(Math.abs(a - b) < tol, `${msg} (${a} vs ${b})`);
const tok = (text: string, from: number, to: number, dtw = -1) => ({ text, offsets: { from, to }, t_dtw: dtw });
const json = (...toks: any[]) => ({ transcription: [{ text: '', tokens: [tok('[_BEG_]', 0, 0, 0), ...toks] }] });

// pedaços de duração zero são palavras: "Es" + "que" + "ce" vira "Esquece", nada some
{
  const W = wordsFrom(json(tok(' Es', 33420, 33420, 3356), tok('que', 33430, 33430, 3370), tok('ce', 33430, 33590, 3394), tok('.', 33590, 33840, 3410),
    tok(' Você', 36660, 36660, 3682), tok(' tem', 36660, 36660, 3702), tok(' a', 36660, 36660, 3716), tok(' chance', 36660, 36670, 3750)));
  ok(W.map(w => w.text).join(' ') === 'Esquece. Você tem a chance', `texto: ${W.map(w => w.text).join(' ')}`);
  near(W[0].start, 33.56 - DTW_LEAD, 'começo vem do DTW do primeiro pedaço');
  near(W[0].end, Math.min(33.94 + DTW_TAIL, W[1].start), 'fim vem do DTW do último pedaço, não da pontuação');
  for (let i = 1; i < W.length; i++) { ok(W[i].start >= W[i - 1].start, `ordem ${i}`); ok(W[i - 1].end <= W[i].start + 1e-9, `sem sobrepor ${i}`) }
  ok(W.every(w => w.end > w.start), 'toda palavra dura');
}
// sem DTW, cai nos tempos padrão; marcas [_TT_] e texto vazio ficam de fora
{
  const W = wordsFrom({ transcription: [{ tokens: [tok('[_TT_50]', 0, 0), tok(' Olá', 0, 400), tok(',', 400, 450), tok(' mundo', 500, 900), tok('', 900, 900)] }] });
  ok(W.map(w => w.text).join(' ') === 'Olá, mundo', `texto sem DTW: ${W.map(w => w.text).join(' ')}`);
  near(W[0].start, 0, 'começo padrão'); near(W[1].end, .9, 'fim padrão');
}
// começo nunca negativo
{ const W = wordsFrom(json(tok(' Oi', 0, 200, 5))); ok(W[0].start === 0, 'começo limitado a zero') }
// JSON vazio ou estranho
ok(wordsFrom({}).length === 0 && wordsFrom(null).length === 0, 'vazio');

if (failed) { console.error(`${failed} whisper checks failed`); process.exit(1) }
console.log('whisper checks passed');
