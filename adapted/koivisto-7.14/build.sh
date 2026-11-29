#!/bin/sh
# Builds Koivisto 7.14: build.sh native|module <tree> <out>
set -eu
kind=$1 tree=$2 out=$3 state=$PWD
cd "$tree/src_files"
# The makefile's flags, compiled by hand into the named file, its syzygy prober compiled as C++ as the makefile's g++
# does. EVALFILE: the net that fetch.sh left, so no submodule is updated. Util.cpp names std::stringstream without
# including <sstream>, which libstdc++ includes through other headers and libc++ does not, so both builds include it
# first.
flags="-include sstream -std=c++17 -O3 -Wall -Wextra -Wshadow -DNDEBUG -flto -DMINOR_VERSION=14 -DMAJOR_VERSION=7"
if [ "$kind" = native ]; then
  # The release's sse2 build, the module's vector width, on x86-64 whatever the compiler's default is.
  g++ $flags -DEVALFILE=\""$state/default.net"\" -march=x86-64 -DUSE_POPCNT -msse3 -mpopcnt -msse -msse4.1 -mssse3 \
    -msse2 *.cpp syzygy/tbprobe.c -pthread -o "$out"
else
  # The engine's SSE2 path, compiled to WebAssembly SIMD: the __SSE*__ macros select it, and SIMDe, which fetch.sh
  # left, stands in for immintrin.h, AVX2 included for the AVX2 types that unused debug printers name. SIMDe reads x86
  # feature macros only on an x86 target.
  mkdir -p "$state/shim"
  printf '#define SIMDE_ENABLE_NATIVE_ALIASES\n#include "x86/avx2.h"\n' > "$state/shim/immintrin.h"
  simd="-msimd128 -D__SSE__ -D__SSE2__ -I$state/shim -I$state/simde -DSIMDE_FLOAT16_API=SIMDE_FLOAT16_API_PORTABLE"
  # Fathom's mmap is wasi-libc's emulation; a module opens no tablebase file. --embed-dir: the edits hold the net
  # with #embed. -fno-exceptions: the engine catches nothing. The stack is the native search thread's, 8 MiB.
  $CXX_WASI $flags $simd -fno-exceptions -D_WASI_EMULATED_MMAN -I"$HELPER" --embed-dir="$state" \
    -DEVALFILE=\"default.net\" -x c++ *.cpp syzygy/tbprobe.c -x none "$HELPER_O" -lwasi-emulated-mman \
    -Wl,-z,stack-size=8388608 $WRAP -o "$out"
fi
