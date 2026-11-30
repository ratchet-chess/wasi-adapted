#!/bin/sh
# Builds MSCP 1.4: build.sh native|module <tree> <out>
set -eu
kind=$1 tree=$2 out=$3
# Explicit C standard for modern compilers; -w keeps 2003 code quiet.
flags="-O2 -std=gnu99 -w"
if [ "$kind" = native ]; then
  gcc $flags -march=x86-64 "$tree/mscp.c" -o "$out"
else
  # The shim and poll helper speak UCI for it; signal() uses wasi-libc's emulation.
  shim=$(dirname "$out")/uci_xboard.o
  $CC_WASI -O2 -std=c11 -Wall -Wextra -c "$HELPER/uci_xboard.c" -o "$shim"
  $CC_WASI $flags -I"$HELPER" -D_WASI_EMULATED_SIGNAL "$tree/mscp.c" "$shim" "$HELPER_O" \
    -lwasi-emulated-signal $WRAP $STACK_8M -o "$out"
fi
