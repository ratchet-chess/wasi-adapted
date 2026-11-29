#!/bin/sh
# Checks one adapted engine: a folder of adapted/ with pin, edits.patch, build.sh and meta.json.
#
#   tools/adapted.sh fetch <folder>   gets the engine's source at its pin; the one step that needs network
#   tools/adapted.sh check <folder>   builds the native engine and the module, compares them, and runs the checker
#
# The pin file is shell text. It sets:
#   url, commit      the engine's public git repo and the commit to build; or
#   url, sha256      an archive of the release (.tar.gz, .tar.bz2, .tar.xz, .tgz or .zip) and its sha256, for a
#                    release that no git repo holds. fetch commits the unpacked tree to a local repo, dated by its
#                    newest file, so the steps after it see a commit as for a git pin
#   dir              the folder of that repo that edits.patch applies to (default .)
#   license          the engine's license, which this folder's files are under
#   module           the module's file name
#   compare          bench: both builds print `nodes` on a line that names nodes, for the command line `bench_args`
#                    (default bench)
#                    positions: both builds give the same moves and node counts over positions.txt, each position
#                    in a fresh process, searched by `go`, the go command's arguments (tools/positions.ts)
#   native           xboard: the native build speaks XBoard, and the module UCI through the XBoard shim
#                    (helper/uci_xboard.h); compare=positions drives the native build with tools/positions.ts --xboard
#   xboard_depth     with native=xboard, how the native build takes a depth: sd (default), or depth for an engine
#                    that refuses sd
#   xboard_nodes     with native=xboard, a regex whose first group is the native build's node count, where its
#                    thinking lines do not hold the whole search's (default: the last thinking line's nodes)
#   gate             a patch in this folder, for an engine whose comparison depends on something besides its search:
#                    its standard library, its clock, the native build's threads or input, the native build's data
#                    model (a 64-bit long where the engine's code assumes 32 bits), or the engine's own undefined
#                    reads (uninitialized fields, reads past a table's end). The native build and a second
#                    module are then built with it, and compare=positions compares those two. The module that is
#                    checked and kept has the edits alone.
#
# build.sh is run as `sh build.sh native|module <tree> <out>`: it builds the tree, the engine's code with or
# without the edits, into the file <out>. A folder's fetch.sh, when it has one, gets what a build needs besides
# the source, such as a Rust engine's crates; it is run by `fetch` with the tree as its argument. Both scripts
# are run in the folder's state, tmp/adapted/<folder>/, so a build finds there what fetch.sh left.
#
# A build sees WASI_SDK; CC_WASI and CXX_WASI, its compilers for the module; HELPER, the helper's folder;
# HELPER_O, the C helper's object; WRAP, the link flag that makes a missed thread start fail; RUST_NIGHTLY, the
# folder of the dated nightly Rust, and ZIG_0_17, the folder of the second Zig, which a build puts on PATH where it
# needs one; JOBS; and SOURCE_DATE_EPOCH, the pinned commit's committer date, so a compiler's __DATE__ and __TIME__
# are the same in every build. A module with threads (uci-over-wasi's docs/uci-over-wasi.md § Threads) uses
# CC_WASI_THREADS, CXX_WASI_THREADS, HELPER_O_THREADS and THREADS_LINK, its link flags but the memory's maximum, and
# no WRAP.
# The toolchains come from tools/toolchains.sh unless WASI_SDK is already set. State is in tmp/adapted/.
# The compilers record the checkout's path as /uci-over-wasi: CC_WASI and CXX_WASI through -ffile-prefix-map, rustc
# through RUSTC_WRAPPER (tools/rustc-remap.sh), Go through GOFLAGS=-trimpath, so a module is the same file in any
# folder. A build.sh that names a compiler of its own gets no mapping, and must embed no path.
set -eu
here=$(cd "$(dirname "$0")/.." && pwd)
cmd=${1:-}
[ -n "${WASI_SDK:-}" ] || eval "$("$here/tools/toolchains.sh" env)"
export WASI_SDK
# Every path inside the checkout is mapped to /uci-over-wasi in what the compilers record, so a module is the same
# file whatever folder it is built in, and a release can be compared with any build of its folder.
remap="-ffile-prefix-map=$here=/uci-over-wasi"
export CC_WASI="$WASI_SDK/bin/clang --target=wasm32-wasip1 $remap" CXX_WASI="$WASI_SDK/bin/clang++ --target=wasm32-wasip1 $remap"
export CC_WASI_THREADS="$WASI_SDK/bin/clang --target=wasm32-wasip1-threads -pthread $remap"
export CXX_WASI_THREADS="$WASI_SDK/bin/clang++ --target=wasm32-wasip1-threads -pthread $remap"
export UOW_ROOT=$here RUSTC_WRAPPER=$here/tools/rustc-remap.sh GOFLAGS="${GOFLAGS:+$GOFLAGS }-trimpath"
export THREADS_LINK="-Wl,--import-memory,--export-memory,--shared-memory"
export HELPER=$here/helper WRAP=-Wl,--wrap=pthread_create JOBS=${JOBS:-1}
helper_o() {
  mkdir -p "$1"
  $CC_WASI -O2 -Wall -Wextra -c "$HELPER/uci_wasi.c" -o "$1/uci_wasi.o"
  $CC_WASI_THREADS -O2 -Wall -Wextra -c "$HELPER/uci_wasi.c" -o "$1/uci_wasi-threads.o"
  export HELPER_O=$1/uci_wasi.o HELPER_O_THREADS=$1/uci_wasi-threads.o
}

folder=${2:-}
[ -f "$folder/pin" ] || { sed -n '2,5p' "$0" >&2; exit 2; }
folder=$(cd "$folder" && pwd)
work=$here/tmp/adapted/$(basename "$folder")
dir=. bench_args=bench compare='' nodes='' go='' module='' gate='' commit='' sha256='' native='' xboard_depth=sd xboard_nodes=''
. "$folder/pin"

case "$cmd" in
  fetch)
    # a Go module cache from an earlier fetch is read-only, and rm cannot empty its folders
    if [ -d "$work" ]; then chmod -R u+w "$work"; fi
    rm -rf "$work" && mkdir -p "$work/repo"
    git -C "$work/repo" init -q
    if [ -n "$commit" ]; then
      git -C "$work/repo" fetch -q --depth 1 "$url" "$commit"
      git -C "$work/repo" -c advice.detachedHead=false checkout -q FETCH_HEAD
      [ "$(git -C "$work/repo" rev-parse HEAD)" = "$commit" ] || { echo "$url is not at $commit" >&2; exit 1; }
    elif [ -n "$sha256" ]; then
      archive=$work/archive
      curl -sSfL --retry 3 -m 300 -o "$archive" "$url"
      [ "$(sha256sum < "$archive" | cut -d' ' -f1)" = "$sha256" ] || { echo "$url does not have sha256 $sha256" >&2; exit 1; }
      # GNU tar and unzip refuse absolute names and names with .., so the archive stays inside the repo folder.
      # A zip stores local times with no zone, so it is read in UTC, the same on every machine.
      case "$url" in
        *.zip) TZ=UTC unzip -q "$archive" -d "$work/repo" ;;
        *.tar.gz|*.tgz|*.tar.bz2|*.tar.xz) tar -xf "$archive" -C "$work/repo" --no-same-owner ;;
        *) echo "$folder/pin: $url is not an archive that fetch unpacks" >&2; exit 2 ;;
      esac
      # the tree's date is its newest file's, so SOURCE_DATE_EPOCH comes from the release itself
      date=$(find "$work/repo" -path "$work/repo/.git" -prune -o -type f -printf '%T@\n' | sort -n | tail -1 | cut -d. -f1)
      git -C "$work/repo" -c core.excludesFile=/dev/null add -A -f
      GIT_AUTHOR_NAME=archive GIT_AUTHOR_EMAIL=archive GIT_COMMITTER_NAME=archive GIT_COMMITTER_EMAIL=archive \
        GIT_AUTHOR_DATE="@$date +0000" GIT_COMMITTER_DATE="@$date +0000" \
        git -C "$work/repo" -c commit.gpgSign=false commit -q --no-verify -m "$url"
    else
      echo "$folder/pin: set commit, or sha256 for an archive" >&2; exit 2
    fi
    [ ! -f "$folder/fetch.sh" ] || (cd "$work" && sh "$folder/fetch.sh" "$work/repo/$dir")
    ;;
  check)
    [ -d "$work/repo" ] || { echo "run: tools/adapted.sh fetch $2" >&2; exit 2; }
    SOURCE_DATE_EPOCH=$(git -C "$work/repo" log -1 --format=%ct)
    export SOURCE_DATE_EPOCH
    [ -z "$gate" ] || [ "$compare" = positions ] || { echo "$folder/pin: gate needs compare=positions" >&2; exit 2; }
    [ -n "$module" ] || { echo "$folder/pin: module is not set" >&2; exit 2; }
    [ "$compare" != bench ] || [ -n "$nodes" ] || { echo "$folder/pin: compare=bench needs nodes" >&2; exit 2; }
    [ "$compare" != positions ] || [ -n "$go" ] || { echo "$folder/pin: compare=positions needs go" >&2; exit 2; }
    rm -rf "$work/native" "$work/edited" "$work/gated" "$work/out" && mkdir -p "$work/out"
    cp -r "$work/repo/$dir" "$work/native"
    cp -r "$work/repo/$dir" "$work/edited"
    patch -s -p1 -d "$work/edited" < "$folder/edits.patch"
    compared=$work/out/$module with=
    if [ -n "$gate" ]; then
      compared=$work/out/gated.wasm with=", both builds with $gate"
      cp -r "$work/edited" "$work/gated"
      patch -s -p1 -d "$work/native" < "$folder/$gate"
      patch -s -p1 -d "$work/gated" < "$folder/$gate"
    fi
    helper_o "$work/out"
    (cd "$work" && sh "$folder/build.sh" native "$work/native" "$work/out/native") > "$work/out/native.log" 2>&1 \
      || { tail -20 "$work/out/native.log" >&2; echo "the native build failed" >&2; exit 1; }
    (cd "$work" && sh "$folder/build.sh" module "$work/edited" "$work/out/$module") > "$work/out/module.log" 2>&1 \
      || { tail -20 "$work/out/module.log" >&2; echo "the module's build failed" >&2; exit 1; }
    if [ -n "$gate" ]; then
      (cd "$work" && sh "$folder/build.sh" module "$work/gated" "$compared") > "$work/out/gated.log" 2>&1 \
        || { tail -20 "$work/out/gated.log" >&2; echo "the build of the module with $gate failed" >&2; exit 1; }
    fi
    case "$compare" in
      bench)
        # $bench_args is split into words on purpose
        "$work/out/native" $bench_args < /dev/null > "$work/out/native-bench.txt" 2>&1 || true
        # the count beside the word nodes, by the rule the checker matches the module's with (benchPrintsNodes)
        bun -e "import { benchPrintsNodes } from '$here/host/wasi/check.ts';
          const [file, n] = process.argv.slice(-2);
          process.exit(benchPrintsNodes(await Bun.file(file).text(), n) ? 0 : 1);" "$work/out/native-bench.txt" "$nodes" \
          || { tail -5 "$work/out/native-bench.txt" >&2; echo "the native build's bench prints no $nodes beside the word nodes" >&2; exit 1; }
        echo "pass  native bench: $nodes nodes"
        exec bun "$here/tools/wasi-check.ts" "$work/out/$module" --bench "$nodes" --bench-args "$bench_args"
        ;;
      positions)
        if [ "$native" = xboard ]; then
          bun "$here/tools/positions.ts" --xboard "$xboard_depth" ${xboard_nodes:+--nodes "$xboard_nodes"} \
            "$folder/positions.txt" "$go" "$work/out/native" > "$work/out/native-positions.txt"
        else
          bun "$here/tools/positions.ts" "$folder/positions.txt" "$go" "$work/out/native" > "$work/out/native-positions.txt"
        fi
        bun "$here/tools/positions.ts" "$folder/positions.txt" "$go" bun "$here/host/wasi/main.ts" "$compared" > "$work/out/module-positions.txt"
        [ "$(sha256sum < "$work/out/native-positions.txt")" = "$(sha256sum < "$work/out/module-positions.txt")" ] \
          || { echo "the module's moves and node counts differ from the native build's$with: $work/out/*-positions.txt" >&2; exit 1; }
        echo "pass  positions$with: $(tail -1 "$work/out/module-positions.txt")"
        exec bun "$here/tools/wasi-check.ts" "$work/out/$module"
        ;;
      *) echo "$folder/pin: compare is bench or positions" >&2; exit 2 ;;
    esac
    ;;
  *) sed -n '2,5p' "$0" >&2; exit 2 ;;
esac
