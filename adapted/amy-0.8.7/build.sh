#!/bin/sh
# Builds Amy 0.8.7: build.sh native|module <tree> <out>
set -eu
kind=$1 tree=$2 out=$3 state=$PWD
here=$(cd "$(dirname "$0")" && pwd)

# Fix static HT_Bits following extern HT_Bits in amy.h, which no current C compiler accepts. Applied to a copy so
# the tree stays as the edits left it.
src=$out.src
rm -rf "$src" && cp -r "$tree" "$src"
patch -s -p1 -d "$src" < "$here/build-fix.patch"

# Generate config.h for a single-threaded build without Berkeley DB, matching configure on POSIX without libdb or
# --enable-mt, and provide no-op EGTB stubs for the dropped non-GPL Nalimov files.
inc=$state/include-$kind
mkdir -p "$inc"
if [ "$kind" = native ]; then
  sizeof_long=8
else
  sizeof_long=4
fi
cat > "$inc/config.h" <<H
#define STDC_HEADERS 1
#define TIME_WITH_SYS_TIME 1
#define RETSIGTYPE void
#define HAVE_FCNTL_H 1
#define HAVE_GETTIMEOFDAY 1
#define HAVE_SELECT 1
#define HAVE_SETBUF 1
#define HAVE_STRERROR 1
#define HAVE_STRSTR 1
#define HAVE_SYS_STAT_H 1
#define HAVE_SYS_TIME_H 1
#define HAVE_SYS_TYPES_H 1
#define HAVE_UNISTD_H 1
#define MP 0
#define PACKAGE "amy"
#define VERSION "0.8.7"
#define SIZEOF_LONG $sizeof_long
#define SIZEOF_LONG_LONG 8
#define BOOKDIR ""
#define ECODIR ""
H

stub=$state/egtb_stub.c
cat > "$stub" <<'C'
int EGTBProbe = 0, EGTBProbeSucc = 0;
void InitEGTB(char *tbpath) { (void)tbpath; }
int ProbeEGTB(void *p, int *score, int ply) { (void)p; (void)score; (void)ply; return 0; }
C

sources="bitboard bookup commands dbase eco hashtable init learn mates movedata next pgn random recog score search
  search_io state_machine swap time_ctl utils version main"
files=""
for s in $sources; do files="$files $src/src/$s.c"; done

# Upstream README's -O2; gnu89 keeps the 2004 C; -w suppresses legacy warnings.
flags="-O2 -std=gnu89 -w -I$inc -I$src/src"
if [ "$kind" = native ]; then
  gcc $flags -fcommon -march=x86-64 $files "$stub" -lm -o "$out"
  exit 0
fi

# The shim and poll helper speak UCI for it; signal() uses wasi-libc's emulation. Stack is 8 MiB.
shim=$(dirname "$out")/uci_xboard.o
$CC_WASI -O2 -std=c11 -Wall -Wextra -c "$HELPER/uci_xboard.c" -o "$shim"
$CC_WASI $flags -D_GNU_SOURCE -I"$HELPER" -D_WASI_EMULATED_SIGNAL \
  $files "$stub" "$shim" "$HELPER_O" -lwasi-emulated-signal -lm $WRAP $STACK_8M -o "$out"
