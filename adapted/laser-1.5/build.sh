#!/bin/sh
# Builds Laser 1.5: build.sh native|module <tree> <out>
set -eu
kind=$1 tree=$2 out=$3
# The Makefile's build, compiled by hand into the named file on x86-64, a fixed architecture whatever the compiler's
# default is. Its bit operations are x86 assembly, popcnt among them, which the edits replace in the module. The
# syzygy prober's tbprobe.cpp includes tbcore.c.
sources="$tree/bbinit.cpp $tree/board.cpp $tree/common.cpp $tree/eval.cpp $tree/evalhash.cpp $tree/hash.cpp
  $tree/search.cpp $tree/moveorder.cpp $tree/uci.cpp $tree/syzygy/tbprobe.cpp"
# hash.cpp and evalhash.cpp call calloc and free without including <cstdlib>, which libstdc++ includes through other
# headers and libc++ does not, so both builds include it first.
flags="-Wall -ansi -pedantic -std=c++11 -O3 -flto -include cstdlib"
if [ "$kind" = native ]; then
  g++ $flags -march=x86-64 $sources -lpthread -o "$out"
else
  # The syzygy prober's mmap is wasi-libc's emulation; a module opens no tablebase file. The stack is 8 MiB, the
  # native search thread's.
  $CXX_WASI $flags -msimd128 -fno-exceptions -D_WASI_EMULATED_MMAN -I"$HELPER" $sources "$HELPER_O" \
    -lwasi-emulated-mman -Wl,-z,stack-size=8388608 $WRAP -o "$out"
fi
