# Avantik

[English](README.md) · **Português**

**O editor de vídeo de código aberto em que pessoas e IA editam juntas.**

O Avantik é um editor de código aberto para **Mac, Windows e Linux**, para quem quer a rapidez do CapCut com animação no estilo do After Effects, sem assinatura, sem arquivos de projeto trancados e sem telemetria.

> **O Avantik está em beta.** Ele funciona, mas ainda tem arestas, e algumas coisas podem mudar entre as versões. Guarde uma cópia dos projetos importantes e [conte o que der errado](https://github.com/adelthehuman/avantik/issues).

Corte um reel em minutos. Depois vá mais fundo: keyframes, vínculos (parenting), nulos, 3D, máscaras, motion blur, timelines aninhadas, camadas de efeitos, cor com LUTs. Tudo numa timeline só, sem ficar indo e voltando entre programas.

## Dois editores, uma timeline

O Claude pode trabalhar dentro do seu projeto aberto, pelo servidor MCP que já vem no Avantik. Selecione um título, diga "faça girar mais rápido na entrada" e veja mudar na hora. Ele corta em todas as pistas de uma vez, muda a velocidade, anima, recorta a pessoa, desenha formas livres e máscaras, transcreve legendas localmente, importa, salva e exporta, e olha quadros de verdade para conferir o próprio trabalho. Toda edição da IA entra no mesmo histórico que as suas: ⌘Z / Ctrl+Z desfaz.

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

## O que ele já faz

**Timeline**
- Timeline com várias pistas, divisão, ímã e até 200 passos de desfazer
- Pistas com nome, que dá para reordenar, esconder, silenciar, ouvir em solo e trancar, em três alturas, com miniaturas, forma de onda ou as duas. Três de vídeo e três de áudio estão sempre lá; as extras que ficam vazias saem sozinhas
- Apagar fechando o espaço, e seleção de vários clipes arrastando uma caixa
- Q apara o começo do clipe e W apara o fim, e o buraco fica. Na primeira pista de vídeo, o Q também apaga os clipes das outras pistas que começam no trecho que saiu
- Lâmina que divide só o clipe clicado, ⇧ clique com a lâmina para dividir todas as pistas na posição clicada, e ⇧C para dividir todas as pistas na playhead
- Dois modos de duplicação: à frente na mesma pista (⌘D) ou em outra camada no mesmo instante (⇧⌘D), além de Z para separar ou restaurar o áudio do vídeo sem apagar o áudio extraído
- **Ligação** faz as outras pistas seguirem a primeira de vídeo, e **Sem espaços** mantém essa pista sem buracos. Soltar um clipe, arrastar de outra pista ou duplicar à frente na V1 empurra os clipes seguintes sem sobrepor
- Velocidade do clipe de 0,25x a 4x com **Fluxo óptico (0,5x)** offline (Apple Vision no Mac, RIFE 4.9 ONNX no Windows e no Linux — sintetizando quadros intermediários em 2× para prévia e exportação), **Congelar quadro / Estender quadro**, **Reverter** vídeo e áudio e **Rampas de velocidade** com curvas Bézier (0,1x–10x), presets prontos, ajuste automático de duração e sincronia entre prévia e exportação (com áudio preservando o tom ou variando o tom)
- **Marcadores** com nome e cor, em que os clipes grudam, e um trecho de começo e fim para exportar só uma parte
- Ferramentas **Slip, slide e roll**, para refinar um corte sem mexer no resto
- **Estabilização** de vídeo tremido, com modo tripé, calculada no próprio computador
- **Lock on**: desenhe uma caixa em volta de um rosto ou objeto e ele fica preso num ponto enquanto o mundo se mexe em volta
- **Cartela de cor**: encaixe uma grade sobre a cartela filmada na cena (ColorChecker Classic, Passport e Digital SG, SpyderCheckr 24, 48 e Photo, o cartão sem marca numerado de 001 a 024, ou um cartão cinza) e as cores do vídeo são corrigidas com um clique, antes da cor criativa e com controle de intensidade
- **Caminho do movimento**: veja na prévia por onde um clipe animado passa e arraste os keyframes
- **Split view**: de 2 a 9 vídeos e fotos lado a lado num clipe só. Solte a mídia nas células, arraste as linhas para mudar os tamanhos, enquadre e dê zoom em cada uma, escolha onde cada vídeo começa e anime tudo isso
- **Multicâmera**: alinhe até 9 câmeras pelo som, na timeline ou direto da janela de mídias (várias tomadas viram várias multicâmeras), e corte entre elas com um clique ou com as teclas de número, até durante a reprodução
- **Gravação de narração** no cursor, com contagem
- **Detecção de cenas**, no próprio computador: divide um vídeo pronto nos cortes secos
- Transições mostradas sobre o corte na timeline, com bordas que você arrasta para mudar a duração
- **Detecção de batidas**, no próprio computador: os cortes grudam na música, e **Cortar na batida** encaixa uma seleção inteira de fotos e vídeos
- Timelines aninhadas, com até 3 níveis, que podem virar presets reutilizáveis
- Atalhos de teclado familiares para quem vem do CapCut, e copiar e colar de clipes e da aparência deles
- Os atalhos de edição podem ser trocados nos Ajustes. J, K e L tocam e andam, ↑ e ↓ pulam entre os cortes, e o som pode tocar enquanto você arrasta o cursor
- **Áreas seguras** na prévia para Reels, TikTok e Shorts, com aviso quando um texto fica embaixo dos botões do app
- Prévia em tela cheia, e prévia que pode ficar no topo ou na lateral
- Projetos na horizontal, na vertical, quadrados, 4:5 e 4K, ou em qualquer proporção ou tamanho, ajustando a proporção pela primeira mídia colocada numa timeline vazia e trocando automaticamente a prévia entre o topo e a lateral quando a orientação muda

**Mídias**
- Janela de mídias com pastas, ordenação, busca, e exibição em miniaturas ou em lista. Clique num arquivo para ver na prévia principal, com som. Solte em cima de um clipe do mesmo tipo para trocar a mídia dele, ou extraia o quadro atual da playhead direto para a janela de mídias em PNG
- Mídias favoritas e recentes que acompanham você entre projetos, com uma busca para tudo
- Selecione vários arquivos de uma vez, solte arquivos direto do Finder ou do Explorer e, se quiser, guarde a mídia importada na pasta do projeto
- Os arquivos originais tocam em tempo real quando o seu computador consegue decodificar; quando não, cópias leves são feitas em segundo plano

**Animação e artes**
- Keyframes, animações prontas, **Animação procedural** (comportamentos empilháveis como Flutuar, Órbita, Pêndulo, Quicar, Girar, Pulsar, Oscilação orgânica, Piscar e Deslizamento, além de expressões matemáticas seguras por propriedade), vínculos (um clipe pode seguir outro), nulos e 3D com câmera e extrusão 3D real em WebGL2 com chanfro (texto, formas e mídia — com botão para igualar à cor do preenchimento)
- Editor de curvas dos keyframes, com suavização Bézier personalizada
- Contador numérico animado no texto, e tremor em qualquer clipe ou como camada de efeito
- **FPS da animação** por clipe, aninhado ou camada de efeito: movimento "em twos" (15 fps num projeto de 30), com cortes, som e vídeo filmado no ritmo normal
- **Cronômetro**: um relógio com o visual de qualquer texto. Conta segundos de verdade, para a frente ou para trás, do zero ou de um tempo escolhido, com ou sem milésimos
- **Barras de cor e tom de 1 kHz** (SMPTE HD, SMPTE, EBU 75%, tela cheia) e **chuvisco de TV** com ruído branco, num clique
- Formas com **Repetidor** configurável (deslocamento, rotação, escala, queda de opacidade e ordem Atrás / Na frente), caneta, importação de SVG, e texto com qualquer fonte instalada no computador, importada de um arquivo ou do Google Fonts — com **Texto em caminho personalizado** (arco, círculo, onda ou curvas Bézier editáveis com deslocamento animável), animações de entrada/saída por letra ou palavra, loops contínuos e animações por palavra (sincronizadas com legendas Whisper ou pela duração do clipe) com presets prontos
- Preenchimento liso ou em degradê, com duas ou três cores, contornos, sombras, entrelinha e CSS próprio para um clipe ou o projeto inteiro
- Máscaras, **Track matte** (por pista de vídeo: Alpha, Alpha invertido, Luma, Luma invertido), **Corner pin** com keyframes e alças interativas nos 4 cantos, motion blur, modos de mesclagem e camadas de efeitos (efeitos com mapas de deslocamento gerados: Deslocamento turbulento, Ondas / Onda de calor, Olho de peixe, Redemoinho / Vórtice e Rasgo glitch; meio-tom com pontos guiados pela luminância, cintilação de luminância, nitidez, posterizar, sépia, inverter, linhas de TV, barras de cinema, separação RGB, brilho, grão, vinheta e presets como VHS, Sonho, Filme noir e Cyberpunk), com máscara animada também nas camadas
- 18 transições no corte com motion blur automático: dissolver, deslizar, chicote, zoom in/out, giro, desfoque, passagem pelo preto, clarão branco, cortina, abertura em círculo e glitch — além de prévia automática do trecho sempre que você escolhe uma animação ou transição (a playhead volta ao ponto anterior ao terminar; Espaço ou clicar fora interrompe)
- Versões a partir de uma planilha CSV, como os modelos com dados do After Effects

**Imagem**
- Recorte, espelhamento horizontal e vertical, cantos arredondados e **contorno em volta de clipes de mídia**, **Ampliação nativa 2× / 4×** offline (Lanczos + nitidez adaptativa), chroma key na placa de vídeo (fundo verde, azul ou qualquer cor com redução de vazamento), e recorte de pessoa em vídeo e foto (no próprio computador: Apple Vision no Mac, ONNX local no Windows e no Linux)
- Rastreamento de rosto e objeto, sem internet: uma máscara ou um clipe inteiro (texto, imagem, forma) acompanha, e dá para desfocar ou pixelar um rosto em movimento, ou prender uma etiqueta nele
- **Ajustar com fundo desfocado**: mostra o vídeo ou a foto inteira sobre uma cópia ampliada e desfocada, para preencher o quadro
- Efeito **Mosaico**, com quadradinhos de tamanho ajustável e com keyframes, para esconder um rosto ou uma placa
- Visuais de **filme 8 mm, 16 mm e 35 mm**: grão no tamanho de cada formato, que reage à imagem e muda a cada quadro, com balanço do quadro e cintilação da luz ajustáveis
- **Mais de 70 presets de camada de efeito, em categorias** (cor, filme, luz, duas cores, arte, glitch, distorção, movimento), com mapa de tons, contornos, vazamento de luz e desfoque num sentido só
- **Presets de Look e Color** em qualquer clipe, ajustáveis depois
- **Editor de capa**: uma tela só para isso, com a prévia como folha. Comece de um quadro ou de uma foto, ponha textos, fotos, formas e efeitos, salve como imagem e, se quiser, mostre no quadro 1
- **Prévia em janela separada** para um segundo monitor, com alças, máscaras e atalhos funcionando lá
- Efeito **Halação**: o brilho vermelho-alaranjado que o filme deixa em volta das luzes fortes, com força, tamanho, limiar e calor
- Ajustes do clipe agrupados por tarefa (Texto, Posição, Animar, Máscara, Visual, Cor, Velocidade, Áudio) numa coluna de ícones, com um ponto nos que estão em uso
- Painel Cor dedicado com rodas Lift/Gamma/Gain (vídeos, fotos e camadas de ajuste), LUTs `.cube`, vídeo HDR (HLG/PQ) convertido para cor padrão em tempo real e painel flutuante de Escopos de vídeo ao vivo (Vectorscope Rec.709, Luma Waveform, RGB Parade e Histograma)

**Som**
- **Sincronizar clipes por áudio**: selecione dois ou mais clipes de vídeo ou áudio, como câmeras e um microfone à parte, e o Avantik os alinha pelo som, mesmo em velocidades diferentes. Roda no seu computador
- Keyframes de volume, fade de entrada e de saída
- **Som da mixagem**: volume alvo (LUFS) e limitador de pico para a mixagem inteira, ouvido na prévia e aplicado na exportação
- Normalização de áudio de um clipe ou de uma pista inteira (alvos em LUFS e pico, com proteção contra distorção), **seletor de canais** (Estéreo, Colapsar para mono E+D, Esquerdo como mono, Direito como mono), micro-crossfade automático sem cliques quando dois clipes de áudio se encostam e crossfade real de potência constante quando se sobrepõem na mesma pista
- Equalizador, compressor (com presets de voz, podcast, música, impacto e limitador), reverberação e distorção, idênticos na prévia e na exportação, com medidor de nível da mix
- Isolamento de voz local (Mel-Band RoFormer no Mac, HTDemucs ONNX no Windows e no Linux): deixa só a voz, ou tira a voz e mantém a música e o ambiente
- **Painel de Efeitos Sonoros (Sons)**: pesquise, pré-escute e arraste efeitos sonoros gratuitos CC0 direto para pistas de áudio — inclui pacote inicial CC0 embutido (funciona sem internet), busca no Wikimedia Commons e Internet Archive, suporte opcional à chave gratuita do Freesound e salvamento em biblioteca offline permanente

**Legendas**
- Legendas locais pelo Whisper: transcreve um clipe específico ou o projeto inteiro de uma vez (clipes de vídeo e áudio, pulando pistas mudas e transcrevendo cada arquivo-fonte apenas uma vez), com frases montadas a partir do tempo de cada palavra e aceleração por GPU (Metal no Mac, Vulkan/CPU no Windows)
- **Edição pelo texto**: leia a fala como texto, apague palavras para cortar o vídeo em todas as pistas, veja cada pausa no texto e corte uma ou todas, e ache hesitações e palavras repetidas, tudo no seu computador. O ruído não esconde as pausas, e clipes que entram depois são transcritos sozinhos
- Lista de legendas que acompanha a timeline: edição ali mesmo, ⌘Enter para a segunda linha, Enter para dividir a legenda na palavra que o Whisper ouviu
- Pistas de legenda que ficam sempre na frente de todas as outras, um botão que dá a todas as legendas a posição e a escala da que você ajustou, e um botão de TUDO MAIÚSCULO que guarda o texto original
- **Fundo no texto** em qualquer texto ou legenda: uma caixa por linha ou uma no parágrafo inteiro, com cor, opacidade, espaço e cantos do reto à pílula
- Importação de legendas `.srt` e `.vtt` como textos editáveis
- Exportação das legendas em `.srt` ou `.txt`, ou cópia como texto simples

**O app**
- Painel de abertura com os projetos mais recentes e as miniaturas deles: abrir, duplicar, renderizar, empacotar ou apagar
- Salvar é só digitar um nome. Cada projeto ganha a própria pasta, num lugar que você pode escolher. Um projeto apagado vai para a Lixeira e nunca quebra os outros que usam arquivos dele
- Conexão com o Claude (MCP), com aviso de estado na barra de cima. Uma chamada muda vários clipes ou grava uma animação inteira. Ela respeita a ligação e o sem espaços, organiza as pastas de mídia, lê a transcrição para sugerir cortes, rastreia rostos e objetos e aplica um kit de marca
- Exportação rápida, em paralelo e com codificação por hardware
- **Kits de marca por cliente**: cores, fontes, estilo de legenda, logo e encerramento, aplicados a qualquer projeto num passo
- **Histórico de versões**: uma versão é guardada enquanto você trabalha e a cada vez que você salva, em poucos KB, com miniatura, e restaurada num passo que dá para desfazer. Salve uma versão favorita com um clique para guardá-la para sempre
- Nove esquemas de cores, inclusive um claro, e Ajustes organizados em abas
- Interface em inglês ou português do Brasil, três tamanhos de interface, painéis que mudam de tamanho arrastando a borda e um lugar só para ver e limpar caches e modelos baixados
- **Empacotamento de projetos em `.avntk`** (junta o JSON e todas as mídias, fontes e LUTs num arquivo portátil; ao abrir, vira uma pasta de projeto comum), **revinculação interativa de mídias ausentes** (localizar uma a uma ou varrer uma pasta recursivamente), salvamento automático a cada mudança, com cópia de segurança se um salvamento falhar, recuperação após queda e erros claros com código e registro local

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

- **O primeiro uso das legendas pelo Whisper** (e dos modelos de IA local no Windows), para baixar os modelos uma única vez
- **Busca online de efeitos sonoros** no painel Sons (Wikimedia Commons, Internet Archive e Freesound opcional). O pacote inicial e os sons salvos offline funcionam sem internet
- **Google Fonts**, quando um projeto usa uma delas. Fontes instaladas no computador ou importadas de um arquivo funcionam sem internet. O app também pede ao Google Fonts a fonte da própria interface quando abre, e usa uma fonte do sistema se não conseguir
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

- 🤝 Painel da IA coeditora dentro do app, com predefinições compartilhadas
- 🎙️ Mais ferramentas locais, sem gastar tokens

## Seus arquivos são seus

O Avantik é software livre, e os projetos são JSON aberto. Sem conta, sem telemetria, sem atualização que tranque você fora do próprio trabalho. Se você conectar o Claude, o que ele lê do projeto, inclusive quadros e legendas, vai para a sua conta do Claude.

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

Para conectar o Claude, abra **File › Claude Connection…**, ligue e copie o comando que aparece.

## Legendas locais pelo Whisper

Clique em **Generate captions**, ou escolha **File › Generate Captions…**, para transcrever um clipe de vídeo da timeline. O Avantik junta os tempos de cada palavra em frases curtas e põe um texto editável por frase numa pista de legenda, seguindo o ponto de entrada e a velocidade do clipe. O Whisper ouve a voz isolada, então o ruído de fundo atrapalha menos; o som do projeto não muda. A lista **Captions**, na barra da esquerda, mostra as legendas na ordem da timeline para editar, dividir ou apagar. A mesma janela copia como texto simples ou salva em `.srt` ou `.txt`.

Na primeira vez, o Avantik baixa o modelo multilíngue `large-v3-turbo-q5_0` (cerca de 550 MB) e confere o hash. No macOS, o [whisper.cpp](https://github.com/ggml-org/whisper.cpp) v1.9.6 com Metal vai dentro do app (ou é compilado no primeiro uso sem o `whisper/build.sh`, precisando do Git e das ferramentas do Xcode); no Windows, o motor pré-compilado Vulkan/CPU é baixado junto com o modelo; no Linux, o `whisper.cpp` é compilado automaticamente com CMake (CUDA/Vulkan quando disponível, ou CPU). Tudo fica em `~/Library/Application Support/Avantik/Whisper` (macOS), `%APPDATA%\Avantik\Whisper` (Windows) ou `~/.config/Avantik/Whisper` (Linux), e o áudio não sai do seu computador. O tempo de cada palavra vem do alinhamento DTW do whisper.cpp, que se mantém estável com música de fundo. Revise as legendas antes de entregar: o modelo ainda pode ouvir uma palavra errado.

O manual completo, com todos os recursos e comandos, está em [docs/MANUAL.md](docs/MANUAL.md).

## Licença

Copyright © 2026 Adel The Human. O Avantik é software livre sob a [GNU General Public License v3.0](LICENSE): você pode usar, estudar, mudar e compartilhar, e as versões que você distribuir precisam continuar sob a mesma licença, com o código-fonte. O FFmpeg que vai dentro do app é um programa separado, sob a LGPL.

## Estado

Pré-alfa. Usado todo dia em trabalho real para clientes, mas mudando rápido. Faça cópias dos seus projetos.
