# Avantik

[English](README.md) · **Português**

**O editor de vídeo de código aberto em que pessoas e IA editam juntas.**

O Avantik é um editor para Mac, para quem quer a rapidez do CapCut com animação no estilo do After Effects, sem assinatura, sem arquivos de projeto trancados e sem telemetria.

Corte um reel em minutos. Depois vá mais fundo: keyframes, vínculos (parenting), nulos, 3D, máscaras, motion blur, timelines aninhadas, camadas de efeitos, cor com LUTs. Tudo numa timeline só, sem ficar indo e voltando entre programas.

## Dois editores, uma timeline

O Claude pode trabalhar dentro do seu projeto aberto, pelo servidor MCP que já vem no Avantik. Selecione um título, diga "faça girar mais rápido na entrada" e veja mudar na hora. Ele corta em todas as pistas de uma vez, muda a velocidade, anima, recorta a pessoa, desenha formas livres e máscaras, transcreve legendas no seu Mac, importa, salva e exporta, e olha quadros de verdade para conferir o próprio trabalho. Toda edição da IA entra no mesmo histórico que as suas: ⌘Z desfaz.

Não gosta de IA? Sem problema. A conexão fica desligada até você ligar, e o Avantik é um editor completo sozinho. A IA é a coeditora; quem dirige é você.

## O que ele já faz

- Timeline com várias pistas, cortes que fecham o espaço, divisão, ímã e 200 passos de desfazer
- Q só apara e deixa o buraco. W ainda fecha o buraco no vídeo principal. Na primeira pista de vídeo, os dois também apagam os clipes das outras pistas que começam no trecho que saiu
- Ligação faz as outras pistas seguirem a primeira de vídeo. Sem espaços mantém essa pista sem buracos. Soltar nela empurra os clipes da frente. A janela de mídias ordena, cria pastas, mostra na prévia principal o item clicado e troca a mídia de um clipe quando se solta nela uma mídia do mesmo tipo
- Velocidade do clipe de 0,25x a 4x, que mantém o tom da voz e leva junto legendas e artes
- Atalhos de teclado familiares para quem vem do CapCut, e copiar e colar de clipes e da aparência deles
- Keyframes, animações prontas, vínculos, nulos e 3D com câmera
- Editor de curvas dos keyframes, com suavização Bézier personalizada
- Contador numérico animado no texto, e tremor em qualquer clipe ou como camada de efeito
- Timelines aninhadas, com até 3 níveis, que podem virar presets reutilizáveis
- Mídias favoritas e recentes que acompanham você entre projetos, com uma busca para tudo
- Formas, caneta, importação de SVG e qualquer fonte instalada no Mac
- Máscaras, motion blur, modos de mesclagem e camadas de efeitos (separação RGB, brilho, grão, vinheta), com máscara animada também nas camadas
- Rastreamento de rosto e objeto no Mac, sem internet: a máscara acompanha, e dá para desfocar um rosto em movimento
- Recorte, e recorte de pessoa em vídeo e foto (no próprio Mac, com o Vision da Apple)
- Transições no corte: deslizar nas quatro direções, zoom in e zoom out
- Cor com LUTs `.cube`, e vídeo HDR (HLG/PQ) convertido para cor padrão em tempo real
- Equalizador, compressor, reverberação e distorção, idênticos na prévia e na exportação, com medidor de nível da mix
- Isolamento de voz no Mac, com o modelo da própria Apple: deixa só a voz, ou tira a voz e mantém a música e o ambiente
- Versões a partir de uma planilha CSV, como os modelos com dados do After Effects
- Exportação rápida, em paralelo e pelo chip do Mac: H.264, HEVC, ProRes, e ProRes 4444 com transparência
- Exportação de legendas em `.srt` e `.txt`
- Legendas pelo Whisper, no próprio Mac: frases montadas a partir do tempo de cada palavra, com aceleração Metal
- Lista de legendas que acompanha a timeline: edição ali mesmo, ⌘Enter para a segunda linha, Enter para dividir a legenda na palavra que o Whisper ouviu
- Pistas de legenda que ficam sempre na frente de todas as outras, um botão que dá a todas as legendas a posição e a escala da que você ajustou, e um botão de TUDO MAIÚSCULO que guarda o texto original
- Interface em inglês ou português do Brasil, três tamanhos de interface e um lugar só para ver e limpar caches e modelos baixados
- Conexão com o Claude (MCP), com aviso de estado na barra de cima. Uma chamada muda vários clipes ou grava uma animação inteira. Ela respeita a ligação e o sem espaços, e organiza as pastas de mídia
- Salvamento automático com recuperação após queda, e erros claros, com código e registro local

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
