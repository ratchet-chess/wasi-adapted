#!/bin/sh
# Builds Sloppy 0.2.0: build.sh native|module <tree> <out>
set -eu
kind=$1 tree=$2 out=$3
sources="avltree bench chess debug egbb eval hash main notation game input makemove pgn book magicmoves movegen perft search util xboard"
files=""
for s in $sources; do files="$files $tree/$s.c"; done
defs='-DAPP_NAME="Sloppy" -DDEBUG_LEVEL=1'
if [ "$kind" = native ]; then
  # Makefile's -O3 and -std=gnu99, with a fixed x86-64 architecture and no machine-dependent tuning.
  gcc -std=gnu99 -O3 -march=x86-64 -w $defs $files -lpthread -ldl -o "$out"
  exit 0
fi
# The module speaks UCI through the XBoard shim and the poll helper, with an 8 MiB stack matching the native main thread.
shim=$(dirname "$out")/uci_xboard.o
$CC_WASI -O2 -std=c11 -Wall -Wextra -c "$HELPER/uci_xboard.c" -o "$shim"
$CC_WASI -std=gnu99 -O3 -w $defs -I"$HELPER" $files "$shim" "$HELPER_O" $WRAP $STACK_8M -o "$out"
