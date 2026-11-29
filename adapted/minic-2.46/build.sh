#!/bin/sh
# Builds Minic 2.46: build.sh native|module <tree> <out>
set -eu
kind=$1 tree=$2 out=$3 state=$PWD
# Tools/build.sh's build and Tools/buildFathom.sh's Fathom, compiled into the named file on x86-64 with popcnt, a
# fixed architecture whatever the compiler's default is; without its profile-guided second pass, which changes no
# search.
flags="-DDEBUG_TOOL -DNDEBUG -O3 -flto --std=c++14 -fno-exceptions -I$tree/Source -I$tree/Fathom/src"
cflags="-DNDEBUG -O3 -flto -I$tree/Fathom/src"
mkdir -p "$state/obj"
if [ "$kind" = native ]; then
  arch="-march=x86-64 -mpopcnt"
  gcc $cflags $arch -c "$tree/Fathom/src/tbprobe.c" -o "$state/obj/fathom.o"
  g++ $flags $arch "$tree"/Source/*.cpp "$state/obj/fathom.o" -lpthread -o "$out"
else
  # Fathom's mmap is wasi-libc's emulation; a module opens no tablebase file. The stack is 8 MiB, the native search
  # thread's.
  $CC_WASI $cflags -D_WASI_EMULATED_MMAN -c "$tree/Fathom/src/tbprobe.c" -o "$state/obj/fathom.o"
  $CXX_WASI $flags -I"$HELPER" "$tree"/Source/*.cpp "$state/obj/fathom.o" "$HELPER_O" -lwasi-emulated-mman \
    -Wl,-z,stack-size=8388608 $WRAP -o "$out"
fi
