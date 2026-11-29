// SPDX-License-Identifier: MIT
// Copyright (c) 2026 the uci-over-wasi contributors. The license's text is in LICENSE.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const script = join(root, "tools", "needed-toolchains.sh");

function needed(...folders: string[]): string {
  return execFileSync(
    "sh",
    [script, ...folders.map((f) => join(root, "adapted", f))],
    { encoding: "utf8" },
  ).trim();
}

describe("tools/needed-toolchains.sh", () => {
  it("reports the exact toolchains for representative adapted folders", () => {
    assert.equal(needed("stockfish-10"), "wasi-sdk");
    assert.equal(needed("cinder-0.6.1"), "wasi-sdk rust rust-nightly");
    assert.equal(needed("viridithas-20.0.0"), "wasi-sdk rust");
    assert.equal(needed("combusken-2.0.0"), "wasi-sdk go");
    assert.equal(needed("avalanche-5.0.0"), "wasi-sdk zig-0.17");
    assert.equal(needed("pawnocchio-2.0"), "wasi-sdk zig");
  });

  it("deduplicates and preserves canonical order across multiple folders", () => {
    assert.equal(
      needed("stockfish-10", "viridithas-20.0.0", "combusken-2.0.0", "viridithas-20.0.0"),
      "wasi-sdk rust go",
    );
    assert.equal(
      needed("avalanche-5.0.0", "pawnocchio-2.0", "cinder-0.6.1", "combusken-2.0.0"),
      "wasi-sdk rust rust-nightly go zig zig-0.17",
    );
  });

  it("exits non-zero with no arguments or a missing build.sh", () => {
    assert.throws(() => execFileSync("sh", [script], { stdio: "pipe" }));
    assert.throws(() => execFileSync("sh", [script, join(root, "adapted", "no-such-engine")], { stdio: "pipe" }));
  });
});
