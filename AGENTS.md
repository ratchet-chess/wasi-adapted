# Agent instructions

`README.md` describes the repo for its readers. This file has the terms, the layout and the working rules. Where
another text disagrees with this file, one of them is stale; correct it. A user decision newer than this file
holds until this file records it.

The user's decisions and the work's state are kept outside this repo. If the session's instructions do not say
where, ask the user.

## Terms

uci-over-wasi's `docs/uci-over-wasi.md` § Terms defines **module**, **host** and **GUI**, and its `AGENTS.md`
defines **WASI build**. This file adds one.

| term | meaning | not |
|---|---|---|
| **adapted engine** | another engine with the edits that make it a module of UCI over WASI; the how-to is uci-over-wasi's `helper/README.md` | port, WASI port |

## Layout

- `adapted/<engine>-<version>/`: one adapted engine.
- `tools/adapted.sh`: fetches, builds, compares and checks one folder of `adapted/`. Its header states the form of a folder.
- `tools/meta.ts`: combines a folder's `pin` and `meta.json` into public `<id>.meta.json` provenance metadata for GUIs (`--check`, `--all`, `--bundle`), and validates CPW keys and `#Section` anchors when `vendor/cpw/pages` is present.
- `tools/package.ts`: packages a checked module into `<out>/<id>/` with `<id>.wasm`, `<id>.meta.json`, `<id>-LICENSE.txt`, `<id>-source.tar.gz` (for copyleft engines), and `SHA256SUMS`.
- `tools/release.ts`: the release tags: the folder a tag builds, the folders with no tag, `meta-r<N>` bundle tags, and a checked module against its folder's latest release.
- `tools/positions.ts`: a build's moves and node counts over a position file.
- `tools/shar.ts`: unpacks a release posted to Usenet as shell archives, from an mbox, without running them; `tools/adapted.sh fetch` uses it for a pin that sets `shar`.
- `tools/toolchains.sh` and `tools/toolchains.txt`: the pinned toolchains.
- `.github/workflows/`: `ci.yml` checks each changed folder and, on Gitea, tags each folder with no release tag after a green push to main. `release.yml` builds, checks and publishes one folder's release on GitHub, from its tag. `meta-release.yml` publishes the `adapted-meta.json` bundle from a `meta-r<N>` tag. `release-pending.yml` dispatches both from pending tags.
- `helper/`, `host/wasi/`, `tools/wasi-check.ts`: a copy from uci-over-wasi. `uci-over-wasi.md` names its commit.
- `test/`: unit tests for `tools/`.

```sh
bun install
bun run typecheck
bun test
bun tools/meta.ts --all --check
tools/toolchains.sh fetch && tools/toolchains.sh unpack   # the pinned toolchains, into tmp/toolchains/
tools/adapted.sh fetch adapted/<folder>                   # the engine's source at its pin; needs network
tools/adapted.sh check adapted/<folder>                   # both builds, their comparison, and the checker
```

## Adapted engines

- **One folder holds one engine at one version:** `pin`, `edits.patch`, `build.sh`, and `meta.json` (curated provenance and 8-15 CPW features, checked by `tools/meta.ts --all --check`). A `NOTICE` holds a notice the engine's files ask to travel with it, such as a training-data credit; `tools/package.ts` appends it to the license file. A `LICENSE` quotes the engine's terms where its tree has no license file, such as terms stated in a source file's header; `tools/package.ts` uses it in the upstream's place. `tools/adapted.sh` states the build files' form.
- **Read the engine's license in its own source,** and write it in the pin file. The folder's files are under that license.
- **Adapt only an engine whose license permits the edits and their publication.** A net the module embeds needs a license that permits republishing it, stated in the engine's repo or the net's own.
- **Put every edit under the target's guard,** `#ifdef __wasi__` or `cfg(target_os = "wasi")`. Open its comment with `UCI over WASI:`.
- **Keep the edits small.** Change how the search hears input, and what a module cannot have. Change nothing else.
- **The module plays the native build's search.** Their node counts are equal. A difference is a bug in the edits.
- **Never weaken a comparison or a check to pass an engine.** Report the engine that cannot pass, with the output.
- **A patch belongs to one version.** Do not expect one version's edits to apply to the next.
- **A build script names no machine path.** It uses what `tools/adapted.sh` exports.
- **The native build does not depend on the machine's processor or the compiler's defaults.** Give it a fixed
  architecture and language standard, and do the same for every tool a build compiles natively whose output reaches
  the module.
- **Write what an adaptation teaches in uci-over-wasi's `helper/README.md`.** The how-to is there, and it cites the folders here.

## Releases

- **Make release tags on Gitea, never on GitHub.** The GitHub repo is Gitea's push mirror, which deletes the refs Gitea lacks.
- **A folder's first release is tagged by CI,** with its id, after a green push to main.
- **A folder's later build that makes another module is released as a revision,** tagged `<id>-r<N>`, on the user's word. CI's warning names the tag.
- **A module is the same file in any checkout on any day.** Builds record the checkout's path as `/uci-over-wasi` and take the pinned commit's date as `SOURCE_DATE_EPOCH`. Keep the prefix: every released module holds it, so a new one changes every module.

## The copy of uci-over-wasi

- **The helper, the checker and its host are a copy at a recorded commit.** Fix them in uci-over-wasi, then run its `bun tools/vendor.ts --tree <this repo>`. Never edit the copy.
- **A new copy of the helper can change every module.** Before it goes to main, build the folders and run `tools/release.ts compare` on each; a changed module is a revision.

## Running tools

- **Handle an engine's code only inside a container,** because it is an untrusted download. Never run its binary on the host.
- **Check in the Ubuntu release that CI names.** Both remotes run `ubuntu-26.04`, and the local container is built from `<artifacts>/scripts/wasi-adapted-build-container/`. Move all three together.
- **`tools/adapted.sh fetch` is the one step with network,** and it runs no downloaded code. A build runs without network.
- **A CI job builds on one CPU,** because its runner shares a host with other work. `JOBS` is 1 unless a caller sets it.
- **Add adapted engines to main a few at a time.** CI builds each changed folder twice.
- **Run state goes in the gitignored `tmp/`.**

## License

- **Everything outside `adapted/` is under the MIT License.** `LICENSE` has the text.
- **A folder of `adapted/` is under its engine's license.** `adapted/COPYING` has the text of the GNU General Public License, version 3.
- **A new file of the tools opens with the SPDX line and the copyright line.**
