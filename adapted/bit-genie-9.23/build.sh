#!/bin/sh
# Builds Bit-Genie 9.23: build.sh native|module <tree> <out>
set -eu
kind=$1 tree=$2 out=$3
# The makefile's modern release build, compiled into the named file on x86-64, a fixed architecture whatever the
# compiler's default is, with its net compiled in. The net's layers are integers, quantized from its floats with
# round(), which is exact. network.h names std::uint32_t and move.h std::is_trivial without including <cstdint>
# and <type_traits>, which the compilers of its time included through other headers, so both builds include them
# first.
flags="-std=c++17 -Wall -Wextra -O3 -DNDEBUG -DEVALFILE=\"defaultnet.nn\" -include cstdint
  -include type_traits"
if [ "$kind" = native ]; then
  (cd "$tree" && g++ $flags -flto -march=x86-64 -msse4.2 -msse4.1 -mssse3 -mpopcnt ./*.cpp -pthread -o "$out")
else
  # The edits embed the net with #embed, from the tree. The stack is 8 MiB, the native search thread's.
  $CXX_WASI $flags -flto -msimd128 -fno-exceptions -Wno-c23-extensions --embed-dir="$tree" -I"$HELPER" "$tree"/*.cpp \
    "$HELPER_O" -Wl,-z,stack-size=8388608 $WRAP -o "$out"
fi
