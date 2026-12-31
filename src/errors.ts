// Catálogo de erros, usado pelo processo principal, pelo editor e pela página de exportação.
// Código = área + número. Um código publicado nunca muda de sentido nem é reaproveitado: ele aparece em relatos antigos.
// A mensagem diz o que aconteceu, a dica diz o que fazer. Nada aqui cita arquivos nem conteúdo do projeto.

export const AREAS = { APP: 'App', PRJ: 'Project', MED: 'Media', AUD: 'Audio', IMP: 'Import', EXP: 'Export', MCP: 'Claude connection', WHI: 'Whisper captions' };
/** [título, mensagem, dica] */
export const CATALOG = {
  'APP-001': ['Something went wrong', 'Avantik hit an unexpected problem.', 'Save your project and try again. If it keeps happening, use Report bug.'],
  'APP-002': ['The editor window crashed', 'The editor window stopped and has to be reloaded.', 'Reload it: your last changes are kept. If it happens again, close other heavy apps to free up memory.'],
  'APP-003': ['FFmpeg is not working', 'Avantik could not start FFmpeg, the tool that reads and writes video.', 'Reinstall Avantik or install FFmpeg on your system PATH and open Avantik again.'],
  'APP-004': ['Settings could not be saved', 'Avantik could not write to its data folder.', 'Check that your disk is not full and that Avantik can write to its app data folder.'],
  'APP-005': ['The graphics card is not available', 'Avantik needs WebGL 2 to show and export video.', 'Restart your computer. If you use a remote or virtual display, try on the main display.'],
  'APP-006': ['System fonts could not be listed', 'The font list shows only the standard fonts.', 'Reopen Avantik. You can also import a font file from the File menu.'],
  'APP-007': ['That could not be opened', 'The system did not open the requested page or folder.', 'Try again, or open it yourself.'],
  'APP-008': ['Old temporary files could not be cleaned', 'Avantik could not remove some old preview files.', 'Nothing is lost. Restart your computer if disk space is running low.'],
  'APP-009': ['The library could not be saved', 'Avantik could not write a preset or a favorite.', 'Check that your disk is not full and that Avantik can write to its app data folder.'],
  'APP-011': ['The brand kit could not be used', 'Avantik could not read or save this brand kit.', 'Check the free space on the disk and try again.'],
  'APP-010': ['A library file is missing', 'A file this preset or favorite needs is no longer there.', 'Save the preset again, or add the favorite again.'],

  'PRJ-001': ['Project not found', 'The project file is no longer in that folder.', 'Use File > Open to find it. It may have been moved, renamed or deleted.'],
  'PRJ-002': ['This is not a valid project', 'The file is damaged or was not made by Avantik.', 'If there is a file ending in .autosave.json next to it, open that one to get your work back.'],
  'PRJ-003': ['The project could not be opened', 'The system did not let Avantik read the file.', 'Check file permissions, or allow Avantik to access that folder in your system settings.'],
  'PRJ-004': ['The project was not saved', 'Avantik could not write the file. Your changes are still open.', 'Choose another folder in Settings, under Save projects in, then use File > Save As.'],
  'PRJ-005': ['Autosave is not working', 'Avantik could not write the safety copy of your project.', 'Save the project in a folder you can write to, such as Documents.'],
  'PRJ-006': ['The safety copy could not be read', 'There is an autosave file, but it is damaged or blocked.', 'Open the project normally. The file ending in .autosave.json was left where it is.'],
  'PRJ-007': ['The session could not be kept', 'Avantik could not store the open project for the next launch.', 'Save the project before you quit.'],
  'PRJ-008': ['The example could not be opened', 'The example project is missing from the app.', 'Reinstall Avantik.'],
  'PRJ-009': ['The disk is full', 'There was no room to save the project. Your changes are still open.', 'Free up some space and save again, or choose a folder on another disk in Settings and use File > Save As.'],
  'PRJ-010': ['The project could not be renamed', 'Avantik could not change the file name. The project is still open under the old name.', 'Close anything that has the file open, or use File > Save As.'],
  'PRJ-012': ['The project could not be duplicated', 'Avantik could not write the copy next to the project.', 'Check that the disk is not full and that you can write to that folder.'],
  'PRJ-013': ['The project could not be deleted', 'The project was not moved to the Trash.', 'Close anything that has the file open, or delete it yourself in its folder.'],
  'PRJ-014': ['The project was not deleted', 'Another project uses files from its folder, and Avantik could not give it a copy. Nothing was changed.', 'Check that the disk is not full and that you can write to the folder of the other project.'],
  'PRJ-017': ['The version history did not work', 'Avantik could not keep, read or delete a version. The project file itself is fine.', 'Check that the project folder can be written to and has space.'],
  'PRJ-015': ['The package could not be opened', 'Avantik could not turn this .avntk into a project. The package was not changed.', 'Check that the file is complete and that the folder for projects has space.'],
  'PRJ-016': ['The package was not deleted', 'The system did not move the .avntk to the Trash. The project made from it is fine.', 'Close anything that has the file open, or delete it yourself.'],
  'PRJ-018': ['Your latest changes are not in the project file yet', 'Avantik could not write the project file, so it still has the last good save. The newest changes are in a backup copy, and Avantik keeps trying.', 'Check that the disk is connected, has space and can be written to, or use File > Save As.'],
  'PRJ-011': ['The package was not replaced', 'Files extracted from this package were cleared, and saving now would remove them from it. Your changes are still open.', 'Use File > Save As to keep your changes in a .json, then open the .avntk again to bring its files back.'],

  'MED-001': ['Media not found', 'A file used in this project is no longer in its folder.', 'Put it back, or put a copy in the same folder as the project and open the project again.'],
  'MED-002': ['Format not recognized', 'Avantik does not know how to open this kind of file.', 'Convert it to MP4, MOV, MP3, WAV, PNG or JPG and import it again.'],
  'MED-003': ['The file could not be read', 'The file seems damaged or incomplete.', 'Check if it plays in QuickTime. If it came from a camera or a download, copy it again.'],
  'MED-004': ['No permission to read the file', 'The system did not let Avantik open the file.', 'Check file permissions or allow Avantik to access that folder in your system settings, then import it again.'],
  'MED-005': ['The preview could not be prepared', 'Avantik could not create the preview copy of this file.', 'Check that your disk is not full. If other files work, convert this one to MP4 and import it again.'],
  'MED-006': ['Real-time preview is off for a file', 'The graphics card could not play it directly, so a preview copy is used.', 'Nothing to do. The export still reads the original file.'],
  'MED-007': ['A thumbnail could not be made', 'The clip shows without its picture on the timeline.', 'Nothing to do. The video itself is not affected.'],
  'MED-008': ['The image could not be converted', 'The system could not convert this image.', 'Convert it to PNG or JPG and import that file.'],
  'MED-009': ['The file changed while in use', 'The file was replaced, cut short or disconnected while Avantik was reading it.', 'Wait for the copy or download to finish, reconnect the disk and open the project again.'],
  'MED-010': ['The mask could not be made', 'Avantik could not separate the person from the background.', 'Try Balanced, or another file. Person cutout runs locally on macOS, Windows and Linux.'],
  'MED-011': ['The movement could not be tracked', 'Avantik could not follow the face or the object in this video.', 'Try again with the playhead on a frame where it is sharp and fully visible. Tracking runs locally on macOS, Windows and Linux.'],
  'MED-012': ['Optical flow could not be generated', 'Avantik could not synthesize intermediate frames for this video.', 'Try again or turn off Optical flow. Optical flow runs locally on macOS (Apple Vision), Windows and Linux (RIFE AI).'],
  'MED-013': ['The clip could not be generated', 'Avantik could not write the color bars, the tone or the TV static.', 'Check that your disk is not full, then try again.'],
  'MED-014': ['The scene cuts could not be found', 'Avantik could not read the frames of this video.', 'Check that the file still opens and plays, then try again.'],
  'MED-015': ['The video could not be stabilized', 'Avantik could not follow the camera movement in this video.', 'Check that the file still opens and plays, then try again.'],
  'MED-016': ['The subject could not be locked', 'Avantik could not read the frames of this video.', 'Check that the file still opens and plays, then try again.'],
  'MED-017': ['The colors could not be matched', 'Avantik could not read the picture under the color chart.', 'Check that the file still opens and shows on the preview, then try again.'],

  'AUD-001': ['The sound could not be read', 'The picture works, but the sound of this file does not play in the preview.', 'Convert the sound to AAC or WAV and import the file again.'],
  'AUD-002': ['The waveform could not be drawn', 'The clip shows without its waveform on the timeline.', 'Nothing to do. If the clip is also silent, convert the sound to WAV.'],
  'AUD-003': ['The compressor did not start', 'The preview plays without the compressor.', 'Reopen the project to hear it.'],
  'AUD-004': ['The sound did not play', 'A clip could not play its sound in the preview.', 'Check the sound output in System Settings > Sound, then pause and play again.'],
  'AUD-005': ['The sound could not be mixed', 'The export stopped while preparing the sound.', 'Mute the audio clips one at a time to find the one that fails, then convert it to WAV.'],
  'AUD-006': ['The voice could not be separated', 'Avantik could not isolate or remove the voice in this clip, so it plays with its original sound.', 'Turn Voice off and on again. Voice separation runs locally on macOS 13+, Windows and Linux.'],
  'AUD-007': ['The sound level could not be measured', 'Avantik could not measure the loudness of this clip.', 'Check that the clip has audio, or convert it to WAV and import it again.'],
  'AUD-008': ['Sound effect could not be loaded', 'Avantik could not reach the sound library or download this sound effect.', 'Check your internet connection and try again, or use saved offline sounds.'],
  'AUD-009': ['The beats could not be found', 'Avantik could not read the sound of this file to find its beats.', 'Check that the clip has sound, or convert it to WAV and import it again.'],
  'AUD-010': ['The microphone could not be used', 'Avantik has no permission to use the microphone, or no microphone is connected.', 'Allow Avantik under System Settings > Privacy & Security > Microphone, check the connection and try again.'],
  'AUD-011': ['The recording could not be saved', 'Avantik stopped recording because it could not write the file.', 'Check that your disk is not full, then record again.'],
  'AUD-012': ['The mix could not be measured', 'Avantik could not mix the sound of this project to measure its loudness.', 'Check that every audio and video file still opens, then try again.'],

  'IMP-001': ['The LUT could not be used', 'The .cube file is incomplete or is not a 3D LUT.', 'Export the LUT again as a 3D .cube file with 33 or 65 points.'],
  'IMP-002': ['LUT not found', 'A LUT used in this project is no longer in its folder.', 'Put the .cube file back, or pick another LUT under Effects > Color and LUT.'],
  'IMP-003': ['The SVG could not be imported', 'This file is not a valid SVG drawing.', 'Export it again as SVG from your drawing app.'],
  'IMP-004': ['No shapes in this SVG', 'The file only has text, images or other items that cannot become shapes.', 'Convert the text to outlines in your drawing app and export the SVG again.'],
  'IMP-005': ['The spreadsheet is empty', 'There are no rows to read in this file.', 'Save it as CSV with the column names in the first row.'],
  'IMP-006': ['The font could not be loaded', 'The font file is missing or damaged, so another font is shown.', 'Import the font again from the File menu.'],
  'IMP-007': ['The file could not be read', 'Avantik could not open this file.', 'Check that it still exists and that you have permission to read it.'],
  'IMP-008': ['No captions in this file', 'There is no line with a start and an end time to import.', 'Check that it is an SRT or VTT file, and export it again.'],

  'EXP-001': ['Media missing for the export', 'Files used in this project were not found, so the export did not start.', 'Put them back, or put copies in the same folder as the project, open it again and export.'],
  'EXP-002': ['The video could not be encoded', 'The encoder stopped before the video was ready.', 'Try again with another format or a lower resolution.'],
  'EXP-003': ['A frame took too long', 'A frame was not drawn in time and the export stopped.', 'Close other heavy apps and export again. A lower resolution also helps.'],
  'EXP-004': ['A frame came out in the wrong size', 'The export stopped to avoid a broken video.', 'Choose another resolution and export again.'],
  'EXP-005': ['Avantik cannot write to that folder', 'The video could not be saved where you chose.', 'Export to another folder, such as Movies.'],
  'EXP-006': ['The disk is full', 'There was no room to finish the video.', 'Free up some space and export again. H.264 and H.265 files are much smaller than ProRes.'],
  'EXP-007': ['A video could not be read', 'The export stopped because a video in the project could not be read to the end.', 'Check if the file plays in QuickTime. If it does not, copy it again from the source.'],
  'EXP-008': ['The export could not start', 'Avantik could not load the project in the export window.', 'Save the project, reopen Avantik and export again.'],
  'EXP-009': ['The captions were not saved', 'Avantik could not write the captions file.', 'Choose another folder, such as Documents.'],
  'EXP-011': ['The export window crashed', 'One of the windows that draw the video stopped.', 'Close other heavy apps and export again. A lower resolution uses less memory.'],
  'EXP-010': ['An image is missing from the video', 'The video is ready, but an image could not be drawn and was left out.', 'Import the image again and export once more.'],

  'MCP-001': ['The Claude connection did not start', 'Avantik could not open the local connection for Claude.', 'Close other Avantik windows and turn it on again in File > Claude Connection.'],
  'MCP-002': ['A request from Claude failed', 'Avantik could not do what Claude asked. The project was left as it was.', 'Ask Claude to try again in smaller steps.'],

  'WHI-001': ['Whisper setup failed', 'Avantik could not prepare its local Whisper engine.', 'Check your internet connection and available disk space. Avantik downloads CMake automatically if needed; Git and the Xcode Command Line Tools must be installed.'],
  'WHI-002': ['Whisper could not transcribe this clip', 'The local Whisper engine could not read or transcribe the selected media.', 'Check that the media has an audio track and try again.'],
  'WHI-003': ['Whisper model download failed', 'Avantik could not download or verify the local transcription model.', 'Check your internet connection and available disk space, then try again.'],
} as const satisfies Record<string, readonly [string, string, string]>;
export type Code = keyof typeof CATALOG;
/** o erro do sistema diz mais que o lugar onde aconteceu: arquivo que sumiu, sem permissão, disco cheio */
const FILE: Record<string, Code> = { ENOENT: 'MED-001', EACCES: 'MED-004', EPERM: 'MED-004' }, SYS: Record<string, Record<string, Code>> = {
  MED: FILE, AUD: FILE, EXP: { ENOSPC: 'EXP-006' }, 'EXP-005': { ENOSPC: 'EXP-006' }, 'PRJ-003': { ENOENT: 'PRJ-001' }, 'PRJ-004': { ENOSPC: 'PRJ-009' }, 'PRJ-010': { ENOSPC: 'PRJ-009' }, 'PRJ-015': { ENOSPC: 'PRJ-009' }, 'IMP-001': { ENOENT: 'IMP-002', EACCES: 'IMP-007', EPERM: 'IMP-007' }, 'APP-009': { ENOSPC: 'PRJ-009', ENOENT: 'APP-010', EACCES: 'MED-004', EPERM: 'MED-004' },
};

/** o que atravessa de um processo para outro: o Electron só leva a mensagem de um Error, então o erro vai como dado */
export interface Fault { code: Code; detail: string; /** nome do arquivo, só para mostrar na tela: nunca vai para o registro nem para o relato */ about?: string; stack?: string; logged?: boolean }

export class AvantikError extends Error {
  code: Code; detail: string; about?: string; logged = false;
  constructor(code: Code, detail = '', about?: string, cause?: unknown) {
    super(`${code} ${CATALOG[code][0]}`); this.name = 'AvantikError'; this.code = code; this.detail = detail; this.about = about;
    if (cause instanceof Error && cause.stack) this.stack = cause.stack;
  }
  get area() { return this.code.slice(0, 3) as keyof typeof AREAS }
  get title() { return CATALOG[this.code][0] }
  get text() { return CATALOG[this.code][1] }
  get hint() { return CATALOG[this.code][2] }
  toFault(): Fault { return { code: this.code, detail: this.detail, about: this.about, stack: this.stack, logged: this.logged } }
  static of(f: Fault) { const e = new AvantikError(f.code in CATALOG ? f.code : 'APP-001', f.detail, f.about); if (f.stack) e.stack = f.stack; e.logged = !!f.logged; return e }
  /** qualquer erro vira um do catálogo; o erro do sistema (ENOENT, EACCES…) pode trocar o código */
  static from(e: any, code: Code = 'APP-001', about?: string): AvantikError {
    if (e instanceof AvantikError) { e.about ||= about; return e }
    const detail = e?.code && !String(e.message).includes(e.code) ? `${e.code}: ${e.message}` : String(e?.message ?? e);
    return new AvantikError((SYS[code] || SYS[code.slice(0, 3)])?.[e?.code] || code, detail, about, e);
  }
}
export const isFault = (r: any): r is { fault: Fault } => !!r && typeof r === 'object' && !!r.fault?.code;
/** devolve o resultado ou lança o erro que veio de outro processo */
export function open<T>(r: T | { fault: Fault }): T { if (isFault(r)) throw AvantikError.of(r.fault); return r as T }
/** a ponte window.api, com os erros do processo principal já como AvantikError */
export const bridge = (raw: any) => Object.fromEntries(Object.entries<any>(raw).map(([k, f]) => [k, (...a: any[]) => { const r = f(...a); return typeof r?.then === 'function' ? r.then(open) : r }])) as any;

// ---------- registro ----------
export type Level = 'error' | 'warn' | 'info';
type Sink = (e: AvantikError, level: Level) => void;
let sink: Sink | null = null; const early: [AvantikError, Level][] = [];
/** cada processo diz para onde vão os seus registros */
export function setSink(s: Sink) { sink = s; for (const [e, l] of early.splice(0)) s(e, l) }
/** anota sem interromper a pessoa: para o que tem saída própria (uma cópia no lugar do original, por exemplo) */
export function note(x: unknown, code: Code = 'APP-001', level: Level = 'warn') {
  const e = AvantikError.from(x, code); if (e.logged) return e; e.logged = true; if (sink) sink(e, level); else early.push([e, level]); return e;
}

// ---------- privacidade ----------
/** nomes e textos do projeto, para tirar das mensagens técnicas */
export function privateWords(P: any): string[] {
  const o: string[] = [], add = (...L: any[]) => { for (const s of L) if (typeof s === 'string') o.push(s, ...s.split('\n')) };
  for (const m of [...Object.values<any>(P?.media || {}), ...Object.values<any>(P?.luts || {}), ...(P?.fonts || [])]) add(m?.name, m?.path, m?.family, m?.url?.length < 2000 ? m.url : '');
  for (const Q of [P, ...Object.values<any>(P?.nests || {})]) { for (const c of Q?.clips || []) add(c.name, c.p?.text); for (const m of [...(Q?.vt || []), ...(Q?.at || [])]) add(m?.name) }
  add(P?.data?.name, ...(P?.data?.cols || [])); for (const r of (P?.data?.rows || []).slice(0, 500)) add(...r); return o;
}
/**
 * Tira caminhos, nomes de arquivos e textos do projeto. `roots`: pastas do próprio app, que podem ficar (são do código).
 * Na dúvida apaga demais: o código do erro é o que mais ajuda.
 */
export function redact(text: string, words: Iterable<string> = [], roots: string[] = [], user = '') {
  let s = String(text); const ext = (p: string) => /(\.[A-Za-z0-9]{2,5})$/.exec(p)?.[1].toLowerCase() || '', cut = (w: string, by: string) => { s = s.split(w).join(by) };
  // o JSON.parse cita um pedaço do arquivo na mensagem, e o arquivo é o projeto
  s = s.replace(/[^\n]*?(\.\.\.)?"[\s\S]*"(\.\.\.)? is not valid JSON/g, 'invalid JSON').replace(/(Unexpected token) (?:'[\s\S]{1,2}'|\S+)/g, '$1');
  const L = new Set<string>(); for (const w of words) { const t = w?.trim(); if (!t) continue; const isP = t[0] === '/' || /^[A-Za-z]:[\\/]/.test(t); const base = t.slice(Math.max(t.lastIndexOf('/'), t.lastIndexOf('\\')) + 1); for (const v of isP ? [t, base] : [t]) if (v.length > 3) for (const n of [v, v.normalize('NFC'), v.normalize('NFD')]) { L.add(n); L.add(encodeURI(n)); L.add(encodeURIComponent(n)) } }
  for (const w of [...L].sort((a, b) => b.length - a.length)) cut(w, `<private${ext(w)}>`);
  for (const r of roots) if (r) { cut('file://' + encodeURI(r), 'app'); cut('file://' + r, 'app'); cut(r, 'app') }
  s = s.replace(/(?:file:\/\/)?\/(?:Users|Volumes|private|var|tmp|Applications|Library|System|opt|usr|home)\/[^\n"'<>]*?(?=:\s|["'\n<>]|:\d+:\d+|$)/g, p => `<path${ext(p.replace(/[).\s]+$/, ''))}>`);
  s = s.replace(/(?:file:\/\/\/)?[A-Za-z]:[\\/][^\n"'<>]*?(?=:\s|["'\n<>]|:\d+:\d+|$)/g, p => `<path${ext(p.replace(/[).\s]+$/, ''))}>`);
  if (user.length > 2) s = s.replace(new RegExp('\\b' + user.replace(/[^\w]/g, '\\$&') + '\\b', 'gi'), '<user>');
  return s;
}
