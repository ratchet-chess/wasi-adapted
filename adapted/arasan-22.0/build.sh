#!/bin/sh
# Builds Arasan 22.0: build.sh native|module <tree> <out>
set -eu
kind=$1 tree=$2 out=$3 state=$PWD
# The Makefile's default build for GCC, compiled by hand into the named file: Syzygy support with Fathom, which
# fetch.sh put where the submodule goes and which the Makefile compiles as C++, and the Makefile's version for the one
# a git checkout would name.
sources=""
for s in arasanx tester protocol globals board boardio material chess attacks bitboard chessio epdrec bhash params \
  scoring see movearr notation options bitprobe bookread bookwrit log search searchc learn movegen hash calctime eco \
  ecodata legal stats threadp threadc syzygy; do sources="$sources $tree/$s.cpp"; done
flags="-std=c++11 -Wall -Wextra -fno-strict-aliasing -DUSE_INTRINSICS -I$tree -DSYZYGY_TBS -DARASAN_VERSION=22.0
  -DSMP -DSMP_STATS -Ofast -flto -fno-rtti -DNDEBUG"
if [ "$kind" = native ]; then
  # with its -msse3, x86-64 inline assembly and 64-bit paths, and -fno-enforce-eh-specs, which only g++ takes, on
  # x86-64, a fixed architecture
  native="-march=x86-64 -msse3 -DUSE_ASM -D_64BIT -fno-enforce-eh-specs"
  g++ -x c++ $flags $native -c "$tree/syzygy/src/tbprobe.c" -o "$state/tbprobe.o"
  g++ $flags $native $sources "$state/tbprobe.o" -pthread -lrt -o "$out"
else
  # Fathom's mmap, the times() that a header declares and the signal() that main calls are wasi-libc's emulations:
  # the module opens no tablebase file, its clock is std::chrono, and it gets no signal. The stack is 8 MiB, the
  # native main thread's, which searches.
  wasi="-fno-exceptions -D_WASI_EMULATED_MMAN -D_WASI_EMULATED_PROCESS_CLOCKS -D_WASI_EMULATED_SIGNAL"
  $CXX_WASI -x c++ $flags $wasi -c "$tree/syzygy/src/tbprobe.c" -o "$state/tbprobe.o"
  $CXX_WASI $flags $wasi -I"$HELPER" $sources "$state/tbprobe.o" "$HELPER_O" -lwasi-emulated-mman \
    -lwasi-emulated-process-clocks -lwasi-emulated-signal -Wl,-z,stack-size=8388608 $WRAP -o "$out"
fi
