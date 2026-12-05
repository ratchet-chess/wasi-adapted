# The copy of uci-over-wasi

These files are a copy from uci-over-wasi, commit 866914b0b7e499f7b2e5e659ba609648a37762cb (2026-12-05), at the paths they have there:

- `helper/uci_wasi.c`
- `helper/uci_wasi.h`
- `helper/uci_wasi.rs`
- `helper/uci_wasi.go`
- `helper/uci_wasi.zig`
- `helper/uci_xboard.c`
- `helper/uci_xboard.h`
- `host/wasi/wasi.ts`
- `host/wasi/main.ts`
- `host/wasi/thread.ts`
- `host/wasi/check.ts`
- `host/wasi/features.ts`
- `tools/wasi-check.ts`

They are under the MIT License, in `LICENSE`. uci-over-wasi's `docs/uci-over-wasi.md` is the spec they implement,
and its `helper/README.md` is the how-to for the helper.

Do not edit these files. Fix them in uci-over-wasi, then run its `tools/vendor.ts` again:
`bun <uci-over-wasi>/tools/vendor.ts --tree <this repo>`.
