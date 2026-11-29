#!/bin/sh
# Builds Fruit 2.1: build.sh native|module <tree> <out>
set -eu
kind=$1 tree=$2 out=$3 state=$PWD
src=$tree/src
# gnu++11: the oldest standard libc++ builds, for both builds, whatever the compiler's default is
if [ "$kind" = native ]; then
  # The Makefile's build, on x86-64, a fixed architecture, into the named file
  make -C "$src" -j"$JOBS" CXX="g++ -march=x86-64 -std=gnu++11"
  cp "$src/fruit" "$out"
  exit 0
fi
# The module: the Makefile's flags, compiled by hand. setjmp and longjmp, the search's stop, need wasm exception
# handling. getrusage, which feeds only the cpuload that info lines print, is wasi-libc's emulation on the wall
# clock. The stack is 8 MiB, the native main thread's.
sources="attack board book eval fen hash list main material move move_check move_do move_evasion move_gen move_legal
  option pawn piece posix protocol pst pv random recog search search_full see sort square trans util value vector"
files=""
for s in $sources; do files="$files $src/$s.cpp"; done
$CXX_WASI -std=gnu++11 -O3 -fno-exceptions -fno-rtti -fstrict-aliasing -fomit-frame-pointer \
  -mllvm -wasm-enable-sjlj -mexception-handling -D_WASI_EMULATED_PROCESS_CLOCKS -I"$HELPER" $files "$HELPER_O" \
  -lsetjmp -lwasi-emulated-process-clocks -lm \
  -Wl,-z,stack-size=8388608 $WRAP -o "$out"
# the module uses exception handling, and says so for its host
printf 'requires=exception-handling\n' > "$state/declaration.txt"
"$WASI_SDK/bin/llvm-objcopy" --add-section=uci_over_wasi="$state/declaration.txt" "$out"
