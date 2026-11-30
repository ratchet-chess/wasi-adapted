#!/bin/sh
# Builds Gullydeckel 2.13.pl7 (src/Makefile's gully2): build.sh native|module <tree> <out>
set -eu
kind=$1 tree=$2 out=$3
# src/Makefile's sources and its fast flags, with a fixed architecture in place of -m486 and GNU C89 for -ansi.
# Natively -fcommon merges test_stat, which chess.h defines, as the compilers of its day did.
# The pin drops src/book.c, and this folder's nobook.c stands in for it in both builds.
srcs="attacks data helpers main mstimer chessio execute init movegen test logger evaluate tables search quies readopt
  history input hash transref repeat iterate order"
files=
for f in $srcs; do files="$files $tree/src/$f.c"; done
files="$files $(dirname "$0")/nobook.c"
flags="-O3 -std=gnu89 -w -fomit-frame-pointer -DCOMPILE_FAST -DUNIX -DNDEBUG -I$tree/include"
if [ "$kind" = native ]; then
  gcc $flags -fcommon -march=x86-64 $files -lm -o "$out"
  exit 0
fi
# The XBoard shim and the poll helper speak UCI for it. signal() takes wasi-libc's emulation. Stack is 8 MiB.
shim=$(dirname "$out")/uci_xboard.o
$CC_WASI -O2 -std=c11 -Wall -Wextra -c "$HELPER/uci_xboard.c" -o "$shim"
$CC_WASI $flags -I"$HELPER" -D_WASI_EMULATED_SIGNAL $files "$shim" "$HELPER_O" \
  -lwasi-emulated-signal -lm $WRAP $STACK_8M -o "$out"
