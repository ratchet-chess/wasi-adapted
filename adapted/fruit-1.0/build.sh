#!/bin/sh
# Builds Fruit 1.0: build.sh native|module <tree> <out>
set -eu
kind=$1 tree=$2 out=$3
src=$tree/src
sources="attack board colour eval fen hash list main material move move_check move_do move_evasion move_gen move_legal
  option pawn piece posix protocol pst pv random search search_full search_mat search_mate search_perft see sort square
  tb trans util value"
files=""
for s in $sources; do files="$files $src/$s.cpp"; done
# gnu++11: the oldest standard libc++ builds, for both builds, whatever the compiler's default is
if [ "$kind" = native ]; then
  # README's g++ flags, on x86-64, a fixed architecture, into the named file
  g++ -march=x86-64 -std=gnu++11 -O3 -fno-exceptions -fno-rtti -fstrict-aliasing -fomit-frame-pointer \
    $files -lm -o "$out"
  exit 0
fi
# The module: the same flags for wasm32-wasip1. setjmp and longjmp, the search's stop, need wasm exception handling.
# getrusage, which feeds only the cpuload that info lines print, is wasi-libc's emulation on the wall clock.
# The stack is 8 MiB, the native main thread's.
$CXX_WASI -std=gnu++11 -O3 -fno-exceptions -fno-rtti -fstrict-aliasing -fomit-frame-pointer \
  -mllvm -wasm-enable-sjlj -mexception-handling -D_WASI_EMULATED_PROCESS_CLOCKS -I"$HELPER" $files "$HELPER_O" \
  -lsetjmp -lwasi-emulated-process-clocks -lm \
  $STACK_8M $WRAP -o "$out"
# the module uses exception handling, and says so for its host
sh "$STAMP_WASI" "$out" requires=exception-handling
