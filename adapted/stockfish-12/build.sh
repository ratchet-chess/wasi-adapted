#!/bin/sh
# Builds Stockfish 12: build.sh native|module <tree> <out>
set -eu
kind=$1 tree=$2 out=$3 state=$PWD
# the net that fetch.sh left, compiled in as Stockfish's default net
cp "$state/nn-82215d0fd0df.nnue" "$tree/nn-82215d0fd0df.nnue"
if [ "$kind" = native ]; then
  # The Makefile's plain build for a fixed architecture, on x86-64 under its flags whatever the compiler's default is;
  # its build target downloads the net, and profile-build would run the engine to train the build.
  make -C "$tree" -j"$JOBS" all ARCH=x86-64-modern COMP=gcc EXTRACXXFLAGS=-march=x86-64 EXTRALDFLAGS=-march=x86-64 \
    EXE="$out"
  exit 0
fi
# The Makefile is not used: it has no architecture for a module, and its link adds -lpthread. The net runs on its
# portable path, which clang vectorizes to 128-bit WebAssembly SIMD; its SSE4.1 path through SIMDe measured slower.
# The tablebase code's mmap is wasi-libc's emulation. The stack is the native search thread's, 8 MiB.
cd "$tree"
$CXX_WASI -std=c++17 -O3 -DNDEBUG -fno-exceptions -Wall -Wcast-qual -Wno-c23-extensions -msimd128 -DIS_64BIT \
  -DUSE_POPCNT -I"$HELPER" -D_WASI_EMULATED_MMAN \
  benchmark.cpp bitbase.cpp bitboard.cpp endgame.cpp evaluate.cpp main.cpp material.cpp misc.cpp movegen.cpp \
  movepick.cpp pawns.cpp position.cpp psqt.cpp search.cpp thread.cpp timeman.cpp tt.cpp uci.cpp ucioption.cpp \
  tune.cpp syzygy/tbprobe.cpp nnue/evaluate_nnue.cpp nnue/features/half_kp.cpp \
  "$HELPER_O" -lwasi-emulated-mman -Wl,-z,stack-size=8388608 -Wl,--strip-debug $WRAP -o "$out"
