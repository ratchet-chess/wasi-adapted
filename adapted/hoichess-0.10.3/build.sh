#!/bin/sh
# Builds HoiChess 0.10.3: build.sh native|module <tree> <out>
set -eu
kind=$1 tree=$2 out=$3
src=$tree/src
common="bench book clock debug eval evalcache game hash init main movelist pawnhash pgn search search_util shell
  shell_cmd tree uint64_table util"
chess="basic bitboard board board_attack board_generate board_init board_util eval move"
files=""
for s in $common; do files="$files $src/$s.cc"; done
for s in $chess; do files="$files $src/chess/$s.cc"; done
# Makefile.local uses -O3; gnu++11 is the oldest C++ standard wasi-libc++ builds; unistd.h declares isatty for GCC 15.
flags="-O3 -std=gnu++11 -DHOICHESS -include unistd.h -I$src -I$src/chess -w"
if [ "$kind" = native ]; then
  g++ $flags -DHAVE_PTHREAD -march=x86-64 $files -lpthread -o "$out"
  exit 0
fi
shim=$(dirname "$out")/uci_xboard.o
$CC_WASI -O2 -std=c11 -Wall -Wextra -c "$HELPER/uci_xboard.c" -o "$shim"
$CXX_WASI $flags -fno-exceptions -fno-rtti -I"$HELPER" -D_WASI_EMULATED_SIGNAL \
  $files "$shim" "$HELPER_O" -lwasi-emulated-signal $WRAP -Wl,-z,stack-size=8388608 -o "$out"
