#!/bin/sh
# Gets Fathom at the commit of Minic's Fathom submodule, into the tree where the submodule goes, so that the edits
# patch it with the engine: fetch.sh <tree>. Runs none of its code.
set -eu
fathom=401f7205120eece3bb63e5cef8c4d6815c7e2822
dest=$1/Fathom
rm -rf "$dest" && mkdir -p "$dest"
git -C "$dest" init -q
git -C "$dest" fetch -q --depth 1 https://github.com/jdart1/Fathom "$fathom"
git -C "$dest" -c advice.detachedHead=false checkout -q FETCH_HEAD
[ "$(git -C "$dest" rev-parse HEAD)" = "$fathom" ] || { echo "Fathom is not at $fathom" >&2; exit 1; }
rm -rf "$dest/.git"
