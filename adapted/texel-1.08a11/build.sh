#!/bin/sh
# Builds Texel 1.08a11: build.sh native|module <tree> <out>
set -eu
kind=$1 tree=$2 out=$3 state=$PWD
# The Eclipse projects' Release build of texel and texellib, compiled by hand: the same sources, C++11 and -O3, and
# the C files of Gaviota's tablebase code at -O3 in C17. Not its CLUSTER, NUMA and large pages, which change no
# search and need MPI and libnuma.
lib=$tree/texellib/src
inc="-I$lib -I$lib/gtb/sysport -I$lib/gtb/compression -I$lib/gtb/compression/lzma"
csrc=$(find "$lib" -name '*.c' | sort)
cxxsrc="$(find "$lib" -name '*.cpp' | sort) $(ls "$tree"/texel/src/*.cpp)"
# tbprobe.cpp and treeLogger.cpp name std::numeric_limits without including <limits>, which the libraries of their
# time included through other headers and today's do not, so both builds include it first.
defs="-DHAS_CTZ -DHAS_POPCNT -DHAS_PREFETCH -DHAS_RT -include limits"
rm -rf "$state/obj" && mkdir -p "$state/obj"
if [ "$kind" = native ]; then
  # x86-64 with POPCNT in place of the projects' -march=corei7, a fixed architecture whatever the compiler's
  # default is; the bit operations are the compiler's builtins either way.
  arch="-march=x86-64 -mpopcnt"
  for f in $csrc; do
    gcc -std=gnu17 -O3 $arch $inc -c "$f" -o "$state/obj/$(basename "$f").o"
  done
  g++ -std=c++11 -O3 $arch $defs -Wno-misleading-indentation $inc $cxxsrc "$state"/obj/*.o -pthread -lrt -o "$out"
else
  # The search stops by throwing an exception, which -fwasm-exceptions builds on wasm exception handling: -flto takes
  # the sysroot's bitcode libc++, so the module holds one form of it, and the link's -wasm-enable-eh gives the
  # link-time code generator the same setting, which would otherwise compile every catch away. The tablebase code's
  # mmap is wasi-libc's emulation; a module opens no tablebase file, and its mutexes are wasi-libc's, which no second
  # thread contends. The stack is the native search thread's 8 MiB.
  flags="-O3 -msimd128 -D_WASI_EMULATED_MMAN"
  for f in $csrc; do
    $CC_WASI -std=gnu17 $flags $inc -c "$f" -o "$state/obj/$(basename "$f").o"
  done
  $CXX_WASI -std=c++11 $flags $defs -fwasm-exceptions -flto -I"$HELPER" $inc $cxxsrc "$state"/obj/*.o "$HELPER_O" \
    -Wl,-mllvm,-wasm-enable-eh -lwasi-emulated-mman -lunwind -Wl,-z,stack-size=8388608 $WRAP -o "$out"
  # the module uses exception handling, and says so for its host
  printf 'requires=exception-handling\n' > "$state/declaration.txt"
  "$WASI_SDK/bin/llvm-objcopy" --add-section=uci_over_wasi="$state/declaration.txt" "$out"
fi
