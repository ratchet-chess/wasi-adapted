#!/bin/sh
# Builds Dreamer 0.2.0 (standalone engine in src/dreamer/): build.sh native|module <tree> <out>
set -eu
kind=$1 tree=$2 out=$3
# Generate move_data.c using gen_chess_moves.c compiled with a fixed host architecture and C standard.
gen=$(dirname "$out")/gen
rm -rf "$gen" && mkdir -p "$gen"
gcc -O2 -std=gnu99 -march=x86-64 "$tree/src/dreamer/gen_chess_moves.c" -o "$gen/genchessmoves"
(cd "$gen" && ./genchessmoves)

sources="main dreamer commands board hashing move search repetition transposition eval history e_comm e_comm_unix"
files="$gen/move_data.c"
for s in $sources; do files="$files $tree/src/dreamer/$s.c"; done

# Explicit C standard for modern compilers; -w keeps 2007 code quiet.
flags="-O2 -std=gnu99 -w -DHAVE_USLEEP -I$tree/src/dreamer -I$tree/src/include"
if [ "$kind" = native ]; then
  gcc $flags -march=x86-64 -DCOMM_PIPE_UNIX $files \
    "$tree/src/libs/pipe_unix.c" "$tree/src/libs/msgbuf.c" -o "$out"
else
  # The shim and poll helper speak UCI through e_comm_unix.c; no unix pipe helper is needed.
  shim=$(dirname "$out")/uci_xboard.o
  $CC_WASI -O2 -std=c11 -Wall -Wextra -c "$HELPER/uci_xboard.c" -o "$shim"
  $CC_WASI $flags -D_GNU_SOURCE -I"$HELPER" $files "$shim" "$HELPER_O" $WRAP $STACK_8M -o "$out"
fi
