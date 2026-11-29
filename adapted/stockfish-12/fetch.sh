#!/bin/sh
# Gets Stockfish 12's net: fetch.sh <tree>. Downloads and verifies sha256; runs none of its code.
set -eu
get() { # get <url> <file> <sha256>
  [ -f "$2" ] || { curl -sSLf -o "$2.part" "$1" && mv "$2.part" "$2"; }
  echo "$3  $2" | sha256sum -c --quiet -
}
# the net is a file of the networks repository (CC0), at the commit that added it
get https://raw.githubusercontent.com/official-stockfish/networks/472d2a5f6a1dddebda96e9b92983b27cfac22b43/nn-82215d0fd0df.nnue \
  nn-82215d0fd0df.nnue 82215d0fd0df3cde17fc47ac024c5b5736823ec390200abdd705c44660c69ee4
sh "$SIMDE_SH" fetch
