#!/bin/sh
# Builds Koivisto 4.44: build.sh native|module <tree> <out>
set -eu
kind=$1 tree=$2 out=$3
# The makefile's openbench target, compiled by hand into the named file: the same sources and flags, its syzygy
# prober compiled as C++ as the makefile's g++ does, with x86-64 in place of -march=native.
cd "$tree/src_files"
# uci.cpp calls strcpy and strcmp without including <cstring>, and Util.cpp names std::stringstream without
# <sstream>, which the libraries of their time included through other headers and today's do not, so both builds
# include them first.
flags="-include cstring -include sstream -std=c++17 -O3 -Wall -Wextra -Wshadow -DNDEBUG -flto -DMINOR_VERSION=44 -DMAJOR_VERSION=4"
if [ "$kind" = native ]; then
  g++ $flags -march=x86-64 -DUSE_POPCNT -msse3 -mpopcnt *.cpp syzygy/tbprobe.c -pthread -o "$out"
else
  # Fathom's mmap is wasi-libc's emulation; a module opens no tablebase file. -fno-exceptions: the engine catches
  # nothing. The stack is the native search thread's, 8 MiB.
  $CXX_WASI $flags -x c++ -msimd128 -fno-exceptions -D_WASI_EMULATED_MMAN -I"$HELPER" *.cpp syzygy/tbprobe.c -x none \
    "$HELPER_O" -lwasi-emulated-mman -Wl,-z,stack-size=8388608 $WRAP -o "$out"
fi
