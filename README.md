# Avantik

Editor de vídeo e animação para Mac (Electron + TypeScript), com motor de animação próprio.
O mesmo motor desenha a prévia e renderiza o vídeo, então o que aparece no editor é o que sai no arquivo.

## Instalação

Precisa de um Mac com Apple Silicon, [Node.js](https://nodejs.org) e as ferramentas de linha de comando do Xcode.

    npm install
    brew install libvpx opus dav1d
    ffmpeg/build.sh            # compila o ffmpeg que vai dentro do app (cerca de 1 minuto)
    npm run app                # gera "Avantik.app" nesta pasta

**FFmpeg:** o app usa o ffmpeg e o ffprobe que leva dentro dele e só recorre aos do sistema se eles faltarem ou não abrirem. O `ffmpeg/build.sh` baixa o código oficial, confere o SHA-256 e compila uma versão LGPL, para macOS 27 ou mais novo; as licenças vão em `Contents/Resources/ffmpeg/LICENSES.txt`. x264 e x265 são GPL e ficam de fora: a opção de exportar sem o chip do Mac só aparece se houver um ffmpeg do sistema com eles (`brew install ffmpeg`).

## Comandos

    npm start                  # compila e abre o editor
    npm run app                # gera "Avantik.app" nesta pasta
    npm run typecheck          # confere os tipos
    npx electron . --render projeto.json saida.mp4 [opções]

Opções de render: `--size 2160` (lado menor), `--fps 60`, `--quality baixa|media|alta|maxima`,
`--codec h264|hevc|prores|prores4444`, `--hw` (chip do Mac), `--transparent` (ProRes 4444 com alfa), `--row N` (linha do CSV), `--range 10,15` (só um trecho, em segundos), `--jobs 4` (janelas desenhando ao mesmo tempo).

Abre o que o ffmpeg lê (H.265, ProRes, HDR, MKV, AVI, WMV…) e imagens HEIC, TIFF e RAW pelo macOS. A exportação lê os quadros direto do arquivo original.
H.264 e H.265 (inclusive HDR do iPhone) tocam em tempo real direto do original: a placa de vídeo decodifica e um shader aplica a cor. MKV e TS são só reempacotados.
Os outros formatos, e qualquer arquivo que falhe nesse caminho, usam proxies feitos em segundo plano em `~/Library/Application Support/Avantik/Proxies` e apagados após 30 dias sem uso. Em Projeto › Prévia dá para escolher sempre cópias leves.
HDR (HLG e PQ) passa por um LUT para BT.709, calibrado com a conversão do macOS.
**Cor e LUT** (vídeos e fotos): LUTs `.cube` seus, exposição, contraste, luzes, sombras, temperatura, tonalidade e saturação, com keyframes. Prévia e exportação usam o mesmo shader.

Precisa do ffmpeg e do ffprobe (`brew install ffmpeg`).

## Estrutura

- `src/engine/model.ts`: modelo do projeto, presets, CSV e utilidades
- `src/engine/anim.ts`: motor de animação (trilhas, curvas, cores e transformações). O valor de cada instante não depende do caminho até ele
- `src/engine/engine.ts`: monta o DOM e liga cada clipe às suas animações
- `src/engine/path.ts`: curvas Bézier, leitura de SVG e biblioteca de formas
- `src/editor/shapes.ts`: caneta, edição de pontos e importação de SVG
- `src/editor/app.ts`: interface com palco, timeline e inspetor
- `src/main/main.ts`: janela, menus, arquivos e exportação quadro a quadro pelo ffmpeg
- `src/engine/audio.ts`: equalizador e compressor, o mesmo processador na prévia e na exportação
- `src/editor/sound.ts`: gráficos do equalizador e do compressor
- `src/main/media.ts`: leitura de mídia com o ffmpeg, LUT de HDR e proxies
- `src/main/mp4.ts`: índice dos quadros de MP4/MOV, para ler direto do original
- `src/engine/grade.ts`: shader de cor e LUT (prévia e exportação) e leitor de `.cube`
- `src/editor/player.ts`: decodificação em tempo real (WebCodecs) e sincronia com a timeline
- `src/main/pipe.ts`: linha de execução que troca quadros com o ffmpeg
- `src/engine/motion.ts`: motion blur e máscaras
- `src/render/render.ts`: página escondida usada para renderizar
- `projects/`: todos os projetos, um por pasta. O app abre e salva aqui por padrão

## 3D
Cada clipe tem giro (Y), inclinação (X), profundidade, distância da câmera e espessura, todos menos a espessura com keyframes. Clipes vinculados dividem o mesmo espaço 3D; um nulo no topo funciona como câmera.

## Painel, prévia e fontes

- O painel do clipe tem as abas **Controles**, **Efeitos** e **Áudio** (só aparecem as que servem para o clipe). Cada valor tem slider e campo; o campo aceita valores além do slider, e dois cliques no nome voltam ao padrão.
- O botão de layout no topo põe a prévia na lateral, com a altura toda da janela. Projetos verticais já abrem assim. A divisória é arrastável; dois cliques nela voltam à largura automática.
- O campo **Fonte** lista as fontes instaladas no Mac (`src/editor/fonts.ts`), as importadas e as do Google, com busca. Só aparecem os pesos que a fonte tem.

## Camadas de efeitos

Clipes do tipo `fx` (botão **Efeitos**) mudam tudo o que está nas pistas de baixo, dentro da área da camada. Usam `backdrop-filter` com filtros CSS e SVG, animados pelo mesmo motor, e por isso saem iguais na prévia e no vídeo. Não aceitam LUT, 3D nem pai.

## Timeline e reprodução

- A interface do app é em inglês. 
- Arrastar o nome de uma pista muda a ordem dela. O `+` que aparece entre dois nomes cria uma pista ali.
- Soltar um clipe, ou um item de Shapes, Text, Media, Effects ou do Finder, entre duas pistas (ou em cima de uma ocupada) cria uma pista nova naquele lugar.
- Arrastar no vazio da timeline seleciona vários clipes; ⇧ clique soma ou tira; ⌘A seleciona tudo. Mover, dividir, duplicar e apagar valem para a seleção. Para correr o cursor, arraste na régua.
- A reprodução anda nos quadros por segundo do projeto (`play()` em `src/editor/app.ts`), como na exportação.

## Mídias, máscaras e motion blur

- **Janela de mídias** (botão **Media**): tudo o que foi importado, com busca, filtro por tipo e quantas vezes cada item é usado. Importar põe o arquivo só nela; arraste para a timeline ou para o palco, ou dê dois cliques, para usar. Soltar do Finder direto na timeline importa e já cria o clipe.
- **Máscara** (formas, fotos, vídeos e textos): retângulo, círculo, formas da biblioteca ou desenho próprio com a caneta. Posição, tamanho, giro, cantos e borda suave aceitam keyframes, e dá para inverter. **Adjust on preview** move a máscara no palco.
- **Motion blur**: o botão acima da timeline liga e desliga nos clipes selecionados, ou no projeto inteiro quando nada está selecionado. 100% equivale a um obturador de 180°. Em formas 3D com espessura, o borrão é uma aproximação na direção do movimento; formas com espessura que têm filhos ficam sem borrão.
- Textos têm entrelinha (**Line height**), e sombras têm densidade (**Density**).

## Exportação

O vídeo é dividido em trechos, e até quatro são desenhados ao mesmo tempo, cada um com a sua janela, os seus leitores e o seu codificador. O som é mixado em paralelo, e no fim tudo é juntado sem recodificar a imagem.
Vídeos 4:2:0 em H.264 e H.265 são lidos pelo chip do Mac, e a conversão de cor e o LUT de HDR rodam na placa de vídeo, com o shader da prévia. Os outros formatos seguem pelo ffmpeg.
A codificação usa o chip do Mac por padrão; na janela de exportação dá para desligar e usar o x264/x265, mais lento e um pouco mais fiel.

## Projetos

- A seta ao lado de **Open** (e File › Open Recent) lista os 10 últimos projetos abertos ou salvos. Escolher um fecha o atual e abre o outro; se houver mudanças não salvas, o app pergunta antes.
- Se a pasta de um projeto mudar de lugar, as mídias que estão junto do `.json` são encontradas de novo.

## Cortes rápidos e legendas

- **Q** corta do início do clipe até a playhead, e **W** corta da playhead até o fim. No vídeo principal, o espaço vazio fecha e as outras pistas andam junto. Legendas do trecho cortado saem, e músicas usadas uma vez só seguem sem emenda. Pistas travadas não mudam.
- Com um texto, uma forma ou uma música selecionada, Q e W só aparam esse clipe, sem mover o resto.
- Um texto ou imagem de até 0,2 s no início conta como capa: Q não o apaga, e ele fica fora das legendas exportadas.
- **Export captions** salva os textos de uma pista em `.txt` (uma legenda por linha) ou `.srt` (com os tempos).

## Salvamento automático e recuperação

- A cada 60 segundos, se algo mudou, o Avantik grava `nome.autosave.json` ao lado do projeto. O arquivo do projeto só muda quando você salva. Projetos ainda sem nome ficam em `~/Library/Application Support/Avantik/untitled.autosave.json`.
- Se o app fechar de forma inesperada, a próxima abertura oferece recuperar as mudanças, usando o estado mais novo entre essa cópia e a sessão guardada pelo app. A versão descartada vai para a pasta `Copias`, nos dados do app.
- Salvar normalmente, ou escolher não salvar, apaga a cópia automática.
