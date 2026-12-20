// Conferência da normalização de áudio (ebur128, ganho, teto de pico, keyframes) e da troca automática de layout vertical/horizontal. Sem Electron.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { applyNormalize, audioCrossfades, channelPanFilter, CH_MODES, COMP_PRESETS, crossfadeGain, MICRO_FADE, NORM_MAX_VOL, NORM_PRESETS, normalizeGain, parseEbur128, RATE, resampleRamp } from '../src/engine/audio';
import { flickerBright, flickerPhase, hasShakeBlur, shakeBlurAt } from '../src/engine/count';
import { chromaKeySample, isGraded, wheelDiskToRgb, wheelEval, wheelRgbToDisk, wheelsFrom, wheelTable } from '../src/engine/grade';
import { computeHistogram, rec709YCbCr, SCOPE_TARGETS } from '../src/editor/scopes';
import { halftoneParams, hasRamp, holdLt, liveSpan, ltAtSrc, makeRampPreset, mk, normProject, PRESETS, RAMP_PRESETS, rampIntegral, rampSpeedAt, repeaterSteps, sliceRamp, srcAt, srcSpan, textPathD, TRANS, transAt, transHold, transOff } from '../src/engine/model';
import { applyPinMatrix, cornerPinCSS, cornerPinMatrix, hasPin, pinCorners } from '../src/engine/pin';
import { checkExpr, evalExpr, evalProc, normExpr, normProc, PROC_KINDS, type ProcItem } from '../src/engine/proc';
import { isAvntk, resolvePackaged, rewriteForPackage, walkFolderForNames } from '../src/main/packproj';
import { clearSfxCache, ensureSfxFile, isAllowedSfxUrl, listOfflineSfx, parseCommonsResponse, parseFreesoundResponse, pickArchiveAudioFile, readSfxConfig, removeOfflineSfx, searchCurated, searchSfx, sfxCacheDir, writeSfxConfig } from '../src/main/sfx';
import { captionClipName, charLoopAt, groupCaptionWords, hasTextAnim, mapClipWords, TEXT_COMBOS, TEXT_LOOPS, textLoopAt, textSplitMode, tokenizeWords, unitIO, wholeIO, WORD_ANIMS, wordPoseAt, wordTimings } from '../src/engine/textanim';
import { buildExtrudedMesh, buildMVP, extractContours, groupContours, shapeContours, signedArea, triangulateGroup, VERT_STRIDE } from '../src/engine/mesh3d';
import { matchAspect, resolveLayout, toggleLayout, type LayoutPref } from '../src/editor/layout';
import { setRamp, setSpeed } from '../src/editor/speed';
import { checkArgs, checkProp, INSTRUCTIONS, TOOLS } from '../src/mcp/spec';
import { CATALOG } from '../src/errors';
import { ERR_PT, PT, PT_RULES } from '../src/i18n/pt';

let failed = 0;
const ok = (cond: boolean, msg: string) => { if (!cond) { failed++; console.error('FAIL', msg) } };
const near = (a: number, b: number, eps: number, msg: string) => ok(Math.abs(a - b) <= eps, `${msg} (${a} !== ${b})`);

// ---------- parseEbur128 ----------
{
  const out = `
  Integrated loudness:
    I:         -18.4 LUFS
    Threshold: -28.4 LUFS

  True peak:
    Peak:      -5.2 dBFS
`;
  const m = parseEbur128(out);
  near(m.lufs!, -18.4, 1e-6, 'lufs normal');
  near(m.peak!, -5.2, 1e-6, 'pico normal');
}
{
  const short = `
  Integrated loudness:
    I:         -70.0 LUFS
    Threshold:   0.0 LUFS

  True peak:
    Peak:      -10.0 dBFS
`;
  const m = parseEbur128(short);
  ok(m.lufs === null, 'clipe curto demais para LUFS devolve lufs nulo');
  near(m.peak!, -10, 1e-6, 'clipe curto mantém o pico');
}
{
  const silent = `
  Integrated loudness:
    I:         -70.0 LUFS
    Threshold:   0.0 LUFS

  True peak:
    Peak:       -inf dBFS
`;
  const m = parseEbur128(silent);
  ok(m.lufs === null && m.peak === null, 'silêncio devolve lufs e pico nulos');
}
{
  const hot = `
  Integrated loudness:
    I:         -7.5 LUFS
    Threshold: -17.5 LUFS

  True peak:
    Peak:      +0.8 dBFS
`;
  const m = parseEbur128(hot);
  near(m.peak!, 0.8, 1e-6, 'pico positivo (+dBFS) lido corretamente');
}

// ---------- FFmpeg embutido real (se presente) ----------
{
  const ff = path.resolve('ffmpeg/bin/ffmpeg');
  if (fs.existsSync(ff)) {
    const sr = 48000, n = sr * 2, buf = Buffer.alloc(n * 8), amp = Math.pow(10, -12 / 20);
    for (let i = 0; i < n; i++) { const v = amp * Math.sin(2 * Math.PI * 440 * i / sr); buf.writeFloatLE(v, i * 8); buf.writeFloatLE(v, i * 8 + 4) }
    const r = spawnSync(ff, ['-nostdin', '-hide_banner', '-f', 'f32le', '-ar', String(sr), '-ac', '2', '-i', '-', '-af', 'ebur128=peak=true', '-f', 'null', '-'], { input: buf, encoding: 'utf8' });
    ok(r.status === 0, 'ffmpeg embutido roda ebur128=peak=true');
    const m = parseEbur128(r.stderr);
    ok(m.lufs !== null && m.peak !== null, 'ffmpeg embutido devolve lufs e pico');
    near(m.peak!, -12, 0.25, 'pico real de senoide -12 dB');
    const g = normalizeGain(m, NORM_PRESETS['peak:-1'][1])!;
    near(g.gainDb, 11, 0.25, 'ganho de pico para -1 dB a partir de -12 dB');
  }
}

// ---------- normalizeGain ----------
{
  const r = normalizeGain({ lufs: -20, peak: -8 }, NORM_PRESETS['lufs:-14'][1])!;
  ok(!!r && !r.limited && !r.byPeak, 'normalização LUFS com folga não limita');
  near(r.gainDb, 6, 0.05, 'ganho de -20 para -14 LUFS é +6 dB');
  near(r.vol, 1.995, 0.002, 'volume linear para +6 dB');
}
{
  const r = normalizeGain({ lufs: -28, peak: -12 }, NORM_PRESETS['lufs:-14'][1])!;
  ok(!!r && r.limited && !r.byPeak, 'teto de -1 dB impede distorção');
  near(r.gainDb, 11, 0.05, 'ganho limitado a -1 - (-12) = +11 dB');
}
{
  const r = normalizeGain({ lufs: -9, peak: -0.5 }, NORM_PRESETS['lufs:-14'][1])!;
  ok(!!r && !r.limited, 'atenuação de áudio alto');
  near(r.gainDb, -5, 0.05, 'ganho de -9 para -14 LUFS é -5 dB');
}
{
  const r = normalizeGain({ lufs: null, peak: -10 }, NORM_PRESETS['lufs:-14'][1])!;
  ok(!!r && r.byPeak, 'clipe curto cai para normalização por pico');
  near(r.gainDb, 9, 0.05, 'ganho pelo teto de -1 dB');
}
{
  const r = normalizeGain({ lufs: -45, peak: -30 }, NORM_PRESETS['lufs:-14'][1])!;
  ok(!!r && r.vol === NORM_MAX_VOL, 'volume máximo limitado em NORM_MAX_VOL');
}
ok(normalizeGain({ lufs: null, peak: null }, NORM_PRESETS['lufs:-14'][1]) === null, 'silêncio não normaliza');

// ---------- applyNormalize ----------
{
  const c = mk('audio');
  ok(applyNormalize(c, 1.75) && c.p.vol === 1.75, 'define vol direto sem keyframes');
  ok(applyNormalize(c, 1.75) && c.p.vol === 1.75, 'repetir normalização é idempotente');

  c.kf.vol = [{ t: 0, v: 0 }, { t: 1, v: 1 }, { t: 2, v: 0.5 }];
  ok(applyNormalize(c, 2), 'escala curva de keyframes');
  near(c.kf.vol[0].v, 0, 1e-6, 'fade-in continua começando em 0');
  near(c.kf.vol[1].v, 2, 1e-6, 'pico dos keyframes chega ao alvo');
  near(c.kf.vol[2].v, 1, 1e-6, 'relação entre keyframes mantida');
  ok(applyNormalize(c, 2), 'repetir com keyframes é idempotente');
  near(c.kf.vol[1].v, 2, 1e-6, 'pico permanece igual ao repetir');
  near(c.kf.vol[2].v, 1, 1e-6, 'curva permanece igual ao repetir');

  c.kf.vol = [{ t: 0, v: 0 }, { t: 1, v: 0 }];
  ok(!applyNormalize(c, 1.5), 'keyframes todos em 0 recusa sem corromper');
}

// ---------- layout automático ao mudar proporção ----------
{
  let pref: LayoutPref = 'top', tall: boolean | null = null;
  let r = resolveLayout(pref, tall, 1920, 1080);
  pref = r.pref; tall = r.tall;
  ok(!r.side && !r.tall, 'início horizontal fica no topo');

  // muda para 9:16: mesmo vindo de 'top', alterna para vertical e volta para 'auto'
  r = resolveLayout(pref, tall, 1080, 1920);
  pref = r.pref; tall = r.tall;
  ok(r.side && r.tall && pref === 'auto' && r.changedPref, '16:9 -> 9:16 ativa vista vertical automaticamente');

  // muda para 4:5 (ainda mais alto que largo): continua vertical
  r = resolveLayout(pref, tall, 1080, 1350);
  pref = r.pref; tall = r.tall;
  ok(r.side && r.tall, '9:16 -> 4:5 mantém vista vertical');

  // muda para 1:1 (quadrado, não mais alto que largo): volta para horizontal
  r = resolveLayout(pref, tall, 1080, 1080);
  pref = r.pref; tall = r.tall;
  ok(!r.side && !r.tall, '4:5 -> 1:1 volta para vista horizontal');

  // override manual na horizontal permanece em outra horizontal (4K)
  pref = toggleLayout(false, 1920, 1080);
  ok(pref === 'side', 'clique manual na horizontal força lateral');
  r = resolveLayout(pref, tall, 3840, 2160);
  pref = r.pref; tall = r.tall;
  ok(r.side && pref === 'side', 'mesma orientação preserva escolha manual');

  // clicar de volta para o padrão da horizontal restaura 'auto'
  ok(toggleLayout(true, 3840, 2160) === 'auto', 'voltar ao padrão horizontal restaura auto');
  ok(toggleLayout(false, 1080, 1920) === 'auto', 'voltar ao padrão vertical restaura auto');

  // mudar para vertical e depois para horizontal volta automaticamente ao topo
  r = resolveLayout('side', false, 1080, 1920);
  ok(r.side && r.pref === 'auto', 'mudança para vertical limpa override anterior');
  r = resolveLayout(r.pref, r.tall, 1920, 1080);
  ok(!r.side && r.pref === 'auto', 'mudança de volta para horizontal retorna ao topo');
}

// ---------- matchAspect (primeira mídia define proporção) ----------
{
  const pair = (a: [number, number], b: [number, number], msg: string) => ok(a[0] === b[0] && a[1] === b[1], `${msg} (${a.join('x')} !== ${b.join('x')})`);
  pair(matchAspect(1080, 1920, 1920, 1080), [1080, 1920], 'vídeo 9:16 muda projeto 16:9 para 1080x1920');
  pair(matchAspect(2160, 3840, 1920, 1080), [1080, 1920], 'vídeo 4K vertical encaixa em 1080x1920');
  pair(matchAspect(1920, 1080, 1080, 1920), [1920, 1080], 'vídeo 16:9 muda projeto vertical para 1920x1080');
  pair(matchAspect(3840, 2160, 3840, 2160), [3840, 2160], 'mesma proporção mantém 4K');
  pair(matchAspect(1080, 1080, 1920, 1080), [1080, 1080], 'mídia 1:1 ajusta para 1080x1080');
  pair(matchAspect(1080, 1350, 1920, 1080), [1080, 1350], 'mídia 4:5 ajusta para 1080x1350');
  const wide = matchAspect(2560, 1080, 1920, 1080);
  ok(wide[1] === 1080 && wide[0] % 2 === 0 && Math.abs(wide[0] / wide[1] - 2560 / 1080) < 0.01, 'proporção personalizada preservada com pixels pares');
}

// ---------- transições: sem quadro preto, ponto comum e motion blur ----------
{
  const a = mk('video', { start: 0, dur: 5 }), b = mk('video', { start: 5, dur: 5 });
  b.trans = { k: 'left', d: 0.5 };
  const P = normProject({ W: 1920, H: 1080, fps: 30, tracks: 1, clips: [a, b] });
  const [A, B] = P.clips;
  // holdLt segura o último quadro de dentro do clipe (não invade o quadro 150 em t=5.0)
  const lt = holdLt(A, 5.1, 30);
  ok(lt < 5.0 - 0.01 && lt >= 149 / 30, `holdLt segura o último quadro válido (${lt})`);
  // tolerância de corte: mesmo com 2ms de diferença, ambos usam o mesmo centro (inAt === outAt)
  A.dur = 4.998;
  const hA = transHold(P, A), hB = transHold(P, B);
  near(hA.outAt, hB.inAt, 1e-9, 'transHold usa o mesmo ponto central nos dois clipes');
  ok(liveSpan(P, B)[0] === hB.inAt - hB.pre, 'liveSpan acompanha o centro comum');

  // todas as 18 transições respondem e não derrubam o fundo a preto nos crossfades/zooms/wipes
  const keys = Object.keys(TRANS);
  ok(keys.length >= 18, `catálogo com ${keys.length} transições`);
  for (const k of keys) {
    const outMid = transOff(k, 0.5, false, 1920, 1080);
    const inMid = transOff(k, 0.5, true, 1920, 1080);
    ok(isFinite(outMid.dx) && isFinite(inMid.dx) && isFinite(outMid.op) && isFinite(inMid.op), `transOff válido para ${k}`);
    if (['fade', 'zin', 'zout', 'spinL', 'spinR', 'blur', 'wipeL', 'wipeR', 'iris'].includes(k)) {
      ok(outMid.op === 1, `${k}: clipe anterior fica opaco atrás para não vazar fundo preto`);
    }
    if (['left', 'right', 'up', 'down', 'whipL', 'whipR', 'zin', 'zout', 'spinL', 'spinR', 'glitch'].includes(k)) {
      ok(inMid.mb && outMid.mb, `${k}: ativa motion blur automaticamente`);
    }
  }
  // transAt ativo exatamente na borda a - 1e-5 para não piscar sem transformação
  const tStart = hB.inAt - hB.pre - 0.5e-5;
  const atB = transAt(P, B, tStart);
  ok(atB.on && Math.abs(atB.dx - 1920) < 1e-3, 'transAt cobre a tolerância de entrada sem piscar o clipe sem deslocamento');
}

// ---------- presets de compressor e novos efeitos no MCP ----------
{
  ok(Object.keys(COMP_PRESETS).length >= 7, 'presets de compressor presentes');
  for (const [k, [name, vals]] of Object.entries(COMP_PRESETS)) {
    ok(vals.cOn === true, `preset ${k} liga o compressor`);
    ok(name in PT, `tradução PT para preset de compressor "${name}"`);
    for (const [p, v] of Object.entries(vals)) checkProp('audio', p, v);
  }
  for (const [p, v] of [['sepia', 0.5], ['invert', 1]] as const) {
    checkProp('video', p, v); checkProp('fx', p, v);
  }
  for (const [p, v] of [['sharp', 1.2], ['post', 0.6], ['scan', 0.5], ['bars', 0.72], ['ht', 1], ['htS', 16], ['htCol', 0.5], ['flk', 0.7], ['flkS', 18]] as const) {
    checkProp('fx', p, v);
  }
  checkProp('video', 'flk', 0.6); checkProp('video', 'flkS', 12);
  const htSmall = halftoneParams(1, 8, 0), htBig = halftoneParams(1, 24, 1);
  ok(htBig.tile > htSmall.tile && htSmall.mix === 1 && htSmall.col === 0 && htBig.col === 1, 'halftoneParams escala ladrilho e preserva mistura/cor');
  ok(Math.abs(htSmall.slope * 0.5 + htSmall.intercept - 0.5) < 1e-3, 'limiar do halftone centrado em 0,5');
  // cintilação de luminância determinística
  const fc = mk('fx', { flk: 0, flkS: 12 });
  near(flickerBright(fc, 0.5), 1, 1e-6, 'flicker em 0 mantém luminância 1');
  fc.p.flk = 0.8;
  const f1 = flickerBright(fc, 0.123), f2 = flickerBright(fc, 0.123);
  near(f1, f2, 1e-6, 'flicker é determinístico no mesmo instante');
  const samples = Array.from({ length: 20 }, (_, i) => flickerBright(fc, i / 30));
  ok(Math.min(...samples) < 0.7 && Math.max(...samples) > 1.05, 'flicker varia luminância para baixo e para cima');
  fc.p.flkS = 0;
  near(flickerPhase(fc, 3.5), 0, 1e-6, 'flicker com velocidade 0 mantém a fase parada');
  // motion blur do tremor (próprio e por camada de efeito)
  checkProp('fx', 'skMb', true); checkProp('video', 'skMb', true);
  {
    const vid = mk('video', { track: 0, start: 0, dur: 5 }), fx = mk('fx', { track: 1, start: 1, dur: 2, skOn: true, skI: 24, skMb: true });
    const P = normProject({ W: 1920, H: 1080, fps: 30, tracks: 2, clips: [vid, fx] });
    const [V, F] = P.clips;
    ok(hasShakeBlur(P, V), 'hasShakeBlur detecta tremor com motion blur vindo de camada de efeito');
    ok(!shakeBlurAt(P, V, 0.5) && shakeBlurAt(P, V, 1.5) && !shakeBlurAt(P, V, 3.5), 'shakeBlurAt respeita o trecho da camada de efeito');
    F.p.skMb = false;
    ok(!hasShakeBlur(P, V) && !shakeBlurAt(P, V, 1.5), 'desligar skMb desativa o motion blur do tremor');
    V.p.skOn = true; V.p.skMb = true;
    ok(hasShakeBlur(P, V) && shakeBlurAt(P, V, 0.5), 'motion blur do tremor próprio funciona no clipe');
  }
  // chroma key YCbCr + supressão de vazamento + MCP
  {
    const vc = mk('video', { ckOn: true, ckCol: '#00b140', ckSim: 0.35, ckSm: 0.15, ckSp: 0.5 });
    ok(isGraded(vc), 'vídeo com chroma key passa pelo shader WebGL2');
    for (const [p, v] of [['ckOn', true], ['ckCol', '#00b140'], ['ckSim', 0.4], ['ckSm', 0.2], ['ckSp', 0.6]] as const) checkProp('video', p, v);
    const key: [number, number, number] = [0, 0.694, 0.251];
    const green = chromaKeySample([0, 0.694, 0.251], key, 0.35, 0.15, 0.5);
    const darkGreen = chromaKeySample([0, 0.35, 0.12], key, 0.35, 0.15, 0.5);
    const skin = chromaKeySample([0.82, 0.62, 0.52], key, 0.35, 0.15, 0.5);
    const fringe = chromaKeySample([0.32, 0.62, 0.36], key, 0.35, 0.15, 0.8);
    near(green.a, 0, 1e-6, 'verde exato vira transparente');
    near(darkGreen.a, 0, 1e-6, 'verde em sombra também é recortado pelo YCbCr');
    near(skin.a, 1, 1e-6, 'tom de pele fica 100% opaco');
    ok(fringe.g - fringe.r < 0.30, 'supressão de vazamento reduz o verde na borda');
  }
}

// ---------- i18n e erros ----------
ok('AUD-007' in CATALOG && 'AUD-007' in ERR_PT, 'AUD-007 presente no catálogo e na tradução');
ok(PT['Normalize'] === 'Normalizar', 'tradução de Normalize presente');
for (const label of Object.values(TRANS)) ok(label in PT, `tradução PT para transição "${label}"`);
ok(PT_RULES.some(([re]) => re.test('Normalized to −14 LUFS (Web) (+4.2 dB)')), 'regra de tradução do aviso de normalização presente');
ok(PT_RULES.some(([re]) => re.test('Format set to 1080×1920')), 'regra de tradução de formato automático presente');
ok(PT_RULES.some(([re]) => re.test('Frame extracted to media pool: Frame 00-01-12.png')), 'regra de tradução de quadro extraído presente');
for (const k of ['Duplicate forward', 'Duplicate to layer', 'Restore audio', 'Audio restored on this video', 'Extract frame', 'Extracting…', 'Extract Current Frame', 'Click inside a clip', 'Speed ramp', 'Constant (off)', 'Point speed (x)', '+ Add point', 'Remove point']) {
  ok(k in PT, `tradução PT presente para "${k}"`);
}
for (const [, [label]] of Object.entries(RAMP_PRESETS)) ok(label in PT, `tradução PT para preset de rampa "${label}"`);

// ---------- rampa de velocidade (integral, inverso, corte Bézier, setRamp, áudio) ----------
{
  const lin = [{ t: 0, v: 1, e: 'linear' }, { t: 4, v: 3, e: 'linear' }];
  near(rampIntegral(lin, 4), 8, 1e-6, 'integral linear exata (1→3 em 4s = 8s)');
  near(rampIntegral(lin, 2), 3, 1e-6, 'integral linear parcial em 2s = 3s');

  const sm = [{ t: 0, v: 1, e: 'smooth' }, { t: 4, v: 3, e: 'smooth' }];
  near(rampIntegral(sm, 4), 8, 1e-5, 'integral smooth simétrica (1→3 em 4s = 8s)');

  const bz = [{ t: 0, v: 0.4, e: 'bezier', bz: [0.8, 0, 0.2, 1] as [number, number, number, number] }, { t: 2, v: 4, e: 'smooth' }];
  let riem = 0; const M = 4000;
  for (let i = 0; i < M; i++) riem += rampSpeedAt(bz, (i + 0.5) / M * 2) * (2 / M);
  near(rampIntegral(bz, 2), riem, 1e-3, 'Gauss-Legendre bate com soma de Riemann na curva Bézier');

  const c = mk('video', { dur: 2 }); c.srcIn = 1.5; c.ramp = bz;
  let prev = -1;
  for (let i = 0; i <= 40; i++) {
    const lt = i / 40 * 2, st = srcAt(c, lt);
    ok(st > prev, 'srcAt é estritamente crescente na rampa Bézier');
    near(ltAtSrc(c, st - c.srcIn), lt, 1e-4, `ltAtSrc inverte srcAt em lt=${lt.toFixed(2)}`);
    prev = st;
  }

  // divisão de curva Bézier (de Casteljau)
  const left = sliceRamp(bz, 0, 0.9), right = sliceRamp(bz, 0.9, 2);
  near(rampIntegral(left, 0.9) + rampIntegral(right, 1.1), rampIntegral(bz, 2), 1e-3, 'sliceRamp preserva a integral total após o corte');
  near(rampSpeedAt(left, 0.45), rampSpeedAt(bz, 0.45), 1e-2, 'sliceRamp preserva a velocidade na primeira metade');
  near(rampSpeedAt(right, 0.55), rampSpeedAt(bz, 1.45), 1e-2, 'sliceRamp preserva a velocidade na segunda metade');

  // setRamp + setSpeed preservam o trecho da mídia original e movem a timeline
  const v = mk('video', { start: 0, dur: 4, track: 0, media: 'm1' });
  const after = mk('text', { start: 4, dur: 2, track: 1 });
  const P = normProject({ W: 1920, H: 1080, fps: 30, tracks: 2, clips: [v, after], media: { m1: { kind: 'video', name: 'v.mp4', dur: 10 } } });
  const opts = { locked: () => false, length: () => 10, overlap: () => false, freeTrack: () => 1, reparent: () => { } };
  const montage = makeRampPreset('montage', 1);
  setRamp(P, [P.clips[0].id], montage, opts);
  ok(hasRamp(P.clips[0]), 'setRamp grava a rampa no clipe');
  near(srcSpan(P.clips[0]), 4, 0.2, 'setRamp preserva o trecho de mídia original');
  near(P.clips[1].start, P.clips[0].dur, 1 / 30 + 1e-4, 'clipe seguinte acompanha a nova duração da rampa');
  setSpeed(P, [P.clips[0].id], 1, opts);
  ok(!hasRamp(P.clips[0]), 'setSpeed remove a rampa e volta à velocidade constante');
  near(P.clips[0].dur, 4, 0.15, 'voltar para 1x restaura a duração original');

  // reamostragem de áudio (varispeed + WSOLA preservando tom)
  const sr = RATE, rawLen = sr * 4, raw = new Float32Array(rawLen * 2);
  for (let i = 0; i < rawLen; i++) { const s = 0.5 * Math.sin(2 * Math.PI * 440 * i / sr); raw[i * 2] = s; raw[i * 2 + 1] = s }
  const ac = mk('audio', { dur: 1 }); ac.ramp = [{ t: 0, v: 0.5, e: 'smooth' }, { t: 1, v: 2.5, e: 'smooth' }];
  const outVari = resampleRamp(raw, 0, sr, 0, ac, true);
  const outPitch = resampleRamp(raw, 0, sr, 0, ac, false);
  ok(outVari.length === sr * 2 && outPitch.length === sr * 2, 'resampleRamp gera exatamente len * 2 amostras');
  let maxV = 0, maxP = 0, badF = false;
  for (let i = 0; i < sr * 2; i++) {
    if (!isFinite(outVari[i]) || !isFinite(outPitch[i])) badF = true;
    if (Math.abs(outVari[i]) > maxV) maxV = Math.abs(outVari[i]);
    if (Math.abs(outPitch[i]) > maxP) maxP = Math.abs(outPitch[i]);
  }
  ok(!badF && maxV > 0.4 && maxV < 0.6 && maxP > 0.35 && maxP < 0.65, `resampleRamp estável e sem distorção (vari=${maxV.toFixed(2)}, wsola=${maxP.toFixed(2)})`);
}

// ---------- animações de texto (entrada/saída, loops, por palavra, presets e i18n) ----------
{
  const toks = tokenizeWords('Hello world\nagain!');
  const wds = toks.filter(t => t.wordIdx >= 0);
  ok(wds.length === 3 && wds[0].text === 'Hello' && wds[2].text === 'again!', 'tokenizeWords preserva palavras e quebras de linha');

  const tw = mk('text', { dur: 3, text: 'one two three' });
  tw.words = [['one', 0.1, 0.6], ['two', 0.8, 1.5], ['three', 1.6, 2.8]];
  const wh = wordTimings(tw, ['one', 'two', 'three']);
  near(wh[0][0], 0.1, 1e-6, 'wordTimings usa início exato do Whisper');
  near(wh[2][1], 2.8, 1e-6, 'wordTimings usa fim exato do Whisper');

  const te = mk('text', { dur: 4, text: 'a superlongword' });
  const ev = wordTimings(te, ['a', 'superlongword']);
  ok(ev[1][1] - ev[1][0] > ev[0][1] - ev[0][0], 'wordTimings sem Whisper dá mais tempo à palavra maior');
  near(ev[0][0], 0, 1e-6, 'wordTimings começa em 0');
  near(ev[1][1], 4, 1e-6, 'wordTimings termina na duração do clipe');

  const tPlain = mk('text');
  ok(textSplitMode(tPlain) === 'none' && !hasTextAnim(tPlain), 'texto simples não cria spans extras');
  tPlain.p.wdAnim = 'pop';
  ok(textSplitMode(tPlain) === 'word' && hasTextAnim(tPlain), 'animação por palavra usa divisão por palavra');
  tPlain.p.txLoop = 'wave';
  ok(textSplitMode(tPlain) === 'char', 'loop por letra promove divisão para char');

  const p0 = unitIO('charPop', 0, true, 0, 5), p1 = unitIO('charPop', 1, true, 4, 5);
  ok(p0.op === 0 && p1.op === 1 && p1.s === 1, 'charPop começa invisível e termina assentado');
  const pOut = unitIO('wordRise', 1, false, 0, 3);
  ok(pOut.op === 0 && pOut.dy > 0, 'wordRise na saída some descendo');
  const trk0 = wholeIO('tracking', 0, true), trk1 = wholeIO('tracking', 1, true);
  ok(trk0.lsEm > 0.3 && trk1.lsEm === 0 && trk1.op === 1, 'tracking abre e assenta no espaçamento normal');

  const lp1 = textLoopAt('float', 0.5, 1, 1), lp2 = textLoopAt('float', 0.5, 1, 1);
  near(lp1.dy, lp2.dy, 1e-9, 'loop float é determinístico');
  ok(Math.abs(charLoopAt('wave', 0.25, 1, 1, 0).dy - charLoopAt('wave', 0.25, 1, 1, 2).dy) > 1e-3, 'loop wave defasa letras vizinhas');

  const wpPill = wordPoseAt('pill', 1.0, 0.8, 1.5, 1, '#ffffff', '#875bff');
  ok(wpPill.bg === '#875bff' && wpPill.color === '#ffffff', 'pill aplica fundo e cor na palavra ativa');
  const wpSingleOff = wordPoseAt('single', 0.2, 0.8, 1.5, 1, '#ffd23f', '#875bff');
  const wpSingleOn = wordPoseAt('single', 1.0, 0.8, 1.5, 1, '#ffd23f', '#875bff');
  ok(!wpSingleOff.show && wpSingleOn.show, 'single mostra apenas a palavra ativa');
  const wpKarPast = wordPoseAt('karaoke', 2.0, 0.8, 1.5, 1, '#ffd23f', '#875bff');
  ok(wpKarPast.color === '#ffd23f', 'karaoke mantém palavras já faladas destacadas');

  for (const [p, v] of [['txLoop', 'wave'], ['txLoopS', 1.5], ['txLoopA', 1.2], ['wdAnim', 'pill'], ['wdCol', '#ffd23f'], ['wdBg', '#875bff'], ['wdS', 1.2]] as const) {
    checkProp('text', p, v);
  }
  for (const label of [...Object.values(PRESETS), ...Object.values(TEXT_LOOPS), ...Object.values(WORD_ANIMS), ...Object.values(TEXT_COMBOS).map(c => c.label)]) {
    if (label) ok(label in PT, `tradução PT presente para animação de texto "${label}"`);
  }
  // fluxo óptico (MED-012, propriedade optFlow, traduções PT)
  ok('MED-012' in CATALOG && 'MED-012' in ERR_PT, 'MED-012 presente no catálogo e na tradução');
  checkProp('video', 'optFlow', true);
  for (const k of ['Optical flow (0.5x)', 'Optical flow', 'Build optical flow', 'Optical flow ready', 'Extracted frames', 'Recovery backups', 'Log files', 'Clear all caches', 'Bevel', 'Side color']) ok(k in PT, `tradução PT presente para "${k}"`);
  ok(PT_RULES.some(([re]) => re.test('Generating optical flow… 42%')), 'regra de tradução do andamento de fluxo óptico presente');
}

// ---------- extrusão 3D real (mesh3d: contornos, furos, triangulação, chanfro e projeção) ----------
{
  // 1. Anel sintético (como letra "O"): Marching Squares deve achar 1 contorno externo e 1 furo interno
  const W = 120, H = 120, cx = 60, cy = 60, rOut = 45, rIn = 22;
  const alpha = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
    alpha[y * W + x] = d <= rOut && d >= rIn ? 255 : 0;
  }
  const ringLoops = extractContours(alpha, W, H, 128, 0.4);
  const ringGroups = groupContours(ringLoops);
  ok(ringGroups.length === 1 && ringGroups[0].holes.length === 1, `Marching Squares detecta anel com 1 externo e 1 furo (got ${ringGroups.length} grupos, ${ringGroups[0]?.holes.length} furos)`);
  ok(signedArea(ringGroups[0].outer) < 0 && signedArea(ringGroups[0].holes[0]) > 0, 'orientação: externo CCW (<0) e furo CW (>0)');

  // 2. Triangulação do anel com furo: soma das áreas dos triângulos bate com π(R² - r²)
  const triRing = triangulateGroup(ringGroups[0]);
  let triArea = 0;
  for (let i = 0; i < triRing.tris.length; i += 3) {
    const a = triRing.pts[triRing.tris[i]], b = triRing.pts[triRing.tris[i + 1]], c = triRing.pts[triRing.tris[i + 2]];
    const cr = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    ok(cr <= 1e-6, 'todos os triângulos da tampa têm orientação CCW consistente');
    triArea += -cr * 0.5;
  }
  const expectedRingArea = Math.PI * (rOut * rOut - rIn * rIn);
  ok(Math.abs(triArea - expectedRingArea) / expectedRingArea < 0.04, `área triangulada do anel bate com a analítica (${triArea.toFixed(1)} vs ${expectedRingArea.toFixed(1)})`);

  // 3. Estrela côncava + malha extrudada com e sem chanfro
  const star = mk('star', { w: 200, h: 200, th: 40, thBev: 4 });
  const starLoops = shapeContours(star, 200, 200);
  const meshFlat = buildExtrudedMesh(starLoops, { x0: -100, y0: -100, w: 200, h: 200 }, 40, 0);
  const meshBev = buildExtrudedMesh(starLoops, { x0: -100, y0: -100, w: 200, h: 200 }, 40, 4);
  ok(meshFlat.indices.length > 0 && meshBev.indices.length > meshFlat.indices.length, 'malha com chanfro gera anéis extras de bisel');

  // todas as normais são unitárias e há vértices nas 3 partes (frente=0, lateral=1, traseira=2)
  const parts = new Set<number>();
  let badNrm = false;
  for (let i = 0; i < meshBev.verts.length; i += VERT_STRIDE) {
    const nx = meshBev.verts[i + 3], ny = meshBev.verts[i + 4], nz = meshBev.verts[i + 5];
    if (Math.abs(Math.hypot(nx, ny, nz) - 1) > 1e-3) badNrm = true;
    parts.add(meshBev.verts[i + 8]);
  }
  ok(!badNrm, 'todas as normais da malha 3D têm norma 1');
  ok(parts.has(0) && parts.has(1) && parts.has(2), 'malha contém frente, laterais/chanfro e tampa traseira');

  // 4. Projeção buildMVP bate exatamente com a câmera CSS (perspective + perspective-origin)
  const FW = 1920, FH = 1080, pp = 1400, ox = 960, oy = 540, th = 50;
  // ponto local na face frontal (40, -30, +th/2), movido para (1100, 480, -120) com escala 1.25
  const m = {
    m11: 1.25, m12: 0, m13: 0, m14: 0,
    m21: 0, m22: 1.25, m23: 0, m24: 0,
    m31: 0, m32: 0, m33: 1.25, m34: 0,
    m41: 1100, m42: 480, m43: -120, m44: 1,
  };
  const { mvp } = buildMVP(FW, FH, pp, ox, oy, m);
  const lx = 40, ly = -30, lz = th / 2;
  const cxClip = mvp[0] * lx + mvp[4] * ly + mvp[8] * lz + mvp[12];
  const cyClip = mvp[1] * lx + mvp[5] * ly + mvp[9] * lz + mvp[13];
  const cwClip = mvp[3] * lx + mvp[7] * ly + mvp[11] * lz + mvp[15];
  const sxGL = (cxClip / cwClip + 1) * (FW / 2);
  const syGL = (1 - cyClip / cwClip) * (FH / 2);
  // referência analítica CSS perspective
  const wx = m.m41 + 1.25 * lx, wy = m.m42 + 1.25 * ly, wz = m.m43 + 1.25 * lz;
  const wCss = 1 - wz / pp;
  const sxCss = ox + (wx - ox) / wCss, syCss = oy + (wy - oy) / wCss;
  near(sxGL, sxCss, 1e-3, 'projeção X de buildMVP bate com a câmera CSS');
  near(syGL, syCss, 1e-3, 'projeção Y de buildMVP bate com a câmera CSS');

  // 5. Normalização e MCP para thBev
  checkProp('text', 'thBev', 6);
  checkProp('image', 'thC', '#223344');
  const pNorm = normProject({ clips: [mk('text', { th: 30, thBev: 99 })] });
  ok(pNorm.clips[0].p.thBev === 30, 'normProject limita thBev a 30 px');
}

// ---------- rodas de cor (Lift/Gamma/Gain) e escopos de vídeo (Rec.709) ----------
{
  // bijeção disco <-> RGB de soma zero
  for (const [px, py] of [[0, 0], [0.6, 0], [-0.4, 0.5], [-0.5, -0.7]]) {
    const [r, g, b] = wheelDiskToRgb(px, py);
    near(r + g + b, 0, 1e-9, 'wheelDiskToRgb mantém soma zero');
    const [rx, ry] = wheelRgbToDisk(r, g, b);
    near(rx, px, 1e-6, 'wheelRgbToDisk recupera px');
    near(ry, py, 1e-6, 'wheelRgbToDisk recupera py');
  }
  // identidade quando zerado
  const w0 = wheelsFrom({});
  ok(!w0.active, 'wheelsFrom inativo quando zerado');
  near(wheelEval(0.5, 0, 1, 1), 0.5, 1e-9, 'wheelEval neutro preserva 0.5');
  // Lift levanta pretos mantendo brancos; Gain escala brancos mantendo pretos; Gamma curva meios-tons
  ok(wheelEval(0, 0.2, 1, 1) > 0.19 && Math.abs(wheelEval(1, 0.2, 1, 1) - 1) < 1e-9, 'Lift levanta sombras sem mover brancos');
  ok(wheelEval(0, 0, 1, 1.5) === 0 && wheelEval(0.5, 0, 1, 1.5) > 0.74, 'Gain amplifica altas mantendo pretos em 0');
  ok(wheelEval(0.5, 0, 0.7, 1) > 0.5 && wheelEval(0, 0, 0.7, 1) === 0 && wheelEval(1, 0, 0.7, 1) === 1, 'Gamma altera meios-tons preservando extremos');
  const tbl = wheelTable(0.1, 0.85, 1.15, 65).split(' ');
  ok(tbl.length === 65 && +tbl[0] > 0.05 && +tbl[64] === 1, 'wheelTable gera 65 entradas válidas para feComponentTransfer');

  // isGraded reconhece rodas em vídeo/foto
  const v = mk('video');
  ok(!isGraded(v), 'vídeo sem grade não ativa isGraded');
  v.p.wHr = 0.25;
  ok(isGraded(v), 'vídeo com roda Gain ativa isGraded');

  // MCP e normalização
  for (const type of ['video', 'image', 'fx']) checkProp(type, 'wMr', 0.4);
  const pWh = normProject({ clips: [mk('fx', { wLr: 5, wHy: -3 })] });
  ok(pWh.clips[0].p.wLr === 1 && pWh.clips[0].p.wHy === -1, 'normProject limita rodas em [-1, 1]');

  // Escopos Rec.709: cinza neutro -> Cb=0, Cr=0; alvos 75% nos quadrantes corretos; histograma BGRA
  const [yg, cbg, crg] = rec709YCbCr(0.5, 0.5, 0.5);
  near(yg, 0.5, 1e-6, 'cinza neutro tem Y=0.5');
  near(cbg, 0, 1e-6, 'cinza neutro tem Cb=0');
  near(crg, 0, 1e-6, 'cinza neutro tem Cr=0');
  const tR = SCOPE_TARGETS.find(x => x.label === 'R')!;
  ok(tR.cr > 0.3 && tR.cb < 0, 'alvo R Rec.709 fica no quadrante superior esquerdo (+Cr, -Cb)');
  const bgra = new Uint8Array([0, 0, 255, 255, 255, 0, 0, 255]); // 1 pixel vermelho + 1 pixel azul
  const hist = computeHistogram(bgra, 2, 1);
  ok(hist.R[255] === 1 && hist.B[255] === 1 && hist.G[0] === 2, 'computeHistogram lê ordem BGRA corretamente');

  for (const k of ['Color wheels', 'Midtones', 'Reset wheels', 'Scopes', 'Video Scopes', 'Quad', 'Parade', 'Over preview', 'Source', 'Entire project', 'No speech was detected in this project']) {
    ok(k in PT, `tradução PT presente para "${k}"`);
  }
  ok(PT_RULES.some(([re]) => re.test('Entire project (4 clips)')), 'regra PT para projeto inteiro no Whisper');
  ok(PT_RULES.some(([re]) => re.test('File 2 of 4 · Transcribing locally')), 'regra PT para andamento de múltiplos arquivos no Whisper');

  // Whisper no projeto inteiro: mapeia múltiplos cortes do mesmo arquivo + rampa + sem sobreposição
  const c1 = mk('video', { start: 0, dur: 2 }); c1.srcIn = 1; c1.speed = 2;
  const c2 = mk('audio', { start: 2, dur: 3 }); c2.srcIn = 10;
  const rawW1 = [
    { text: 'skip', start: 0.2, end: 0.6 },
    { text: 'Hello', start: 1.0, end: 1.5 },
    { text: 'world.', start: 1.6, end: 2.2 },
    { text: 'after', start: 6.0, end: 6.4 },
  ];
  const rawW2 = [
    { text: 'Second', start: 10.2, end: 10.7 },
    { text: 'clip', start: 10.8, end: 11.3 },
  ];
  const mapped1 = mapClipWords(c1, rawW1);
  ok(mapped1.length === 2 && mapped1[0].text === 'Hello' && mapped1[1].text === 'world.', 'mapClipWords filtra [srcIn, srcEnd]');
  near(mapped1[0].a, 0, 1e-6, 'mapClipWords aplica srcIn');
  near(mapped1[0].b, 0.25, 1e-6, 'mapClipWords aplica speed 2x');
  const mappedAll = [...mapped1, ...mapClipWords(c2, rawW2)];
  const grouped = groupCaptionWords(mappedAll, 1920, 1080, 30);
  ok(grouped.length === 2, `groupCaptionWords separa frases entre cortes (got ${grouped.length})`);
  ok(grouped[0].p.text === 'Hello world.' && grouped[1].p.text === 'Second clip', 'groupCaptionWords preserva texto das duas frases');
  ok(grouped[0].name === 'Hello world.' && grouped[1].name === 'Second clip', 'nome do clipe de legenda acompanha o texto');
  ok(grouped[0].start + grouped[0].dur <= grouped[1].start + 1e-6, 'groupCaptionWords nunca sobrepõe legendas na pista');
  ok(captionClipName('  Olá\nmundo  ') === 'Olá mundo', 'captionClipName normaliza espaços e quebras');
  ok(captionClipName('a'.repeat(80)).endsWith('…') && captionClipName('a'.repeat(80)).length <= 48, 'captionClipName trunca textos longos');
}

// ---------- Fases 1-4: canais de áudio, crossfades, freeze, corner pin, track matte, texto em caminho, repetidor, procedural e .avntk ----------
{
  // Canais de áudio (stereo / mono / left / right)
  ok(Object.keys(CH_MODES).length === 4, '4 modos de canal de áudio');
  ok(channelPanFilter('') === '', 'estéreo não aplica filtro pan');
  ok(channelPanFilter('mono').startsWith(',pan=stereo|') && channelPanFilter('mono').includes('0.5*c0+0.5*c1'), 'collapse to mono soma L+R em ambos os canais');
  ok(channelPanFilter('left').includes('c0=c0|c1=c0'), 'left as mono duplica o canal esquerdo');
  ok(channelPanFilter('right').includes('c0=c1|c1=c1'), 'right as mono duplica o canal direito');

  // Auto micro-crossfade (encostados) e crossfade real equal-power (sobrepostos)
  const a1 = mk('audio', { start: 0, dur: 2, track: 0 });
  const a2 = mk('audio', { start: 2, dur: 2, track: 0 });
  const pTouch = normProject({ W: 1920, H: 1080, fps: 30, tracks: 1, atracks: 1, clips: [a1, a2] });
  const cf1 = audioCrossfades(pTouch, pTouch.clips[0]), cf2 = audioCrossfades(pTouch, pTouch.clips[1]);
  near(cf1.outDur, MICRO_FADE, 1e-6, 'clipes de áudio encostados ganham micro-fade na saída');
  near(cf2.inDur, MICRO_FADE, 1e-6, 'clipes de áudio encostados ganham micro-fade na entrada');
  ok(!cf1.outEq && !cf2.inEq, 'micro-fade sinalizado como linear (não equal-power)');

  const o1 = mk('audio', { start: 0, dur: 3, track: 0 });
  const o2 = mk('audio', { start: 2, dur: 3, track: 0 });
  const pOv = normProject({ W: 1920, H: 1080, fps: 30, tracks: 1, atracks: 1, clips: [o1, o2] });
  const ocf1 = audioCrossfades(pOv, pOv.clips[0]), ocf2 = audioCrossfades(pOv, pOv.clips[1]);
  near(ocf1.outDur, 1, 1e-3, 'sobreposição de 1s gera crossfade de saída de 1s');
  near(ocf2.inDur, 1, 1e-3, 'sobreposição de 1s gera crossfade de entrada de 1s');
  ok(ocf1.outEq && ocf2.inEq, 'sobreposição real usa curva equal-power');
  // no ponto médio da sobreposição (t=2.5 -> lt1=2.5, lt2=0.5), soma dos quadrados = 1 (potência constante)
  const g1 = crossfadeGain(ocf1, 2.5, 3), g2 = crossfadeGain(ocf2, 0.5, 3);
  near(g1 * g1 + g2 * g2, 1, 1e-3, 'crossfade equal-power mantém potência constante no meio');

  // Freeze frame
  const frz = mk('video', { start: 0, dur: 5, freeze: true, freezeT: 1.75 });
  near(srcAt(frz, 0), 1.75, 1e-6, 'freeze segura freezeT em lt=0');
  near(srcAt(frz, 4.9), 1.75, 1e-6, 'freeze segura freezeT em lt=4.9');

  // Corner Pin (homografia projetiva exata de 4 cantos)
  const pc = mk('image', { w: 400, h: 300, cpTLx: 10, cpTLy: 5, cpTRx: -8, cpTRy: 12, cpBRx: 6, cpBRy: -10, cpBLx: -15, cpBLy: -4 });
  ok(hasPin(pc), 'hasPin detecta cantos deslocados');
  const dst = pinCorners(400, 300, pc.p);
  const m = cornerPinMatrix(400, 300, dst)!;
  ok(Array.isArray(m) && m.length === 16, 'cornerPinMatrix devolve matriz 4×4');
  const srcPts: [number, number][] = [[0, 0], [400, 0], [400, 300], [0, 300]];
  for (let i = 0; i < 4; i++) {
    const [ox, oy] = applyPinMatrix(m, srcPts[i][0], srcPts[i][1]);
    near(ox, dst[i][0], 1e-3, `cornerPin canto ${i} X exato`);
    near(oy, dst[i][1], 1e-3, `cornerPin canto ${i} Y exato`);
  }
  ok(cornerPinCSS(400, 300, pc.p).startsWith('matrix3d('), 'cornerPinCSS gera matrix3d');
  ok(cornerPinCSS(400, 300, mk('image').p) === '', 'cornerPinCSS vazio quando identidade');

  // Texto em caminho
  ok(textPathD('arc', 600, 300, 50, false).includes('Q '), 'textPathD arc gera curva quadrática');
  ok(textPathD('circle', 400, 400, 0, false).includes('A '), 'textPathD circle gera arcos circulares');
  ok(textPathD('wave', 600, 300, 60, false).includes('C '), 'textPathD wave gera curva cúbica');
  ok(textPathD('arc', 600, 300, 50, true) !== textPathD('arc', 600, 300, 50, false), 'textPathD flip inverte direção');

  // Repetidor de formas
  const row = repeaterSteps(5, 100, 0, 0, 1, 0.2);
  ok(row.length === 4, 'repeaterSteps devolve N-1 cópias');
  near(row[0].m[4], 100, 1e-6, 'cópia 1 desloca 100px em X');
  near(row[3].m[4], 400, 1e-6, 'cópia 4 desloca 400px em X');
  near(row[3].op, 0.2, 1e-6, 'última cópia atinge end opacity');
  const ring = repeaterSteps(5, 0, 0, 90, 1, 1);
  near(ring[0].m[0], 0, 1e-6, 'rotação de 90° em cópia 1');
  near(ring[0].m[1], 1, 1e-6, 'seno de 90° em cópia 1');

  // Animação procedural (comportamentos + parser seguro de expressões)
  const items: ProcItem[] = [
    { id: '1', kind: 'float', speed: 1, amp: 50, phase: 0, axis: 'y' },
    { id: '2', kind: 'spin', speed: 0.5, amp: 1, phase: 0 },
    { id: '3', kind: 'pulse', speed: 1, amp: 20, phase: 0 },
    { id: '4', kind: 'wiggle', speed: 2, amp: 30, phase: 0, axis: 'both', seed: 9 },
  ];
  const dA = evalProc(items, 0.25), dB = evalProc(items, 0.25);
  near(dA.dy, dB.dy, 1e-9, 'evalProc é determinístico');
  near(dA.drot, 45, 1e-6, 'spin 0.5 Hz em 0.25s gira 45°');
  near(dA.scaleMul, 1.2, 1e-6, 'pulse 20% em 1/4 de ciclo dá escala 1.2');
  ok(Object.keys(PROC_KINDS).length === 9, '9 comportamentos procedurais disponíveis');
  ok(normProc([{ kind: 'orbit', speed: 1, amp: 50 }, { kind: 'bad' }])?.length === 1, 'normProc filtra tipos inválidos');

  const env = { t: 0.5, T: 2.5, dur: 4, fps: 30, val: 100, p: 0.125, w: 1920, h: 1080 };
  ok(checkExpr('val + sin(t * PI) * 50') === null, 'expressão válida passa em checkExpr');
  ok(checkExpr('eval("1")') !== null, 'checkExpr rejeita função desconhecida/eval');
  ok(checkExpr('window.location') !== null, 'checkExpr rejeita variáveis fora do ambiente');
  near(evalExpr('val + sin(t * PI) * 50', env), 150, 1e-6, 'evalExpr calcula sin(0.5*PI)*50 + 100 = 150');
  near(evalExpr('2 ^ 3 ^ 2', env), 512, 1e-6, 'potência é associativa à direita');
  near(evalExpr('t > 0.2 ? 10 : 20', env), 10, 1e-6, 'operador ternário funciona');
  near(evalExpr('clamp(val * 2, 0, 150)', env), 150, 1e-6, 'clamp funciona');
  near(evalExpr('mix(0, 100, p)', env), 12.5, 1e-6, 'mix funciona');
  near(evalExpr('wiggle(3, 25)', env), evalExpr('wiggle(3, 25)', env), 1e-9, 'wiggle em expressão é determinístico');
  ok(normExpr({ x: 'val + 10', badProp: '1' })?.x === 'val + 10' && !normExpr({ x: 'val + 10', badProp: '1' })?.badProp, 'normExpr limpa propriedades inválidas');

  // Empacotamento .avntk e busca recursiva para relink
  ok(isAvntk('demo.avntk') && !isAvntk('demo.json'), 'isAvntk reconhece extensão .avntk');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'avntk-test-'));
  try {
    const f1 = path.join(tmpDir, 'a', 'clip.mp4'), f2 = path.join(tmpDir, 'b', 'clip.mp4'), lutF = path.join(tmpDir, 'look.cube');
    fs.mkdirSync(path.dirname(f1), { recursive: true }); fs.mkdirSync(path.dirname(f2), { recursive: true });
    fs.writeFileSync(f1, 'v1'); fs.writeFileSync(f2, 'v2'); fs.writeFileSync(lutF, 'LUT');
    const rawP = {
      W: 1920, H: 1080, fps: 30, clips: [],
      media: { m1: { kind: 'video', name: 'clip.mp4', path: f1 }, m2: { kind: 'video', name: 'clip.mp4', path: f2 }, m3: { kind: 'image', name: 'gone.png', path: path.join(tmpDir, 'gone.png') } },
      luts: { l1: { name: 'look.cube', path: lutF } },
      fonts: [],
    };
    const plan = rewriteForPackage(rawP);
    ok(plan.assets.length === 3 && plan.missing.length === 1, 'rewriteForPackage separa existentes e ausentes');
    ok(plan.json.media.m1.path !== plan.json.media.m2.path, 'rewriteForPackage evita colisão de nomes iguais em pastas diferentes');
    ok(plan.json.media.m1.path.startsWith('assets/media/') && plan.json.luts.l1.path.startsWith('assets/luts/'), 'caminhos relativos em assets/...');
    const res = resolvePackaged(plan.json, '/tmp/unpacked');
    ok(res.media.m1.path === path.resolve('/tmp/unpacked', plan.json.media.m1.path), 'resolvePackaged reconstrói caminhos absolutos');
    const found = walkFolderForNames(tmpDir, ['clip.mp4', 'LOOK.CUBE', 'missing.mov']);
    ok(!!found['clip.mp4'] && found['look.cube'] === lutF && !found['missing.mov'], 'walkFolderForNames acha arquivos recursivamente (case-insensitive)');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // Conferência MCP, normalização (tmTrack/repOrder/migração tmSrc) e traduções PT
  const pTmMig = normProject({
    W: 1920, H: 1080, fps: 30, tracks: 3, atracks: 1,
    clips: [
      Object.assign(mk('video', { track: 0 }), { id: 'v_base', p: { ...mk('video').p, tmSrc: 'v_mat', tmMode: 'alpha' } }),
      Object.assign(mk('rect', { track: 2, repN: 5, repOrder: 'front' }), { id: 'v_mat' }),
    ],
  });
  ok(pTmMig.clips[0].p.tmTrack === 2 && !('tmSrc' in pTmMig.clips[0].p), 'normProject migra tmSrc legado para índice da pista tmTrack');
  ok(pTmMig.clips[1].p.repOrder === 'front', 'normProject preserva repOrder front');
  ok(normProject({ clips: [mk('rect', { repOrder: 'invalid' as any })] }).clips[0].p.repOrder === 'behind', 'normProject normaliza repOrder inválido para behind');

  for (const [type, p, v] of [
    ['video', 'chMode', 'mono'], ['video', 'freeze', true], ['video', 'sw', 8],
    ['video', 'cpTLx', 15], ['video', 'tmTrack', 1], ['video', 'tmMode', 'lumaInv'],
    ['fx', 'disp', 40], ['fx', 'rip', 20], ['fx', 'bulge', 0.5], ['fx', 'swirl', -0.4], ['fx', 'gDisp', 60],
    ['text', 'tPath', 'arc'], ['text', 'tPathOff', 25], ['rect', 'repN', 8], ['rect', 'repRot', 45], ['rect', 'repOrder', 'front'],
  ] as const) {
    checkProp(type, p, v);
  }
  for (const k of ['Freeze frame', 'Extend frame', 'Reverse', 'Upscale 2×', 'Match fill color', 'Corner pin', 'Show pins', 'Track matte', 'Matte track', 'Turbulent displace', 'Text path', 'Repeater', 'Order', 'Behind', 'In front', 'Procedural animation', 'Package Project (.avntk)…', 'Relink Missing Media…']) {
    ok(k in PT, `tradução PT presente para "${k}"`);
  }

  // Conferência do MCP enxuto: expõe as 16 funções sem inflar tokens
  const clipAct = TOOLS.find(t => t.name === 'clip_action')!;
  ok(!!clipAct, 'ferramenta compacta clip_action registrada no MCP');
  checkArgs(clipAct.inputSchema, { action: 'freeze', id: 'c1', at: 1.5, dur: 2 });
  checkArgs(clipAct.inputSchema, { action: 'extend', id: 'c1', dur: 3 });
  checkArgs(clipAct.inputSchema, { action: 'reverse', id: 'c1' });
  checkArgs(clipAct.inputSchema, { action: 'upscale', id: 'c1', factor: 4 });
  checkArgs(clipAct.inputSchema, { action: 'relink', path: '/tmp/media' });
  checkArgs(clipAct.inputSchema, { action: 'relink', id: 'm1', path: '/tmp/clip.mp4' });
  const addTool = TOOLS.find(t => t.name === 'add_clips')!;
  checkArgs(addTool.inputSchema, {
    clips: [{
      type: 'text', start: 0, text_path: 'M 0 100 Q 200 0 400 100',
      proc: [{ kind: 'float', speed: 1, amp: 20, axis: 'y' }],
      expr: { x: 'val + sin(t * 4) * 30' },
    }],
  });
  const mcpBytes = JSON.stringify(TOOLS).length + INSTRUCTIONS.length;
  ok(mcpBytes < 36000, `esquema MCP enxuto abaixo de 36 KB (${mcpBytes} bytes)`);
}

// ---------- painel de efeitos sonoros (SFX: provedores, WAV embutido, cache e biblioteca offline) ----------
async function checkSfx() {
  ok(isAllowedSfxUrl('builtin:whoosh_fast'), 'URL builtin válida aceita');
  ok(isAllowedSfxUrl('https://upload.wikimedia.org/wikipedia/commons/a/ab/Beep.ogg'), 'Wikimedia HTTPS aceito');
  ok(isAllowedSfxUrl('https://ia801504.us.archive.org/23/items/demo/hit.wav'), 'subdomínio archive.org aceito');
  ok(isAllowedSfxUrl('https://cdn.freesound.org/previews/12/12345_hq.mp3'), 'Freesound CDN aceito');
  ok(!isAllowedSfxUrl('http://archive.org/download/x/y.mp3'), 'HTTP sem TLS recusado');
  ok(!isAllowedSfxUrl('https://evil.example.com/a.mp3'), 'domínio externo arbitrário recusado');
  ok(!isAllowedSfxUrl('builtin:does_not_exist'), 'builtin inexistente recusado');

  const allCur = searchCurated('', '');
  ok(allCur.length >= 20, `pacote CC0 embutido tem pelo menos 20 sons (got ${allCur.length})`);
  const whooshes = searchCurated('whoosh', 'whoosh');
  ok(whooshes.length >= 3 && whooshes.every(i => i.cc0 && i.source === 'curated'), 'busca em categoria whoosh devolve itens CC0');

  // parsers dos provedores online
  const commons = parseCommonsResponse({
    query: {
      pages: {
        '101': { pageid: 101, title: 'File:Door_knock.ogg', imageinfo: [{ url: 'https://upload.wikimedia.org/wikipedia/commons/1/11/Door_knock.ogg', mime: 'application/ogg', duration: 1.4, extmetadata: { LicenseShortName: { value: 'CC0' }, Artist: { value: '<a>Ana</a>' } } }] },
        '102': { pageid: 102, title: 'File:Long_talk.ogg', imageinfo: [{ url: 'https://upload.wikimedia.org/wikipedia/commons/2/22/Long_talk.ogg', mime: 'application/ogg', duration: 420, extmetadata: { LicenseShortName: { value: 'CC0' } } }] },
        '103': { pageid: 103, title: 'File:Bell.wav', imageinfo: [{ url: 'https://upload.wikimedia.org/wikipedia/commons/3/33/Bell.wav', mime: 'audio/wav', duration: 2.1, extmetadata: { LicenseShortName: { value: 'CC BY 4.0' }, Artist: { value: 'Joao' } } }] },
      },
    },
  }, 'foley', true);
  ok(commons.length === 1 && commons[0].title === 'Door knock' && commons[0].author === 'Ana' && commons[0].cc0, 'parseCommonsResponse filtra CC0 e ignora gravações longas');

  const picked = pickArchiveAudioFile([
    { name: 'podcast_full.mp3', length: '12:30', size: 5000000 },
    { name: 'laser_shot.wav', length: '1.2', size: 120000 },
    { name: 'laser_shot.ogg', length: '1.2', size: 22000 },
  ]);
  ok(!!picked && picked.name === 'laser_shot.wav' && picked.ext === 'wav', 'pickArchiveAudioFile escolhe WAV curto e ignora áudio longo');

  const fsItems = parseFreesoundResponse({
    results: [{ id: 99, name: 'SciFi_Whoosh.wav', duration: 1.35, tags: ['whoosh', 'scifi'], license: 'http://creativecommons.org/publicdomain/zero/1.0/', username: 'sfxmaker', previews: { 'preview-hq-mp3': 'https://cdn.freesound.org/previews/0/99_hq.mp3' } }],
  }, 'whoosh');
  ok(fsItems.length === 1 && fsItems[0].cc0 && fsItems[0].license === 'CC0' && fsItems[0].ext === 'mp3', 'parseFreesoundResponse extrai preview HQ e licença CC0');

  // fluxo completo em disco temporário: WAV sintetizado -> SfxCache -> salvar offline em SfxLibrary -> limpar cache não apaga offline
  const sfxRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'avntk-sfx-'));
  try {
    const sample = whooshes[0];
    const cached = await ensureSfxFile(sfxRoot, sample, false);
    ok(fs.existsSync(cached.path) && cached.path.startsWith(sfxCacheDir(sfxRoot)) && !cached.offline, 'prévia/uso direto grava WAV em SfxCache');
    const wavHead = fs.readFileSync(cached.path).subarray(0, 12).toString('ascii');
    ok(wavHead.startsWith('RIFF') && wavHead.endsWith('WAVE'), 'WAV embutido gera cabeçalho RIFF/WAVE válido');

    const saved = await ensureSfxFile(sfxRoot, sample, true);
    ok(saved.offline && fs.existsSync(saved.path), 'salvar offline grava em SfxLibrary');
    clearSfxCache(sfxRoot);
    ok(!fs.existsSync(cached.path) && fs.existsSync(saved.path), 'limpar SfxCache preserva a biblioteca offline');

    const offRes = await searchSfx(sfxRoot, { source: 'offline', query: 'whoosh' });
    ok(offRes.items.length === 1 && offRes.items[0].offline === true, 'busca offline encontra o som salvo');

    ok(listOfflineSfx(sfxRoot).length === 1, 'listOfflineSfx devolve item salvo');
    ok(removeOfflineSfx(sfxRoot, sample.id) && listOfflineSfx(sfxRoot).length === 0, 'removeOfflineSfx apaga da biblioteca offline');

    ok(!readSfxConfig(sfxRoot).freesoundKey, 'config SFX começa sem chave Freesound');
    writeSfxConfig(sfxRoot, { freesoundKey: 'demo-key-123' });
    ok(readSfxConfig(sfxRoot).freesoundKey === 'demo-key-123', 'writeSfxConfig persiste chave Freesound');
    writeSfxConfig(sfxRoot, { freesoundKey: '' });
    ok(!readSfxConfig(sfxRoot).freesoundKey, 'writeSfxConfig limpa chave Freesound');
  } finally {
    fs.rmSync(sfxRoot, { recursive: true, force: true });
  }

  ok('AUD-008' in CATALOG && 'AUD-008' in ERR_PT, 'AUD-008 presente no catálogo e na tradução');
  for (const k of ['Sounds', 'Sound Effects', 'Save for offline use', 'Sound effects cache', 'Freesound API key (optional)', 'CC0 only', 'Add to audio track']) {
    ok(k in PT, `tradução PT presente para "${k}"`);
  }
  ok(PT_RULES.some(([re]) => re.test('Saved for offline use: Fast Whoosh')), 'regra PT para toast de som salvo offline presente');
}

checkSfx().then(() => {
  console.log(failed ? `audio/layout checks: ${failed} failed` : 'audio/layout checks passed');
  process.exit(failed ? 1 : 0);
});
