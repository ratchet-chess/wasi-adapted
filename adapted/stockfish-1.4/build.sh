#!/bin/sh
# Builds Stockfish 1.4: build.sh native|module <tree> <out>
set -eu
kind=$1 tree=$2 out=$3
# gnu++11: the oldest standard libc++ builds, for both builds, whatever the compiler's default is
std="-std=gnu++11"
if [ "$kind" = native ]; then
  # The Makefile's build with its flags, on x86-64, a fixed architecture, into the named file. Its init_safety reads
  # one entry past SafetyTable, a read whose value it never uses; GCC's loop optimizations take the read as
  # impossible and miscompile the loop into a crash, so they are off.
  make -C "$tree" -j"$JOBS" CXX="g++ -march=x86-64 $std -fno-aggressive-loop-optimizations"
  cp "$tree/stockfish" "$out"
  exit 0
fi
# The module: the Makefile's flags, compiled by hand. IS_64BIT gives it the configuration types.h picks on x86-64,
# with 64-bit attacks and bit counts. The stack is 8 MiB, the native main thread's.
sources="application bitboard pawns material endgame evaluate main misc move movegen history movepick search piece
  position direction tt value uci ucioption mersenne book bitbase san benchmark"
files=""
for s in $sources; do files="$files $tree/$s.cpp"; done
$CXX_WASI $std -O3 -DNDEBUG -DIS_64BIT -fno-exceptions -fno-rtti -fno-strict-aliasing -Wall -I"$HELPER" $files \
  "$HELPER_O" -Wl,-z,stack-size=8388608 $WRAP -o "$out"
