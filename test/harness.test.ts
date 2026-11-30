// SPDX-License-Identifier: MIT
// Copyright (c) 2026 the uci-over-wasi contributors. The license's text is in LICENSE.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { declarationOf } from "../host/wasi/wasi.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const simdeSh = join(root, "tools/simde.sh");
const stampSh = join(root, "tools/stamp.sh");
const adaptedSh = join(root, "tools/adapted.sh");

describe("tools/simde.sh", () => {
  it("writes native-alias shim headers for each requested name", () => {
    const dir = mkdtempSync(join(tmpdir(), "simde-test-"));
    try {
      const res = spawnSync("sh", [simdeSh, "shim", "x86/sse2.h", "immintrin.h", "emmintrin.h"], {
        cwd: dir,
        encoding: "utf8",
      });
      assert.equal(res.status, 0, res.stderr);
      const expected = '#define SIMDE_ENABLE_NATIVE_ALIASES\n#include "x86/sse2.h"\n';
      assert.equal(readFileSync(join(dir, "shim/immintrin.h"), "utf8"), expected);
      assert.equal(readFileSync(join(dir, "shim/emmintrin.h"), "utf8"), expected);

      const res4 = spawnSync("sh", [simdeSh, "shim", "x86/sse4.1.h", "smmintrin.h"], {
        cwd: dir,
        encoding: "utf8",
      });
      assert.equal(res4.status, 0, res4.stderr);
      const sse4 = readFileSync(join(dir, "shim/smmintrin.h"), "utf8");
      assert.ok(sse4.startsWith('#define SIMDE_ENABLE_NATIVE_ALIASES\n#include "x86/sse4.1.h"\n'));
      assert.ok(sse4.includes("uow_simde_mm_maddubs_epi16"));
      assert.ok(sse4.includes("#define _mm_maddubs_epi16(a, b) uow_simde_mm_maddubs_epi16((a), (b))"));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("rejects missing arguments", () => {
    const res = spawnSync("sh", [simdeSh, "shim", "x86/sse2.h"], { encoding: "utf8" });
    assert.equal(res.status, 2);
  });
});

describe("tools/stamp.sh", () => {
  it("invokes llvm-objcopy with --remove-section and --add-section and cleans up its temp file", () => {
    const dir = mkdtempSync(join(tmpdir(), "stamp-mock-"));
    try {
      const fakeSdk = join(dir, "sdk");
      const binDir = join(fakeSdk, "bin");
      mkdirSync(binDir, { recursive: true });
      const capturedArgs = join(dir, "args.txt");
      const capturedPayload = join(dir, "payload.txt");
      const objcopy = join(binDir, "llvm-objcopy");
      writeFileSync(
        objcopy,
        `#!/bin/sh
set -eu
printf '%s\\n' "$@" > "${capturedArgs}"
for a in "$@"; do
  case "$a" in
    --add-section=uci_over_wasi=*)
      cp "\${a#--add-section=uci_over_wasi=}" "${capturedPayload}"
      ;;
  esac
done
`,
      );
      chmodSync(objcopy, 0o755);
      const wasm = join(dir, "engine.wasm");
      writeFileSync(wasm, Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]));

      const res = spawnSync("sh", [stampSh, wasm, "profile=deaf", "requires=exception-handling"], {
        env: { ...process.env, WASI_SDK: fakeSdk },
        encoding: "utf8",
      });
      assert.equal(res.status, 0, res.stderr);
      const args = readFileSync(capturedArgs, "utf8").trim().split("\n");
      assert.equal(args[0], "--remove-section=uci_over_wasi");
      assert.ok(args[1]?.startsWith("--add-section=uci_over_wasi="));
      assert.equal(args[2], wasm);
      assert.equal(readFileSync(capturedPayload, "utf8"), "profile=deaf\nrequires=exception-handling\n");
      const tmpPath = args[1]!.slice("--add-section=uci_over_wasi=".length);
      assert.equal(existsSync(tmpPath), false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("rejects missing WASI_SDK or arguments", () => {
    const env = { ...process.env };
    delete env.WASI_SDK;
    const res = spawnSync("sh", [stampSh, "nonexistent.wasm", "profile=deaf"], { env, encoding: "utf8" });
    assert.equal(res.status, 2);
  });

  const realSdk = join(root, "tmp/toolchains/wasi-sdk");
  if (existsSync(join(realSdk, "bin/llvm-objcopy"))) {
    it("stamps and replaces the uci_over_wasi custom section with real llvm-objcopy", () => {
      const dir = mkdtempSync(join(tmpdir(), "stamp-real-"));
      try {
        const wasm = join(dir, "a.wasm");
        writeFileSync(wasm, Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]));
        const first = spawnSync("sh", [stampSh, wasm, "requires=exception-handling"], {
          env: { ...process.env, WASI_SDK: realSdk },
          encoding: "utf8",
        });
        assert.equal(first.status, 0, first.stderr);
        assert.deepEqual(declarationOf(readFileSync(wasm)), { profile: "polls", requires: ["exception-handling"] });

        const second = spawnSync("sh", [stampSh, wasm, "profile=deaf", "requires=relaxed-simd"], {
          env: { ...process.env, WASI_SDK: realSdk },
          encoding: "utf8",
        });
        assert.equal(second.status, 0, second.stderr);
        assert.deepEqual(declarationOf(readFileSync(wasm)), { profile: "deaf", requires: ["relaxed-simd"] });
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });
  }
});

describe("tools/adapted.sh pin validation", () => {
  function runCheckPin(pinText: string, extraFiles: Record<string, string> = {}) {
    const dir = mkdtempSync(join(tmpdir(), "adapted-pin-"));
    try {
      writeFileSync(join(dir, "pin"), pinText);
      for (const [name, content] of Object.entries(extraFiles)) {
        writeFileSync(join(dir, name), content);
      }
      return spawnSync("sh", [adaptedSh, "check", dir], {
        env: { ...process.env, WASI_SDK: "/nonexistent-wasi-sdk" },
        encoding: "utf8",
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  it("allows gate with compare=bench when the gate patch exists", () => {
    const res = runCheckPin(
      'url=https://example.com/r\ncommit=0000000000000000000000000000000000000000\nlicense=MIT\nmodule=e.wasm\ncompare=bench\nnodes=100\ngate=g.patch\n',
      { "g.patch": "" },
    );
    assert.equal(res.status, 2);
    assert.match(res.stderr, /run: tools\/adapted\.sh fetch/);
  });

  it("rejects missing gate file and bench_nodes on compare=bench", () => {
    const missingGate = runCheckPin(
      'url=https://example.com/r\ncommit=0000000000000000000000000000000000000000\nlicense=MIT\nmodule=e.wasm\ncompare=bench\nnodes=100\ngate=missing.patch\n',
    );
    assert.equal(missingGate.status, 2);
    assert.match(missingGate.stderr, /gate missing\.patch does not exist/);

    const badBenchNodes = runCheckPin(
      'url=https://example.com/r\ncommit=0000000000000000000000000000000000000000\nlicense=MIT\nmodule=e.wasm\ncompare=bench\nnodes=100\nbench_nodes=200\n',
    );
    assert.equal(badBenchNodes.status, 2);
    assert.match(badBenchNodes.stderr, /bench_nodes is for compare=positions/);
  });

  it("accepts bench_nodes and options on compare=positions and rejects bad options", () => {
    const ok = runCheckPin(
      'url=https://example.com/r\ncommit=0000000000000000000000000000000000000000\nlicense=MIT\nmodule=e.wasm\ncompare=positions\ngo="depth 6"\nbench_nodes=500\noptions="Hash=16; OwnBook=false"\n',
    );
    assert.equal(ok.status, 2);
    assert.match(ok.stderr, /run: tools\/adapted\.sh fetch/);

    const badOpt = runCheckPin(
      'url=https://example.com/r\ncommit=0000000000000000000000000000000000000000\nlicense=MIT\nmodule=e.wasm\ncompare=positions\ngo="depth 6"\noptions="MissingEquals"\n',
    );
    assert.equal(badOpt.status, 2);
    assert.match(badOpt.stderr, /must be Name=Value/);

    const xboardOpt = runCheckPin(
      'url=https://example.com/r\ncommit=0000000000000000000000000000000000000000\nlicense=MIT\nmodule=e.wasm\ncompare=positions\ngo="depth 6"\nnative=xboard\noptions="Hash=16"\n',
    );
    assert.equal(xboardOpt.status, 2);
    assert.match(xboardOpt.stderr, /options cannot be used with native=xboard/);
  });

  it("validates drop paths stay relative inside dir", () => {
    const okDrop = runCheckPin(
      'url=https://example.com/r\ncommit=0000000000000000000000000000000000000000\nlicense=GPL-2.0-or-later\nmodule=e.wasm\ncompare=positions\ngo="depth 6"\ndrop="src/probe.c src/tbdecode.c"\n',
    );
    assert.equal(okDrop.status, 2);
    assert.match(okDrop.stderr, /run: tools\/adapted\.sh fetch/);

    const badTraversal = runCheckPin(
      'url=https://example.com/r\ncommit=0000000000000000000000000000000000000000\nlicense=GPL-2.0-or-later\nmodule=e.wasm\ncompare=positions\ngo="depth 6"\ndrop="../outside.c"\n',
    );
    assert.equal(badTraversal.status, 2);
    assert.match(badTraversal.stderr, /drop path must stay inside dir/);

    const badAbs = runCheckPin(
      'url=https://example.com/r\ncommit=0000000000000000000000000000000000000000\nlicense=GPL-2.0-or-later\nmodule=e.wasm\ncompare=positions\ngo="depth 6"\ndrop="/etc/passwd"\n',
    );
    assert.equal(badAbs.status, 2);
    assert.match(badAbs.stderr, /drop path must stay inside dir/);
  });
});
