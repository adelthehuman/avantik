# Avantik

[English](README.md) · **Português**

**O editor de vídeo de código aberto em que pessoas e IA editam juntas.**

O Avantik é um editor de código aberto para **Mac, Windows e Linux**, para quem quer a rapidez do CapCut com animação no estilo do After Effects, sem assinatura, sem arquivos de projeto trancados e sem telemetria.

Corte um reel em minutos. Depois vá mais fundo: keyframes, vínculos (parenting), nulos, 3D, máscaras, motion blur, timelines aninhadas, camadas de efeitos, cor com LUTs. Tudo numa timeline só, sem ficar indo e voltando entre programas.

![O Avantik editando o vídeo de um lançamento: mídias à esquerda, prévia no meio, ajustes do clipe à direita e a timeline embaixo](docs/images/editor.jpg)

## Dois editores, uma timeline

Qualquer agente de IA que use MCP, como o Claude, pode trabalhar dentro do seu projeto aberto, pelo servidor MCP que já vem no Avantik. Selecione um título, diga "faça girar mais rápido na entrada" e veja mudar na hora. Ele corta em todas as pistas de uma vez, muda a velocidade, anima, recorta a pessoa, desenha formas livres e máscaras, transcreve legendas localmente, importa, salva e exporta, e olha quadros de verdade para conferir o próprio trabalho. Toda edição da IA entra no mesmo histórico que as suas: ⌘Z / Ctrl+Z desfaz.

Não gosta de IA? Sem problema. A conexão fica desligada até você ligar, e o Avantik é um editor completo sozinho. A IA é a coeditora; quem dirige é você.

## Instalação

### macOS

**Você precisa de:** um Mac com Apple Silicon (M1 ou mais novo) e **macOS 27.2 ou mais novo**. Macs com Intel não funcionam. O app ocupa cerca de 310 MB, mais 550 MB se você usar as legendas pelo Whisper.

1. Baixe o instalador `.dmg` da [versão mais recente](https://github.com/adelthehuman/avantik/releases/latest).
2. Abra e arraste o **Avantik** para a pasta **Aplicativos**.
3. Abra o Avantik. Na primeira vez o macOS bloqueia, porque este é um app gratuito, sem o certificado pago da Apple. Clique em **OK**.
4. Vá em **Ajustes do Sistema › Privacidade e Segurança**, desça até o aviso sobre o Avantik e clique em **Abrir Mesmo Assim**.

Os passos 3 e 4 são feitos uma vez para cada versão baixada. O FFmpeg e o motor do Whisper vão dentro do app: não é preciso instalar mais nada. Na primeira legenda, o app baixa o modelo de fala.

**Para atualizar**, baixe a versão nova e substitua o app em Aplicativos. Não há atualização automática. Suas preferências, presets e favoritos ficam em `~/Library/Application Support/Avantik`, e os projetos, onde você salvou.

**Para remover**, arraste o Avantik para o Lixo. Para apagar também as preferências, os caches, os presets, os favoritos e o modelo do Whisper, apague essa mesma pasta.

### Windows

**Você precisa de:** Windows 10 ou 11 (64 bits) e [FFmpeg](https://ffmpeg.org) instalado no `PATH` (por exemplo `winget install Gyan.FFmpeg` ou `choco install ffmpeg`).

1. Baixe o pacote `-win-x64.zip` da [versão mais recente](https://github.com/adelthehuman/avantik/releases/latest).
2. Extraia a pasta **Avantik** onde preferir e abra o **Avantik.exe**.
3. Se o Windows SmartScreen avisar sobre app sem assinatura paga, clique em **Mais informações › Executar assim mesmo**.

A codificação por placa de vídeo (AMD AMF, NVIDIA NVENC, Intel QSV, MediaFoundation) e a aceleração DirectML para os recursos de IA offline são detectadas automaticamente, com retorno para CPU. Os modelos locais de IA (RobustVideoMatting para recorte de pessoa, HTDemucs para isolamento de voz, YuNet + VitTrack para rastreamento de rosto/objeto, RIFE 4.9 para fluxo óptico) e o Whisper (Vulkan/CPU) são baixados uma única vez no primeiro uso e depois rodam 100% sem internet. Preferências e modelos ficam em `%APPDATA%\Avantik`.

### Linux

**Você precisa de:** Linux 64 bits (x86_64 ou arm64), [FFmpeg](https://ffmpeg.org) instalado no `PATH` (por exemplo `sudo apt install ffmpeg`) e `cmake` + `build-essential` se quiser compilar as legendas pelo Whisper localmente.

Baixe o `.deb` ou o `.AppImage` da [versão mais recente](https://github.com/adelthehuman/avantik/releases/latest):

- **Debian / Ubuntu (`.deb`):** `sudo apt install ./avantik_*_amd64.deb` (registra o atalho no menu, a associação `.avntk` e o sandbox do Chromium).
- **Universal (`AppImage`):** `chmod +x Avantik-*-linux-x86_64.AppImage && ./Avantik-*-linux-x86_64.AppImage`.

A codificação por placa de vídeo (NVIDIA NVENC, VAAPI, Intel QSV) e os modelos locais de IA em ONNX (recorte de pessoa, isolamento de voz, rastreamento de rosto/objeto, fluxo óptico RIFE — CUDA quando disponível, com retorno para CPU) funcionam prontos para uso. Preferências e modelos ficam em `~/.config/Avantik`.

## Recursos

**Em projetos na vertical, a prévia fica ao lado**, com a altura inteira:

![Um reel em 9:16 aberto no Avantik, com a prévia ao lado](docs/images/vertical.jpg)

| Rodas de cor, LUTs e presets | Editor de capa |
| --- | --- |
| ![O painel Color, com as rodas Lift, Gamma e Gain](docs/images/color.jpg) | ![O editor de capa, com estilos de texto prontos](docs/images/cover.jpg) |

<sub>Imagens das capturas de tela: NASA.</sub>

**Timeline**
- Edição em várias pistas, com ímã, apagar fechando o espaço, lâmina, slip, slide e roll, e até 200 passos de desfazer
- Pistas ligadas, marcadores e timelines aninhadas que viram presets
- Velocidade de 0,25x a 4x, rampas, reverso, quadro congelado e fluxo óptico
- Split view, com 2 a 9 vídeos ou fotos lado a lado
- Multicâmera com até 9 câmeras, alinhadas pelo som
- Estabilização, e **Lock on** para manter um rosto ou um objeto parado na tela
- Detecção de cenas, detecção de batidas e cortes que seguem a música
- Gravação de narração
- Qualquer proporção e resolução, até 4K e além. Mudar a resolução mantém a imagem igual
- Áreas seguras de Reels, TikTok e Shorts
- Atalhos no estilo do CapCut, que você pode mudar

**Mídias**
- Janela de mídias com pastas, busca, favoritos e arquivos recentes
- Busca rápida ao arrastar o cursor em vídeo 4K, e prévia inteira, em 1/2 ou em 1/4, sem nunca mudar a exportação

**Animação e artes**
- Keyframes, editor de curvas, animações prontas, animação procedural e expressões
- Vínculos, nulos, 3D com extrusão de verdade, motion blur e animação "em twos"
- Formas, caneta, repetidor, importação de SVG e texto em caminho
- Qualquer fonte instalada, importada ou do Google, com animação por letra e por palavra
- Máscaras, track mattes, corner pin, modos de mesclagem e camadas de efeito
- 18 transições, contadores, cronômetros, barras de cor e chuvisco de TV
- Versões em lote a partir de uma planilha CSV

**Imagem**
- Rodas de cor, LUTs `.cube`, cartela de cor, conversão de HDR em tempo real e escopos ao vivo
- Mais de 70 efeitos, entre eles filme 8, 16 e 35 mm, halação, glitch, halftone e mosaico
- Recorte de pessoa, chroma key e rastreamento de rosto e objeto
- Ampliação em 2x e 4x
- Editor de capa, e prévia em janela separada para um segundo monitor

**Som**
- Isolar a voz, ou tirar a voz e manter o resto
- Equalizador, compressor, reverberação, distorção e keyframes de volume
- Normalização de volume, e um limitador para a mixagem inteira
- Sincronizar clipes pelo som
- Biblioteca de efeitos sonoros CC0 gratuitos

**Legendas**
- Legendas pelo Whisper, feitas no seu computador
- Edição pelo texto: apague palavras para cortar o vídeo, e ache pausas e palavras repetidas
- Estilos de legenda com fundo no texto e destaque palavra por palavra
- Importa `.srt` e `.vtt`, exporta `.srt` e `.txt`

**O app**
- Conexão com agentes de IA (MCP), desligada até você ligar
- Exportação rápida, em paralelo e com codificação por hardware
- Salvamento automático, histórico de versões e recuperação depois de uma queda
- Kits de marca com cores, fontes, estilo de legenda, logo e encerramento
- Pacotes `.avntk`, que levam o projeto com todas as mídias
- Nove esquemas de cores, em inglês ou português do Brasil

Cada recurso está explicado no [manual](docs/MANUAL.md).

## Funciona sem internet

O Avantik é um editor completo sem internet, sem conta e sem serviço de IA. O seu material é processado no seu próprio computador, e nada é enviado para fora:

- **Edição e exportação**: timeline, animação, efeitos, cor, som e renderização
- **Rastreamento de rosto e objeto**: a máscara segue o alvo, para desfocar um rosto ou destacar um objeto
- **Sincronia por áudio e edição pelo texto**: alinha clipes pelo som e corta pausas a partir do texto
- **Limpeza de voz**: separa a voz do ruído, da música e do som do ambiente, ou tira a voz e mantém o resto
- **Recorte de pessoa**: separa as pessoas do fundo em vídeos e fotos, sem tela verde
- **Legendas**: o Whisper transcreve a fala no seu computador, depois de um download único
- **Conversão de HDR e LUTs**: em tempo real, na placa de vídeo
- **Sua biblioteca**: projetos, presets, favoritos, efeitos sonoros salvos offline, salvamento automático e recuperação após queda são arquivos no seu disco

Precisam de internet:

- **O primeiro uso das legendas pelo Whisper** (e dos modelos de IA locais), para baixar os modelos uma única vez
- **Busca online de efeitos sonoros** no painel Sons (Wikimedia Commons, Internet Archive e Freesound opcional). O pacote inicial e os sons salvos offline funcionam sem internet
- **Google Fonts**, quando um projeto usa uma delas. Fontes instaladas no computador ou importadas de um arquivo funcionam sem internet. O app também pede ao Google Fonts a fonte da própria interface quando abre, e usa uma fonte do sistema se não conseguir
- **A conexão com agentes de IA**, que é opcional e vem desligada
- **Relatar um erro**, que abre uma página do GitHub no navegador, só quando você pede

## Formatos aceitos

### Importação

| Tipo | Extensões |
| --- | --- |
| Vídeo | `.mp4` `.mov` `.m4v` `.mkv` `.webm` `.avi` `.divx` `.wmv` `.asf` `.mts` `.m2ts` `.ts` `.mpg` `.mpeg` `.vob` `.mxf` `.3gp` `.3g2` `.f4v` `.dv` `.rm` `.rmvb` `.y4m` |
| Áudio | `.mp3` `.wav` `.m4a` `.m4b` `.aac` `.flac` `.ogg` `.oga` `.opus` `.aif` `.aiff` `.aifc` `.caf` `.wma` `.ac3` `.eac3` `.dts` `.mka` |
| Imagem | `.png` `.jpg` `.jpeg` `.webp` `.avif` `.heic` `.gif` (só o primeiro quadro) `.svg` `.bmp` `.tif` `.tiff` `.psd` `.jp2` `.tga` `.exr` |
| Outros | Fontes: `.ttf` `.otf` `.woff` `.woff2` · LUTs: `.cube` · Planilhas: `.csv` |

Todos os formatos de vídeo, áudio e imagem desta tabela foram testados exportando um arquivo de amostra com o FFmpeg do próprio app. Codecs de vídeo testados: H.264, H.265, ProRes, DNxHR, AV1, VP8, VP9, MPEG-2, MPEG-4, DV, Motion JPEG, WMV e RealVideo.

O app também aceita estes, com limites:
- **`.flv`**: funciona ou não conforme o jeito como o arquivo foi codificado.
- **Vídeo bruto, sem contêiner (`.h264` `.264` `.hevc` `.265`)**: aceito na prévia, mas não exporta. Ponha num `.mp4` antes.
- **RAW de câmera (`.dng` `.cr2` `.cr3` `.nef` `.arw` `.raf` `.orf` `.rw2`)**: quem converte é o macOS, então depende do modelo da câmera.
- **`.heif` `.ogv` `.amr` `.ape`**: aceitos, mas fora dos testes acima.

### Exportação

| Formato | Arquivo | Som | Bom para |
| --- | --- | --- | --- |
| H.264 | `.mp4` | AAC | Abrir em qualquer lugar |
| H.265 (HEVC) | `.mp4` | AAC | Arquivos menores |
| ProRes 422 | `.mov` | PCM sem compressão | Continuar a edição |
| ProRes 4444 | `.mov` | PCM sem compressão | Fundo transparente |

- **Resolução:** a do projeto, 480p, 720p, 1080p, 1440p ou 4K
- **Quadros por segundo:** os do projeto, 24, 25, 30, 50 ou 60
- **Qualidade:** baixa, média, alta ou máxima. O ProRes 422 sai em LT, Standard ou HQ; o ProRes 4444 tem uma qualidade só
- **Cor:** alcance dinâmico padrão (Rec. 709). Vídeo HDR é convertido
- **Versões:** um vídeo para cada linha da planilha
- **Legendas:** `.srt` ou `.txt`

## Seus arquivos são seus

O Avantik é software livre, e os projetos são JSON aberto. Sem conta, sem telemetria, sem atualização que tranque você fora do próprio trabalho. Se você conectar um agente de IA, o que ele lê do projeto, inclusive quadros e legendas, vai para o serviço de IA que você usa com ele.

## Como compilar

### macOS

Você precisa de um Mac com Apple Silicon e macOS 27.2 ou mais novo, [Node.js](https://nodejs.org) e as ferramentas de linha de comando do Xcode. Para só usar o app, veja [Instalação](#instalação).

```bash
npm install
brew install libvpx opus dav1d cmake
ffmpeg/build.sh    # compila o FFmpeg que vai dentro do app (cerca de um minuto)
whisper/build.sh   # compila o motor do Whisper, para as legendas
npm run app        # gera o Avantik.app nesta pasta
npm run dmg        # opcional: faz também o instalador, em out/
```

### Windows

Você precisa do Windows 10/11 (64 bits), [Node.js](https://nodejs.org) e FFmpeg no `PATH`.

```powershell
npm install
npm run app:win    # gera out/Avantik-win/Avantik.exe
npm run zip:win    # gera o pacote distribuível em out/
```

### Linux

Você precisa de Linux 64 bits, [Node.js](https://nodejs.org) 22+, `ffmpeg`, `zip`, `unzip` e opcionalmente `cmake` + `build-essential` (para legendas pelo Whisper).

```bash
npm install
npm start              # roda em desenvolvimento
npm run app:linux      # gera out/Avantik-linux/avantik
npm run deb:linux      # gera out/avantik_<versão>_amd64.deb
npm run appimage:linux # gera out/Avantik-<versão>-linux-x86_64.AppImage
npm run pkg:linux      # gera .deb e AppImage
```

O GitHub também compila os pacotes para Windows e Linux a cada mudança na `main`: abra a execução mais recente em [Actions](https://github.com/adelthehuman/avantik/actions/workflows/build.yml) e baixe os pacotes no fim da página (é preciso estar conectado ao GitHub). São versões de teste. Quando uma versão é publicada, o GitHub põe os pacotes dela para Windows e Linux em [Releases](https://github.com/adelthehuman/avantik/releases).

Para conectar um agente de IA, abra **File › Claude Connection…** e ligue. No Claude Code, copie o comando que aparece. Em outros agentes com MCP, use a configuração `mcpServers` que aparece ali para o Claude Desktop, no lugar em que o seu agente guarda a dele.

## Legendas locais pelo Whisper

Clique em **Generate captions**, ou escolha **File › Generate Captions…**, para transcrever um clipe de vídeo da timeline. O Avantik junta os tempos de cada palavra em frases curtas e põe um texto editável por frase numa pista de legenda, seguindo o ponto de entrada e a velocidade do clipe. O Whisper ouve a voz isolada, então o ruído de fundo atrapalha menos; o som do projeto não muda. A lista **Captions**, na barra da esquerda, mostra as legendas na ordem da timeline para editar, dividir ou apagar. A mesma janela copia como texto simples ou salva em `.srt` ou `.txt`.

Na primeira vez, o Avantik baixa o modelo multilíngue `large-v3-turbo-q5_0` (cerca de 550 MB) e confere o hash. No macOS, o [whisper.cpp](https://github.com/ggml-org/whisper.cpp) v1.9.6 com Metal vai dentro do app (ou é compilado no primeiro uso sem o `whisper/build.sh`, precisando do Git e das ferramentas do Xcode); no Windows, o motor pré-compilado Vulkan/CPU é baixado junto com o modelo; no Linux, o `whisper.cpp` é compilado automaticamente com CMake (CUDA/Vulkan quando disponível, ou CPU). Tudo fica em `~/Library/Application Support/Avantik/Whisper` (macOS), `%APPDATA%\Avantik\Whisper` (Windows) ou `~/.config/Avantik/Whisper` (Linux), e o áudio não sai do seu computador. O tempo de cada palavra vem do alinhamento DTW do whisper.cpp, que se mantém estável com música de fundo. Revise as legendas antes de entregar: o modelo ainda pode ouvir uma palavra errado.

## Licença

Copyright © 2026 Adel The Human. O Avantik é software livre sob a [GNU General Public License v3.0](LICENSE): você pode usar, estudar, mudar e compartilhar, e as versões que você distribuir precisam continuar sob a mesma licença, com o código-fonte. O FFmpeg que vai dentro do app é um programa separado, sob a LGPL.

## Suporte

Achou um defeito ou sentiu falta de algo? [Abra uma issue](https://github.com/adelthehuman/avantik/issues). Dentro do app, a janela de erro prepara o relato para você. O que mudou em cada versão está em [Releases](https://github.com/adelthehuman/avantik/releases).
