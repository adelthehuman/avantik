#!/bin/bash
# Compila o whisper-cli (arm64, Metal) para embutir no Avantik.app: quem instala o app não precisa do Xcode.
# Uso: whisper/build.sh   (CMAKE=/caminho/do/cmake usa outro CMake)
# Precisa das ferramentas de linha de comando do Xcode e de: brew install cmake
# A versão é a mesma de src/main/whisper.ts. O modelo não vai junto: o app baixa na primeira legenda.
set -euo pipefail
V=v1.9.6
COMMIT=96ec4d9823e9d0211944172da35f9f29134af990
export MACOSX_DEPLOYMENT_TARGET=27.2
CMAKE=${CMAKE:-cmake}; command -v "$CMAKE" > /dev/null || { echo 'falta o CMake: brew install cmake'; exit 1; }
HERE=$(cd "$(dirname "$0")" && pwd); OUT=$HERE/bin
WORK=$(mktemp -d); trap 'rm -rf "$WORK"' EXIT; cd "$WORK"

git -c advice.detachedHead=false clone -q --depth 1 -c core.autocrlf=false --branch "$V" https://github.com/ggml-org/whisper.cpp.git src
[ "$(git -C src rev-parse HEAD)" = "$COMMIT" ] || { echo "o código do whisper.cpp $V não é o esperado"; exit 1; }

# Sem GGML_NATIVE: o programa tem de rodar em qualquer Apple Silicon (do M1 em diante), não só no chip deste Mac.
# Tudo estático, e o código do Metal dentro do programa: sai um arquivo só.
"$CMAKE" -S src -B build -DCMAKE_BUILD_TYPE=Release -DCMAKE_OSX_ARCHITECTURES=arm64 -DBUILD_SHARED_LIBS=OFF \
  -DGGML_NATIVE=OFF -DGGML_CPU_ARM_ARCH=armv8.2-a+dotprod+fp16 -DGGML_METAL=ON -DGGML_METAL_EMBED_LIBRARY=ON -DGGML_OPENMP=OFF \
  -DWHISPER_BUILD_TESTS=OFF -DWHISPER_BUILD_EXAMPLES=ON -DWHISPER_BUILD_SERVER=OFF \
  -DCMAKE_C_FLAGS="-ffile-prefix-map=$WORK=." -DCMAKE_CXX_FLAGS="-ffile-prefix-map=$WORK=." > configure.log 2>&1 || { tail -30 configure.log; exit 1; }
"$CMAKE" --build build --target whisper-cli -j "$(sysctl -n hw.ncpu)" > make.log 2>&1 || { tail -30 make.log; exit 1; }

rm -rf "$OUT"; mkdir -p "$OUT"; cp build/bin/whisper-cli "$OUT/"; strip -x "$OUT/whisper-cli" 2>/dev/null || true
if otool -L "$OUT/whisper-cli" | tail -n +2 | grep -v '/usr/lib/\|/System/'; then echo 'o whisper-cli depende de uma biblioteca de fora do macOS'; exit 1; fi
codesign --force --sign - "$OUT/whisper-cli" 2>/dev/null
{ echo "O Avantik inclui o whisper-cli do projeto whisper.cpp $V (https://github.com/ggml-org/whisper.cpp), sob a licença MIT."; echo; cat src/LICENSE; } > "$OUT/LICENSE.txt"
ls -lh "$OUT"
