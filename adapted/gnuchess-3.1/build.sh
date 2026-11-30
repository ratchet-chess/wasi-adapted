#!/bin/sh
# Builds GNU Chess 3.1 (gnuchessr / chesstool target): build.sh native|module <tree> <out>
set -eu
kind=$1 tree=$2 out=$3
# Makefile's gnuchessr flags: -DCHESSTOOL on nondsp.c, -DHASHFILE (enables portable LCG urand), -DBOOK.
defs="-DCHESSTOOL -DHASHFILE=\"gnuchess.hash\" -DBOOK=\"gnuchess.book\""
if [ "$kind" = native ]; then
  gcc -O2 -std=gnu89 -fcommon -w -march=x86-64 $defs "$tree/gnuchess.c" "$tree/nondsp.c" -o "$out"
  exit 0
fi
# The XBoard shim and poll helper speak UCI for it. signal() takes wasi-libc's emulation. Stack is 8 MiB.
shim=$(dirname "$out")/uci_xboard.o
$CC_WASI -O2 -std=c11 -Wall -Wextra -c "$HELPER/uci_xboard.c" -o "$shim"
$CC_WASI -O2 -std=gnu89 -w -I"$HELPER" $defs -D_WASI_EMULATED_SIGNAL \
  "$tree/gnuchess.c" "$tree/nondsp.c" "$shim" "$HELPER_O" \
  -lwasi-emulated-signal $WRAP $STACK_8M -o "$out"
