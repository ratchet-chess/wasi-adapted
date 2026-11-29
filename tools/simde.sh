#!/bin/sh
# SPDX-License-Identifier: MIT
# Copyright (c) 2026 the uci-over-wasi contributors. The license's text is in LICENSE.
# Downloads SIMDe headers or writes native-alias shim headers in the current folder:
#
#   tools/simde.sh fetch
#   tools/simde.sh shim <simde-header> <header-name...>
#
# fetch downloads and checks SIMDe v0.8.2 and its license into ./simde (with ./simde/COPYING).
# shim writes ./shim/<header-name> files that define SIMDE_ENABLE_NATIVE_ALIASES and include <simde-header>.
set -eu

SIMDE_URL=https://github.com/simd-everywhere/simde/releases/download/v0.8.2/simde-amalgamated-0.8.2.tar.xz
SIMDE_SHA=59068edc3420e75c5ff85ecfd80a77196fb3a151227a666cc20abb313a5360bf
COPYING_URL=https://raw.githubusercontent.com/simd-everywhere/simde/v0.8.2/COPYING
COPYING_SHA=75ce0a8c5a7bff42fbd6f8f3b469b518132132c4f4948fb8d02b1ccb5d0df9d8

get() {
  if [ ! -f "$2" ] || ! echo "$3  $2" | sha256sum -c --quiet - 2>/dev/null; then
    curl -sSfL --retry 3 -m 300 -o "$2.part" "$1"
    echo "$3  $2.part" | sha256sum -c --quiet -
    mv "$2.part" "$2"
  fi
  echo "$3  $2" | sha256sum -c --quiet -
}

cmd=${1:-}
case "$cmd" in
  fetch)
    [ $# -eq 1 ] || { sed -n '4,8p' "$0" >&2; exit 2; }
    get "$SIMDE_URL" simde.tar.xz "$SIMDE_SHA"
    rm -rf simde && mkdir simde
    tar -xJf simde.tar.xz -C simde --strip-components=1 --no-same-owner
    get "$COPYING_URL" simde.COPYING "$COPYING_SHA"
    cp simde.COPYING simde/COPYING
    ;;
  shim)
    [ $# -ge 3 ] || { sed -n '4,8p' "$0" >&2; exit 2; }
    header=$2
    shift 2
    mkdir -p shim
    for name in "$@"; do
      mkdir -p "shim/$(dirname "$name")"
      {
        printf '#define SIMDE_ENABLE_NATIVE_ALIASES\n#include "%s"\n' "$header"
        case "$header" in
          x86/ssse3.h | x86/sse4.1.h | x86/sse4.2.h | x86/avx*.h)
            cat <<'EOF'
/* SIMDe v0.8.2 has no Wasm SIMD128 lowering for _mm_maddubs_epi16 and scalarizes it lane-by-lane.
 * Every u8 * i8 product fits in signed int16 ([-32640, 32385]), so pairwise saturating i16x8 add is bit-exact. */
#if defined(__wasm_simd128__) && defined(SIMDE_WASM_SIMD128_NATIVE) && defined(_mm_maddubs_epi16)
#ifndef UOW_SIMDE_MADDUBS_EPI16
#define UOW_SIMDE_MADDUBS_EPI16
#include <wasm_simd128.h>
static __inline__ simde__m128i uow_simde_mm_maddubs_epi16(simde__m128i a, simde__m128i b) {
  simde__m128i_private a_ = simde__m128i_to_private(a);
  simde__m128i_private b_ = simde__m128i_to_private(b);
  simde__m128i_private r_;
  v128_t lo = wasm_i16x8_mul(wasm_u16x8_extend_low_u8x16(a_.wasm_v128), wasm_i16x8_extend_low_i8x16(b_.wasm_v128));
  v128_t hi = wasm_i16x8_mul(wasm_u16x8_extend_high_u8x16(a_.wasm_v128), wasm_i16x8_extend_high_i8x16(b_.wasm_v128));
  r_.wasm_v128 = wasm_i16x8_add_sat(
    wasm_i16x8_shuffle(lo, hi, 0, 2, 4, 6, 8, 10, 12, 14),
    wasm_i16x8_shuffle(lo, hi, 1, 3, 5, 7, 9, 11, 13, 15));
  return simde__m128i_from_private(r_);
}
#endif
#undef _mm_maddubs_epi16
#define _mm_maddubs_epi16(a, b) uow_simde_mm_maddubs_epi16((a), (b))
#endif
EOF
            ;;
        esac
      } > "shim/$name"
    done
    ;;
  *)
    sed -n '4,8p' "$0" >&2
    exit 2
    ;;
esac
