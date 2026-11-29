#!/bin/sh
# Builds Monolith 2: build.sh native|module <tree> <out>
set -eu
kind=$1 tree=$2 out=$3 state=$PWD
# The makefile's release build for ARCH=x64-popcnt, compiled into the named file on x86-64, a fixed architecture
# whatever the compiler's default is.
files="attack bench bit board eval magic main misc move movegen movepick movesort polyglot random search syzygy texel
  thread time trans types uci zobrist"
sources=""
for f in $files; do sources="$sources $tree/Source/$f.cpp"; done
flags="-std=c++17 -O3 -Wall -Wextra -Wpedantic -DNDEBUG -DPOPCNT"
if [ "$kind" = native ]; then
  g++ $flags -flto -march=x86-64 -msse3 -mpopcnt $sources -pthread -o "$out"
else
  # The search stops by throwing an exception, which -fwasm-exceptions builds on wasm exception handling: -flto
  # takes the sysroot's bitcode libc++, so the module holds one form of it, and the link's -wasm-enable-eh gives
  # the link-time code generator the same setting. The tablebase code's mmap is wasi-libc's emulation; a module
  # opens no tablebase file. The stack is 8 MiB, the native search thread's.
  $CXX_WASI $flags -fwasm-exceptions -flto -D_WASI_EMULATED_MMAN -I"$HELPER" $sources "$HELPER_O" \
    -Wl,-mllvm,-wasm-enable-eh -lwasi-emulated-mman -lunwind -Wl,-z,stack-size=8388608 $WRAP -o "$out"
  # the module uses exception handling, and says so for its host
  printf 'requires=exception-handling\n' > "$state/declaration.txt"
  "$WASI_SDK/bin/llvm-objcopy" --add-section=uci_over_wasi="$state/declaration.txt" "$out"
fi
