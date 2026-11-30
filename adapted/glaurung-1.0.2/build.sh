#!/bin/sh
# Builds Glaurung 1.0.2: build.sh native|module <tree> <out>
set -eu
kind=$1 tree=$2 out=$3
# gnu89: a fixed language standard for both builds, and the one this 2006 code was written for; it calls functions
# that no header it includes declares, which a later standard refuses
if [ "$kind" = native ]; then
  # The Makefile's build with its flags, on x86-64, a fixed architecture, into the named file
  make -C "$tree" -j"$JOBS" CC="gcc -march=x86-64 -std=gnu89"
  cp "$tree/glaurung" "$out"
  exit 0
fi
# The module: the Makefile's flags, compiled by hand, without -g. The stack is 8 MiB, the native main thread's.
sources="attacks board data endgame eval extend history init io learn main mersenne move movegen order pick psq pstruct
  root safety search see think tt uci ucioption zobrist book"
files=""
for s in $sources; do files="$files $tree/$s.c"; done
$CC_WASI -std=gnu89 -O2 -funroll-loops -fomit-frame-pointer -Wall -I"$HELPER" $files "$HELPER_O" -lm \
  $STACK_8M $WRAP -o "$out"
