#!/bin/sh
# Builds Ethereal 11.88: build.sh native|module <tree> <out>
set -eu
kind=$1 tree=$2 out=$3 state=$PWD
# The makefile's popcnt target, compiled by hand into the named file: the same sources and flags, with x86-64 in
# place of -march=native. The module is built without -flto, whose link-time code generation would not lower
# setjmp and longjmp.
src=$tree/src
sources="$src/*.c $src/fathom/tbprobe.c"
flags="-std=gnu11 -DNDEBUG -O3 -Wall -Wextra -Wshadow"
if [ "$kind" = native ]; then
  gcc $flags -flto -march=x86-64 -DUSE_POPCNT -msse3 -mpopcnt $sources -lpthread -lm -o "$out"
else
  # setjmp and longjmp, the search's abort, need wasm exception handling. Fathom's mmap is wasi-libc's emulation;
  # a module opens no tablebase file. The stack is 8 MiB, the native search thread's.
  $CC_WASI $flags -msimd128 -mllvm -wasm-enable-sjlj -mexception-handling -D_WASI_EMULATED_MMAN -I"$HELPER" \
    $sources "$HELPER_O" -lsetjmp -lwasi-emulated-mman -lm -Wl,-z,stack-size=8388608 $WRAP -o "$out"
  # the module uses exception handling, and says so for its host
  printf 'requires=exception-handling\n' > "$state/declaration.txt"
  "$WASI_SDK/bin/llvm-objcopy" --add-section=uci_over_wasi="$state/declaration.txt" "$out"
fi
