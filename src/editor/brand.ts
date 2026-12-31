// Painel Brand: um kit por cliente, com cores, fontes, o estilo da legenda, o logo, o encerramento e outros elementos prontos.
// Os elementos são grupos de clipes (com aninhados e sons), guardados como os presets. Os arquivos ficam na pasta do kit, nos dados do app.
import { Clip, isA, kv, levels, NEST_MAX, Project, total, trackMeta } from '../engine/model';
import type { CapStyle, Kit, KitIn, KitItem, Role } from '../library/brand';
import { adoptClips, adoptPreset, packClips, type PresetDoc } from '../library/place';
import { rulesFor } from '../mcp/spec';
import { api, showError } from './faults';

export interface BrandHost {
  P(): Project; whole(): Project; t(): number; picks(): Clip[]; depth(): number; locked(c: Clip): boolean; esc(s: string): string; toast(s: string): void;
  dialog(title: string, body: (Node | string)[], btns: [string, () => void, boolean?][]): void; closeDlg(): void; ask(title: string, current: string, hint: string, ok?: string): Promise<string | null>;
  /** põe um grupo de clipes na frente de tudo naquele trecho, em pistas livres */ stack(L: Clip[]): void;
  /** carrega a mídia e as fontes que entraram */ load(mediaIds: string[]): void; /** redesenha e vira um passo do desfazer */ done(ids: string[]): void;
  using(): { file: string | null; paths: string[] }; moved(m: Record<string, string>): void;
}
const clone = <T,>(o: T): T => JSON.parse(JSON.stringify(o)), HEX = /^#[0-9a-f]{6}$/i;
/** da legenda, tudo menos o texto, o contador e o tamanho da caixa */
const NOT_STYLE = new Set(['text', 'w', 'h', 'num', 'n0', 'n1', 'nAt', 'nDur', 'nWay', 'nDec', 'nDot', 'nThou', 'nPre', 'nSuf', 'nPad', 'nEase', 'nMode', 'nBase', 'nBack', 'nMs', 'nFmt', 'nStop', 'lut', 'afps']), PX = ['size', 'ls', 'sw'];
export function styleOf(c: Clip, P: Project): CapStyle {
  const p: Record<string, any> = {}; for (const k in rulesFor('text')) if (!NOT_STYLE.has(k)) { const v = c.kf[k]?.length ? kv(c, k, c.dur / 2) : c.p[k]; if (v !== undefined) p[k] = v } return clone({ p, inA: c.inA, outA: c.outA, W: P.W, H: P.H });
}
/** veste as legendas com o estilo do kit. Num quadro de outro tamanho, posição e letras acompanham. Quem tem keyframes numa propriedade fica com eles */
export function dress(L: Clip[], s: CapStyle, P: Project) {
  const fx = P.W / s.W, fy = P.H / s.H, f = Math.min(fx, fy);
  for (const c of L) { for (const k in s.p) { if (c.kf[k]?.length || (c.parent && (k === 'x' || k === 'y'))) continue; const v = s.p[k]; c.p[k] = typeof v !== 'number' ? v : k === 'x' ? v * fx : k === 'y' ? v * fy : PX.includes(k) ? +(v * f).toFixed(2) : v } if (s.inA) c.inA = { ...s.inA }; if (s.outA) c.outA = { ...s.outA } }
}
export const captionsOf = (P: Project) => P.clips.filter(c => c.type === 'text' && !c.p.num && (trackMeta(P, c).cap || !!c.words?.length));
/** as cores mais usadas em textos e formas, da mais comum para a menos */
export function colorsOf(P: Project): string[] {
  const n = new Map<string, number>(); for (const c of [...P.clips, ...Object.values(P.nests).flatMap(q => q.clips)]) { if (isA(c) || ['image', 'video', 'nest', 'null', 'fx'].includes(c.type)) continue; for (const [k, w] of [['fill', 3], ['stroke', c.p.sw > 0 ? 1 : 0], ['wdBg', c.p.wdAnim ? 1 : 0], ['tbgC', c.p.tbg ? 1 : 0], ['wdCol', c.p.wdAnim ? 1 : 0]] as const) { const v = c.p[k]; if (w && typeof v === 'string' && HEX.test(v)) n.set(v.toLowerCase(), (n.get(v.toLowerCase()) || 0) + w) } }
  return [...n.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k]) => k);
}
/** as fontes dos textos, da mais usada para a menos */
export function fontsOf(P: Project): Kit['fonts'] {
  const n = new Map<string, number>(); for (const c of [...P.clips, ...Object.values(P.nests).flatMap(q => q.clips)]) if (c.type === 'text' && c.p.font) n.set(c.p.font, (n.get(c.p.font) || 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([family]) => { const f = P.fonts.find(q => q.family === family); return f?.path ? { family, path: f.path } : { family } });
}
const X_ = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m7 7 10 10M17 7 7 17"/></svg>';

export function makeBrand(X: BrandHost) {
  const box = document.querySelector<HTMLElement>('#brand')!, body = document.querySelector<HTMLElement>('#brl')!, pick = document.querySelector<HTMLSelectElement>('#brk')!;
  let kits: Kit[] = [], id = localStorage.getItem('brandKit') || ''; const kit = () => kits.find(k => k.id === id);
  const load = async () => { try { kits = await api.brandList() } catch (e) { showError(e, 'APP-011') } if (!kit()) id = kits[0]?.id || '' };
  const ready = load().then(() => render());
  const use = (k: Kit) => { kits = [...kits.filter(q => q.id !== k.id), k].sort((a, b) => a.name.localeCompare(b.name)); id = k.id; localStorage.setItem('brandKit', id); render() };
  async function save(ch: Partial<KitIn>) { const k = kit(); if (!k) return; try { use(await api.brandSave({ id: k.id, name: k.name, colors: k.colors, fonts: k.fonts, caption: k.caption, ...ch })) } catch (e) { showError(e, 'APP-011') } }

  function render() {
    if (box.offsetParent === null) return; const k = kit(); pick.hidden = !k; pick.innerHTML = kits.map(q => `<option value="${q.id}"${q.id === id ? ' selected' : ''}>${X.esc(q.name)}</option>`).join('');
    if (!k) { body.innerHTML = '<div class="scrask"><p>Keep each client\'s colors, fonts, caption style, logo and outro together, and use them in any project.</p><button type="button" class="pri" data-b="new">New kit from this project</button><p class="hint">It starts with the colors, fonts and caption style this project uses. You can change everything later.</p></div>'; return }
    const add = (role: Role, l: string) => `<button type="button" class="bradd" data-b="add" data-role="${role}">${l}</button>`, x = (d: string, l: string) => `<button type="button" class="brx" ${d} title="${l}" aria-label="${l}">${X_}</button>`;
    const items = (role: Role, title: string, l: string) => `<h3>${title}</h3><div class="bri">${k.items.filter(i => i.role === role).map(i => `<div class="brc"><button type="button" data-b="put" data-id="${i.id}" title="Add to the timeline"><span class="brt">${i.image ? `<img alt="" draggable="false" src="${X.esc(api.fileUrl(i.image))}">` : i.thumb}</span><b translate="no">${X.esc(i.name)}</b></button>${x(`data-b="rmitem" data-id="${i.id}"`, 'Remove from the kit')}</div>`).join('')}${add(role, l)}</div>`;
    const s = k.caption?.p;
    body.innerHTML = `<div class="acts sm"><button type="button" class="pri" data-b="apply">Apply to project…</button><button type="button" data-b="new">New kit</button><button type="button" data-b="rename">Rename</button><button type="button" data-b="delete">Delete</button></div>`
      + `<h3>Colors</h3><div class="brcs">${k.colors.map(c => `<span class="brs"><button type="button" data-b="color" data-c="${c}" style="background:${c}" title="${c}" aria-label="${c}"></button>${x(`data-b="rmcolor" data-c="${c}"`, 'Remove from the kit')}</span>`).join('')}<label class="brnew" title="Add a color">+<input type="color" id="brcolor" aria-label="Add a color" value="${firstColor(k)}"></label></div>`
      + `<h3>Fonts</h3><div class="brf">${k.fonts.map((f, i) => `<div><button type="button" data-b="font" data-i="${i}" translate="no" style="font-family:'${X.esc(f.family.replace(/['\\]/g, ''))}'">${X.esc(f.family)}</button>${x(`data-b="rmfont" data-i="${i}"`, 'Remove from the kit')}</div>`).join('')}<button type="button" class="bradd" data-b="addfont">Add the selected text\'s font</button></div>`
      + `<h3>Caption style</h3>${s ? `<div class="brcap" translate="no" style="font-family:'${X.esc(String(s.font).replace(/['\\]/g, ''))}';font-weight:${+s.weight || 400};color:${HEX.test(s.fill) ? s.fill : '#fff'};${s.upper ? 'text-transform:uppercase' : ''}">Aa Bb 123</div>` : ''}<div class="acts sm">${s ? '<button type="button" data-b="capput">Apply to captions</button>' : ''}<button type="button" data-b="capset">Use the selected text</button></div>`
      + items('logo', 'Logo', 'Add the selected clips') + items('outro', 'Outro', 'Add the selected clips') + items('element', 'Other elements', 'Add the selected clips');
    void faces(k);
  }
  const firstColor = (k: Kit) => k.colors[0] || '#875bff';
  /** as fontes do kit, para o painel mostrar cada nome na própria letra */
  const known = new Set<string>();
  async function faces(k: Kit) { for (const f of k.fonts) if (f.path && !known.has(f.path)) { known.add(f.path); try { const F = new FontFace(f.family, `url("${api.fileUrl(f.path)}")`); await F.load(); (document as any).fonts.add(F) } catch { /* fonte ilegível: o nome aparece na letra padrão */ } } }
  const addFonts = (P: Project, L: Kit['fonts']) => { for (const f of L) if (f.path && !P.fonts.some(q => q.family === f.family)) P.fonts.push({ family: f.family, path: f.path, url: api.fileUrl(f.path) } as any) };
  const texts = () => X.picks().filter(c => c.type === 'text');

  /** põe o conteúdo de um elemento na timeline. Não redesenha: quem chama fecha o passo. Texto é o motivo de não dar */
  function put(P: Project, doc: PresetDoc, at: number, till = 0): { ids: string[]; media: string[] } | string {
    if (X.depth() + levels(doc.nests || {}, doc.seq?.clips || []) + (doc.seq.W !== P.W || doc.seq.H !== P.H ? 1 : 0) > NEST_MAX) return `Nests can go ${NEST_MAX} levels deep at most`;
    let L: Clip[], media: string[];
    if (doc.seq.W === P.W && doc.seq.H === P.H) ({ clips: L, mediaIds: media } = adoptClips(P, doc));
    else { const r = adoptPreset(P, doc); media = r.mediaIds; const c = r.clip, s = Math.min(P.W / doc.seq.W, P.H / doc.seq.H); c.p.x = P.W / 2; c.p.y = P.H / 2; c.p.scale = s; L = [c] } // outro formato: entra inteiro, num aninhado, sem esticar
    const still = L.every(c => !isA(c) && c.type !== 'video' && (c.type !== 'nest' || L.length === 1 && doc.seq.clips.every(q => q.type !== 'video' && q.type !== 'audio' && q.type !== 'nest')));
    for (const c of L) { c.start = +(c.start + at).toFixed(6); if (still && till > at + .1 && c.type !== 'nest') c.dur = +(till - c.start).toFixed(6) }
    X.stack(L); return { ids: L.map(c => c.id), media };
  }
  async function putItem(i: KitItem) {
    const P0 = X.P(); let doc: PresetDoc; try { doc = await api.brandItem(id, i.id) } catch (e) { showError(e, 'APP-010'); return } const P = X.P(); if (P !== P0) return;
    const r = put(P, doc, i.role === 'outro' ? total(P) : i.role === 'logo' ? 0 : X.t(), i.role === 'logo' ? total(P) : 0); if (typeof r === 'string') { X.toast(r); return } addFonts(P, P.fonts); X.load(r.media); X.done(r.ids); X.toast(`Added ${i.name}`);
  }
  /** o que "Apply" vai fazer, já sabendo o que o projeto tem */
  const has = (P: Project, i: KitItem) => i.paths.length > 0 && i.paths.some(p => { const m = Object.keys(P.media).find(k => P.media[k].path === p); return !!m && [...P.clips, ...Object.values(P.nests).flatMap(q => q.clips)].some(c => c.media === m) });
  function apply() {
    const k = kit(); if (!k) return; const P = X.P(), caps = captionsOf(P), O: { key: string; label: string; on: boolean; note?: string }[] = [];
    if (k.caption) O.push({ key: 'cap', label: 'Caption style', on: true, note: caps.length ? `${caps.length} captions, and the ones Whisper makes from now on` : 'For the captions Whisper makes from now on' });
    if (k.fonts.some(f => f.path)) O.push({ key: 'fonts', label: 'Fonts', on: true, note: 'They show at the top of the font list' });
    for (const role of ['logo', 'outro'] as const) for (const i of k.items.filter(q => q.role === role)) { const h = has(P, i), first = k.items.find(q => q.role === role) === i; O.push({ key: i.id, label: role === 'logo' ? 'Logo' : 'Outro', on: !h && first, note: h ? 'Already in this project' : role === 'logo' ? 'Over the whole video' : 'At the end of the video' }) }
    if (!O.length) { X.toast('This kit is empty. Add a caption style, a logo or an outro first'); return }
    const L = O.map(o => { const l = document.createElement('label'), c = document.createElement('input'), t = document.createElement('div'), b = document.createElement('b'), n = document.createElement('p'), i = k.items.find(q => q.id === o.key); l.className = 'store brap'; c.type = 'checkbox'; c.checked = o.on; c.dataset.key = o.key; b.textContent = o.label; n.className = 'hint'; n.textContent = o.note || ''; t.append(b, n); if (i) { const s = document.createElement('p'); s.className = 'path'; s.setAttribute('translate', 'no'); s.textContent = i.name; t.append(s) } l.append(t, c); return l });
    const wrap = document.createElement('div'); wrap.className = 'stores'; wrap.append(...L);
    X.dialog('Apply the brand kit', [wrap], [['Cancel', X.closeDlg], ['Apply', () => { const on = new Set([...wrap.querySelectorAll<HTMLInputElement>('input:checked')].map(c => c.dataset.key!)); X.closeDlg(); void run(k, on).then(s => { if (s) X.toast(s) }) }, true]]);
  }
  /** aplica as partes escolhidas num passo só. Usado também pelo MCP */
  async function run(k: Kit, on: Set<string>): Promise<string> {
    const P0 = X.P(), docs: [KitItem, PresetDoc][] = []; try { for (const i of k.items) if (on.has(i.id)) docs.push([i, await api.brandItem(k.id, i.id)]) } catch (e) { showError(e, 'APP-010'); return '' } const P = X.P(); if (P !== P0) return '';
    const end = total(P), ids: string[] = [], media: string[] = [], bad: string[] = []; if (on.has('fonts') || on.has('cap')) addFonts(P, k.fonts);
    if (on.has('cap') && k.caption) { const L = captionsOf(P).filter(c => !X.locked(c)); dress(L, k.caption, P); P.brand = k.id; ids.push(...L.slice(0, 1).map(c => c.id)) }
    for (const [i, doc] of docs) { const r = put(P, doc, i.role === 'outro' ? end : i.role === 'logo' ? 0 : X.t(), i.role === 'logo' ? end : 0); if (typeof r === 'string') bad.push(r); else { ids.push(...r.ids); media.push(...r.media) } }
    X.load(media); X.done(ids); return bad[0] || 'Brand kit applied';
  }
  /** legenda nova num projeto com kit: já nasce no estilo dele */
  async function dressNew(L: Clip[], P: Project) { await ready; const k = kits.find(q => q.id === P.brand); if (k?.caption && L.length) { addFonts(P, k.fonts); dress(L, k.caption, P); return true } return false }

  async function make() {
    const name = (await X.ask('New brand kit', '', 'The client\'s name, for example. It starts with this project\'s colors, fonts and caption style.', 'Create'))?.trim(); if (!name) return;
    const W = X.whole(), c = captionsOf(X.P())[0]; try { use(await api.brandSave({ name, colors: colorsOf(W), fonts: fontsOf(W), caption: c ? styleOf(c, X.P()) : null })) } catch (e) { showError(e, 'APP-011') }
  }
  body.addEventListener('click', async e => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-b]'); if (!el) return; const k = kit(), a = el.dataset.b!, P = X.P();
    if (a === 'new') return void make(); if (!k) return;
    if (a === 'apply') return apply();
    if (a === 'rename') { const n = (await X.ask('Rename brand kit', k.name, '', 'Rename'))?.trim(); if (n) await save({ name: n }); return }
    if (a === 'delete') {
      X.dialog('Delete this brand kit?', [Object.assign(document.createElement('p'), { textContent: k.name, translate: false }), '<p>The kit goes to the Trash. Projects that use its logo, outro or fonts get their own copy first, so they keep working.</p>'], [['Cancel', X.closeDlg], ['Move to Trash', async () => {
        X.closeDlg(); try { const r = await api.brandDelete(k.id, X.using()); if (r.stuck) { X.toast('Save the open project first: it uses files from this kit'); return } X.moved(r.moved || {}); kits = kits.filter(q => q.id !== k.id); id = kits[0]?.id || ''; render(); X.toast('Brand kit moved to the Trash') } catch (err) { showError(err, 'APP-011') }
      }, true]]); return;
    }
    if (a === 'color') { const L = X.picks().filter(c => 'fill' in rulesFor(c.type) && !X.locked(c)); if (!L.length) { X.toast('Select a text or shape first'); return } for (const c of L) { c.p.fill = el.dataset.c; delete c.kf.fill } X.done(X.picks().map(c => c.id)); return }
    if (a === 'rmcolor') return void save({ colors: k.colors.filter(c => c !== el.dataset.c) });
    if (a === 'font') { const f = k.fonts[+el.dataset.i!], L = texts().filter(c => !X.locked(c)); if (!L.length) { X.toast('Select a text first'); return } addFonts(P, [f]); for (const c of L) c.p.font = f.family; X.done(X.picks().map(c => c.id)); return }
    if (a === 'rmfont') return void save({ fonts: k.fonts.filter((_f, i) => i !== +el.dataset.i!) });
    if (a === 'addfont') { const c = texts()[0]; if (!c) { X.toast('Select a text first'); return } if (k.fonts.some(f => f.family === c.p.font)) { X.toast('This font is already in the kit'); return } const f = P.fonts.find(q => q.family === c.p.font); return void save({ fonts: [...k.fonts, f?.path ? { family: f.family, path: f.path } : { family: c.p.font }] }) }
    if (a === 'capset') { const c = texts()[0]; if (!c) { X.toast('Select a caption first'); return } const f = P.fonts.find(q => q.family === c.p.font); await save({ caption: styleOf(c, P), fonts: k.fonts.some(q => q.family === c.p.font) ? k.fonts : [...k.fonts, f?.path ? { family: f.family, path: f.path } : { family: c.p.font }] }); X.toast('Caption style saved in the kit'); return }
    if (a === 'capput') { const L = captionsOf(P).filter(c => !X.locked(c)); if (!L.length) { X.toast('This project has no captions yet'); return } X.toast(await run(k, new Set(['cap']))); return }
    if (a === 'put') { const i = k.items.find(q => q.id === el.dataset.id); if (i) await putItem(i); return }
    if (a === 'rmitem') { try { use(await api.brandDropItem(k.id, el.dataset.id!)) } catch (err) { showError(err, 'APP-011') } return }
    if (a === 'add') {
      const L = X.picks(); if (!L.length) { X.toast('Select the clips on the timeline first'); return } const role = el.dataset.role as Role, name = L.length === 1 ? L[0].name : (await X.ask('Name this element', role === 'logo' ? 'Logo' : role === 'outro' ? 'Outro' : '', 'It is saved with all the selected clips and their media.', 'Save'))?.trim(); if (!name) return;
      const doc = packClips(P, X.whole(), L.map(c => c.id), name); if (typeof doc === 'string') { X.toast(doc); return } try { use(await api.brandAddItem(k.id, role, doc)); X.toast('Saved in the kit') } catch (err) { showError(err, 'APP-011') }
    }
  });
  body.addEventListener('change', e => { const el = e.target as HTMLInputElement, k = kit(); if (el.id === 'brcolor' && k) void save({ colors: [...k.colors, el.value] }) });
  pick.onchange = () => { id = pick.value; localStorage.setItem('brandKit', id); render() };
  return { render, dressNew, run, kits: async () => { await ready; return kits }, has };
}
