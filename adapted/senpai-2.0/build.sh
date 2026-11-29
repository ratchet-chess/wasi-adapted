#!/bin/sh
# Builds Senpai 2.0: build.sh native|module <tree> <out>
set -eu
kind=$1 tree=$2 out=$3 state=$PWD
sources=""
for s in attack bit common eval fen game gen hash libmy list main math move pawn pos score search sort thread tt util \
  var; do sources="$sources $tree/$s.cpp"; done
flags="-ansi -pedantic -Wall -Wextra -std=c++11 -fno-rtti -O2 -flto"
if [ "$kind" = native ]; then
  # The Makefile's build, with its BMI2 path, by g++ in place of its clang++, on x86-64, a fixed architecture
  # whatever the compiler's default is.
  g++ $flags -march=x86-64 -mpopcnt -mbmi2 -DBMI $sources -pthread -o "$out"
else
  # The engine's path without BMI2. The search stops by throwing an exception, which -fwasm-exceptions builds on wasm
  # exception handling: -flto takes the sysroot's bitcode libc++, so the module holds one form of it, and the link's
  # -wasm-enable-eh gives the link-time code generator the same setting, which would otherwise compile every catch
  # away. The stack is 8 MiB, the native main thread's, which searches.
  $CXX_WASI $flags -fwasm-exceptions -I"$HELPER" $sources "$HELPER_O" -Wl,-mllvm,-wasm-enable-eh -lunwind \
    -Wl,-z,stack-size=8388608 $WRAP -o "$out"
  # the module uses exception handling, and says so for its host
  printf 'requires=exception-handling\n' > "$state/declaration.txt"
  "$WASI_SDK/bin/llvm-objcopy" --add-section=uci_over_wasi="$state/declaration.txt" "$out"
fi
