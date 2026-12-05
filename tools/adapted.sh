#!/bin/sh
# Checks one adapted engine: a folder of adapted/ with pin, edits.patch, build.sh and meta.json.
#
#   tools/adapted.sh fetch <folder>   gets the engine's source at its pin; the one step that needs network
#   tools/adapted.sh check <folder>   builds the native engine and the module, compares them, and runs the checker
#   tools/adapted.sh speed <folder>   runs check with its comparison timed, and when every check passes writes the
#                                     folder's module-speed.json (tools/speed.ts). Run it on a quiet machine
#
# The pin file is shell text. It sets:
#   url, commit      the engine's public git repo and the commit to build; or
#   url, sha256      an archive of the release (.tar.gz, .tar.bz2, .tar.xz, .tgz or .zip) and its sha256, for a
#                    release that no git repo holds. fetch commits the unpacked tree to a local repo, dated by its
#                    newest file, so the steps after it see a commit as for a git pin
#   shar, mbox       with url and sha256, for a release that survives only as Usenet shell archives: mbox is the
#                    mbox's path inside the archive, and shar the posting's parts by issue (v03i038), in order.
#                    fetch reads each part's here-documents as text (tools/shar.ts), never running a shar, checks
#                    each file against its shar's byte count, and dates the tree by the newest part's Date header
#   dir              the folder of that repo that edits.patch applies to (default .)
#   license          the engine's license, which this folder's files are under
#   module           the module's file name
#   compare          bench: both builds print `nodes` on a line that names nodes, for the command line `bench_args`
#                    (default bench)
#                    positions: both builds give the same moves and node counts over positions.txt, each position
#                    in a fresh process, searched by `go`, the go command's arguments (tools/positions.ts)
#   bench_nodes      optional with compare=positions: after positions pass, also checks the native build and module
#                    against this node count for `bench_args` (default bench)
#   options          optional with compare=positions (UCI native builds): `Name=Value` UCI options separated by
#                    semicolons or newlines, passed as `--option` to tools/positions.ts
#   native           xboard: the native build speaks XBoard, and the module UCI through the XBoard shim
#                    (helper/uci_xboard.h); compare=positions drives the native build with tools/positions.ts --xboard
#   xboard_depth     with native=xboard, how the native build takes a depth: sd (default), or depth for an engine
#                    that refuses sd
#   xboard_nodes     with native=xboard, a regex whose first group is the native build's node count, where its
#                    thinking lines do not hold the whole search's (default: the last thinking line's nodes)
#   xboard_edit      with native=xboard, 1 when the native build has no setboard and takes FENs via protocol-1 edit
#   xboard_san       with native=xboard, 1 when the native build expects SAN moves on input
#   xboard_usermove  with native=xboard, 1 when the native build expects `usermove ` before each input move
#   drop             optional whitespace- or newline-separated relative paths inside `dir` to remove from the
#                    unpacked source before patching (e.g. optional non-GPL Nalimov tablebase files), so they never
#                    enter edits.patch, the builds, or Corresponding Source
#   gate             a patch in this folder, for an engine whose comparison depends on something besides its search:
#                    its standard library, its clock, the native build's threads or input, the native build's data
#                    model (a 64-bit long where the engine's code assumes 32 bits), or the engine's own undefined
#                    reads (uninitialized fields, reads past a table's end). The native build and a second module
#                    are built with it, and the comparison (bench or positions) compares those two. The module that
#                    is checked and kept has the edits alone.
#
# build.sh is run as `sh build.sh native|module <tree> <out>`: it builds the tree, the engine's code with or
# without the edits, into the file <out>. A folder's fetch.sh, when it has one, gets what a build needs besides
# the source, such as a Rust engine's crates; it is run by `fetch` with the tree as its argument. Both scripts
# are run in the folder's state, tmp/adapted/<folder>/, so a build finds there what fetch.sh left.
#
# A build sees WASI_SDK; CC_WASI and CXX_WASI, its compilers for the module; HELPER, the helper's folder;
# HELPER_O, the C helper's object; WRAP, the link flag that makes a missed thread start fail; STACK_8M, the opt-in
# 8 MiB stack link flag; SIMDE_SH, tools/simde.sh for SIMDe headers and shims; STAMP_WASI, tools/stamp.sh for
# stamping uci_over_wasi custom sections; RUST_NIGHTLY, the folder of the dated nightly Rust, and ZIG_0_17, the
# folder of the second Zig, which a build puts on PATH where it needs one; JOBS; and SOURCE_DATE_EPOCH, the pinned
# commit's committer date, so a compiler's __DATE__ and __TIME__ are the same in every build. A module with threads
# (uci-over-wasi's docs/uci-over-wasi.md § Threads) uses CC_WASI_THREADS, CXX_WASI_THREADS, HELPER_O_THREADS and
# THREADS_LINK, its link flags but the memory's maximum, and no WRAP.
# The toolchains come from tools/toolchains.sh unless WASI_SDK is already set. State is in tmp/adapted/.
# The compilers record the checkout's path as /uci-over-wasi: CC_WASI and CXX_WASI through -ffile-prefix-map, rustc
# through RUSTC_WRAPPER (tools/rustc-remap.sh), Go through GOFLAGS=-trimpath, so a module is the same file in any
# folder. A build.sh that names a compiler of its own gets no mapping, and must embed no path.
set -eu
here=$(cd "$(dirname "$0")/.." && pwd)
cmd=${1:-}
# speed is check with its comparison timed
speed=
[ "$cmd" != speed ] || { speed=1; cmd=check; }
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
export SIMDE_SH=$here/tools/simde.sh STAMP_WASI=$here/tools/stamp.sh STACK_8M=-Wl,-z,stack-size=8388608

helper_o() {
  mkdir -p "$1"
  $CC_WASI -O2 -Wall -Wextra -c "$HELPER/uci_wasi.c" -o "$1/uci_wasi.o"
  $CC_WASI_THREADS -O2 -Wall -Wextra -c "$HELPER/uci_wasi.c" -o "$1/uci_wasi-threads.o"
  export HELPER_O=$1/uci_wasi.o HELPER_O_THREADS=$1/uci_wasi-threads.o
}

check_no_checkout_path() {
  bun -e '
    const [file, root] = process.argv.slice(-2);
    const bytes = Buffer.from(await Bun.file(file).arrayBuffer());
    if (bytes.includes(Buffer.from(root))) {
      console.error(`${file} contains the checkout path ${root}`);
      process.exit(1);
    }
  ' "$1" "$here"
}

check_native_bench() {
  bun -e '
    import { spawn } from "node:child_process";
    import { writeFileSync } from "node:fs";
    import { join } from "node:path";

    const [checkMod, outDir, bin, expected, rawArgs] = process.argv.slice(-5);
    const { benchPrintsNodes } = await import(checkMod);
    const args = rawArgs.trim().split(/\s+/).filter(Boolean);
    const LIMIT_MS = 30 * 60 * 1000;

    const ms: number[] = [];
    async function runOnce(open: boolean): Promise<void> {
      const mode = open ? "open" : "at its end";
      const outFile = join(outDir, open ? "native-bench-open.txt" : "native-bench-eof.txt");
      const { code, signal, output } = await new Promise<{
        code: number | null;
        signal: NodeJS.Signals | null;
        output: string;
      }>((resolve, reject) => {
        const began = performance.now();
        const child = spawn(bin, args, { cwd: outDir, stdio: ["pipe", "pipe", "pipe"] });
        let output = "";
        const decOut = new TextDecoder();
        const decErr = new TextDecoder();
        const timer = setTimeout(() => {
          child.kill("SIGKILL");
          reject(new Error(`native bench timed out after ${LIMIT_MS} ms with stdin ${mode}`));
        }, LIMIT_MS);
        child.stdout.on("data", (chunk: Buffer) => { output += decOut.decode(chunk, { stream: true }); });
        child.stderr.on("data", (chunk: Buffer) => { output += decErr.decode(chunk, { stream: true }); });
        child.stdin.on("error", () => {});
        child.on("error", (err) => { clearTimeout(timer); reject(err); });
        child.on("close", (code, signal) => {
          clearTimeout(timer);
          ms.push(Math.round(performance.now() - began));
          output += decOut.decode() + decErr.decode();
          resolve({ code, signal, output });
        });
        if (!open) child.stdin.end();
      });
      writeFileSync(outFile, output);
      const tail = output.trim().split("\n").slice(-5).join("\n");
      if (code !== 0) {
        if (tail) console.error(tail);
        console.error(`native bench ${signal ? `died of ${signal}` : `exited with ${code}`} with stdin ${mode}`);
        process.exit(1);
      }
      if (!benchPrintsNodes(output, expected)) {
        if (tail) console.error(tail);
        console.error(`native bench prints no ${expected} beside the word nodes with stdin ${mode}`);
        process.exit(1);
      }
    }

    await runOnce(false);
    await runOnce(true);
    writeFileSync(join(outDir, "native-bench-ms.txt"), ms.map((t) => `${t}\n`).join(""));
  ' "$here/host/wasi/check.ts" "$work/out" "$work/out/native" "$1" "$bench_args"
}

# runs tools/wasi-check.ts; in speed mode its output also goes to checker.txt, where tools/speed.ts reads the bench's
checker() {
  if [ -z "$speed" ]; then bun "$here/tools/wasi-check.ts" "$@"; return; fi
  if bun "$here/tools/wasi-check.ts" "$@" > "$work/out/checker.part"; then status=0; else status=$?; fi
  tee -a "$work/out/checker.txt" < "$work/out/checker.part"
  return "$status"
}

folder=${2:-}
[ -f "$folder/pin" ] || { sed -n '2,7p' "$0" >&2; exit 2; }
folder=$(cd "$folder" && pwd)
work=$here/tmp/adapted/$(basename "$folder")
dir=. bench_args=bench bench_nodes='' compare='' nodes='' go='' options='' module='' gate='' commit='' sha256='' native='' xboard_depth=sd xboard_nodes='' xboard_edit='' xboard_san='' xboard_usermove='' drop='' shar='' mbox=''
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
      # a shar pin unpacks the archive beside the tree, and only the shars' files enter it
      unpacked=$work/repo
      [ -z "$shar" ] || { unpacked=$work/unpacked && mkdir -p "$unpacked"; }
      # GNU tar and unzip refuse absolute names and names with .., so the archive stays inside its folder.
      # A zip stores local times with no zone, so it is read in UTC, the same on every machine.
      case "$url" in
        *.zip) TZ=UTC unzip -q "$archive" -d "$unpacked" ;;
        *.tar.gz|*.tgz|*.tar.bz2|*.tar.xz) tar -xf "$archive" -C "$unpacked" --no-same-owner ;;
        *) echo "$folder/pin: $url is not an archive that fetch unpacks" >&2; exit 2 ;;
      esac
      if [ -n "$shar" ]; then
        [ -n "$mbox" ] || { echo "$folder/pin: shar needs mbox, the mbox's path inside the archive" >&2; exit 2; }
        [ -f "$unpacked/$mbox" ] || { echo "$folder/pin: the archive has no $mbox" >&2; exit 2; }
        # the shars are read as text and never run; the tree's date is the newest message's Date header
        # shellcheck disable=SC2086 # shar is a list of issues
        date=$(bun "$here/tools/shar.ts" "$unpacked/$mbox" "$work/repo" $shar)
        rm -rf "$unpacked"
      else
        # the tree's date is its newest file's, so SOURCE_DATE_EPOCH comes from the release itself
        date=$(find "$work/repo" -path "$work/repo/.git" -prune -o -type f -printf '%T@\n' | sort -n | tail -1 | cut -d. -f1)
      fi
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
    [ -n "$module" ] || { echo "$folder/pin: module is not set" >&2; exit 2; }
    [ -z "$gate" ] || [ -f "$folder/$gate" ] || { echo "$folder/pin: gate $gate does not exist" >&2; exit 2; }
    case "$compare" in
      bench)
        [ -n "$nodes" ] || { echo "$folder/pin: compare=bench needs nodes" >&2; exit 2; }
        [ -z "$bench_nodes" ] || { echo "$folder/pin: bench_nodes is for compare=positions" >&2; exit 2; }
        ;;
      positions)
        [ -n "$go" ] || { echo "$folder/pin: compare=positions needs go" >&2; exit 2; }
        [ -z "$options" ] || [ "$native" != xboard ] || { echo "$folder/pin: options cannot be used with native=xboard" >&2; exit 2; }
        ;;
      *)
        echo "$folder/pin: compare is bench or positions" >&2; exit 2
        ;;
    esac
    if [ -n "$options" ]; then
      opt_list=$(printf '%s\n' "$options" | tr ';' '\n')
      old_ifs=$IFS
      IFS='
'
      set -f
      for opt in $opt_list; do
        opt=$(printf '%s' "$opt" | sed 's/^[[:space:]]*//;s/[[:space:]]*$//')
        [ -n "$opt" ] || continue
        case "$opt" in
          =*) echo "$folder/pin: option $opt has no name" >&2; exit 2 ;;
          *=*) ;;
          *) echo "$folder/pin: option $opt must be Name=Value" >&2; exit 2 ;;
        esac
      done
      set +f
      IFS=$old_ifs
    fi
    if [ -n "$drop" ]; then
      for rel in $drop; do
        case "$rel" in
          /*|..|../*|*/..|*/../*) echo "$folder/pin: drop path must stay inside dir: $rel" >&2; exit 2 ;;
        esac
      done
    fi
    [ -d "$work/repo" ] || { echo "run: tools/adapted.sh fetch $2" >&2; exit 2; }
    bun "$here/tools/meta.ts" "$folder" --check
    SOURCE_DATE_EPOCH=$(git -C "$work/repo" log -1 --format=%ct)
    export SOURCE_DATE_EPOCH
    rm -rf "$work/native" "$work/edited" "$work/edited-native" "$work/gated" "$work/out" && mkdir -p "$work/out"
    cp -r "$work/repo/$dir" "$work/native"
    cp -r "$work/repo/$dir" "$work/edited"
    if [ -n "$drop" ]; then
      for rel in $drop; do
        case "$rel" in
          /*|..|../*|*/..|*/../*) echo "$folder/pin: drop path must stay inside dir: $rel" >&2; exit 2 ;;
        esac
        [ -e "$work/edited/$rel" ] || { echo "$folder/pin: drop path does not exist: $rel" >&2; exit 2; }
        rm -rf "$work/native/$rel" "$work/edited/$rel"
      done
    fi
    patch -s -p1 -d "$work/edited" < "$folder/edits.patch"
    cp -r "$work/edited" "$work/edited-native"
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
    (cd "$work" && sh "$folder/build.sh" native "$work/edited-native" "$work/out/edited-native") > "$work/out/edited-native.log" 2>&1 \
      || { tail -20 "$work/out/edited-native.log" >&2; echo "the native build of the edited tree failed" >&2; exit 1; }
    (cd "$work" && sh "$folder/build.sh" module "$work/edited" "$work/out/$module") > "$work/out/module.log" 2>&1 \
      || { tail -20 "$work/out/module.log" >&2; echo "the module's build failed" >&2; exit 1; }
    check_no_checkout_path "$work/out/$module"
    if [ -n "$gate" ]; then
      (cd "$work" && sh "$folder/build.sh" module "$work/gated" "$compared") > "$work/out/gated.log" 2>&1 \
        || { tail -20 "$work/out/gated.log" >&2; echo "the build of the module with $gate failed" >&2; exit 1; }
    fi
    case "$compare" in
      bench)
        check_native_bench "$nodes"
        echo "pass  native bench$with: $nodes nodes"
        if [ -n "$gate" ]; then
          checker "$compared" --only bench --bench "$nodes" --bench-args "$bench_args"
          checker "$work/out/$module"
        else
          checker "$work/out/$module" --bench "$nodes" --bench-args "$bench_args"
        fi
        ;;
      positions)
        if [ "$native" = xboard ]; then
          set -- --xboard "$xboard_depth"
          [ -z "$xboard_nodes" ] || set -- "$@" --nodes "$xboard_nodes"
          [ "$xboard_edit" != 1 ] || set -- "$@" --xboard-edit
          [ "$xboard_san" != 1 ] || set -- "$@" --xboard-san
          [ "$xboard_usermove" != 1 ] || set -- "$@" --xboard-usermove
          (cd "$work/out" && bun "$here/tools/positions.ts" ${speed:+--times} ${speed:+"$work/out/native-times.txt"} "$@" \
            "$folder/positions.txt" "$go" "$work/out/native") > "$work/out/native-positions.txt"
          (cd "$work/out" && bun "$here/tools/positions.ts" ${speed:+--times} ${speed:+"$work/out/module-times.txt"} \
            "$folder/positions.txt" "$go" bun "$here/host/wasi/main.ts" "$compared") > "$work/out/module-positions.txt"
        else
          set --
          if [ -n "$options" ]; then
            opt_list=$(printf '%s\n' "$options" | tr ';' '\n')
            old_ifs=$IFS
            IFS='
'
            set -f
            for opt in $opt_list; do
              opt=$(printf '%s' "$opt" | sed 's/^[[:space:]]*//;s/[[:space:]]*$//')
              [ -n "$opt" ] || continue
              set -- "$@" --option "$opt"
            done
            set +f
            IFS=$old_ifs
          fi
          (cd "$work/out" && bun "$here/tools/positions.ts" ${speed:+--times} ${speed:+"$work/out/native-times.txt"} "$@" \
            "$folder/positions.txt" "$go" "$work/out/native") > "$work/out/native-positions.txt"
          (cd "$work/out" && bun "$here/tools/positions.ts" ${speed:+--times} ${speed:+"$work/out/module-times.txt"} "$@" \
            "$folder/positions.txt" "$go" bun "$here/host/wasi/main.ts" "$compared") > "$work/out/module-positions.txt"
        fi
        [ "$(sha256sum < "$work/out/native-positions.txt")" = "$(sha256sum < "$work/out/module-positions.txt")" ] \
          || { echo "the module's moves and node counts differ from the native build's$with: $work/out/*-positions.txt" >&2; exit 1; }
        echo "pass  positions$with: $(tail -1 "$work/out/module-positions.txt")"
        if [ -n "$bench_nodes" ]; then
          check_native_bench "$bench_nodes"
          echo "pass  native bench$with: $bench_nodes nodes"
          if [ -n "$gate" ]; then
            checker "$compared" --only bench --bench "$bench_nodes" --bench-args "$bench_args"
            checker "$work/out/$module"
          else
            checker "$work/out/$module" --bench "$bench_nodes" --bench-args "$bench_args"
          fi
        else
          checker "$work/out/$module"
        fi
        ;;
    esac
    [ -z "$speed" ] || bun "$here/tools/speed.ts" "$folder" "$work/out"
    ;;
  *) sed -n '2,7p' "$0" >&2; exit 2 ;;
esac
