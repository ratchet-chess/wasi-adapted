#!/bin/sh
# Builds Tucano 9.02: build.sh native|module <tree> <out>
set -eu
kind=$1 tree=$2 out=$3
# The makefile's release build, compiled into the named file on x86-64 with popcnt, a fixed architecture whatever
# the compiler's default is.
sources="$tree/*.c $tree/fathom/tbprobe.c"
flags="-std=c99 -O3 -DEGTB_SYZYGY -Wall -Wextra"
if [ "$kind" = native ]; then
  gcc $flags -flto -march=x86-64 -mpopcnt $sources -lpthread -lm -o "$out"
else
  # Fathom's mmap and the console's signal are wasi-libc's emulations; a module opens no tablebase file. Fathom's
  # lsb is x86 assembly unless its TB_CUSTOM_LSB hook names another. The stack is 8 MiB, the native search thread's.
  $CC_WASI $flags -flto -D_WASI_EMULATED_MMAN -D_WASI_EMULATED_SIGNAL -DTB_CUSTOM_LSB=__builtin_ctzll -I"$HELPER" \
    $sources "$HELPER_O" \
    -lwasi-emulated-mman -lwasi-emulated-signal -lm -Wl,-z,stack-size=8388608 $WRAP -o "$out"
fi
