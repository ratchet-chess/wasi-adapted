#!/bin/sh
# Builds GNU Chess 4.0.pl79 (gnuchessx target): build.sh native|module <tree> <out>
set -eu
kind=$1 tree=$2 out=$3 state=$PWD
here=$(cd "$(dirname "$0")" && pwd)
# dspcom.c declares `extern int errno;` without <errno.h>, which fails to link against modern glibc TLS errno.
# Apply build-fix.patch on a copy for both builds so the edited tree stays untouched.
src=$out.src
rm -rf "$src" && cp -r "$tree" "$src"
patch -s -p1 -d "$src" < "$here/build-fix.patch"
# Makefile.in's gnuchessx sources and feature defines.
defs="-DHAVE_GETTIMEOFDAY -DHAVE_TIME_H -DHAVE_SETVBUF -DHAVE_MEMSET -DUSEINT -DCACHE -DGDX -DNULLMOVE -DWAY4PL64 -DHISTORY
  -DAGING -DKILLT -DUNLIMITEDCAPS -DPRUNE -DOLDTIME -DECO -DHASHSTATS -DNONDSP -DXBOARD
  -DBINBOOK=\"gnuchess.data\" -DBINECO=\"gnuchess.eco\" -DPGNECO=\"eco.pgn\" -DHASHFILE=\"gnuchess.hash\""
sources="main book genmoves ataks util eval init search dspcom nondsp"
files=""
for s in $sources; do files="$files $src/src/$s.c"; done
if [ "$kind" = native ]; then
  cp "$src/misc/gnuchess.lang" "$state/gnuchess.lang"
  lang="-DLANGFILE=\"$state/gnuchess.lang\" -DSRCLANGFILE=\"$state/gnuchess.lang\""
  gcc -O2 -std=gnu89 -fcommon -w -march=x86-64 -I"$src/src" $defs $lang $files -lm -o "$out"
  exit 0
fi
# Embed the English lines from misc/gnuchess.lang so the module needs no filesystem.
inc=$state/include
mkdir -p "$inc"
{
  printf 'static const char *const wasi_lang_lines[] = {\n'
  awk -F: '$2 == "eng" {
    s = $0
    gsub(/\\/, "\\\\", s)
    gsub(/"/, "\\\"", s)
    printf "\"%s\\n\",\n", s
  }' "$src/misc/gnuchess.lang"
  printf 'NULL\n};\n'
} > "$inc/lang_data.h"
# The XBoard shim and poll helper speak UCI for it. signal() takes wasi-libc's emulation. Stack is 8 MiB.
shim=$(dirname "$out")/uci_xboard.o
$CC_WASI -O2 -std=c11 -Wall -Wextra -c "$HELPER/uci_xboard.c" -o "$shim"
$CC_WASI -O2 -std=gnu89 -w -I"$inc" -I"$src/src" -I"$HELPER" $defs \
  -DLANGFILE=\"gnuchess.lang\" -DSRCLANGFILE=\"gnuchess.lang\" \
  -D_WASI_EMULATED_SIGNAL $files "$shim" "$HELPER_O" \
  -lwasi-emulated-signal -lm $WRAP $STACK_8M -o "$out"
