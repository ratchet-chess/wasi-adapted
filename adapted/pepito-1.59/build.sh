#!/bin/sh
# Builds Pepito v1.59: build.sh native|module <tree> <out>
set -eu
kind=$1 tree=$2 out=$3 state=$PWD
# Non-GPL Nalimov files (tbindex.cpp, tbdecode.c) are dropped by pin; provide minimal stubs so probe.c and uci.c
# link cleanly with Nalimov=0 (identical to running with no tablebase files present).
stub=$state/tb_stub.c
cat > "$stub" <<'C'
#include <stddef.h>
typedef int (*pfn_calc)(int *, int *, int, int);
int IDescFindFromCounters(int *c) { (void)c; return 0; }
int FRegisteredFun(int t, int s) { (void)t; (void)s; return 0; }
pfn_calc PfnIndCalcFun(int t, int s) { (void)t; (void)s; return NULL; }
int L_TbtProbeTable(int t, int s, unsigned long i) { (void)t; (void)s; (void)i; return 0; }
int IInitializeTb(char *p) { (void)p; return 0; }
int FTbSetCacheSize(void *pv, unsigned long cb) { (void)pv; (void)cb; return 0; }
C
sources="atqs bitop datos eval fen genjug gentest hash initataq initeval initpos input itera main mueve negascou
  probe see sort verif xboard multipv time btree stack book uci command skipl config"
files=""
for s in $sources; do files="$files $tree/$s.c"; done
# makefile.gcc's -O3 -DLINUX; gnu89 keeps the 2003 C semantics (implicit int, GNU inline).
flags="-O3 -DLINUX -std=gnu89 -w"
if [ "$kind" = native ]; then
  gcc $flags -fcommon -march=x86-64 $files "$stub" -lm -o "$out"
  exit 0
fi
# Plain wasm32-wasip1 module on the C poll helper; main.c installs SIGINT/SIGTERM handlers via wasi-libc emulation.
$CC_WASI $flags -I"$HELPER" -D_WASI_EMULATED_SIGNAL $files "$stub" "$HELPER_O" \
  -lwasi-emulated-signal -lm $WRAP $STACK_8M -o "$out"
