#!/bin/sh
# Builds Caissa 2.0: build.sh native|module <tree> <out>
set -eu
kind=$1 tree=$2 out=$3 state=$PWD
# CMake's Final configuration, compiled by hand, because the build container has no CMake: the same definitions,
# the same sources, and the net that fetch.sh left compiled in, where CMake would copy it beside the binary.
# -Werror is left out, because a different compiler's new warning would stop the build.
src=$tree/src
sources="$src/backend/*.cpp $src/backend/syzygy/tbprobe.cpp $src/frontend/*.cpp"
defs="-DCONFIGURATION_FINAL -DCAISSA_VERSION=\"2.0\" -DCAISSA_EVALFILE=\"$state/eval-ml-8-152B-spsa.pnn\""
flags="-std=c++20 -O3 -flto -fno-rtti -Wall -Wextra -Wno-unused-function -Wno-multichar -Wno-switch -Wno-attributes
  -Wno-missing-field-initializers -Wno-unused-const-variable -Wno-deprecated-declarations"
if [ "$kind" = native ]; then
  # CMake's x64-avx2 architecture, on x86-64 under its flags whatever the compiler's default is. Its AVX2 path
  # searches the same nodes as the 128-bit path.
  g++ -march=x86-64 $flags $defs -DARCHITECTURE_X64 -DUSE_SSE -DUSE_SSE2 -DUSE_SSE4 -DUSE_POPCNT -DUSE_AVX -DUSE_AVX2 -mavx -mfma -mavx2 \
    $sources -lpthread -o "$out"
else
  # The engine's SSE4 path compiled to 128-bit WebAssembly SIMD via SIMDe (tools/simde.sh, whose shim lowers
  # _mm_maddubs_epi16 directly to Wasm SIMD128). Syzygy's mmap and the debug break's raise are wasi-libc's
  # emulations; a module opens no tablebase file. The stack is the native search thread's 8 MiB.
  (cd "$state" && sh "$SIMDE_SH" shim x86/sse4.1.h immintrin.h)
  simd="-msimd128 -D__SSE__ -D__SSE2__ -D__SSE3__ -D__SSSE3__ -D__SSE4_1__ -DUSE_SSE -DUSE_SSE2 -DUSE_SSE4
    -I$state/shim -I$state/simde -DSIMDE_FLOAT16_API=SIMDE_FLOAT16_API_PORTABLE"
  $CXX_WASI $flags $defs $simd -I"$HELPER" -fno-exceptions -D_WASI_EMULATED_MMAN -D_WASI_EMULATED_SIGNAL \
    $sources "$HELPER_O" -lwasi-emulated-mman -lwasi-emulated-signal -Wl,-z,stack-size=8388608 $WRAP -o "$out"
fi
