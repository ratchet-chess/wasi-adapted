#!/bin/sh
# Builds Stockfish 5: build.sh native|module <tree> <out>
set -eu
kind=$1 tree=$2 out=$3
if [ "$kind" = native ]; then
  # the plain build, which adds no -march of its own, on x86-64 whatever the compiler's default is; profile-build
  # would run the engine to train the build
  make -C "$tree" -j"$JOBS" build ARCH=x86-64-modern EXTRACXXFLAGS=-march=x86-64 EXTRALDFLAGS=-march=x86-64 EXE="$out"
else
  # The Makefile is not used: it has no architecture for a module, and its link adds -lpthread. The module takes
  # the 64-bit paths without USE_POPCNT and USE_BSFQ, which are x86 assembly; their portable code gives the same
  # values. The stack is the native search thread's, 8 MiB.
  cd "$tree"
  $CXX_WASI -std=c++98 -O3 -DNDEBUG -fno-exceptions -fno-rtti -Wall -Wcast-qual -DIS_64BIT -I"$HELPER" \
    -Wl,-z,stack-size=8388608 -Wl,--strip-debug $WRAP \
    benchmark.cpp bitbase.cpp bitboard.cpp book.cpp endgame.cpp evaluate.cpp main.cpp material.cpp misc.cpp \
    movegen.cpp movepick.cpp notation.cpp pawns.cpp position.cpp search.cpp thread.cpp timeman.cpp tt.cpp \
    uci.cpp ucioption.cpp "$HELPER_O" -o "$out"
fi
