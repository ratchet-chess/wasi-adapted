#!/bin/sh
# Builds GNU Chess 5.07.170.5b: build.sh native|module <tree> <out>
set -eu
kind=$1 tree=$2 out=$3 state=$PWD
# A copy of the tree, every file dated the pinned date, so make takes configure, the Makefiles and the lexer as up to
# date and runs no autotools or flex
src=$out.src
rm -rf "$src" && cp -r "$tree" "$src"
find "$src" -exec touch -h -d "@$SOURCE_DATE_EPOCH" {} +
# The release's configure, without Gaviota's library, which a module cannot have. gnu89, a fixed standard and the
# one the code was written for; configure's -O2. cmd.c and util.c both define token, which only a linker that merges
# common symbols takes: -fcommon natively, and a guarded edit in the module.
cflags="-g -O2 -std=gnu89 -w"
if [ "$kind" = native ]; then
  (cd "$src" && ./configure -q --without-gtb CFLAGS="$cflags -fcommon -march=x86-64" && make -j"$JOBS")
  cp "$src/src/gnuchess" "$out"
  exit 0
fi
# The module: the same configure, for config.h and GCint.h, then src/Makefile.am's sources compiled by hand.
# setjmp and longjmp, the search's abort, need wasm exception handling; init.c and util.c include signal.h, which
# takes wasi-libc's emulation. The stack is 8 MiB, the native main
# thread's.
(cd "$src" && ./configure -q --without-gtb CFLAGS="$cflags")
sources="atak bitboard board book cmd epd eval game genmove gtb hash history hung ini init iterate kbpk kpk kppp_k
  kppp_kpp_ log main magic mainloop material move moveseq movelist null option ptable players pgn piece polyglot
  protocol quiesce search searchdata searchparams searchstats square solve sort swap test timer ttable uci util input
  lexpgn"
files=""
for s in $sources; do files="$files $src/src/$s.c"; done
$CC_WASI $cflags -DHAVE_CONFIG_H -I"$src/src" -I"$src" -I"$HELPER" -mllvm -wasm-enable-sjlj -mexception-handling -D_WASI_EMULATED_SIGNAL \
  $files "$HELPER_O" -lsetjmp -lwasi-emulated-signal -lm $WRAP -Wl,-z,stack-size=8388608 -o "$out"
# the module uses exception handling, and says so for its host
printf 'requires=exception-handling\n' > "$state/declaration.txt"
"$WASI_SDK/bin/llvm-objcopy" --add-section=uci_over_wasi="$state/declaration.txt" "$out"
