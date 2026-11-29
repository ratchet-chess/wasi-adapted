#!/bin/sh
# Builds Toga II 1.3.4: build.sh native|module <tree> <out>
set -eu
kind=$1 tree=$2 out=$3 state=$PWD
src=$tree/src
# The release has no Makefile. Both builds compile every file by hand with the flags of Fruit 2.1's Makefile, which
# Toga II 1.2.1a's still has, and gnu++11, the oldest standard libc++ builds, whatever the compiler's default is.
sources="attack board book eval fen hash list main material move move_check move_do move_evasion move_gen move_legal
  option pawn piece posix probe protocol pst pv random recog search search_full see sort square trans util value vector"
files=""
for s in $sources; do files="$files $src/$s.cpp"; done
flags="-std=gnu++11 -O3 -fno-exceptions -fno-rtti -fstrict-aliasing -fomit-frame-pointer"
if [ "$kind" = native ]; then
  # x86-64, a fixed architecture
  g++ $flags -march=x86-64 $files -lm -ldl -o "$out"
  exit 0
fi
# The module. setjmp and longjmp, the search's stop, need wasm exception handling. getrusage, which feeds only the
# cpuload that info lines print, is wasi-libc's emulation on the wall clock. The stack is 8 MiB, the native main
# thread's.
$CXX_WASI $flags -mllvm -wasm-enable-sjlj -mexception-handling -D_WASI_EMULATED_PROCESS_CLOCKS -I"$HELPER" $files \
  "$HELPER_O" -lsetjmp -lwasi-emulated-process-clocks -lm -Wl,-z,stack-size=8388608 $WRAP -o "$out"
# the module uses exception handling, and says so for its host
printf 'requires=exception-handling\n' > "$state/declaration.txt"
"$WASI_SDK/bin/llvm-objcopy" --add-section=uci_over_wasi="$state/declaration.txt" "$out"
