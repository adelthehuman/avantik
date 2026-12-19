# Avantik

[English](README.md) · **Português**

**O editor de vídeo de código aberto em que pessoas e IA editam juntas.**

O Avantik é um editor para Mac, para quem quer a rapidez do CapCut com animação no estilo do After Effects, sem assinatura, sem arquivos de projeto trancados e sem telemetria.

Corte um reel em minutos. Depois vá mais fundo: keyframes, vínculos (parenting), nulos, 3D, máscaras, motion blur, timelines aninhadas, camadas de efeitos, cor com LUTs. Tudo numa timeline só, sem ficar indo e voltando entre programas.

## Dois editores, uma timeline

O Claude pode trabalhar dentro do seu projeto aberto, pelo servidor MCP que já vem no Avantik. Selecione um título, diga "faça girar mais rápido na entrada" e veja mudar na hora. Ele corta em todas as pistas de uma vez, muda a velocidade, anima, recorta a pessoa, desenha formas livres e máscaras, transcreve legendas no seu Mac, importa, salva e exporta, e olha quadros de verdade para conferir o próprio trabalho. Toda edição da IA entra no mesmo histórico que as suas: ⌘Z desfaz.

Não gosta de IA? Sem problema. A conexão fica desligada até você ligar, e o Avantik é um editor completo sozinho. A IA é a coeditora; quem dirige é você.

## O que ele já faz

**Timeline**
- Timeline com várias pistas, divisão, ímã e até 200 passos de desfazer
- Q apara o começo do clipe e W apara o fim, e o buraco fica. Na primeira pista de vídeo, o Q também apaga os clipes das outras pistas que começam no trecho que saiu
- Lâmina que divide só o clipe clicado, e ⇧C para dividir todas as pistas na playhead
- **Ligação** faz as outras pistas seguirem a primeira de vídeo, e **Sem espaços** mantém essa pista sem buracos. Soltar um clipe nela empurra os da frente
- Velocidade do clipe de 0,25x a 4x, que mantém o tom da voz e leva junto legendas e artes
- Timelines aninhadas, com até 3 níveis, que podem virar presets reutilizáveis
- Atalhos de teclado familiares para quem vem do CapCut, e copiar e colar de clipes e da aparência deles
- Projetos na horizontal, na vertical, quadrados, 4:5 e 4K, com a prévia na lateral para vídeo vertical

**Mídias**
- Janela de mídias com pastas, ordenação, busca, e exibição em miniaturas ou em lista. Clique num arquivo para ver na prévia principal, com som. Solte em cima de um clipe do mesmo tipo para trocar a mídia dele
- Mídias favoritas e recentes que acompanham você entre projetos, com uma busca para tudo
- Os arquivos originais tocam em tempo real quando o Mac consegue decodificar; quando não, cópias leves são feitas em segundo plano

**Animação e artes**
- Keyframes, animações prontas, vínculos, nulos e 3D com câmera
- Editor de curvas dos keyframes, com suavização Bézier personalizada
- Contador numérico animado no texto, e tremor em qualquer clipe ou como camada de efeito
- Formas, caneta, importação de SVG, e texto com qualquer fonte instalada no Mac, importada de um arquivo ou do Google Fonts
- Máscaras, motion blur, modos de mesclagem e camadas de efeitos (separação RGB, brilho, grão, vinheta), com máscara animada também nas camadas
- Transições no corte: deslizar nas quatro direções, zoom in e zoom out
- Versões a partir de uma planilha CSV, como os modelos com dados do After Effects

**Imagem**
- Recorte, e recorte de pessoa em vídeo e foto (no próprio Mac, com o Vision da Apple)
- Rastreamento de rosto e objeto, sem internet: a máscara acompanha, e dá para desfocar um rosto em movimento
- Cor com LUTs `.cube`, e vídeo HDR (HLG/PQ) convertido para cor padrão em tempo real

**Som**
- Equalizador, compressor, reverberação e distorção, idênticos na prévia e na exportação, com medidor de nível da mix
- Isolamento de voz, com o modelo da própria Apple, no Mac: deixa só a voz, ou tira a voz e mantém a música e o ambiente

**Legendas**
- Legendas pelo Whisper, no próprio Mac: frases montadas a partir do tempo de cada palavra, com aceleração Metal
- Lista de legendas que acompanha a timeline: edição ali mesmo, ⌘Enter para a segunda linha, Enter para dividir a legenda na palavra que o Whisper ouviu
- Pistas de legenda que ficam sempre na frente de todas as outras, um botão que dá a todas as legendas a posição e a escala da que você ajustou, e um botão de TUDO MAIÚSCULO que guarda o texto original

**O app**
- Conexão com o Claude (MCP), com aviso de estado na barra de cima. Uma chamada muda vários clipes ou grava uma animação inteira. Ela respeita a ligação e o sem espaços, e organiza as pastas de mídia
- Exportação rápida, em paralelo e pelo chip do Mac
- Interface em inglês ou português do Brasil, três tamanhos de interface, painéis que mudam de tamanho arrastando a borda e um lugar só para ver e limpar caches e modelos baixados
- Salvamento automático com recuperação após queda, e erros claros, com código e registro local

## Funciona sem internet

O Avantik é um editor completo sem internet, sem conta e sem serviço de IA. O seu material é processado no seu próprio Mac, e nada é enviado para fora:

- **Edição e exportação**: timeline, animação, efeitos, cor, som e renderização
- **Rastreamento de rosto e objeto**: a máscara segue o alvo, para desfocar um rosto ou destacar um objeto
- **Limpeza de voz**: separa a voz do ruído, da música e do som do ambiente, ou tira a voz e mantém o resto
- **Recorte de pessoa**: separa as pessoas do fundo em vídeos e fotos, sem tela verde
- **Legendas**: o Whisper transcreve a fala no seu Mac, depois de um download único
- **Conversão de HDR e LUTs**: em tempo real, na placa de vídeo
- **Sua biblioteca**: projetos, presets, favoritos, salvamento automático e recuperação após queda são arquivos no seu disco

Precisam de internet:

- **O primeiro uso das legendas pelo Whisper**, para baixar o motor e o modelo (cerca de 550 MB, ou 640 MB se faltar o CMake)
- **Google Fonts**, quando um projeto usa uma delas. Fontes instaladas no Mac ou importadas de um arquivo funcionam sem internet. O app também pede ao Google Fonts a fonte da própria interface quando abre, e usa uma fonte do sistema se não conseguir
- **A conexão com o Claude**, que é opcional e vem desligada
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
- **Vídeo bruto, sem contêiner (`.h264` `.264` `.hevc` `.265`)**: aceito, mas a exportação falha por enquanto. Ponha num `.mp4` antes.
- **RAW de câmera (`.dng` `.cr2` `.cr3` `.nef` `.arw` `.raf` `.orf` `.rw2`)**: quem converte é o macOS, então depende do modelo da câmera. Ainda não testado.
- **`.heif` `.ogv` `.amr` `.ape`**: aceitos, mas ainda não testados.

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

## O que vem por aí

- 🤝 Painel da IA coeditora dentro do app, com marcadores de foco e predefinições compartilhadas
- 🎙️ Mais ferramentas locais, sem gastar tokens: corte de silêncios, detecção de batidas, volume, limpeza de voz
- 🐧 Versões para Windows e Linux

## Seus arquivos são seus

O Avantik é software livre, e os projetos são JSON aberto. Sem conta, sem telemetria, sem atualização que tranque você fora do próprio trabalho. Se você conectar o Claude, o que ele lê do projeto, inclusive quadros e legendas, vai para a sua conta do Claude.

## Como instalar

Você precisa de um Mac com Apple Silicon, [Node.js](https://nodejs.org) e as ferramentas de linha de comando do Xcode. Ainda não há uma versão pronta para baixar.

```bash
npm install
brew install libvpx opus dav1d
ffmpeg/build.sh    # compila o FFmpeg que vai dentro do app (cerca de um minuto)
npm run app        # gera o Avantik.app nesta pasta
```

Para conectar o Claude, abra **File › Claude Connection…**, ligue e copie o comando que aparece.

## Legendas pelo Whisper, no próprio Mac

Clique em **Whisper captions**, ou escolha **File › Generate Captions with Whisper…**, para transcrever um clipe de vídeo da timeline. O Avantik junta os tempos de cada palavra em frases curtas e põe um texto editável por frase numa pista de legenda, seguindo o ponto de entrada e a velocidade do clipe. Se o clipe estiver com **Isolate voice**, o Whisper ouve só a voz. A lista **Captions**, na barra da esquerda, mostra as legendas na ordem da timeline para editar, dividir ou apagar. **Export captions** salva em SRT.

Na primeira vez, o Avantik compila o [whisper.cpp](https://github.com/ggml-org/whisper.cpp) v1.9.6 com Metal e baixa o modelo multilíngue `large-v3-turbo-q5_0` (cerca de 550 MB), conferindo o hash. Se faltar o CMake, ele baixa a versão oficial para macOS (cerca de 90 MB) e confere o SHA-256. É preciso ter o Git e as ferramentas de linha de comando do Xcode. Tudo fica em `~/Library/Application Support/Avantik/Whisper`, e o áudio não sai do Mac. O tempo de cada palavra vem do alinhamento DTW do whisper.cpp, que se mantém estável com música de fundo. Revise as legendas antes de entregar: o modelo ainda pode ouvir uma palavra errado.

O manual completo, com todos os recursos e comandos, está em [docs/MANUAL.md](docs/MANUAL.md).

## Licença

Copyright © 2026 Adel The Human. O Avantik é software livre sob a [GNU General Public License v3.0](LICENSE): você pode usar, estudar, mudar e compartilhar, e as versões que você distribuir precisam continuar sob a mesma licença, com o código-fonte. O FFmpeg que vai dentro do app é um programa separado, sob a LGPL.

## Estado

Pré-alfa. Usado todo dia em trabalho real para clientes, mas mudando rápido. Faça cópias dos seus projetos.
