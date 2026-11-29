#!/bin/sh
# Builds Stockfish 3: build.sh native|module <tree> <out>
set -eu
kind=$1 tree=$2 out=$3
# tt.cpp names std::nothrow without <new>, which libstdc++ includes through other headers and libc++ does not, so
# both builds include it first
if [ "$kind" = native ]; then
  # The Makefile's x86-64 build, which adds no -march of its own and gives g++ -ansi, a fixed language standard, on
  # x86-64 whatever the compiler's default is; profile-build would run the engine to train the build
  make -C "$tree" -j"$JOBS" build ARCH=x86-64 EXTRACXXFLAGS="-march=x86-64 -include new" EXTRALDFLAGS=-march=x86-64 EXE="$out"
  exit 0
fi
# The module: the Makefile's flags for a 64-bit build without x86 instructions, its general-64, compiled by hand.
# gnu++11 is the oldest standard libc++ builds. The stack is 8 MiB, the native main thread's.
sources="benchmark bitbase bitboard book endgame evaluate main material misc movegen movepick notation pawns position
  search thread timeman tt uci ucioption"
files=""
for s in $sources; do files="$files $tree/$s.cpp"; done
$CXX_WASI -std=gnu++11 -include new -O3 -DNDEBUG -DIS_64BIT -DNO_PREFETCH -fno-exceptions -fno-rtti -Wall -I"$HELPER" $files \
  "$HELPER_O" -Wl,-z,stack-size=8388608 $WRAP -o "$out"
