#!/bin/sh
# Builds Demolito 2020-04-26: build.sh native|module <tree> <out>
set -eu
kind=$1 tree=$2 out=$3 state=$PWD
# The official makefile's popcnt target, compiled into the named file on x86-64, a fixed architecture whatever the
# compiler's default is, with its version, the last commit's date. Its headers define globals that several files
# include, which the compilers of its time merged as common symbols, so the native build has -fcommon.
flags="-std=gnu11 -DNDEBUG -O3 -Wall -Wextra -Wshadow -DVERSION=\"2020-04-26\""
if [ "$kind" = native ]; then
  gcc $flags -flto -fcommon -march=x86-64 -mpopcnt "$tree"/src/*.c -o "$out" -lm -lpthread
else
  # setjmp and longjmp, the search's abort, need wasm exception handling, which the code generator lowers them to;
  # without -flto it runs at compile time, where -wasm-enable-sjlj reaches it. The stack is 8 MiB, the native search
  # thread's.
  $CC_WASI $flags -mllvm -wasm-enable-sjlj -mexception-handling -I"$HELPER" "$tree"/src/*.c "$HELPER_O" -lsetjmp -lm \
    -Wl,-z,stack-size=8388608 $WRAP -o "$out"
  # the module uses exception handling, and says so for its host
  printf 'requires=exception-handling\n' > "$state/declaration.txt"
  "$WASI_SDK/bin/llvm-objcopy" --add-section=uci_over_wasi="$state/declaration.txt" "$out"
fi
