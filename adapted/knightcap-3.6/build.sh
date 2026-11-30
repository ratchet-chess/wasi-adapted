#!/bin/sh
# Builds KnightCap 3.6: build.sh native|module <tree> <out>
set -eu
kind=$1 tree=$2 out=$3
here=$(cd "$(dirname "$0")" && pwd)

# Rename unused fmin/fmax inline helpers in knightcap.h that collide with C99 <math.h>. Applied to a copy so the
# tree stays as the edits left it.
src=$out.src
rm -rf "$src" && cp -r "$tree" "$src"
patch -s -p1 -d "$src" < "$here/build-fix.patch"

# Export/makefile's source list without trackball.c (unused OpenGL 3D GUI under #if RENDERED_DISPLAY) and without
# -DLEARN_EVAL=1, matching Export/makefile.
sources="knightcap move util generate eval movement ordering hash board log prog timer ics display testsuite brain
  td tactics epd epdglue"
files=""
for s in $sources; do files="$files $src/$s.c"; done

# -fshort-enums matches Export/makefile so Piece and Square enums stay 1 byte in both builds; gnu89 keeps 1998 C.
flags="-O2 -fshort-enums -std=gnu89 -w"
if [ "$kind" = native ]; then
  gcc $flags -fcommon -march=x86-64 $files -lm -o "$out"
  exit 0
fi

# The shim and poll helper speak UCI for it; signal() and getpid() use wasi-libc's emulations. Stack is 8 MiB.
shim=$(dirname "$out")/uci_xboard.o
$CC_WASI -O2 -std=c11 -Wall -Wextra -c "$HELPER/uci_xboard.c" -o "$shim"
$CC_WASI $flags -D_GNU_SOURCE -I"$HELPER" -D_WASI_EMULATED_SIGNAL -D_WASI_EMULATED_GETPID \
  $files "$shim" "$HELPER_O" -lwasi-emulated-signal -lwasi-emulated-getpid -lm $WRAP $STACK_8M -o "$out"
