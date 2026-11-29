#!/bin/sh
# Builds Marvin 6.3.0: build.sh native|module <tree> <out>
set -eu
kind=$1 tree=$2 out=$3 state=$PWD
if [ "$kind" = native ]; then
  # CC=gcc: the Makefile names clang, and the other native builds here need only gcc; x86-64 under the Makefile's
  # flags, and gnu17, whatever the compiler's defaults are
  make -C "$tree" -j"$JOBS" arch=x86-64-modern CC="gcc -march=x86-64 -std=gnu17" EXEFILE="$out"
else
  # The Makefile is not used: it adds x86 flags, -flto, -lpthread and Fathom's tbprobe.c.
  # The engine's NEON path (USE_NEON), compiled to WebAssembly SIMD via SIMDe, which fetch.sh left: its
  # vmull_s8/vmlal_s8/vpaddlq_s16 lowers cleanly to Wasm SIMD128, whereas USE_SSE's _mm_maddubs_epi16 scalarizes.
  # setjmp and longjmp, the search's abort, need wasm exception handling.
  # --embed-dir: the edits hold the net with #embed, by its path from the repo's root.
  sh "$SIMDE_SH" shim arm/neon.h arm_neon.h
  simd="-msimd128 -DUSE_NEON -DUSE_POPCNT -I$state/shim -I$state/simde -DSIMDE_FLOAT16_API=SIMDE_FLOAT16_API_PORTABLE"
  mkdir "$tree/obj"
  export tree simd
  ls "$tree"/src/*.c | xargs -P"$JOBS" -I{} sh -c '$CC_WASI -O3 -funroll-loops -DNDEBUG $simd \
    -mllvm -wasm-enable-sjlj -mexception-handling \
    -DAPP_ARCH="\"wasm32\"" -DNETFILE_NAME="\"res/eval.nnue\"" -DAPP_VERSION="\"6.3.0\"" \
    --embed-dir="$tree" -I"$tree/src" -I"$HELPER" \
    -W -Wall -Wno-array-bounds -Wno-pointer-to-int-cast -Wno-int-to-pointer-cast \
    -c {} -o "$tree/obj/$(basename {} .c).o"'
  $CC_WASI -O3 -mexception-handling "$tree"/obj/*.o "$HELPER_O" -lsetjmp -Wl,-z,stack-size=4194304 $WRAP -o "$out"
  # the module uses exception handling, and says so for its host
  printf 'requires=exception-handling\n' > "$tree/declaration.txt"
  "$WASI_SDK/bin/llvm-objcopy" --add-section=uci_over_wasi="$tree/declaration.txt" "$out"
fi
