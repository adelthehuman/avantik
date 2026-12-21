# Avantik

Editor de vídeo e animação para Mac e Windows (Electron + TypeScript), com o objetivo de substituir o CapCut. Leia o `docs/MANUAL.md` para saber o que cada recurso faz. O `README.md` é a apresentação do projeto no GitHub, em inglês: só entra nele o que já funciona, e o que falta fica em "Coming next".

## Comandos

- `npm run typecheck`: confere os tipos (`npx tsc --noEmit --noUnusedLocals` acha código sem uso)
- `npm run check`: roda as conferências de `tools/check-*.ts` (curvas, presets, contador, tremor, pedidos MCP, palavras do Whisper, rastreamento, duração, ligação, modos, fala, versões e kits) no Node, sem Electron. Rode depois de mexer nessas partes
- `npm run build`: compila para `dist/`. No Mac compila também `tools/matte.swift` (recorte de pessoa), `tools/track.swift` (rastreamento), `tools/voice.swift` (separação de voz) e `tools/flow.swift` (fluxo óptico); no Windows compila os helpers ONNX (`*-win.ts`)
- `npm run app`: gera `Avantik.app` nesta pasta. Antes, confira se o app está fechado: `pgrep -fl "Avantik.app/Contents/MacOS/Electron$"`. Se estiver aberto, peça para a pessoa fechar; não encerre por ela.
- `npm run dmg`: gera o app e o instalador em `out/` (`dmg.mjs`). `whisper/build.sh` e `ffmpeg/build.sh` compilam o que vai embutido; a versão do Whisper é a mesma em `src/main/whisper.ts`. Sem certificado da Apple, e só macOS 27.2 ou mais novo
- `npx electron . --render projeto.json saida.mp4 [opções]`: exporta sem abrir a interface

Fora do `npm run check`, não há testes automáticos da interface. `EDITOR_TEST=1` abre a janela sem mostrá-la, e `--user-data-dir=<pasta>` isola os dados do app: use os dois ao testar, para não mexer na sessão da pessoa.

## Arquitetura

- `src/main`: processo principal. `main.ts` (janela, menus, arquivos, exportação, salvamento automático), `media.ts` (ffmpeg, proxies, HDR), `pipe.ts` (leitura de quadros em outra linha de execução), `preload.ts` (ponte `window.api`), `matte.ts` (máscara de pessoa pelo Vision, com `tools/matte.swift`), `versions.ts` (versões guardadas a cada salvamento, em `.versions` ao lado do projeto), `shared.ts` (apagar um projeto sem quebrar os que usam arquivos dele), `track.ts` (caixas de rosto e objeto pelo Vision, com `tools/track.swift`), `library.ts` (canais da biblioteca), `whisper.ts` (legendas pelo whisper.cpp, compilado e baixado na primeira vez), `words.ts` (palavras e tempos a partir do JSON do Whisper), `voice.ts` (voz isolada e som sem voz pelo `AUSoundIsolation`, com `tools/voice.swift`)
- `src/engine`: motor, usado igual na prévia e na exportação. `model.ts` (projeto, clipes, curvas), `anim.ts` (animação), `engine.ts` (monta o DOM), `motion.ts` (motion blur e máscaras), `grade.ts` (cor, LUT e HDR na placa de vídeo), `audio.ts` (EQ, compressor, reverberação e distorção), `count.ts` (contador e tremor), `matte.ts` (aplica a máscara de pessoa), `track.ts` (das caixas do rastreamento aos keyframes da máscara, só contas), `speech.ts` (palavras na timeline, pausas e repetições, só contas)
- `src/editor`: interface. `app.ts` (timeline, painéis, atalhos, arquivos), `player.ts` (vídeo em tempo real), `reel.ts` (prévia de um vídeo da janela de mídias; com `ready[id].vid`, `ready[id].url` é só o som), `shapes.ts`, `fonts.ts`, `sound.ts`, `nest.ts` (aninhados: juntar, abrir, desfazer), `cut.ts` (corte em todas as pistas, usado pelo MCP; Q e W só aparam, em `trimTo`), `link.ts` (Link e No gaps: quem segue a V1 e a pista sem buracos, só contas), `speed.ts` (velocidade, painel e MCP), `clipboard.ts` (copiar e colar clipes e aparência), `home.ts` (painel de abertura com os projetos recentes), `faults.ts` (erros na tela), `graph.ts` (editor de curvas), `assets.ts` (presets, favoritos, recentes e busca), `captions.ts` (lista de legendas: editar, dividir pelo tempo das palavras, apagar), `settings.ts` (Settings, em abas), `theme.ts` (esquemas de cores), `transcript.ts` (edição pelo texto da fala), `brand.ts` (kits de marca), `versions.ts` (histórico de versões), `i18n.ts` (troca os textos da tela pelo dicionário de `src/i18n/pt.ts`)
- `src/library`: presets e favoritos, sem Electron. `store.ts` (arquivos nos dados do app), `place.ts` (monta e desmonta um preset de aninhado ou um grupo de clipes), `brand.ts` (kits de marca)
- `src/mcp`: conexão com o Claude. `spec.ts` (ferramentas e limites das propriedades), `curves.ts` (escrita de keyframes, tudo ou nada), `bridge.ts` (ponte stdio, vira `dist/mcp.js` e roda fora do Electron); `src/main/mcp.ts` (soquete) e `src/editor/mcp.ts` (executa no projeto aberto)
- `src/errors.ts`: catálogo de erros; `src/main/log.ts`: registro em arquivo e relatos
- `src/render/render.ts`: página escondida que desenha os quadros da exportação

## Regras

- Interface em inglês; comentários, manual e commits em português; `README.md` em inglês, com a tradução em `README.pt-BR.md`: mudou um, mude o outro.
- Prévia e exportação têm de sair idênticas: não crie um caminho de desenho só para uma delas.
- O valor de uma animação depende só do instante. A exportação desenha trechos em paralelo, em janelas separadas.
- As cópias do motion blur usam `matrix()` plana. `matrix3d` cria camadas enormes, esgota a memória de vídeo e apaga a interface.
- FFmpeg: o app leva o seu (`ffmpeg/build.sh`, LGPL). Nada que dependa de parte GPL pode ser obrigatório; x264 e x265 só pelo ffmpeg do sistema (`softFFmpeg`). `AVANTIK_FFMPEG=sistema` ou `=embutido` força um dos dois nos testes.
- Erros: sempre `AvantikError`, com código de `src/errors.ts`. Um código publicado não muda de sentido nem é reaproveitado. No processo principal, canais só por `handle()` (`log.ts`); na interface, `api` de `faults.ts` e `showError` (interrompe), `tellError` (avisa) ou `note` (só registra). `catch` vazio só com o motivo num comentário. Nome de arquivo vai em `about`, nunca em `detail`.
- MCP: desligado por padrão. Toda mudança passa por `edit()`: tudo ou nada, um passo do desfazer, pista trancada recusada. Propriedade nova no modelo entra também em `GROUPS` (`src/mcp/spec.ts`). Pedido inválido é `Refuse`, com o que fazer; `AvantikError` só para defeito. Só devolver caminho dos arquivos que o próprio pedido gravou. Caminhos são conferidos em `paths()` (`src/main/mcp.ts`): nada é substituído sem `overwrite`, e mídia do projeto, nunca.
- Aninhados: o conteúdo fica em `P.nests`; motor, som e exportação só veem `flat(P)`, com os clipes de dentro já no tempo de fora (`up`, `span()`, `gain()`, `marked()`). `flat` roda uma vez só: abrir duas vezes o mesmo projeto duplica os tempos. No editor, `P` é a timeline aberta; para salvar, exportar ou procurar no projeto todo, use `nst.whole()` e `nst.seqs()`, e para trocar de projeto, `nst.load()`. Limite de 3 níveis (`NEST_MAX`).
- Voz (`voice` no clipe): o som do clipe sai de `heard()` (`src/main/voice.ts`) na exportação e de `voiceUrl` na prévia, os mesmos arquivos do cache; o Whisper legenda a voz isolada quando ela está ligada.
- Interface traduzida: o código escreve em inglês e `src/editor/i18n.ts` troca o texto na tela. Texto novo na interface entra também em `src/i18n/pt.ts` (a chave é o texto exato; texto com números vai em `PT_RULES`), e código de erro novo, em `ERR_PT`. Quem compara `textContent` para não reescrever usa `tr()`. Nada do projeto se traduz: `#root`, nomes de clipes, pistas, mídia e legendas ficam fora (`KEEP`).
- Duração: sempre `total()` (`model.ts`), que limita cada clipe pelos aninhados em volta (`span`). Somar `start + dur` num projeto já aberto por `flat` estica a exportação.
- Cores da interface: as variáveis do `:root` em `static/editor.css` (`--acc` roxo para ação e seleção, `--acc2` roxo claro para texto, `--ok` verde, `--bad` só para problema). Cada esquema de cores (`theme.ts`) troca essas variáveis em `:root[data-look=…]`: cor nova na interface sai sempre de uma variável (transparências com `--accr` e `--hi`), e o que é desenhado em canvas (`graph.ts`, `sound.ts`) usa `tint()`. As cores padrão de formas (`model.ts`) são conteúdo do projeto: não mudam com a interface.
- Tempo de clipe: use `ft()` (ou `onFrame`), nunca `f3`, que arredonda para cima e deixa um quadro preto no corte. `align` confere tudo ao abrir, em cada `commit()` e na exportação.
- Velocidade (`speed` no clipe): tempo de mídia é sempre `srcAt(c, lt)`, e quem move o começo de um clipe soma `d * rate(c)` em `srcIn`.
- Curvas: uma tabela só (`EF`, em `model.ts`), para imagem, som e cor. A curva de um keyframe sai sempre de `easeFn()`, que inclui a Bézier.
- Nome de arquivo de projeto: `cleanName()` (`model.ts`), igual na interface, no processo principal e no MCP.
- Não volte a usar o GSAP: a licença dele restringe editores visuais de animação. O Avantik é GPL-3.0: confira se a licença é compatível antes de adicionar qualquer dependência.
- `projects/` tem trabalho pessoal e fica fora do Git, menos `relogio-laptop-controle`, que o `pack.mjs` embute como exemplo. Nunca sobrescreva os projetos de lá; teste com cópias.
