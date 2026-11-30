#!/bin/sh
# Builds Viper 0.1: build.sh native|module <tree> <out>
set -eu
kind=$1 tree=$2 out=$3
sources="data endgame eval init io main mersenne move movegen order position psq pstruct root search see smp think tt
  uci ucioption zobrist"
files=""
for s in $sources; do files="$files $tree/$s.cpp"; done
flags="-O2 -std=gnu++98 -funroll-loops -fomit-frame-pointer -fstrict-aliasing -w"
if [ "$kind" = native ]; then
  g++ $flags -march=x86-64 $files -lm -lpthread -o "$out"
  exit 0
fi
$CXX_WASI $flags -I"$HELPER" $files "$HELPER_O" -lm $WRAP -Wl,-z,stack-size=8388608 -o "$out"
