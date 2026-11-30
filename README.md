# wasi-adapted

**wasi-adapted** holds other chess engines adapted to [UCI over WASI](https://github.com/ratchet-chess/uci-over-wasi):
each one built as one WebAssembly file that speaks UCI on standard input and standard output. So one file plays
in a web page, under Bun or Node, and in any other program that hosts WASI. No engine brings glue code of its
own.

Each engine is released here as its module, its provenance metadata, its license and, for a copyleft engine, its
source. [ratchetchess.com](https://ratchetchess.com/) plays them in the browser.

The repo is developed with AI coding agents throughout. The user directs the work. The agents write the text and
the code, and run the checks. `AGENTS.md` holds the rules they work under.

**License:** everything outside `adapted/` is under the MIT License. See `LICENSE`. Each folder of `adapted/`
holds edits to another engine's code, under that engine's license. Most of those engines are under the GNU
General Public License, version 3, and `adapted/COPYING` has its text.

## What is here

| Path | Holds |
|---|---|
| `adapted/` | Adapted engines, each a pin file, a patch, a build script, and provenance metadata |
| `tools/adapted.sh` | Fetches, builds, compares and checks one folder |
| `tools/meta.ts`, `tools/package.ts`, `tools/release.ts` | The metadata, the release's files, and the release tags |
| `tools/toolchains.sh`, `tools/toolchains.txt` | The pinned toolchains: wasi-sdk, Rust, Go and Zig |
| `helper/`, `host/wasi/`, `tools/wasi-check.ts` | A copy of UCI over WASI's helper, checker and host; `uci-over-wasi.md` names its commit |

## Adapted engines

An adapted engine is another engine with the edits that make it a module. Each folder of `adapted/` holds one
engine at one version:

* **`pin`:** the engine's public repo and the commit, or for a release that no repo holds its archive and the
  archive's sha256, or for a release posted to Usenet the mbox archive that holds its shell archives and their
  issue numbers; its license; and how the two builds are compared.
* **`edits.patch`:** the edits. Each one is under the target's guard, with a comment that opens `UCI over WASI:`.
* **`build.sh`:** builds the native engine and the module from the same tree.
* **`meta.json`:** curated provenance, blurb, and 8-15 Chess Programming Wiki features; `bun tools/meta.ts`
  combines it with `pin` into `<id>.meta.json`, and `bun tools/package.ts` bundles `<id>.wasm`, `<id>.meta.json`,
  the license, the source for a copyleft engine, and `SHA256SUMS`.

The module must play the native build's search. Where the native build has a node count that repeats, the two
counts are compared. Where it has none, their moves and node counts are compared over a position file.

```sh
bun install
tools/toolchains.sh fetch && tools/toolchains.sh unpack   # wasi-sdk, Rust, Go and Zig, as tools/toolchains.txt pins them
tools/adapted.sh fetch adapted/<folder>                   # the engine's source at its pin
tools/adapted.sh check adapted/<folder>                   # both builds, their comparison, and the checker
```

An engine's code is an untrusted download, so run these inside a container. An author with their own toolchains
sets `WASI_SDK` and skips the toolchains line.

UCI over WASI's `helper/README.md` is the how-to for adapting an engine, and its spec, `docs/uci-over-wasi.md`,
states what a module must do.

## Releases

Each folder is released under its own tag, its id, such as `stockfish-10`. A later build of a released folder
that makes another module is a revision, tagged `<id>-r<N>`. A `meta-r<N>` release holds `adapted-meta.json`, the
metadata of every folder in one file. A build records the checkout's path as `/uci-over-wasi` and the pinned
commit's date as its build date, so a module is the same file in any checkout on any day.

## Requests

* **To ask for an adaptation,** open an issue with the "Request an adaptation" form. The engine needs a public
  repo and a license that permits the edits, and a net it embeds needs a license that permits republishing it.
* **To add an adapted engine,** open a pull request with its folder, and an issue with the "Request to add" form.
  CI builds the native engine and the module from the pinned commit, compares them, and runs the checker.

CI checks an adaptation. It does not write one, and it plays no rating or speed run.

## Credits

* [UCI over WASI](https://github.com/ratchet-chess/uci-over-wasi): the spec, the poll helper and the checker these
  engines are built and checked with.
* [wasi-sdk](https://github.com/WebAssembly/wasi-sdk): the compiler for C and C++ modules.
* [SIMDe](https://github.com/simd-everywhere/simde): the x86 intrinsics that some engines' modules compile to
  WebAssembly SIMD.
* The authors of the adapted engines. Each pin file names its engine, its author and its repo.

If you see a problem with a credit or a license, please open an issue.
