#!/bin/sh
# SPDX-License-Identifier: MIT
# Copyright (c) 2026 the uci-over-wasi contributors. The license's text is in LICENSE.
# Prints the space-separated toolchain names from tools/toolchains.txt needed to fetch and build one or more
# adapted engine folders.
#
#   tools/needed-toolchains.sh <adapted/folder>...
set -eu

if [ "$#" -eq 0 ]; then
  echo "usage: tools/needed-toolchains.sh <adapted/folder>..." >&2
  exit 2
fi

need_rust=0
need_rust_nightly=0
need_go=0
need_zig=0
need_zig_0_17=0

inspect_script() {
  code=$(sed '/^[[:space:]]*#/d' "$1")
  case "$code" in
    *RUST_NIGHTLY*) need_rust_nightly=1 ;;
    *)
      if printf '%s\n' "$code" | grep -qE '(^|[[:space:]])cargo[[:space:]]'; then
        need_rust=1
      fi
      ;;
  esac
  if printf '%s\n' "$code" | grep -qE '(^|[[:space:]])go[[:space:]]+(build|mod|run|test|install|get)([[:space:]]|$)'; then
    need_go=1
  fi
  case "$code" in
    *ZIG_0_17*) need_zig_0_17=1 ;;
    *)
      if printf '%s\n' "$code" | grep -qE '(^|[[:space:]])zig[[:space:]]'; then
        need_zig=1
      fi
      ;;
  esac
}

for folder in "$@"; do
  if [ ! -f "$folder/build.sh" ]; then
    echo "tools/needed-toolchains.sh: no build.sh in $folder" >&2
    exit 2
  fi
  inspect_script "$folder/build.sh"
  if [ -f "$folder/fetch.sh" ]; then
    inspect_script "$folder/fetch.sh"
  fi
done

out="wasi-sdk"
if [ "$need_rust" -eq 1 ]; then out="$out rust"; fi
if [ "$need_rust_nightly" -eq 1 ]; then out="$out rust-nightly"; fi
if [ "$need_go" -eq 1 ]; then out="$out go"; fi
if [ "$need_zig" -eq 1 ]; then out="$out zig"; fi
if [ "$need_zig_0_17" -eq 1 ]; then out="$out zig-0.17"; fi
printf '%s\n' "$out"
