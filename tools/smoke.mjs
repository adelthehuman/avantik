// Testa um pacote pronto como uma pessoa usaria: abre um projeto com fala, prepara o Whisper, gera legendas, acha as pausas,
// salva e exporta um vídeo, e confere se a legenda aparece na imagem. Usado pelo GitHub em cada sistema (.github/workflows/build.yml).
// Uso: node tools/smoke.mjs <programa> <pasta de saída> [pasta de dados]   (FFMPEG=/caminho usa outro ffmpeg)
// Os dados do app ficam numa pasta à parte: não mexe nos da pessoa. Na primeira vez baixa o modelo de fala (550 MB).
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const [bin, dir, data] = process.argv.slice(2).map(p => path.resolve(p)); if (!bin || !dir) { console.error('uso: node tools/smoke.mjs <programa> <pasta de saída> [pasta de dados]'); process.exit(1) }
const ud = data || path.join(dir, 'dados'), FF = process.env.FFMPEG || 'ffmpeg', PORT = 9600, LIMIT = 20 * 60e3, t0 = Date.now(); for (const d of [dir, ud]) mkdirSync(d, { recursive: true });
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s]`, ...a), wait = ms => new Promise(r => setTimeout(r, ms));
const must = (v, m) => { if (!v) throw new Error(m); log('ok  ', m) };

// 11 s do discurso de posse de Kennedy, de domínio público, que acompanha o whisper.cpp
const SPEECH = 'https://raw.githubusercontent.com/ggml-org/whisper.cpp/96ec4d9823e9d0211944172da35f9f29134af990/samples/jfk.wav', SHA = '59dfb9a4acb36fe2a2affc14bacbee2920ff435cb13cc314a08c13f66ba7860e', wav = path.join(dir, 'fala.wav');
if (!existsSync(wav)) writeFileSync(wav, Buffer.from(await (await fetch(SPEECH)).arrayBuffer()));
if (createHash('sha256').update(readFileSync(wav)).digest('hex') !== SHA) throw new Error('o som de teste não é o esperado');
const blank = path.join(dir, 'sem-legenda.json'), proj = path.join(dir, 'legenda.json');
const text = JSON.stringify({ W: 1080, H: 1080, fps: 30, bg: '#000000', tracks: 1, media: { f: { kind: 'audio', name: 'fala.wav', path: wav, dur: 11 } }, clips: [{ id: 'fala', type: 'audio', name: 'fala', media: 'f', start: 0, dur: 11, srcIn: 0, track: 0, p: {}, kf: {} }] });
writeFileSync(proj, text);

/** conversa com uma janela ou com o processo principal pelo protocolo do Chromium */
async function attach(port, pick) {
  let url; for (let i = 0; i < 240 && !url; i++) { try { url = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(pick)?.webSocketDebuggerUrl } catch { /* ainda abrindo */ } if (!url) await wait(250) } if (!url) throw new Error('o app não abriu');
  const ws = new WebSocket(url), Q = new Map(); let n = 0; await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error('sem conexão com o app')) });
  ws.onmessage = m => { const d = JSON.parse(m.data); Q.get(d.id)?.(d); Q.delete(d.id) }; const send = (method, params) => new Promise(r => { Q.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })) });
  return { send, ev: async expression => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, includeCommandLineAPI: true }); if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || 'erro na página'); return r.result?.result?.value } };
}
const app = spawn(bin, [`--inspect=${PORT + 1}`, `--remote-debugging-port=${PORT}`, `--user-data-dir=${ud}`], { env: { ...process.env, EDITOR_TEST: '1' }, stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32' });
let out = ''; for (const s of [app.stdout, app.stderr]) s.on('data', d => { out = (out + d).slice(-4000) });
let page, main; const stop = async () => { await Promise.race([main?.ev("process.mainModule.require('electron').app.exit(0)").catch(() => { }), wait(2000)]);
  // o AppImage abre o app num processo filho: fecha o grupo inteiro, ou o teste nunca acaba
  try { if (process.platform === 'win32') app.kill('SIGKILL'); else process.kill(-app.pid, 'SIGKILL') } catch { /* já tinha saído */ }
};
const guard = setTimeout(async () => { console.error('passou do tempo\n' + out); await stop(); process.exit(1) }, LIMIT);
try {
  page = await attach(PORT, t => /editor\.html/.test(t.url)); main = await attach(PORT + 1, () => true); await wait(1500);
  const js = f => page.ev(`(${f})()`), menu = c => main.ev(`process.mainModule.require('electron').BrowserWindow.getAllWindows()[0].webContents.send('menu', '${c}')`);
  const button = async label => { if (!await page.ev(`(() => { const b = [...document.querySelectorAll('#dlg.on button')].find(b => b.textContent.trim() === '${label}'); b?.click(); return !!b })()`)) throw new Error('sem o botão ' + label) };
  /** espera, e para na hora se o app mostrar um erro */
  const until = async (what, f, s) => {
    for (const end = Date.now() + s * 1e3; Date.now() < end; await wait(300)) { const bad = await js(() => document.querySelector('#err.on, #errtoast.on')?.innerText); if (bad) throw new Error('o app mostrou um erro: ' + bad); if (await js(f)) return log('ok  ', what) }
    throw new Error(`não aconteceu: ${what}. Na tela: ${await js(() => document.querySelector('#dlg.on')?.innerText)}`);
  };
  await main.ev(`process.mainModule.require('electron').app.emit('open-file', { preventDefault() {} }, ${JSON.stringify(proj)})`);
  await until('abriu o projeto', () => document.querySelectorAll('.tc').length === 1, 30);

  await js(() => document.querySelector('#bwhis').click()); await until('janela de legendas', () => !!document.querySelector('#dlg.on select'), 10);
  await js(() => { const s = [...document.querySelectorAll('#dlg.on select')].find(q => [...q.options].some(o => o.value === 'en')); s.value = 'en' }); await button('Generate'); await wait(1500);
  if (await js(() => /Set up local Whisper/.test(document.querySelector('#dlg.on')?.innerText || ''))) { log('preparando o Whisper'); await button('Set up Whisper') }
  let last = ''; const tell = setInterval(async () => { const s = (await js(() => document.querySelector('#dlg.on p')?.textContent).catch(() => '')) || ''; const k = s.replace(/[\d.,]+/g, ''); if (k && k !== last) { last = k; log('    ', s.slice(0, 120)) } }, 1000);
  try { await until('gerou as legendas', () => document.querySelectorAll('.tc').length > 1, 18 * 60) } finally { clearInterval(tell) }

  await js(() => { if (document.querySelector('#script').offsetParent === null) document.querySelector('#bscript').click() }); await until('Transcript mostra a fala', () => document.querySelectorAll('#scrl .w').length > 15, 60);
  must(await js(() => document.querySelectorAll('#scrl .pz').length) > 0, 'Transcript mostra as pausas');
  const voice = existsSync(path.join(ud, 'Voice')) && readdirSync(path.join(ud, 'Voice')).some(f => f.endsWith('.voz.flac')); must(voice, 'ouviu a voz isolada'); // sem ela as legendas saem do som original, e só o registro conta o motivo
  const shot = await page.send('Page.captureScreenshot', {}); if (shot.result?.data) writeFileSync(path.join(dir, 'tela.png'), Buffer.from(shot.result.data, 'base64'));
  await menu('save'); for (let i = 0; i < 50 && !/"text"/.test(readFileSync(proj, 'utf8')); i++) await wait(200);
} catch (e) {
  console.error(out); const L = path.join(ud, 'Logs'); if (existsSync(L)) for (const f of readdirSync(L)) console.error(`--- ${f}\n${readFileSync(path.join(L, f), 'utf8').slice(-6000)}`); // o motivo de verdade fica no registro do app
  throw e;
} finally { clearTimeout(guard); await stop() }

const P = JSON.parse(readFileSync(proj, 'utf8')), caps = P.clips.filter(c => c.type === 'text').sort((a, b) => a.start - b.start); must(caps.length > 1, `salvou ${caps.length} legendas`);
for (const c of caps) log('    ', c.start.toFixed(2), (c.start + c.dur).toFixed(2), JSON.stringify(c.p.text));
must(/fellow americans.*your country can do for you.*you can do for your country/i.test(caps.map(c => c.p.text).join(' ').replace(/[^\w ]+/g, ' ').replace(/ +/g, ' ')), 'o texto é o que foi dito');
must(caps.every((c, i) => c.start >= 0 && c.start + c.dur <= 11.1 && c.dur > .1 && (!i || c.start >= caps[i - 1].start + caps[i - 1].dur - .04)), 'os tempos estão em ordem e dentro da fala');

writeFileSync(blank, JSON.stringify({ ...P, clips: P.clips.filter(c => c.type !== 'text') }));
// exporta com e sem legenda, e compara os pontos claros do mesmo quadro
const mid = caps[0].start + caps[0].dur / 2, from = Math.max(0, mid - .25).toFixed(2), to = (mid + .25).toFixed(2);
const white = (json, name) => {
  const mp4 = path.join(dir, name + '.mp4'); execFileSync(bin, ['--render', json, mp4, '--range', `${from},${to}`, '--size', '720', '--quality', 'media', `--user-data-dir=${ud}`], { stdio: ['ignore', 'ignore', 'inherit'], timeout: 180e3 });
  execFileSync(FF, ['-nostdin', '-y', '-v', 'error', '-ss', '0.2', '-i', mp4, '-frames:v', '1', path.join(dir, name + '.png')]);
  const raw = execFileSync(FF, ['-nostdin', '-v', 'error', '-ss', '0.2', '-i', mp4, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], { maxBuffer: 1 << 26 }); return raw.filter(v => v > 180).length / raw.length;
};
const on = white(proj, 'com-legenda'), off = white(blank, 'sem-legenda'); log('pontos claros com e sem legenda:', (on * 100).toFixed(2) + '%', (off * 100).toFixed(2) + '%');
must(on > .003 && off < .0005, 'a legenda aparece no vídeo exportado'); log('tudo certo'); process.exit(0);
