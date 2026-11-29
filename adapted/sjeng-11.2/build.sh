#!/bin/sh
# Builds Sjeng 11.2: build.sh native|module <tree> <out>
set -eu
kind=$1 tree=$2 out=$3 state=$PWD
# configure, which the release builds by, finds no GDBM in the build container, and newbook.c, the binary opening
# book, refuses to compile without it. So both builds take the same config.h, what configure finds on a POSIX
# system, and the same gdbm.h, whose gdbm_open finds no database: the release does the same where no binary book
# file exists, and no build has one.
inc=$state/include
mkdir -p "$inc"
cat > "$inc/config.h" <<'H'
#define STDC_HEADERS 1
#define TIME_WITH_SYS_TIME 1
#define RETSIGTYPE void
#define HAVE_GETTIMEOFDAY 1
#define HAVE_SELECT 1
#define HAVE_STRSTR 1
#define HAVE_SYS_TIME_H 1
#define HAVE_SYS_TIMEB_H 1
#define HAVE_UNISTD_H 1
#define HAVE_LIBGDBM 1
#define HAVE_LIBM 1
#define PACKAGE "Sjeng-Free"
#define VERSION "11.2"
H
cat > "$inc/gdbm.h" <<'H'
#include <stddef.h>
typedef void *GDBM_FILE;
typedef struct { char *dptr; int dsize; } datum;
enum { GDBM_READER, GDBM_WRITER, GDBM_WRCREAT, GDBM_NEWDB, GDBM_FAST = 16, GDBM_INSERT = 0, GDBM_REPLACE = 1 };
static GDBM_FILE gdbm_open(const char *n, int b, int f, int m, void (*e)(void)) { (void)n; (void)b; (void)f; (void)m; (void)e; return NULL; }
static void gdbm_close(GDBM_FILE d) { (void)d; }
static datum gdbm_fetch(GDBM_FILE d, datum k) { datum r = { NULL, 0 }; (void)d; (void)k; return r; }
static int gdbm_store(GDBM_FILE d, datum k, datum v, int f) { (void)d; (void)k; (void)v; (void)f; return -1; }
static int gdbm_delete(GDBM_FILE d, datum k) { (void)d; (void)k; return -1; }
static datum gdbm_firstkey(GDBM_FILE d) { datum r = { NULL, 0 }; (void)d; return r; }
static datum gdbm_nextkey(GDBM_FILE d, datum k) { datum r = { NULL, 0 }; (void)d; (void)k; return r; }
static int gdbm_reorganize(GDBM_FILE d) { (void)d; return -1; }
H
sources="attacks crazy epd learn partner seval ttable book ecache eval moves search sjeng utils newbook proof neval
  rcfile leval draw see probe segtb"
files=""
for s in $sources; do files="$files $tree/$s.c"; done
# Makefile.in's CFLAGS, -g -O2; gnu89 keeps the 2001 C; -w, since it warns at every turn
flags="-O2 -std=gnu89 -w -I$inc"
if [ "$kind" = native ]; then
  # x86-64, a fixed architecture; -fcommon, the default of the compilers of its day
  gcc $flags -fcommon -march=x86-64 $files -lm -o "$out"
  exit 0
fi
# The shim and the poll helper speak UCI for it. Its signal() and clock() take wasi-libc's emulations. The stack is
# 8 MiB, the native engine's one thread's.
shim=$(dirname "$out")/uci_xboard.o
$CC_WASI -O2 -std=c11 -Wall -Wextra -c "$HELPER/uci_xboard.c" -o "$shim"
$CC_WASI $flags -I"$HELPER" -D_WASI_EMULATED_SIGNAL -D_WASI_EMULATED_PROCESS_CLOCKS $files "$shim" "$HELPER_O" \
  -lwasi-emulated-signal -lwasi-emulated-process-clocks -lm $WRAP -Wl,-z,stack-size=8388608 -o "$out"
