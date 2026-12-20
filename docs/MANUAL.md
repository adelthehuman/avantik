# Manual do Avantik

Editor de vídeo e animação para Mac e Windows (Electron + TypeScript), com motor de animação próprio.
O mesmo motor desenha a prévia e renderiza o vídeo, então o que aparece no editor é o que sai no arquivo.

## Instalação

Precisa de um Mac com Apple Silicon e macOS 27.2 ou mais novo, [Node.js](https://nodejs.org) e as ferramentas de linha de comando do Xcode.

    npm install
    brew install libvpx opus dav1d cmake
    ffmpeg/build.sh            # compila o ffmpeg que vai dentro do app (cerca de 1 minuto)
    whisper/build.sh           # compila o motor das legendas, que também vai dentro do app
    npm run app                # gera "Avantik.app" nesta pasta
    npm run dmg                # gera o app e o instalador, em out/

**FFmpeg:** o app usa o ffmpeg e o ffprobe que leva dentro dele e só recorre aos do sistema se eles faltarem ou não abrirem. O `ffmpeg/build.sh` baixa o código oficial, confere o SHA-256 e compila uma versão LGPL, para macOS 27 ou mais novo; as licenças vão em `Contents/Resources/ffmpeg/LICENSES.txt`. x264 e x265 são GPL e ficam de fora: a opção de exportar sem o chip do Mac só aparece se houver um ffmpeg do sistema com eles (`brew install ffmpeg`).

**Instalador:** o `.dmg` traz o app, o atalho para Aplicativos e um texto com as instruções. O app não tem certificado da Apple, então o macOS bloqueia a primeira abertura num Mac que o baixou: é preciso ir em Ajustes do Sistema › Privacidade e Segurança e clicar em **Abrir Mesmo Assim**, uma vez para cada versão baixada.

## Comandos

    npm start                  # compila e abre o editor
    npm run app                # gera "Avantik.app" nesta pasta
    npm run typecheck          # confere os tipos
    npx electron . --render projeto.json saida.mp4 [opções]

Opções de render: `--size 2160` (lado menor), `--fps 60`, `--quality baixa|media|alta|maxima`,
`--codec h264|hevc|prores|prores4444`, `--hw` (codificação por hardware), `--transparent` (ProRes 4444 com alfa), `--row N` (linha do CSV), `--range 10,15` (só um trecho, em segundos), `--jobs 4` (janelas desenhando ao mesmo tempo).

Abre o que o ffmpeg lê (H.265, ProRes, HDR, MKV, AVI, WMV…) e imagens HEIC, TIFF e RAW pelo macOS. A exportação lê os quadros direto do arquivo original.
H.264 e H.265 (inclusive HDR do iPhone) tocam em tempo real direto do original: a placa de vídeo decodifica e um shader aplica a cor. MKV e TS são só reempacotados.
Os outros formatos, e qualquer arquivo que falhe nesse caminho, usam proxies feitos em segundo plano em `~/Library/Application Support/Avantik/Proxies` e apagados após 30 dias sem uso. Em Projeto › Prévia dá para escolher sempre cópias leves.
HDR (HLG e PQ) passa por um LUT para BT.709, calibrado com a conversão do macOS.
**Cor e LUT** (vídeos e fotos): LUTs `.cube` seus, exposição, contraste, luzes, sombras, temperatura, tonalidade e saturação, com keyframes. Prévia e exportação usam o mesmo shader.

## Erros e registros

Todo erro tem um código por área (`APP`, `PRJ`, `MED`, `AUD`, `IMP`, `EXP`, `MCP`), uma mensagem e uma dica de conserto. A lista está em `src/errors.ts`.

- **Na tela:** o diálogo tem Copy details e Report bug. O que não impede de continuar aparece como aviso rápido, e o que tem saída própria (uma miniatura que faltou) só vai para o registro.
- **Registros:** `~/Library/Logs/Avantik/avantik-AAAA-MM-DD.log` (macOS) ou `%APPDATA%\Avantik\logs\` (Windows), com as versões do app, do sistema e do processador. Ficam os 14 mais recentes. Help › Show Log Files abre a pasta.
- **Relato:** Report bug (ou Help › Report a Bug…) mostra o texto inteiro antes; a pessoa copia e cola na página do GitHub. O app não envia nada sozinho.
- **Privacidade:** caminhos, nomes de arquivos e textos do projeto são trocados por `<private>` ou `<path>` antes de gravar.

## Conexão com o Claude (MCP)

O Claude pode ler e editar o projeto aberto, importar arquivos, salvar e exportar, sem escrever o JSON inteiro. Vem desligada: File › Claude Connection… liga e mostra o comando para o Claude Code e a configuração para o Claude Desktop.

- **Ferramentas:** resumo do projeto, lista e detalhe dos clipes, adicionar, mudar, aparar, dividir e apagar clipes, keyframes, legendas em lote, imagem de um quadro e desfazer. `set_keyframes` aceita a curva `bezier` com quatro alças. `add_clips` pode criar o clipe já com os keyframes. `set_counter` cria ou configura um contador (faixa, tempo, formato e tipo) num passo. `set_shake` aplica o tremor num passo, com intensidade, velocidade, semente e keyframes. Numa camada de efeito, os elementos das pistas de baixo tremem dentro da área e a camada fica parada. Em vídeo, foto, texto e formas, treme o próprio clipe. `set_mask` põe, muda ou tira a máscara de camadas de efeito, vídeos, fotos, formas e aninhados num passo: forma ou desenho (caminho SVG), posição, tamanho, giro, borda suave, inversão e keyframes. `track_mask` faz a máscara seguir um rosto ou um objeto (o mesmo Track face e Track object do painel); sem esperar o fim, chamar de novo só com o id mostra o andamento.
- **Recorte, fala e formas:** `make_person_mask` gera a máscara de pessoa de um vídeo ou foto (o mesmo Make mask do inspetor) e liga o recorte quando fica pronta; com uma cópia do vídeo por cima, as artes ficam atrás da pessoa. `transcribe_captions` transcreve a fala de um clipe pelo Whisper localmente e põe as legendas numa pista nova; o Whisper precisa ter sido preparado uma vez pelo Generate captions. Os dois seguem trabalhando depois da resposta: chamar de novo com o mesmo id mostra o andamento. `add_clips` com `type: "path"` e `d` (caminho SVG) cria forma livre, e `mask_path` desenha uma máscara no clipe, em pixels do próprio clipe.
- **Projeto e pistas:** `set_project` muda tamanho do quadro (as posições vão junto), quadros por segundo, cor de fundo e a linha da planilha; `set_tracks` dá nome, esconde, silencia ou torna pistas de legenda, sem mexer nas que a pessoa trancou; `detach_audio` separa o som dos vídeos; `save_preset` salva um aninhado como preset.
- **Em lote:** `batch_edit` muda propriedades e keyframes de vários clipes. `animate` grava curvas inteiras. `apply_effects` põe os mesmos efeitos em vários clipes. `apply_preset` insere um preset salvo, com as mídias que ele copiou. `list_presets` lista os presets. `inspect_project` e `project_state` devolvem um resumo: pistas, ids, tipos, começo e fim, aninhados e referências de mídia, sem o JSON inteiro e sem caminhos de arquivo. `props` pede só os campos que interessam. Um item inválido recusa o pedido inteiro. Cada um desses pedidos é um passo do ⌘Z.
- **Mudanças:** aparecem na hora. Cada pedido vale inteiro ou não vale, e é um passo só do ⌘Z. Pista trancada é respeitada.
- **Arquivos:** importa mídias, fontes, LUTs e CSV pelo caminho; salva no arquivo do projeto ou num nome novo; exporta vídeo (com o andamento na tela e o botão Cancel) e legendas. Nunca troca um arquivo que já existe sem o pedido trazer `overwrite`, e nem assim um arquivo usado no projeto.
- **Cortes:** tira um ou vários trechos de uma vez, em todas as pistas, e fecha o espaço. A fala perde exatamente aquele trecho; legendas, artes, música e efeitos sonoros que atravessam o corte só encurtam. Quem começa dentro do corte e segue depois também só encurta. Se houver pista travada depois do corte, ele recusa, para nada sair de sincronia. Com No gaps ligado, a primeira pista de vídeo emenda de novo depois.
- **Ligação, sem espaços e pastas:** o Claude não liga esses modos. `get_project` diz se Link e No gaps estão ligados. Com a ligação, mover um clipe da V1 move os clipes das outras pistas que começam dentro dele, e apagar uma mídia da V1 apaga esses clipes. Sem espaços, a V1 fica emendada. `trim_clips` na V1 também apaga quem começa no trecho tirado. Um vídeo colocado na V1 empurra os clipes da frente. `set_media_bins` organiza as pastas da janela de mídias; apagar a pasta não apaga os arquivos. `import_media` pode colocar a mídia nova numa pasta que já existe. `update_clips` com `media` troca o arquivo do clipe quando é do mesmo tipo e cabe; um arquivo mais curto recusa o pedido inteiro.
- **Velocidade:** muda a de clipes de vídeo e áudio, com a mesma regra do painel.
- **Aninhados:** junta, desfaz, abre e separa. As ferramentas enxergam só a timeline aberta; a exportação e o salvamento são sempre do projeto inteiro.
- **Aviso na barra de cima:** "Claude: waiting" (ligada, ninguém conectado), "Claude connected", "Claude is working" ou "Claude: not working" (não conseguiu ligar). Some quando está desligada.
- **Onde passa:** por um soquete/pipe local que só o seu usuário abre. O que o Claude lê, inclusive quadros e legendas, vai para a sua conta do Claude.

Se o app mudar de pasta, copie o comando de novo.

## Estrutura

- `src/mcp`: conexão com o Claude. `spec.ts` (ferramentas, propriedades e limites), `curves.ts` (planeja as curvas de `set_keyframes`, `add_clips`, `batch_edit` e `animate`) e `bridge.ts` (programa que o Claude abre, `dist/mcp.js`); o soquete fica em `src/main/mcp.ts` e a execução em `src/editor/mcp.ts`
- `src/library`: presets, favoritos, recentes e preferências da janela. `place.ts` monta e insere o preset sem disco; `store.ts` grava nos dados do app. O canal fica em `src/main/library.ts`
- `src/editor/link.ts`: ligação com a primeira pista de vídeo e o encaixe sem buracos. `src/editor/graph.ts`: editor de curvas. `src/editor/assets.ts`: abas da janela de mídias e a busca
- `src/errors.ts`: catálogo de erros, `AvantikError` e limpeza de dados pessoais. `APP-009` é falha ao gravar a biblioteca; `APP-010` é um arquivo dela que falta

- `src/engine/model.ts`: modelo do projeto, presets, CSV e utilidades
- `src/engine/anim.ts`: motor de animação (trilhas, curvas, cores e transformações). O valor de cada instante não depende do caminho até ele
- `src/engine/engine.ts`: monta o DOM e liga cada clipe às suas animações
- `src/engine/path.ts`: curvas Bézier, leitura de SVG e biblioteca de formas
- `src/editor/shapes.ts`: caneta, edição de pontos e importação de SVG
- `src/editor/app.ts`: interface com palco, timeline e inspetor
- `src/main/main.ts`: janela, menus, arquivos e exportação quadro a quadro pelo ffmpeg
- `src/engine/audio.ts`: equalizador, compressor, reverberação e distorção, o mesmo processador na prévia e na exportação. O medidor de pico da barra é só a mix da prévia
- `src/editor/sound.ts`: gráficos do equalizador e do compressor
- `src/main/media.ts`: leitura de mídia com o ffmpeg, LUT de HDR e proxies
- `src/main/mp4.ts`: índice dos quadros de MP4/MOV, para ler direto do original
- `src/engine/grade.ts`: shader de cor e LUT (prévia e exportação) e leitor de `.cube`
- `src/editor/player.ts`: decodificação em tempo real (WebCodecs) e sincronia com a timeline
- `src/main/pipe.ts`: linha de execução que troca quadros com o ffmpeg
- `src/engine/motion.ts`: motion blur e máscaras
- `src/engine/track.ts`, `src/main/track.ts` e `tools/track.swift`: rastreamento de rosto e objeto
- `src/render/render.ts`: página escondida usada para renderizar
- `projects/`: todos os projetos, um por pasta. O app abre e salva aqui por padrão

## 3D
Cada clipe tem giro (Y), inclinação (X), profundidade, distância da câmera, espessura e chanfro (bevel), todos menos a espessura e o chanfro com keyframes. Com espessura acima de zero, texto (inclusive letras com furos internos, qualquer fonte instalada, do Google ou importada), formas, fotos (com recorte automático de logos PNG transparentes) e vídeos viram malhas 3D reais em WebGL2 com Z-buffer por hardware, paredes laterais sombreadas com iluminação de estúdio, chanfro opcional e tampa traseira — idênticos na prévia e na exportação. Clipes vinculados dividem o mesmo espaço 3D; um nulo no topo funciona como câmera.

## Ajustes

**Avantik › Settings…** (⌘,) reúne:

- **Language**: English (padrão) ou Português (Brasil). Troca só a interface, na hora, inclusive os menus; o projeto, os nomes de clipes e pistas e as legendas não mudam. A tradução fica em `src/i18n/pt.ts` (textos da tela e o catálogo de erros) e é aplicada por `src/editor/i18n.ts`, que troca os textos na tela sem mexer no código que os escreve.
- **Interface size**: Small (90%), Normal ou Large (115%). Muda o zoom da janela toda.
- **Storage**: o tamanho e um botão para apagar as cópias de prévia, a voz separada e as máscaras de pessoa. O que se apaga é refeito quando um clipe precisa; as máscaras, só com **Make mask**. A lista também tem fluxo óptico, clipes revertidos, mídia ampliada, pacotes extraídos, quadros extraídos, cópias de recuperação e registros. **Clear all caches** apaga tudo de uma vez e pede confirmação antes, porque parte disso não volta sozinha. Com uma exportação rodando, o app pede para esperar.
- **Downloaded models**: o modelo do Whisper e, se o app precisou compilar um, o motor (whisper.cpp e o CMake baixado), com o tamanho e um botão para apagar. Voltam na próxima vez que você gerar legendas. Com o Whisper rodando, o app pede para esperar.

## Painel, prévia e fontes

- O painel do clipe tem as abas **Controles**, **Efeitos** e **Áudio** (só aparecem as que servem para o clipe). Cada valor tem slider e campo; o campo aceita valores além do slider, e dois cliques no nome voltam ao padrão.
- Os painéis mudam de tamanho: arraste a borda da janela de mídias ou de legendas, do inspetor, da timeline ou do gráfico. Dois cliques na borda voltam ao tamanho original. A escolha fica no app, e a prévia nunca some: ela tem um tamanho mínimo.
- O botão de layout no topo põe a prévia na lateral, com a altura toda da janela. Projetos verticais já abrem assim, mudar a proporção do projeto entre vertical (altura maior que largura) e horizontal (ou quadrado) troca o layout automaticamente, e a primeira mídia visual colocada numa timeline vazia ajusta a proporção do projeto para acompanhar o arquivo. A divisória é arrastável; dois cliques nela voltam à largura automática.
- O campo **Fonte** lista as fontes instaladas no sistema (`src/editor/fonts.ts`), as importadas e as do Google, com busca. Só aparecem os pesos que a fonte tem.
- **Contador**, no texto: liga um número que sobe ou desce no lugar do texto. Tem valor inicial e final, começo e duração em segundos a partir do clipe, direção, casas decimais (o arredondamento vem antes dos separadores), marca decimal (ponto ou vírgula), separador de milhar à parte, prefixo, sufixo, zeros à esquerda e suavização. A fonte, o tamanho, a cor e o alinhamento continuam os do texto. Desligado, o texto volta igual. A legenda exportada (`.srt`) usa o texto gravado, não o número da tela.

## Camadas de efeitos

Clipes do tipo `fx` (botão **Efeitos**) mudam tudo o que está nas pistas de baixo, dentro da área da camada. Usam `backdrop-filter` com filtros CSS e SVG, animados pelo mesmo motor, e por isso saem iguais na prévia e no vídeo. Na aba **Cor** (disponível tanto em camadas de efeito quanto em vídeos e fotos), há **Rodas de cor (Lift / Gamma / Gain)** com controle de cor e luminância para sombras, meios-tons e realces (com suporte a keyframes). O botão **Escopos** (ou `Visualizar › Escopos de vídeo`) abre um painel flutuante, arrastável e redimensionável com **Vectorscope Rec.709** (alvos 75% e linha de tom de pele), **Luma Waveform**, **RGB Parade** e **Histograma** ao vivo. Não aceitam LUT 3D, 3D nem pai.

**Máscara da camada:** a seção **Mask**, na aba Controls, limita os efeitos a uma forma: retângulo, círculo, forma da biblioteca ou desenho com a caneta. Posição, tamanho, giro, cantos e borda suave aceitam keyframes. **Invert** aplica os efeitos só fora da forma. As medidas são em % da camada, e a máscara anda com ela. O tremor também respeita a máscara: só treme o que tem o centro dentro da forma (a borda suave não conta). Trocar o preset da camada mantém a máscara.

**Rastreamento**, na mesma seção Mask, 100% local e sem internet (Apple Vision no macOS; YuNet + VitTrack ONNX no Windows): a máscara passa a seguir o vídeo que está embaixo dela, com keyframes de posição e tamanho que dá para editar depois. Vale para camadas de efeito e também para a máscara de vídeos, fotos e formas.

- **Track face** segue um rosto: o mais perto da máscara ou, sem máscara, o maior. Não precisa de máscara antes: ele cria um círculo que cobre a cabeça. Passa por cortes secos quando há um rosto só na cena.
- **Track object** segue o que está dentro da máscara no cursor, para a frente e para trás. Deixe pouca folga em volta do objeto. Num corte seco ele se perde, e a máscara fica parada dali em diante.
- **Mask size follows** desligado mantém o tamanho da máscara.
- O aviso no fim diz em quanto do tempo o alvo não foi visto. Para esconder um rosto, confira o vídeo inteiro antes de publicar: de costas, coberto ou muito pequeno, o rosto pode não ser achado.
- O trecho seguido é aquele em que os dois clipes aparecem juntos. Se mudar a posição, o corte ou a velocidade do vídeo depois, rastreie de novo. Não funciona com 3D nem com um vídeo dentro de um aninhado visto de fora: abra o aninhado.

**Shake**, nesse mesmo menu, é uma camada que fica parada. Os sliders ficam em **Layer effects**, na aba Effects: **Shake** é a intensidade e **Shake speed** é quantas vezes o deslocamento muda por segundo. O que está nas pistas de baixo, com o centro dentro da área (retângulo ou elipse), recebe o deslocamento e o giro. Vários tremores somam. Dentro de um aninhado, o tremor só alcança o que está nesse aninhado; uma camada de fora move o aninhado inteiro. Um clipe com pai acompanha o pai e não treme por conta própria. Áudio não treme. Pista escondida não treme. Intensidade, velocidade, horizontal, vertical e rotação aceitam keyframe. Intensidade 0 tira o deslocamento. Velocidade 0 segura um deslocamento. A rotação não depende da intensidade. Semente e suavização não têm keyframe. O mesmo quadro cai no mesmo lugar, na prévia e na exportação, mesmo voltando o playhead ou indo direto a um quadro. Escolher outro preset da camada desliga o tremor.

## Timeline e reprodução

- A interface do app é em inglês.
- Arrastar o nome de uma pista muda a ordem dela. O `+` que aparece entre dois nomes cria uma pista ali.
- Soltar um clipe, ou um item de Shapes, Text, Media, Effects ou do Finder, no vão entre duas pistas cria uma pista nova naquele lugar. Em cima de uma pista ocupada que não seja a primeira de vídeo, também. Na primeira pista de vídeo (V1, a de baixo), soltar em cima ou entre clipes empurra os clipes da frente para o novo caber. Com **No gaps** ligado, o ponto onde se solta escolhe a vaga e a pista emenda, sem buraco. Se a V1 estiver travada ou tiver um clipe que não é mídia, continua valendo a pista nova.
- **Link** e **No gaps**, ao lado de Ripple delete, começam desligados. A escolha fica no app, não no projeto. **Link**: mover um clipe da V1 leva junto todo clipe de outra pista (áudio, ajuste, efeito, legenda ou qualquer tipo) cujo início cai dentro do clipe. Apagar um clipe de mídia da V1 apaga esses também. Pista travada não entra. Um clipe que começa exatamente no fim do clipe da V1 fica. **No gaps**: enquanto a V1 tem um arquivo de mídia, ela não fica com buraco. Mídia solta nela anda para trás até encostar. Com Link ligado, os clipes ligados andam junto. Se um deles ficaria por cima de outro na mesma pista, ele vai para uma pista nova do mesmo tipo (áudio, legenda ou vídeo). Arrastar um clipe da V1 com No gaps ligado reordena pela posição em que se solta e emenda de novo. Ligar No gaps emenda na hora. Abrir um projeto não emenda sozinho.
- Arrastar no vazio da timeline seleciona vários clipes; ⇧ clique soma ou tira; ⌘A seleciona tudo. Mover, dividir, duplicar e apagar valem para a seleção. Para correr o cursor, arraste na régua.
- A altura das pistas é só visual: o menu ao lado de **Time**, na régua, escolhe Compact, Normal, Expanded ou Auto. Auto usa Compact quando há mais de 14 pistas. A escolha fica no app, não no projeto, e não entra no desfazer. Não há arrastar para redimensionar.
- Em cada pista de vídeo, o botão **Both / Thumbs / Wave** no cabeçalho troca a apresentação: miniaturas e forma de onda juntas (o padrão, e o que projetos antigos mostram), só miniaturas, ou só a forma de onda. Pista de áudio continua só com a forma de onda. Trocar isso não muda o arquivo nem o clipe; as miniaturas e os picos ficam em memória. A escolha entra no projeto e no desfazer, como mudo e trava.
- **V** é a ferramenta de seleção (o cursor normal). **C** é a lâmina: o cursor vira uma lâmina vertical, e um clique num clipe divide só esse clipe, no instante do clique; **⇧ clique** com a lâmina divide todas as pistas destravadas na posição clicada. Para dividir todos na playhead, use ⇧C. **A** e **⇧A** continuam sendo ações de seleção, não ferramentas. Esc volta para a seleção antes de limpar a seleção. Os botões Selection e Blade, ao lado de Split, mostram a ferramenta ativa. V e C não disparam dentro de um campo de texto, e trocar de ferramenta não altera clipes.
- **Duplicar** tem dois modos: **Duplicate forward** (`⌘D`) cria uma cópia à frente na mesma pista (ou numa pista livre se houver sobreposição), e **Duplicate to layer** (`⇧⌘D`) cria uma cópia no mesmo instante em outra camada livre do mesmo tipo.
- **Z** (ou **Detach audio / Restore audio** no inspetor e no menu de contexto) separa o áudio de um vídeo para uma pista própria; apertar **Z** de novo num vídeo que já teve o áudio separado devolve o som ao clipe de vídeo sem apagar o clipe de áudio extraído.
- **Extract frame** (na barra de transporte ou em **File › Extract Current Frame**) renderiza o quadro atual na resolução do projeto em PNG e coloca a imagem direto na janela de mídias do projeto.
- **Speed ramp** (na seção Speed ramp de clipes de vídeo e áudio) permite variar a velocidade do clipe de 0,1× a 10× ao longo do tempo com presets prontos (Montage, Hero Time, Bullet, Flash In, Flash Out, Speed Up, Slow Down, Pulse) e curva Bézier editável (arrastar pontos e alças, clique duplo para adicionar ponto, clique direito para remover). A duração do clipe ajusta pela integral da curva para manter o mesmo quadro final, keyframes e legendas ligadas acompanham o remapeamento de tempo, e prévia e exportação (vídeo e áudio, com ou sem mudança de tom) usam a mesma curva.
- **Optical flow (0.5x)** (em clipes de vídeo, local no macOS via Apple Vision `tools/flow.swift` e no Windows via RIFE 4.9 ONNX com DirectML) calcula fluxo óptico bidirecional e sintetiza quadros intermediários (2× fps), com proteção contra cortes secos. Ao ativar, o clipe passa para 0,5× automaticamente se estiver em velocidade normal; o vídeo 2× fica em cache em `Flow/` nos dados do app (limpável em **Settings › Storage › Optical flow**), e prévia e exportação usam exatamente os mesmos quadros fluidos. Erro: MED-012.
- **Text animation** (em clipes de texto e legendas) reúne presets prontos (Caption pop, Caption pill, Karaoke glow, One-word punch, Word by word, Cinematic title, Typewriter, Wave letters, Neon flicker, Hand-drawn), animações de entrada e saída por letra ou palavra (Pop/Rise/Drop/Blur/Wave/Swing letters, Pop/Rise/Blur words, Expand tracking, Glitch text), **loops contínuos** (Float, Pulse, Bounce, Wiggle, Pendulum sway, Wave letters, Bouncing letters, Neon pulse, Color cycle, Hand-drawn jitter) e **animações por palavra** sincronizadas aos tempos do Whisper (ou distribuídas na duração do clipe): Highlight active word, Karaoke fill, Highlight box, Pop/Bounce/Glow/Underline active word, Word by word, Fade word by word e One word at a time — com botão **Apply to whole track** para aplicar a todas as legendas da pista.
- O botão direito abre um menu no item: na janela de mídias (colocar na timeline, mostrar no Finder, renomear, informações, mover para uma pasta, tirar da janela, e **Add to Favorites** em foto, vídeo e áudio; numa pasta, abrir, renomear ou apagar; no vazio, **New folder**), no clipe (cortar, copiar, colar, duplicar, dividir na playhead, apagar, apagar e fechar o espaço, separar o áudio, renomear, mostrar o arquivo, copiar e colar a aparência, e **Save as Preset** num aninhado), na pista (criar acima ou abaixo, renomear, duplicar, travar, mudo, mostrar ou esconder, apagar se estiver vazia) e no vazio da timeline (colar, criar pista, inserir mídia). Só aparecem as ações que cabem naquele item. Não há solo.
- **G**, ou o botão **Graph**, abre o editor de curvas entre a barra e a timeline. Ele mostra a propriedade numérica escolhida, os keyframes no tempo e a curva. Dá para escolher linear, suave, entrada, saída ou Bézier, arrastar as alças, selecionar e mover vários keyframes, e aproximar na horizontal e na vertical. **Reset** volta a curva para suave. Back, bounce, elastic e hold continuam as mesmas funções e aparecem sem alças. Cores não entram no gráfico: a curva delas fica no inspetor. A Bézier personalizada é gravada no keyframe do projeto (`bz`, com a interpolação `bezier`). Arrastar a alça de linear, suave, entrada ou saída passa a curva para Bézier e grava os pontos. A prévia atualiza na hora. A exportação usa a mesma conta. Um clipe em pista travada não é editado.
- A reprodução anda nos quadros por segundo do projeto (`play()` em `src/editor/app.ts`), como na exportação.
- Um clique para mover pega o clipe já selecionado, mesmo quando há outro por cima no mesmo ponto. O de cima só entra na seleção se o de baixo não estiver selecionado.
- **L** com a prévia tocando passa para 2× (o tempo e o som). Espaço ou **K** pausam e voltam a 1×.
- A barra de transporte mostra o nível da mix da prévia, depois do volume, dos fades, do equalizador, do compressor, da distorção e da reverberação de cada clipe. A escala vai de −48 a +6 dB, com uma marca em 0 dB. A lâmpada CLIP acende por cerca de 1,5 s quando alguma amostra passa de 0 dB. É o som que sai nos alto-falantes da prévia. A exportação mistura o som no ffmpeg, à parte, com o mesmo grafo quando há efeito ou volume animado.
- **Reverberação** e **Distorção** ficam no painel de áudio, com liga/desliga e sliders. Não têm keyframe, como o equalizador e o compressor. A reverberação tem mistura, tamanho da sala, decaimento (até 8 s, até −60 dB) e amortecimento. A distorção tem drive, tom e mistura. Mistura em zero, ou drive em zero, deixa o som igual. Na distorção, o caminho molhado passa por um limitador e o seco não. A reverberação não usa esse limitador: o retorno de cada pente fica abaixo de 1, então a cauda decai pelo tempo do slider. A sala sai alta o bastante para se ouvir na mistura padrão, e só um pico que passaria do máximo é arredondado. O seco da sala continua em linha reta. A sala continua soando depois do fim do clipe, pelo tempo de decaimento, na prévia e na exportação. Pausar corta a cauda. A exportação não fica mais longa que o projeto: o que passar do fim é cortado. **Apply the sound effects to the whole track** copia equalizador, compressor, reverberação e distorção para os outros clipes com som da mesma pista.
- **Normalize**, na seção Audio de clipes de áudio e vídeo, mede o trecho usado pelo clipe com o FFmpeg (`ebur128`, loudness integrado e pico verdadeiro) e ajusta o Volume para o alvo escolhido (−14 LUFS Web, −16 LUFS Voz, −23 LUFS Broadcast, ou pico em −1 dB / −3 dB), sem ultrapassar o pico de −1 dBFS nos alvos em LUFS. Com Voice ligado, mede o som já separado; com keyframes de volume, escala a curva mantendo o desenho. Prévia e exportação saem iguais. Erro: AUD-007.
- **Voice**, no painel de áudio de vídeos e áudios, separa a voz do resto localmente (Apple `AUSoundIsolation` no macOS; HTDemucs ONNX no Windows). **Isolate voice** deixa só a voz; **Remove voice** deixa todo o resto (música, ambiente, ruído), que é o original menos a voz. Na primeira vez em cada arquivo o app separa o som inteiro (cerca de 1 s para cada minuto) e guarda os dois resultados em `Voice/` nos dados do app, em FLAC, alinhados com o original. Enquanto isso o clipe toca o som original e a seção mostra a porcentagem. A prévia, a exportação e o Whisper usam os mesmos arquivos; equalizador, compressor e os outros efeitos vêm depois da separação. Arquivos parados há 30 dias são apagados; **Settings › Voice isolation › Clear** apaga todos, e o app faz de novo quando precisa. Erro: AUD-006; escolha a opção de novo para tentar outra vez.

## Aninhados

**Nest** (⌥G) junta os clipes selecionados numa timeline própria, que aparece como um clipe só. **Unnest** (⇧⌥G) desfaz.

- Dois cliques abrem o aninhado, na timeline ou na prévia. A trilha em cima da timeline mostra onde você está. Esc volta quando nada está selecionado e a ferramenta já é a de seleção.
- O clipe aninhado tem posição, escala, 3D, opacidade, efeitos, máscara, motion blur, animações, volume e fades próprios. O que passa da borda do quadro dele é cortado.
- Clipes ligados por vínculo vão sempre juntos: levar só uma parte da família tiraria os clipes do lugar.
- Duplicar ou dividir um aninhado mantém o mesmo conteúdo nas cópias: mudar por dentro muda todas. **Make this one independent** separa.
- A duração do projeto conta só o que aparece na timeline: o conteúdo que passa do fim de um aninhado aparado não estica a exportação.
- No máximo **3 níveis**, um dentro do outro, para a prévia e a exportação não pesarem demais.
- Camadas de efeitos e modos de mesclagem dentro de um aninhado só mudam o que está nele.
- Ao desfazer, posição, escala e rotação passam para os clipes. Opacidade, efeitos, máscara e animações do próprio aninhado ficam de fora, e o app avisa.

**Vínculo (parent) e profundidade:** clipes vinculados são desenhados na altura do pai mais alto da família. A pista dos filhos só decide a ordem entre eles. Por isso o nulo que controla um grupo deve ficar na pista em que o grupo deve aparecer; numa pista abaixo do fundo, ele esconde o grupo inteiro.

**Save as Preset**, no botão direito de um clipe aninhado, pede nome, descrição e categoria. Guarda a sequência inteira: tempos, animações e keyframes, efeitos, texto, formas, máscaras, vínculos e áudio. As mídias, as LUTs e as fontes que têm arquivo são copiadas para `preset-media`, nos dados do app (`~/Library/Application Support/Avantik`). O nome do arquivo vem do conteúdo, então a mesma mídia não é copiada de novo. Fontes do sistema ficam só pelo nome da família. O preset continua se o projeto ou os originais saírem do lugar. Inserir cria uma cópia funcional, com ids novos, e reaproveita no projeto a mídia que já aponta para o mesmo arquivo copiado. A aba **Presets** busca, mostra uma miniatura quando há uma, inspeciona, insere na timeline, duplica e apaga. Apagar pergunta "Are you sure you want to delete this preset?" e oferece Cancel e Delete. A mídia que outro preset ainda usa fica. Apagar o último preset que usa um arquivo pode remover a cópia que um projeto fechado ainda referencia. Aninhados só de formas ganham um desenho esquemático; foto e vídeo usam o arquivo copiado.

## Mídias, máscaras e motion blur

- **Janela de mídias** (botão **Media**): tudo o que foi importado, com busca, filtro por tipo e quantas vezes cada item é usado. Importar põe o arquivo só nela; arraste para a timeline ou para o palco, ou dê dois cliques, para usar. Soltar do Finder direto na timeline importa e já cria o clipe. As abas são **Project**, **Favorites**, **Presets** e **Recent**.
- Na aba Project, o menu **Sort media** ordena por data de entrada, mais recentes, nome, tipo ou duração. Itens antigos, sem data, ficam na ordem em que entraram. O botão de lista, ao lado, troca os quadrinhos por uma lista com nome, tipo, duração e tamanho da imagem; a escolha fica no app. **New folder** cria uma pasta deste projeto. O botão direito abre, renomeia ou apaga: o que estava na pasta, e as pastas de dentro, sobem um nível. O arquivo no disco não sai. Arrastar um item para o desenho de uma pasta move. Sem busca e no filtro All, a pasta aberta mostra só o que está nela. A busca, e os filtros Video, Photo e Audio, olham o projeto inteiro. Clicar num item mostra a prévia dele no lugar da prévia da timeline, com o nome no canto (**Media preview**), e pausa a timeline. O vídeo toca com som, e Espaço toca e pausa. Clicar em qualquer outro lugar, apertar Esc, arrastar o item ou colocá-lo na timeline traz de volta a prévia do projeto. Arrastar uma mídia da janela para um clipe da timeline do mesmo tipo troca o arquivo desse clipe e mantém o lugar e a duração. Se o arquivo for mais curto do que o clipe precisa, **Shorter media** explica e não troca.
- **Favorites** é uma biblioteca do app, fora de cada projeto, em `favorite-media`. **Add…** copia do Finder. O botão direito numa foto, vídeo ou áudio do projeto tem **Add to Favorites**. O nome original é mantido quando dá; um nome repetido ganha um sufixo. O mesmo arquivo, pelo conteúdo, não é copiado de novo. Dá para buscar, filtrar por tipo, ver, arrastar para a timeline, e no botão direito usar **Reveal stored file** ou **Reveal original**. Tirar um item apaga a cópia guardada. **Clear** avisa que as cópias de Favorite Media serão apagadas e que os arquivos fora dessa pasta, inclusive os originais, ficam. Um arquivo que falta, um tipo que o app não abre, ou uma cópia interrompida não derruba a biblioteca.
- **Recent** lista mídias já importadas, pelo caminho, sem fazer outra cópia, e vale entre projetos. Um arquivo que sumiu continua na lista.
- A busca (**⌘K**, o botão de lupa, ou File › Search Assets) acha mídia do projeto aberto, favoritos, presets e recentes, e filtra por categoria. File › Favorite Media e File › Presets abrem essas abas. Arrastar da janela de mídias, dos favoritos ou dos presets para a timeline usa o mesmo encaixe de pista que já existia.
- A janela lembra, entre aberturas, a altura das pistas, o zoom da timeline, a janela de mídias, a aba dela, a ordem da mídia, a lista ou os quadrinhos, o tamanho dos painéis, Link, No gaps, o gráfico, as seções abertas do inspetor, a aba do inspetor e o layout. Isso fica em `workspace.json`, nos dados do app. Seleção, playhead, desfazer e o projeto em si não entram nesse arquivo. As pastas da janela de mídias ficam no projeto.
- **Máscara** (formas, fotos, vídeos, textos, aninhados e camadas de efeito): retângulo, círculo, formas da biblioteca ou desenho próprio com a caneta. Posição, tamanho, giro, cantos e borda suave aceitam keyframes, e dá para inverter. **Adjust on preview** move a máscara no palco.
- **Crop**, em fotos e vídeos: Left, Top, Right e Bottom cortam uma porcentagem de cada borda. O botão **Crop** ajusta no palco: arrastar uma borda corta, arrastar por dentro move a janela. O encaixe (Fill, Fit inside, Stretch) continua valendo. A prévia e a exportação desenham o mesmo recorte. Esc sai do ajuste.
- **Pessoa**, em vídeo ou foto (local no macOS via Apple Vision e no Windows via RobustVideoMatting ONNX): escolha Fast, Balanced ou Accurate e clique em **Make mask**. No vídeo, a máscara cobre só os segundos do arquivo que esse clipe usa (duração vezes a velocidade). Esticar a borda esquerda ou a direita gera só os segundos novos e junta na mesma máscara. Enquanto isso não termina, a parte nova mostra o quadro inteiro. Encolher, dividir ou mover não gera de novo. Outro clipe do mesmo arquivo, fora do trecho já guardado, completa a mesma máscara. Numa foto, a máscara é um quadro só da imagem inteira: alongar o clipe não gera de novo. Fast é a mais rápida. Accurate guarda mais do cabelo e demora mais. O app guarda uma máscara pequena, não um segundo vídeo. **Show only the person** liga a máscara dessa qualidade. A prévia e a exportação mostram a mesma máscara. Sem pessoa no quadro, o fundo some mesmo assim. A máscara fica nos dados do app, fora do projeto, e serve para todos os clipes daquele arquivo. Se o arquivo mudar, é preciso gerar de novo. Máscaras paradas há 30 dias são apagadas.
- **Clear Cache…**, no menu File, apaga as cópias de prévia, a voz separada, as máscaras de pessoa, o fluxo óptico e os registros. A prévia, a voz e o fluxo óptico são feitos de novo quando preciso. A máscara de pessoa só volta quando você clica em **Make mask** outra vez. Não apaga o projeto, as cópias de segurança nem os clipes revertidos e ampliados, que são mídia do projeto e só se apagam em Settings. Se uma exportação estiver rodando, o app pede para esperar.
- **Motion blur**: o botão acima da timeline liga e desliga nos clipes selecionados, ou no projeto inteiro quando nada está selecionado. 100% equivale a um obturador de 180°. Em objetos 3D extrudados, o borrão é aplicado na direção do movimento.
- **Shake**, no clipe de vídeo, foto, texto ou forma: o próprio clipe treme, somado ao tremor das camadas de cima. O deslocamento entra na posição e na rotação e acompanha pai e 3D. Intensidade 0 tira o deslocamento. Velocidade 0 segura um deslocamento. A rotação não depende da intensidade. O mesmo quadro cai no mesmo lugar na prévia e na exportação.
- Textos têm entrelinha (**Line height**), e sombras têm densidade (**Density**).

## Transições

No painel do clipe, **Transition** oferece 18 transições (Cross dissolve, Left, Right, Up, Down, Whip pan left/right, Zoom in/out, Spin left/right, Blur dissolve, Dip to black, Flash white, Wipe left/right, Circle reveal e Glitch) que cruzam o corte com o clipe anterior da mesma pista. Transições com movimento aplicam motion blur automaticamente, igual na prévia e na exportação, segurando o último quadro válido do clipe anterior sem invadir o quadro depois do corte. A duração fica metade antes e metade depois do corte, sem mudar o começo nem o tamanho do clipe na timeline. O som corta no corte. Uma marca na borda esquerda do clipe mostra a transição. Dividir o clipe deixa a transição na primeira metade.

## Exportação

O vídeo é dividido em trechos, e até quatro são desenhados ao mesmo tempo, cada um com a sua janela, os seus leitores e o seu codificador. O som é mixado em paralelo, e no fim tudo é juntado sem recodificar a imagem.
Vídeos 4:2:0 em H.264 e H.265 são decodificados por hardware, e a conversão de cor e o LUT de HDR rodam na placa de vídeo, com o shader da prévia. Os outros formatos seguem pelo ffmpeg.
A codificação usa hardware por padrão (Apple Silicon no macOS; AMF/NVENC/QSV/MediaFoundation no Windows); na janela de exportação dá para desligar e usar o x264/x265, mais lento e um pouco mais fiel.
O arquivo sugerido leva o nome do projeto. Se esse nome já existe na pasta, a sugestão passa a ser `Nome (1)`, `Nome (2)` e assim por diante, antes da extensão. A janela abre na última pasta em que um vídeo foi exportado. O texto embaixo dos controles estima o tamanho (About …); com um vídeo por linha da planilha, a estimativa vale para o conjunto.

## Projetos

- O app abre um projeto vazio. Não reabre o anterior numa abertura normal, e não apaga projetos, cópias automáticas nem a lista de recentes. Se a abertura anterior não terminou (queda), a próxima oferece recuperar as mudanças não salvas. **File › New Project** cria outro projeto vazio e então pergunta o nome. Cancelar ou Esc deixa Untitled. Um nome vazio também fica Untitled.
- O nome de um projeto ainda sem arquivo é o que o Save e a exportação usam. Ele não entra no JSON, então não faz parte do desfazer.
- **File › Rename Project…**, o nome no topo, ou o campo **Name** do projeto (painel da direita, sem clipe selecionado) mudam o nome. Num projeto já salvo, o `.json` e o `.autosave.json` ao lado trocam de nome na mesma pasta. Se já existe um arquivo com esse nome, nada é substituído. Mudar só o nome não marca o projeto como alterado.
- A seta ao lado de **Open** (e File › Open Recent) lista os 10 últimos projetos abertos ou salvos. Escolher um fecha o atual e abre o outro; se houver mudanças não salvas, o app pergunta antes.
- Se a pasta de um projeto mudar de lugar, as mídias que estão junto do `.json` são encontradas de novo.
- **Empacotar projeto (`.avntk`)**: **File › Package Project (.avntk)…** reúne o `project.anim.json` e todas as mídias, fontes e LUTs existentes num único arquivo `.avntk` portátil. Abrir um `.avntk` extrai os arquivos automaticamente para o cache local (`Packages/`), e **Salvar (⌘S)** atualiza o pacote no lugar. Se os arquivos extraídos foram apagados em Settings, o app não grava por cima do pacote (PRJ-011).
- **Revincular mídias ausentes**: **File › Relink Missing Media…** (ou clicar no selo vermelho `missing` na janela de mídia, ou automaticamente ao abrir um projeto com arquivos faltando) permite localizar cada arquivo individualmente ou procurar recursivamente numa pasta para revincular todos de uma vez.

## Recursos avançados de edição, motion e efeitos

- **Congelar / Estender quadro**: em clipes de vídeo, **Freeze frame** insere um quadro congelado de 2 s na playhead; **Extend frame** estende o último quadro em 2 s. O clipe congelado pode ser esticado livremente na timeline e fica mudo.
- **Reverter e Ampliar (2× / 4×)**: **Reverse** gera uma cópia invertida (vídeo e áudio) em cache (`Reverses/`). **Upscale 2× / 4×** amplia imagens e vídeos offline com filtro Lanczos + nitidez adaptativa (`Upscales/`).
- **Áudio (canais e crossfades)**: o seletor **Channels** permite escolher Estéreo, Colapsar para mono (L+R), Esquerdo como mono ou Direito como mono (idêntico na prévia e na exportação). Clipes de áudio encostados recebem um micro-crossfade automático de 8 ms para evitar cliques; sobrepor dois clipes na mesma pista de áudio cria um crossfade suave de potência constante exibido na timeline.
- **Painel de Efeitos Sonoros (Sounds)**: o botão **Sounds** na barra esquerda (ou **View › Sound Effects**) permite pesquisar, pré-escutar e arrastar efeitos sonoros direto para qualquer pista de áudio (`A1`, `A2`…). Inclui um pacote inicial CC0 embutido (funciona até offline), busca gratuita no **Wikimedia Commons** e **Internet Archive** sem conta, além de suporte opcional à chave gratuita da API do **Freesound** em **Settings**. Qualquer efeito pode ser salvo na biblioteca offline (**Save for offline use**, guardado em `SfxLibrary/`, preservado mesmo ao limpar o cache em `SfxCache/`).
- **Contorno em mídias e cor 3D**: clipes de imagem e vídeo aceitam cantos arredondados e contorno (cor e espessura) tanto em 2D quanto na face frontal da extrusão 3D. Na seção 3D de formas e textos, **Match fill color** iguala a cor lateral à cor atual do preenchimento.
- **Corner pin**: na seção **Corner pin** de clipes visuais, cada um dos 4 cantos pode ser deslocado (com keyframes) ou arrastado diretamente na prévia ativando **Show pins**.
- **Track matte**: na seção **Track matte**, escolha outra pista de vídeo (`V1`, `V2`…) como máscara (**Alpha**, **Alpha inverted**, **Luma** ou **Luma inverted**). Os clipes da pista escolhida ficam ocultos automaticamente e funcionam com formas, textos, imagens e vídeos.
- **Efeitos de mapa de deslocamento**: camadas de efeitos incluem **Turbulent displace**, **Ripple**, **Bulge / Fisheye**, **Swirl / Vortex** e **Glitch displace**, todos determinísticos (prévia = exportação) e com presets prontos (**Heat haze**, **Underwater**, **Fisheye lens**, **Vortex swirl**, **Glitch tear**).
- **Texto em caminho**: na seção **Text path**, escolha Arco, Círculo, Onda ou desenhe/edite uma curva Bézier personalizada diretamente na prévia; o deslocamento (`Offset %`) e a curvatura aceitam keyframes.
- **Repetidor de formas**: na seção **Repeater** das formas, clone o desenho até 40 vezes com ordem configurável (**Behind** / **In front**), deslocamento X/Y, rotação, escala e queda de opacidade cumulativos (todos animáveis).
- **Animação procedural**: na seção **Procedural animation**, empilhe comportamentos paramétricos (**Float**, **Orbit**, **Pendulum**, **Bounce**, **Spin**, **Pulse**, **Wiggle**, **Blink**, **Scroll**) e/ou escreva expressões matemáticas seguras por propriedade (ex.: `val + sin(t * 4) * 40`, `val + wiggle(3, 25)`), sem `eval` e 100% determinísticas entre prévia e exportação.

## Cortes rápidos e legendas

- **Q** apara do início do clipe até a playhead. **W** apara da playhead até o fim. Os dois só aparam: o buraco fica e nada anda. Valem para os clipes selecionados sob a playhead ou, sem seleção, para o vídeo principal. Pistas travadas não mudam. Com **No gaps** ligado, o buraco da V1 fecha nos dois casos, e a ligação, se também estiver ligada, leva os clipes que seguem o trecho que ficou.
- Na V1, o Q também apaga os clipes das outras pistas que começam dentro do trecho que saiu. Vale com Link desligado. Pista travada não muda. Quem começa na playhead fica. O W não apaga nem encurta nenhum outro clipe. Arrastar a borda com o mouse também não.
- Com um texto, uma forma ou uma música selecionada, Q e W aparam esse clipe. Se ele está na V1, o Q ainda apaga os clipes das outras pistas que começam no trecho tirado.
- Um texto ou imagem de até 0,2 s no início conta como capa: Q não o apaga, e ele fica fora das legendas exportadas.
- **Captions**, na barra da esquerda (ou **View › Captions**, ⇧⌘T), mostra os textos de uma pista em lista, na ordem da timeline, numa coluna no lugar da mídia. A pista com mais textos vem escolhida; com mais de uma, um menu troca. Clicar numa legenda seleciona o clipe e leva o cursor até ele, e a legenda que está tocando fica destacada. O texto se edita ali mesmo (um passo do desfazer por edição). **⌘Enter** quebra a linha dentro da legenda. **Enter** divide a legenda onde está o cursor do texto: as duas partes viram dois clipes, e o tempo é dividido no quadro em que começa a palavra da segunda parte, quando a legenda veio do Whisper e o texto ainda bate com as palavras dele (o tempo de cada palavra fica guardado no clipe, em `words`); senão, na proporção das letras. A lixeira, que aparece com o mouse em cima, apaga a legenda. Pistas travadas aparecem, mas não se editam.
- **Pista de legenda**: **+ Caption track**, no alto da timeline, ou **Make caption track** no menu da pista (botão direito no nome). A pista ganha a marca **CC** e fica sempre acima das outras pistas de imagem: o Avantik a leva de volta para o topo quando outra pista é criada ou arrastada por cima dela, e ao abrir o projeto. Assim a legenda aparece na frente de tudo, na prévia e na exportação. Pode haver mais de uma. As legendas do Whisper vão para uma pista de legenda livre, ou para uma nova.
- **Match all captions**, na seção Text do inspetor: posicione e escale uma legenda e aperte; as outras legendas da mesma pista ficam com a mesma posição (X e Y) e escala. Quem tem animação nessas propriedades guarda a animação, deslocada para o novo lugar. Legendas com outro pai ficam como estavam.
- **Uppercase** mostra um texto em maiúsculas sem mudar o que foi digitado. **ALL CAPS**, ao lado de Match all captions, e o botão **AA** da lista Captions ligam ou desligam em todas as legendas da pista. O `.srt` exportado sai em maiúsculas quando ela está ligada.
- **Export captions** salva os textos de uma pista em `.txt` (uma legenda por linha) ou `.srt` (com os tempos).
- **Whisper captions** (ou **File › Generate Captions with Whisper…**) transcreve localmente o som do **projeto inteiro de uma vez** (pulando pistas e clipes mudos e transcrevendo cada arquivo-fonte apenas uma vez, mesmo quando há vários cortes do mesmo vídeo) ou de um único clipe de vídeo/áudio, e põe um texto por frase numa pista de legenda por cima. Escolha a origem e a língua (Portuguese vem marcado; Detect automatically também serve). O tempo de cada palavra vem do DTW do whisper.cpp, corrigido pelo atraso medido (`src/main/words.ts`). As frases têm até 6 palavras e cerca de 3 s, quebram em pausas, cortes e fins de frase, e seguem o ponto de entrada, a velocidade fixa e a rampa de velocidade do clipe; o que cai fora do trecho usado fica de fora. Com **Isolate voice** no clipe, o Whisper ouve só a voz, o que ajuda com música e ruído de fundo. Na primeira vez o app baixa o modelo (cerca de 550 MB); no macOS o motor com Metal vai embutido (ou compila se ausente) e no Windows o motor Vulkan/CPU é baixado junto. Tudo fica em `Whisper/` nos dados do app. Cancel interrompe a preparação ou a transcrição. Erros: WHI-001 (preparação), WHI-002 (transcrição), WHI-003 (download do modelo).

## Velocidade

Em clipes de vídeo e áudio, o painel tem **Speed**: 0.5x, 1x, 1.25x, 1.5x, 2x ou um valor livre de 0.25 a 4. Vale também para vários clipes selecionados.

- O clipe encurta ou estica e continua mostrando o mesmo trecho. Os keyframes dele acompanham.
- **No vídeo de baixo** (ou no áudio de baixo, onde não há vídeo), o resto da timeline anda junto: legendas e artes ficam em cima da mesma fala. Efeitos sonoros mudam de lugar, não de duração. Pistas travadas não mudam.
- **Num vídeo por cima de outro**, só ele muda; se não couber na pista, vai para uma livre.
- O áudio cortado nos mesmos tempos (som separado ou voz de outro arquivo) muda junto.
- A voz mantém o tom. **Change pitch** faz o tom subir ou descer com a velocidade.
- Câmera lenta repete quadros; o app não cria quadros intermediários. Aninhados não têm velocidade: mude os clipes de dentro.
- O ajuste de tom é feito pelo navegador na prévia e pelo FFmpeg na exportação: o tempo é o mesmo, mas o timbre pode ter diferenças pequenas, mais notáveis em velocidades extremas.

## Atalhos

Vários são iguais aos do CapCut. A lista completa está no painel da direita, sem nada selecionado, em **Shortcuts**.

- **V** escolhe a ferramenta de seleção; **C**, a lâmina. **⇧C** divide todas as pistas na playhead; **S** divide só os clipes selecionados. A lâmina divide só o clipe clicado, no instante do clique.
- **A** seleciona tudo o que começa na playhead ou depois dela; **⇧A**, o que termina antes. Não são ferramentas.
- **Esc** volta para a ferramenta de seleção, depois limpa a seleção e, sem seleção, sai do aninhado. Na caneta ou na edição de pontos, o primeiro Esc sai disso.
- **⌘C**, **⌘X** e **⌘V** copiam, recortam e colam clipes na playhead, na mesma pista se houver lugar. Valem também entre projetos e aninhados, enquanto o app estiver aberto; fontes importadas não vão junto para outro projeto.
- **⇧⌘C** e **⇧⌘V** copiam e aplicam a aparência: cores, efeitos, escala, som e animações de entrada e saída. Posição, tamanho, texto e keyframes não mudam.
- **⌥⇧K** põe um keyframe na playhead em tudo o que já está animado no clipe; se nada estiver, em posição, escala, rotação e opacidade. **F7**, **F8** e **F9** mudam a curva dos keyframes que estão na playhead (entrada, saída e suave). Em alguns teclados é preciso segurar fn. **G** abre e fecha o editor de curvas.
- **⌘K** abre a busca de mídias, favoritos e presets, mesmo com o cursor num campo.
- **Z** separa o áudio do vídeo selecionado.
- **⌘+** e **⌘−** mudam o zoom da timeline, **⇧Z** mostra ela inteira, e **⇧⌘F** põe a prévia em tela cheia.

## Salvamento automático e recuperação

- A cada 60 segundos, se algo mudou, o Avantik grava `nome.autosave.json` ao lado do projeto. O arquivo do projeto só muda quando você salva. Projetos ainda sem nome ficam em `~/Library/Application Support/Avantik/untitled.autosave.json`.
- A sessão que serve para essa recuperação é gravada no máximo a cada 0,8 s, e na hora quando a janela fecha. O desfazer guarda até 200 passos; num projeto muito grande, guarda menos (sempre os 20 últimos), para não esgotar a memória.
- Se o app fechar de forma inesperada, a próxima abertura oferece recuperar as mudanças, usando o estado mais novo entre a cópia em disco e a sessão guardada. A versão descartada vai para a pasta `Copias`, nos dados do app. Numa abertura normal, o app começa vazio e não mexe nesses arquivos. A sessão antiga só é substituída quando algo é editado ou um projeto é aberto. Abrir um projeto também oferece a cópia dele, se ela for mais nova que o arquivo salvo.
- Salvar normalmente, ou escolher não salvar, apaga a cópia automática.
- Fechar a janela ou sair do Avantik, com mudanças não salvas, pergunta uma vez: Save, Don't save ou Cancel. Don't save guarda o que seria descartado em `Copias` e apaga a cópia automática. Cancel fica no projeto.
