#!/bin/sh
# Builds the GNU Chess of 4.3BSD-Reno, nondsp.c's chesstool interface: build.sh native|module <tree> <out>
set -eu
kind=$1 tree=$2 out=$3
# The BSD Makefile's -DNEWMOVE=12 (move.c's table-driven generator), with nondsp.c and -DCHESSTOOL for a protocol.
# The sources declare no libc function: the standard headers give malloc its pointer and time its time_t.
defs="-DCHESSTOOL -DNEWMOVE=12 -include stdlib.h -include string.h -include time.h -include unistd.h"
srcs="$tree/gnuchess.c $tree/nondsp.c $tree/move.c"
if [ "$kind" = native ]; then
  gcc -O2 -std=gnu89 -fcommon -w -march=x86-64 $defs $srcs -o "$out"
  exit 0
fi
# The XBoard shim and poll helper speak UCI for it. times() takes wasi-libc's emulation. Stack is 8 MiB.
shim=$(dirname "$out")/uci_xboard.o
$CC_WASI -O2 -std=c11 -Wall -Wextra -c "$HELPER/uci_xboard.c" -o "$shim"
# time((long *)0) passes a null long pointer where wasm32's time_t is 64 bits: the null pointer is all it reads.
$CC_WASI -O2 -std=gnu89 -w -Wno-error=incompatible-pointer-types -I"$HELPER" $defs -D_WASI_EMULATED_PROCESS_CLOCKS $srcs "$shim" "$HELPER_O" \
  -lwasi-emulated-process-clocks $WRAP $STACK_8M -o "$out"
