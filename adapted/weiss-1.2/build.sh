#!/bin/sh
# Builds Weiss 1.2: build.sh native|module <tree> <out>
set -eu
kind=$1 tree=$2 out=$3 state=$PWD
# The makefile's popcnt release build, compiled into the named file on x86-64, a fixed architecture whatever the
# compiler's default is. The tuner's file is empty without TUNE.
sources="$tree/*.c $tree/pyrrhic/tbprobe.c $tree/noobprobe/noobprobe.c $tree/tuner/tuner.c"
flags="-std=gnu11 -Wall -Wextra -Wshadow -O3"
if [ "$kind" = native ]; then
  gcc $flags -flto -march=x86-64 -msse3 -mpopcnt $sources -pthread -lm -o "$out"
else
  # setjmp and longjmp, the search's abort, need wasm exception handling, which the code generator lowers them to;
  # without -flto it runs at compile time, where -wasm-enable-sjlj reaches it. Pyrrhic's mmap is wasi-libc's
  # emulation; a module opens no tablebase file. The stack is 8 MiB, the native search thread's.
  $CC_WASI $flags -mllvm -wasm-enable-sjlj -mexception-handling -D_WASI_EMULATED_MMAN -I"$HELPER" $sources \
    "$HELPER_O" -lsetjmp -lwasi-emulated-mman -lm -Wl,-z,stack-size=8388608 $WRAP -o "$out"
  # the module uses exception handling, and says so for its host
  printf 'requires=exception-handling\n' > "$state/declaration.txt"
  "$WASI_SDK/bin/llvm-objcopy" --add-section=uci_over_wasi="$state/declaration.txt" "$out"
fi
