#!/bin/sh
# Gets Fathom, the Syzygy prober, at the commit that Arasan's src/syzygy submodule names, into the tree where the
# submodule puts it, so that both builds compile it as the Makefile does: fetch.sh <tree>. Runs none of its code.
set -eu
fathom=a330188275b49225524cec0cb4509a6f548ff2a6
dest=$1/syzygy
mkdir -p "$dest"
git -C "$dest" init -q
git -C "$dest" fetch -q --depth 1 https://github.com/jdart1/Fathom "$fathom"
git -C "$dest" -c advice.detachedHead=false checkout -q FETCH_HEAD
[ "$(git -C "$dest" rev-parse HEAD)" = "$fathom" ] || { echo "Fathom is not at $fathom" >&2; exit 1; }
rm -rf "$dest/.git"
