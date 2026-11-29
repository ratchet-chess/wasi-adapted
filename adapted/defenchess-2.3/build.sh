#!/bin/sh
# Builds Defenchess 2.3: build.sh native|module <tree> <out>
set -eu
kind=$1 tree=$2 out=$3
# The Makefile's build, with its -msse3 -mpopcnt, compiled by hand into the named file on x86-64, a fixed
# architecture whatever the compiler's default is.
sources=""
for s in bitboard data eval move move_utils params position pst search see target test timecontrol thread tt tune uci \
  magic main movegen tb fathom/tbprobe; do sources="$sources $tree/$s.cpp"; done
flags="-DNDEBUG -Wall -Wcast-qual -Wextra -Wshadow -pedantic -std=c++11 -O3 -flto"
if [ "$kind" = native ]; then
  g++ $flags -march=x86-64 -msse3 -mpopcnt $sources -pthread -o "$out"
else
  # The syzygy prober's mmap is wasi-libc's emulation; a module opens no tablebase file. The stack is 8 MiB, the
  # native search thread's.
  $CXX_WASI $flags -msimd128 -fno-exceptions -D_WASI_EMULATED_MMAN -I"$HELPER" $sources "$HELPER_O" \
    -lwasi-emulated-mman -Wl,-z,stack-size=8388608 $WRAP -o "$out"
fi
