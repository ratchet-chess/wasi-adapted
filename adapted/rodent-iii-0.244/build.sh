#!/bin/sh
# Builds Rodent III 0.244: build.sh native|module <tree> <out>
set -eu
kind=$1 tree=$2 out=$3
# The Makefile's build-popcnt target, compiled into the named file on x86-64, a fixed architecture whatever the
# compiler's default is. USEGEN compiles in its internal book; epd.cpp is the tuner's, empty without USE_TUNING.
flags="-std=c++14 -Wall -Wno-unknown-pragmas -O3 -fno-rtti -flto -DNDEBUG -DUSEGEN"
if [ "$kind" = native ]; then
  g++ $flags -pthread -DUSE_THREADS -march=x86-64 -msse3 -mpopcnt "$tree"/src/*.cpp -o "$out"
else
  # NO_THREADS is the engine's own single-threaded build: the search runs on the UCI thread, and its node check
  # hears the input, here through the helper. The stack is 8 MiB, the native search thread's.
  $CXX_WASI $flags -DNO_THREADS -fno-exceptions -I"$HELPER" "$tree"/src/*.cpp "$HELPER_O" \
    -Wl,-z,stack-size=8388608 $WRAP -o "$out"
fi
