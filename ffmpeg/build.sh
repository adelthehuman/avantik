#!/bin/bash
# Compila ffmpeg e ffprobe (arm64, LGPL, sem partes GPL) para embutir no Avantik.app.
# Uso: ffmpeg/build.sh [pasta com o ffmpeg-X.tar.xz já baixado]
# Precisa das ferramentas de linha de comando do Xcode e de: brew install libvpx opus dav1d
# libvpx e opus entram estáticas; a dav1d vai ao lado, como biblioteca. As três têm licença BSD.
set -euo pipefail
V=9.1
export MACOSX_DEPLOYMENT_TARGET=27.0 # a mesma das bibliotecas do Homebrew usadas abaixo
SHA=1a4d394ae63d190a526cd052eb4415c156b5c5e2df37efab41a7de0b8fde2433
HERE=$(cd "$(dirname "$0")" && pwd); OUT=$HERE/bin; BREW=$(brew --prefix)
WORK=$(mktemp -d); trap 'rm -rf "$WORK"' EXIT; cd "$WORK"

TAR=ffmpeg-$V.tar.xz
if [ -n "${1:-}" ]; then cp "$1/$TAR" .; else curl -fsSLO "https://ffmpeg.org/releases/$TAR"; fi
echo "$SHA  $TAR" | shasum -a 256 -c
tar xf "$TAR"; cd "ffmpeg-$V"

# o configure pergunta pelas bibliotecas ao pkg-config; este responde só pelas três, sem instalar nada
cat > "$WORK/pkg-config" <<PC
#!/bin/bash
for a in "\$@"; do case "\$a" in --version) echo 2.0; exit 0;; opus|vpx*|dav1d*) lib=\${a%% *};; --libs*) want=libs;; --cflags) want=cflags;; --modversion) want=ver;; esac; done
case "\${lib:-}" in
  opus) L=$BREW/opt/opus/lib/libopus.a; I=$BREW/opt/opus/include/opus;;
  vpx) L=$BREW/opt/libvpx/lib/libvpx.a; I=$BREW/opt/libvpx/include;;
  dav1d) L="-L$BREW/opt/dav1d/lib -ldav1d"; I=$BREW/opt/dav1d/include;;
  *) exit 1;;
esac
case "\${want:-}" in libs) echo "\$L";; cflags) echo "-I\$I";; ver) echo 99;; esac
PC
chmod +x "$WORK/pkg-config"

./configure --arch=arm64 --cc=clang --pkg-config="$WORK/pkg-config" \
  --disable-autodetect --disable-network --disable-doc --disable-debug --disable-ffplay --disable-avdevice \
  --enable-videotoolbox --enable-audiotoolbox --enable-zlib --enable-bzlib --enable-iconv \
  --enable-libvpx --enable-libopus --enable-libdav1d --extra-libs="-lc++ -liconv" > configure.log || { tail -20 configure.log ffbuild/config.log; exit 1; }
grep -i '^License' configure.log
grep -q '^License: LGPL' configure.log || { echo 'a licença não é LGPL'; exit 1; }
make -j"$(sysctl -n hw.ncpu)" ffmpeg ffprobe > make.log 2>&1 || { tail -30 make.log; exit 1; }

rm -rf "$OUT"; mkdir -p "$OUT"; cp ffmpeg ffprobe "$OUT/"; cp -L "$BREW/opt/dav1d/lib/libdav1d.7.dylib" "$OUT/"; chmod u+w "$OUT"/*
install_name_tool -id @executable_path/libdav1d.7.dylib "$OUT/libdav1d.7.dylib" 2>/dev/null
for b in ffmpeg ffprobe; do
  old=$(otool -L "$OUT/$b" | awk '/libdav1d/{print $1}'); install_name_tool -change "$old" @executable_path/libdav1d.7.dylib "$OUT/$b" 2>/dev/null; strip -x "$OUT/$b" 2>/dev/null || true
done
for b in "$OUT"/*; do codesign --force --sign - "$b" 2>/dev/null; done

# licenças que acompanham os programas
{ echo "O Avantik inclui programas do projeto FFmpeg $V (https://ffmpeg.org), sob a licença LGPL 2.1 ou posterior."
  echo "Código-fonte: https://ffmpeg.org/releases/$TAR (sha256 $SHA), sem alterações."
  echo "Compilado com: $("$OUT/ffmpeg" -version | sed -n 's/^configuration: //p' | sed "s#$WORK#.#g")"
  for l in libvpx opus dav1d; do printf '\n===== %s %s =====\n\n' "$l" "$(ls "$BREW/Cellar/$l" | tail -1)"; cat "$BREW/opt/$l/"{LICENSE,COPYING} 2>/dev/null || true; done
  printf '\n===== FFmpeg: LGPL 2.1 =====\n\n'; cat COPYING.LGPLv2.1; } > "$OUT/LICENSES.txt"
ls -lh "$OUT"
