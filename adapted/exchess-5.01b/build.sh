#!/bin/sh
# Builds EXchess 5.01b (console, no FLTK GUI): build.sh native|module <tree> <out>
set -eu
kind=$1 tree=$2 out=$3
# compile/compile_nogui.txt builds ../src/exchess.cc with -O.
# Native uses gnu++98 (the 2005 C++ standard, before std::move existed).
# Module uses gnu++11 (the oldest standard wasi-libc++ builds); edits.patch renames union move under __wasi__.
if [ "$kind" = native ]; then
  g++ -O2 -std=gnu++98 -w -march=x86-64 "$tree/src/exchess.cc" -lm -o "$out"
  exit 0
fi
shim=$(dirname "$out")/uci_xboard.o
$CC_WASI -O2 -std=c11 -Wall -Wextra -c "$HELPER/uci_xboard.c" -o "$shim"
$CXX_WASI -O2 -std=gnu++11 -fno-exceptions -fno-rtti -w -Wno-c++11-narrowing -I"$HELPER" -D_WASI_EMULATED_SIGNAL \
  "$tree/src/exchess.cc" "$shim" "$HELPER_O" -lwasi-emulated-signal -lm $WRAP -Wl,-z,stack-size=8388608 -o "$out"
