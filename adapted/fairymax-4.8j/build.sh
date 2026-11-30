#!/bin/sh
# Builds Fairy-Max 4.8J: build.sh native|module <tree> <out>
set -eu
kind=$1 tree=$2 out=$3
# gnu89 keeps K&R definitions and implicit int; -w quiets 2007-2009 micro-Max idioms.
flags="-O2 -std=gnu89 -w -fsigned-char"
if [ "$kind" = native ]; then
  # Point the native build at the unpacked fmax.ini so positions.ts's empty working directory finds it.
  gcc $flags -march=x86-64 "-DINI_FILE=\"$tree/fmax.ini\"" "$tree/fairymax.c" -o "$out"
else
  # The shim and poll helper speak UCI for it; _GNU_SOURCE declares fmemopen for the embedded normal chess ini.
  shim=$(dirname "$out")/uci_xboard.o
  $CC_WASI -O2 -std=c11 -Wall -Wextra -c "$HELPER/uci_xboard.c" -o "$shim"
  $CC_WASI $flags -D_GNU_SOURCE -I"$HELPER" -D_WASI_EMULATED_SIGNAL "$tree/fairymax.c" "$shim" "$HELPER_O" \
    -lwasi-emulated-signal $WRAP $STACK_8M -o "$out"
fi
