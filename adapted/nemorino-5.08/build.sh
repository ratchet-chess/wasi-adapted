#!/bin/sh
# Builds Nemorino 5.08: build.sh native|module <tree> <out>
set -eu
kind=$1 tree=$2 out=$3 state=$PWD
# The Makefile's default build, compiled into the named file on x86-64, a fixed architecture whatever the compiler's
# default is.
files="bbEndings.cpp board.cpp book.cpp evaluation.cpp hashtables.cpp Material.cpp Nemorino.cpp position.cpp
  search.cpp settings.cpp test.cpp timemanager.cpp uci.cpp utils.cpp xboard.cpp tbprobe.cpp"
sources=""
for f in $files; do sources="$sources $tree/$f"; done
flags="-O3 -Wmain -std=c++11 -flto -DNDEBUG"
if [ "$kind" = native ]; then
  g++ $flags -pthread -march=x86-64 $sources -o "$out"
else
  # The UCI loop catches the exception a bad UCI_Opponent's number throws, so the module keeps C++ exceptions, on
  # wasm exception handling: -flto takes the sysroot's bitcode libc++, so the module holds one form of it, and the
  # link's -wasm-enable-eh gives the link-time code generator the same setting. The tablebase prober's mmap is
  # wasi-libc's emulation; a module opens no tablebase file. getpid, which seeds the book's random choice, is
  # wasi-libc's emulation too. The stack is 8 MiB, the native search thread's.
  $CXX_WASI $flags -fwasm-exceptions -D_WASI_EMULATED_MMAN -D_WASI_EMULATED_GETPID -I"$HELPER" $sources "$HELPER_O" \
    -Wl,-mllvm,-wasm-enable-eh -lwasi-emulated-mman -lwasi-emulated-getpid -lunwind -Wl,-z,stack-size=8388608 $WRAP -o "$out"
  # the module uses exception handling, and says so for its host
  printf 'requires=exception-handling\n' > "$state/declaration.txt"
  "$WASI_SDK/bin/llvm-objcopy" --add-section=uci_over_wasi="$state/declaration.txt" "$out"
fi
