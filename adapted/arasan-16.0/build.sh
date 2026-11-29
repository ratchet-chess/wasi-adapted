#!/bin/sh
# Builds Arasan 16.0: build.sh native|module <tree> <out>
set -eu
kind=$1 tree=$2 out=$3 state=$PWD
# The Makefile's default build for GCC, compiled by hand into the named file: no tablebases, its SMP flags, and its
# -Ofast; its SSE flag is set only where `uname -m` prints a quoted name, so never. gnu++11, the oldest standard
# libc++ builds, for both builds, whatever the compiler's default is.
sources=""
for s in arasanx globals board boardio material chess attacks bitboard chessio epdrec bhash see movearr \
  notation options bitprobe book bookread bookentr bookutll log search searchc learn movegen history hash calctime eco \
  ecodata legal stats threadp threadc; do sources="$sources $tree/$s.cpp"; done
flags="-std=gnu++11 -Wall -fno-strict-aliasing -DUSE_INTRINSICS -DSMP -DSMP_STATS -Ofast -fno-rtti -finline-functions"
if [ "$kind" = native ]; then
  # with its x86-64 inline assembly and -fno-enforce-eh-specs, which only g++ takes, on x86-64, a fixed architecture
  g++ $flags -march=x86-64 -DUSE_ASM -D_64BIT -fno-enforce-eh-specs $sources "$tree/scoring.cpp" -lpthread -o "$out"
else
  # The engine throws nothing. The book reader's mmap, the times() that a header declares and the signal() that main
  # calls are wasi-libc's emulations: the module opens no book file, its clock is gettimeofday, and it gets no
  # signal. The stack is 8 MiB, the native main thread's, which searches.
  # scoring.cpp is compiled at -O1: JSC's optimizing wasm tier miscompiles Scoring::pieceScore at -O3 (Bun 1.4.4).
  wasi="-fno-exceptions -D_WASI_EMULATED_MMAN -D_WASI_EMULATED_PROCESS_CLOCKS -D_WASI_EMULATED_SIGNAL"
  $CXX_WASI $(echo "$flags" | sed 's/-Ofast/-O1/') $wasi -c "$tree/scoring.cpp" -o "$state/scoring.o"
  $CXX_WASI $flags $wasi -I"$HELPER" $sources "$state/scoring.o" "$HELPER_O" -lwasi-emulated-mman \
    -lwasi-emulated-process-clocks -lwasi-emulated-signal -Wl,-z,stack-size=8388608 $WRAP -o "$out"
fi
