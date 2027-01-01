// Tradução da interface. O código continua escrevendo em inglês; aqui os textos na tela trocam de língua pelo dicionário (src/i18n/pt.ts).
// Só muda texto de interface: a prévia (#root) e o que vem do projeto (nomes de clipes, de pistas, de mídia, legendas) ficam como estão.
// Cada nó guarda o texto original em inglês, para voltar sem recarregar a janela.
import { CATALOG } from '../errors';
import { PT, PT_RULES, PT_PARTS, PT_AT, ERR_PT, ptFix } from '../i18n/pt';

let dict: Record<string, string> | null = null;
const ATTRS = ['title', 'aria-label', 'placeholder', 'label'];
/** onde nunca se traduz: a composição e os nomes que a pessoa escreveu */
const KEEP = '#root, [translate="no"], .nm, .tn, .mn, textarea, [contenteditable], kbd';

/** o dicionário completo: interface mais o catálogo de erros, casado código por código */
function build() {
  const d: Record<string, string> = { ...PT };
  for (const [code, en] of Object.entries(CATALOG)) { const pt = ERR_PT[code]; if (pt) en.forEach((s, i) => { d[s] = pt[i] }) }
  return d;
}

/** o texto traduzido, ou null se não há tradução. Preserva os espaços das pontas */
function convert(s: string): string | null {
  if (!dict) return null;
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(s)!, core = m[2]; if (!core || !/[A-Za-z]/.test(core)) return null;
  let out = dict[core];
  if (out === undefined) for (const [re, to] of PT_RULES) if (re.test(core)) { out = ptFix(core.replace(re, to as any)); break } // `to` é texto com $1 ou uma função
  if (out === undefined) for (const [mark, parts] of PT_PARTS) if (core.includes(mark)) { out = parts.reduce((s, [a, b]) => s.split(a).join(b), core); break }
  if (out === undefined) { // "Título: nome do arquivo" e "Cleared: Voice isolation"
    const i = core.indexOf(': '); if (i > 0 && dict[core.slice(0, i)] !== undefined) out = dict[core.slice(0, i)] + ': ' + (dict[core.slice(i + 2)] ?? core.slice(i + 2));
  }
  return out === undefined ? null : m[1] + out + m[3];
}
/** para quem compara texto antes de escrever (dicas que se redesenham a cada quadro): já devolve na língua da tela */
export const tr = (s: string) => convert(s) ?? s;

const textEn = new WeakMap<Text, { en: string; shown: string }>();
const attrEn = new WeakMap<Element, Record<string, { en: string; shown: string }>>();
const kept = (n: Node) => !!(n.nodeType === 1 ? n as Element : n.parentElement)?.closest(KEEP);

function doText(t: Text) {
  const was = textEn.get(t);
  // o app escreveu outra coisa depois da última tradução: o novo texto é o original
  const en = was && was.shown === t.data ? was.en : t.data;
  const short = dict && PT_AT.find(([q, e]) => en.trim() === e && t.parentElement?.closest(q));
  const want = short ? en.replace(short[1], short[2]) : dict ? convert(en) ?? en : en;
  if (want !== t.data) t.data = want;
  if (dict) textEn.set(t, { en, shown: want }); else textEn.delete(t);
}
function doAttrs(e: Element) {
  let rec = attrEn.get(e);
  for (const a of ATTRS) {
    const v = e.getAttribute(a); if (v === null) continue;
    const was = rec?.[a], en = was && was.shown === v ? was.en : v, want = dict ? convert(en) ?? en : en;
    if (want !== v) e.setAttribute(a, want);
    if (dict) { rec ??= {}; rec[a] = { en, shown: want } }
  }
  if (rec) attrEn.set(e, rec);
}
function walk(root: Node) {
  if (kept(root)) return;
  if (root.nodeType === 3) return doText(root as Text);
  if (root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) return;
  if (root.nodeType === 1) doAttrs(root as Element);
  const w = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, { acceptNode: n => n.nodeType === 1 && (n as Element).matches(KEEP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
  for (let n = w.nextNode(); n; n = w.nextNode()) n.nodeType === 3 ? doText(n as Text) : doAttrs(n as Element);
}

let watch: MutationObserver | null = null; const others = new Set<HTMLElement>(), SEE: MutationObserverInit = { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS };
/** liga a língua: 'en' desfaz tudo, 'pt-BR' traduz e passa a traduzir o que aparecer depois */
export function setLanguage(lang: string) {
  dict = lang === 'pt-BR' ? build() : null;
  document.documentElement.lang = lang === 'pt-BR' ? 'pt-BR' : 'en';
  watch?.disconnect(); watch = null;
  for (const b of [document.body, ...others]) walk(b);
  if (!dict) return;
  watch = new MutationObserver(list => {
    for (const r of list) {
      if (r.type === 'characterData') { if (!kept(r.target)) doText(r.target as Text) }
      else if (r.type === 'attributes') { if (!kept(r.target)) doAttrs(r.target as Element) }
      else for (const n of r.addedNodes) walk(n);
    }
  });
  for (const b of [document.body, ...others]) watch.observe(b, SEE);
}
/** traduz também o corpo de outra janela (popout.ts). Devolve como parar */
export function also(b: HTMLElement) { others.add(b); walk(b); watch?.observe(b, SEE); return () => { others.delete(b) } }
