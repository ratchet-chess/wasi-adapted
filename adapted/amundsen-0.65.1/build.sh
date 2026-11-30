#!/bin/sh
# Builds Amundsen 0.65.1: build.sh native|module <tree> <out>
set -eu
kind=$1 tree=$2 out=$3 state=$PWD
# Generate the config.h that configure.ac produces on a POSIX system with gettimeofday().
inc=$state/include
mkdir -p "$inc"
cat > "$inc/config.h" <<'H'
#define HAVE_GETTIMEOFDAY 1
#define HAVE_STDLIB_H 1
#define HAVE_STRING_H 1
#define HAVE_SYS_TIME_H 1
#define HAVE_UNISTD_H 1
#define PACKAGE "amundsen"
#define PACKAGE_NAME "amundsen"
#define PACKAGE_VERSION "0.65.1"
#define PACKAGE_STRING "amundsen 0.65.1"
#define VERSION "0.65.1"
H
sources="chess misc bitboards makemove genmoves slump display eval alfabeta iterdeep parse timectrl hash swap"
files=""
for s in $sources; do files="$files $tree/$s.c"; done
# Makefile.am's -O3; gnu89 keeps the 2008 C semantics.
flags="-O3 -std=gnu89 -w -I$inc"
if [ "$kind" = native ]; then
  gcc $flags -fcommon -march=x86-64 $files -lm -o "$out"
  exit 0
fi
# The XBoard shim and C poll helper speak UCI for it; parse.c ignores SIGINT via wasi-libc signal emulation.
shim=$(dirname "$out")/uci_xboard.o
$CC_WASI -O2 -std=c11 -Wall -Wextra -c "$HELPER/uci_xboard.c" -o "$shim"
$CC_WASI $flags -I"$HELPER" -D_WASI_EMULATED_SIGNAL $files "$shim" "$HELPER_O" \
  -lwasi-emulated-signal -lm $WRAP $STACK_8M -o "$out"
