#!/bin/sh
# SPDX-License-Identifier: MIT
# Copyright (c) 2026 the uci-over-wasi contributors. The license's text is in LICENSE.
# Stamps a module's uci_over_wasi custom section with one or more declaration lines:
#
#   tools/stamp.sh <module.wasm> <line...>
#
# Replaces any existing uci_over_wasi section in <module.wasm>. Requires WASI_SDK.
set -eu
[ $# -ge 2 ] || { sed -n '4,6p' "$0" >&2; exit 2; }
[ -n "${WASI_SDK:-}" ] || { echo "tools/stamp.sh: WASI_SDK is not set" >&2; exit 2; }
wasm=$1
shift
[ -f "$wasm" ] || { echo "tools/stamp.sh: $wasm does not exist" >&2; exit 2; }
tmp=$(mktemp)
trap 'rm -f "$tmp"' EXIT INT TERM
printf '%s\n' "$@" > "$tmp"
"$WASI_SDK/bin/llvm-objcopy" --remove-section=uci_over_wasi --add-section=uci_over_wasi="$tmp" "$wasm"
