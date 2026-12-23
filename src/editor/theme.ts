// Esquemas de cores da interface. Os valores ficam em static/editor.css, em [data-look]; aqui, a lista e a troca.
// Só muda a interface: nada do projeto (formas, textos, exportação) depende do esquema.
export const LOOKS: Record<string, string> = { default: 'Avantik Default', midnight: 'Midnight Blue', ocean: 'Ocean', forest: 'Forest', ember: 'Ember', rose: 'Rose', graphite: 'Graphite', black: 'Pure Black', daylight: 'Flashbang' };
export const look = () => { const l = localStorage.getItem('look') || 'default'; return LOOKS[l] ? l : 'default' };
let read: Record<string, string> = {};
/** a cor de uma variável do CSS, para o que é desenhado em canvas (curvas e som) */
export function tint(name: string): string { return read[name] ||= getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#888888' }
export function applyLook() { document.documentElement.dataset.look = look(); read = {} }
