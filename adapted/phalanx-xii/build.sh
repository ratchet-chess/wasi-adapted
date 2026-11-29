#!/bin/sh
# Builds Phalanx XII: build.sh native|module <tree> <out>
set -eu
kind=$1 tree=$2 out=$3
here=$(cd "$(dirname "$0")" && pwd)
# Two help texts hold line ends inside a string literal, and a switch ends in a bare default label; no current C
# compiler accepts either. build-fix.patch, ratchet-bench's fix for its build of the original, rewrites the texts
# line for line and gives the label an empty statement, which changes nothing the engine does. Both builds take it,
# on a copy, so the tree stays as the edits left it.
src=$out.src
rm -rf "$src" && cp -r "$tree" "$src"
patch -s -p1 -d "$src" < "$here/build-fix.patch"
sources="phalanx search io data evaluate genmoves moving hash static levels book killers endgame learn"
files=""
for s in $sources; do files="$files $src/$s.c"; done
# The makefile's flags. gnu89 keeps its GNU inline functions; -w, since the 1998 code warns at every turn.
if [ "$kind" = native ]; then
  gcc -O2 -fomit-frame-pointer -std=gnu89 -fcommon -w -march=x86-64 $files -o "$out"
else
  # The shim and the poll helper speak UCI for it. Its signal(), getpid() and clock() take wasi-libc's emulations.
  # The stack is 8 MiB, the native engine's one thread's.
  shim=$(dirname "$out")/uci_xboard.o
  $CC_WASI -O2 -std=c11 -Wall -Wextra -c "$HELPER/uci_xboard.c" -o "$shim"
  $CC_WASI -O2 -fomit-frame-pointer -std=gnu89 -w -I"$HELPER" \
    -D_WASI_EMULATED_SIGNAL -D_WASI_EMULATED_GETPID -D_WASI_EMULATED_PROCESS_CLOCKS \
    $files "$shim" "$HELPER_O" -lwasi-emulated-signal -lwasi-emulated-getpid -lwasi-emulated-process-clocks \
    $WRAP -Wl,-z,stack-size=8388608 -o "$out"
fi
