#!/bin/sh
# Builds GNU Chess 5.07: build.sh native|module <tree> <out>
set -eu
kind=$1 tree=$2 out=$3 state=$PWD
here=$(cd "$(dirname "$0")" && pwd)
# input.c declares input_thread static after common.h declares it extern, which modern GCC rejects. Apply the
# one-line build fix on a copy for both builds so the edited tree stays untouched.
src=$out.src
rm -rf "$src" && cp -r "$tree" "$src"
patch -s -p1 -d "$src" < "$here/build-fix.patch"
# Provide static config.h, GCint.h, and a stub lexpgn.c: the release tarball omits lexpgn.c (flex output used
# only by pgnload and book add), and the build container has no flex. Both builds compile the same stub.
inc=$state/include
mkdir -p "$inc"
cat > "$inc/config.h" <<'H'
#define HAVE_ERRNO_H 1
#define HAVE_FCNTL_H 1
#define HAVE_GETTIMEOFDAY 1
#define HAVE_INTTYPES_H 1
#define HAVE_MALLOC 1
#define HAVE_MEMORY_H 1
#define HAVE_MEMSET 1
#define HAVE_PTHREAD 1
#define HAVE_REALLOC 1
#define HAVE_STDBOOL_H 1
#define HAVE_STDINT_H 1
#define HAVE_STDLIB_H 1
#define HAVE_STRCHR 1
#define HAVE_STRCSPN 1
#define HAVE_STRDUP 1
#define HAVE_STRERROR 1
#define HAVE_STRINGS_H 1
#define HAVE_STRING_H 1
#define HAVE_STRSTR 1
#define HAVE_STRTOL 1
#define HAVE_SYS_STAT_H 1
#define HAVE_SYS_TIME_H 1
#define HAVE_SYS_TYPES_H 1
#define HAVE_TIME_H 1
#define HAVE_UNISTD_H 1
#define HAVE__BOOL 1
#define PACKAGE "gnuchess"
#define VERSION "5.07"
#define RETSIGTYPE void
#define STDC_HEADERS 1
#define TIME_WITH_SYS_TIME 1
H
echo '#include <stdint.h>' > "$inc/GCint.h"
cat > "$inc/lexpgn.c" <<'C'
#include <stdio.h>
#include "lexpgn.h"
FILE *yyin;
enum data_destination_t data_dest;
char *initial_comments, *pgn_event, *pgn_site, *pgn_date, *pgn_round;
char *pgn_white, *pgn_black, *pgn_whiteELO, *pgn_blackELO, *pgn_result, *pgn_othertags;
int yylex(void) { return 0; }
C
sources="atak book cmd debug epd eval genmove getopt getopt1 hash hung init input iterate main move null output
  players pgn ponder quiesce random repeat search solve sort swap test ttable util"
files=""
for s in $sources; do files="$files $src/src/$s.c"; done
# _XOPEN_SOURCE=600 keeps POSIX.1-2001 declarations without POSIX.1-2008 getline, which clashes with common.h's
# getline function pointer. gnu89 matches the 2003 C code.
flags="-O2 -std=gnu89 -D_XOPEN_SOURCE=600 -w -I$inc -I$src/src"
if [ "$kind" = native ]; then
  gcc $flags -fcommon -march=x86-64 $files "$inc/lexpgn.c" -pthread -lm -o "$out"
  exit 0
fi
# The XBoard shim and poll helper speak UCI for it. signal() takes wasi-libc's emulation. Stack is 8 MiB.
shim=$(dirname "$out")/uci_xboard.o
$CC_WASI -O2 -std=c11 -Wall -Wextra -c "$HELPER/uci_xboard.c" -o "$shim"
$CC_WASI $flags -I"$HELPER" -D_WASI_EMULATED_SIGNAL $files "$inc/lexpgn.c" "$shim" "$HELPER_O" \
  -lwasi-emulated-signal -lm $WRAP $STACK_8M -o "$out"
