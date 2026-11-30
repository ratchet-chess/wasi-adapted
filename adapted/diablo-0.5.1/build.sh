#!/bin/sh
# Builds Diablo 0.5.1: build.sh native|module <tree> <out>
set -eu
kind=$1 tree=$2 out=$3
sources="attack data eval genmoves hash init io main move order search see test think time uci util"
files=""
for s in $sources; do files="$files $tree/$s.c"; done
# gnu89: a fixed language standard for both builds; native uses -fcommon for 2006 GCC tentative definitions
# (README notes taking -D_WINDOWS_ out of the Makefile for Linux)
if [ "$kind" = native ]; then
  gcc -march=x86-64 -std=gnu89 -fcommon -O2 -Wall $files -o "$out"
  exit 0
fi
# The module: the Makefile's flags without -D_WINDOWS_ or -g. The sources include <signal.h> without using signals.
# The stack is 8 MiB, the native main thread's.
$CC_WASI -std=gnu89 -O2 -Wall -D_WASI_EMULATED_SIGNAL -I"$HELPER" $files "$HELPER_O" \
  -lwasi-emulated-signal $STACK_8M $WRAP -o "$out"
