#!/bin/sh
# Builds Chenard's xboard engine (linux/xbuild's xchenard): build.sh native|module <tree> <out>
set -eu
kind=$1 tree=$2 out=$3
# linux/xsourcefiles, at linux/xbuild's -O2, with a fixed architecture and language standard.
files=
for f in $(cat "$tree/linux/xsourcefiles"); do files="$files $tree/src/$f"; done
flags="-O2 -std=gnu++11 -w"
if [ "$kind" = native ]; then
  g++ $flags -march=x86-64 $files -o "$out"
  exit 0
fi
# The XBoard shim and the poll helper speak UCI for it. It throws nothing, so it builds without exceptions. The
# module leaves out lichess.cpp, the sockets of a network player that xchenard never makes. Stack is 8 MiB.
files=$(printf '%s\n' $files | grep -v '/lichess\.cpp$')
shim=$(dirname "$out")/uci_xboard.o
$CC_WASI -O2 -std=c11 -Wall -Wextra -c "$HELPER/uci_xboard.c" -o "$shim"
$CXX_WASI $flags -fno-exceptions -I"$HELPER" $files "$shim" "$HELPER_O" $WRAP $STACK_8M -o "$out"
