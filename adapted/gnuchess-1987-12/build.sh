#!/bin/sh
# Builds the GNU Chess of December 1987 with its chesstool interface: build.sh native|module <tree> <out>
set -eu
kind=$1 tree=$2 out=$3
# The posting splits one source in two; its Makefile cats them into gnuchess.c.
src=$(dirname "$out")/gnuchess.c
cat "$tree/gnuchess.c1" "$tree/gnuchess.c2" > "$src"
# The source declares no libc function: the standard headers give malloc its pointer and time its time_t.
defs="-DCHESSTOOL -include stdlib.h -include string.h -include time.h -include unistd.h"
if [ "$kind" = native ]; then
  gcc -O2 -std=gnu89 -fcommon -w -march=x86-64 $defs "$src" -o "$out"
  exit 0
fi
# The XBoard shim and poll helper speak UCI for it. signal() and times() take wasi-libc's emulations. Stack is 8 MiB.
shim=$(dirname "$out")/uci_xboard.o
$CC_WASI -O2 -std=c11 -Wall -Wextra -c "$HELPER/uci_xboard.c" -o "$shim"
# time((long *)0) passes a null long pointer where wasm32's time_t is 64 bits: the null pointer is all it reads.
$CC_WASI -O2 -std=gnu89 -w -Wno-error=incompatible-pointer-types -I"$HELPER" $defs -D_WASI_EMULATED_SIGNAL \
  -D_WASI_EMULATED_PROCESS_CLOCKS "$src" "$shim" "$HELPER_O" \
  -lwasi-emulated-signal -lwasi-emulated-process-clocks $WRAP $STACK_8M -o "$out"
