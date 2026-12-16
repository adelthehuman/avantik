# Avantik

Editor de vídeo e animação para Mac (Electron + TypeScript), com o objetivo de substituir o CapCut. Leia o `README.md` para saber o que cada recurso faz.

## Comandos

- `npm run typecheck`: confere os tipos (`npx tsc --noEmit --noUnusedLocals` acha código sem uso)
- `npm run build`: compila para `dist/`
- `npm run app`: gera `Avantik.app` nesta pasta. Antes, confira se o app está fechado: `pgrep -fl "Avantik.app/Contents/MacOS/Electron$"`. Se estiver aberto, peça para a pessoa fechar; não encerre por ela.
- `npx electron . --render projeto.json saida.mp4 [opções]`: exporta sem abrir a interface

Não há testes automáticos no repositório. `EDITOR_TEST=1` abre a janela sem mostrá-la, e `--user-data-dir=<pasta>` isola os dados do app: use os dois ao testar, para não mexer na sessão da pessoa.

## Arquitetura

- `src/main`: processo principal. `main.ts` (janela, menus, arquivos, exportação, salvamento automático), `media.ts` (ffmpeg, proxies, HDR), `pipe.ts` (leitura de quadros em outra linha de execução), `preload.ts` (ponte `window.api`)
- `src/engine`: motor, usado igual na prévia e na exportação. `model.ts` (projeto, clipes, curvas), `anim.ts` (animação), `engine.ts` (monta o DOM), `motion.ts` (motion blur e máscaras), `grade.ts` (cor, LUT e HDR na placa de vídeo), `audio.ts` (EQ e compressor)
- `src/editor`: interface. `app.ts` (timeline, painéis, atalhos, arquivos), `player.ts` (vídeo em tempo real), `shapes.ts`, `fonts.ts`, `sound.ts`
- `src/render/render.ts`: página escondida que desenha os quadros da exportação

## Regras

- Interface em inglês; comentários, README e commits em português.
- Prévia e exportação têm de sair idênticas: não crie um caminho de desenho só para uma delas.
- O valor de uma animação depende só do instante. A exportação desenha trechos em paralelo, em janelas separadas.
- As cópias do motion blur usam `matrix()` plana. `matrix3d` cria camadas enormes, esgota a memória de vídeo e apaga a interface.
- FFmpeg: o app leva o seu (`ffmpeg/build.sh`, LGPL). Nada que dependa de parte GPL pode ser obrigatório; x264 e x265 só pelo ffmpeg do sistema (`softFFmpeg`). `AVANTIK_FFMPEG=sistema` ou `=embutido` força um dos dois nos testes.
- Curvas: uma tabela só (`EF`, em `model.ts`), para imagem, som e cor.
- Não volte a usar o GSAP: a licença dele restringe editores visuais de animação. Confira a licença antes de adicionar qualquer dependência.
- `projects/` tem trabalho pessoal e fica fora do Git, menos `relogio-laptop-controle`, que o `pack.mjs` embute como exemplo. Nunca sobrescreva os projetos de lá; teste com cópias.
