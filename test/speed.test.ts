// SPDX-License-Identifier: MIT
// Copyright (c) 2026 the uci-over-wasi contributors. The license's text is in LICENSE.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { baselineOf, buildArch, checkerBenchMs, MIN_NATIVE_MS, moduleSpeedOf } from "../tools/speed.ts";

describe("buildArch", () => {
  it("reads the architecture settings of command lines and skips comments", () => {
    const sh = [
      "# x86-64-v3 in place of -march=native",
      'if [ "$kind" = native ]; then',
      '  RUSTFLAGS="-C target-cpu=x86-64-v3" cargo build --release',
      "  make ARCH=x86-64-avx2 CXXFLAGS=\"-march=x86-64\"",
      "  zig build -Dcpu=x86_64_v3",
      "  zig build -Dtarget=wasm32-wasi -Dcpu=generic+simd128",
      "fi",
    ].join("\n");
    assert.deepEqual(buildArch(sh), ["target-cpu=x86-64-v3", "-march=x86-64", "ARCH=x86-64-avx2", "-Dcpu=x86_64_v3"]);
  });

  it("names the compiler's default when build.sh sets none", () => {
    assert.match(baselineOf("cargo build --release\n"), /names no architecture/);
    assert.equal(baselineOf("g++ -O3 -march=nehalem x.cpp\n"), "the comparison build; build.sh sets -march=nehalem");
    assert.equal(
      baselineOf("gcc -flto -march=x86-64 -msse3 -mpopcnt x.c\n$CC_WASI -msimd128 x.c\n"),
      "the comparison build; build.sh sets -march=x86-64, -msse3, -mpopcnt",
    );
  });
});

describe("checkerBenchMs", () => {
  it("reads the two run times of the checker's bench line", () => {
    const out = "pass  declaration: x\npass  bench: 123 nodes with stdin at its end and open, in 2500 ms and 2610 ms\n";
    assert.deepEqual(checkerBenchMs(out), [2500, 2610]);
  });

  it("takes the timed line beside a gated folder's untimed one", () => {
    const out = "pass  bench: 5 nodes with stdin at its end and open, in 900 ms and 950 ms\npass  bench: skipped: no --bench\n";
    assert.deepEqual(checkerBenchMs(out), [900, 950]);
  });

  it("fails without exactly one timed bench line", () => {
    assert.throws(() => checkerBenchMs("pass  bench: 123 nodes with stdin at its end and open\n"));
    assert.throws(() => checkerBenchMs("pass  bench: skipped: no --bench\n"));
  });
});

describe("moduleSpeedOf", () => {
  const rest = { timed: "t", baseline: "b", runtime: "Bun 1.4.4", cpu: "CPU", date: "2026-12-05" };

  it("gives the module's speed as a rounded percentage of the native build's", () => {
    const r = moduleSpeedOf(6400, 10000, rest);
    assert.equal(r.percentOfNative, 64);
    assert.equal(r.nativeMs, 6400);
    assert.equal(r.moduleMs, 10000);
  });

  it("refuses a native side shorter than the floor", () => {
    assert.throws(() => moduleSpeedOf(MIN_NATIVE_MS - 1, 5000, rest), /longer go/);
  });
});
