// SPDX-License-Identifier: MIT
// Copyright (c) 2026 the uci-over-wasi contributors. The license's text is in LICENSE.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { findUpstreamLicense, isCopyleft, isGpl3, packageEngine } from "../tools/package.ts";

const MINIMAL_WASM = Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]);
const FAKE_ELF = Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01, 0x01, 0x00]);

const GPL3_TEXT = [
  "                    GNU GENERAL PUBLIC LICENSE",
  "                       Version 3, 29 June 2007",
  "",
  "Copyright (C) 2007 Free Software Foundation, Inc.",
].join("\n");

const GPL2_TEXT = [
  "                    GNU GENERAL PUBLIC LICENSE",
  "                       Version 2, June 1991",
  "",
  "Copyright (C) 1989, 1991 Free Software Foundation, Inc.",
].join("\n");

function withTempDir(fn: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), "wasi-adapted-pkg-"));
  try {
    fn(dir);
  } finally {
    // Make read-only test fixtures (such as Go module caches) removable before cleanup.
    execFileSync("chmod", ["-R", "u+w", dir]);
    rmSync(dir, { recursive: true, force: true });
  }
}

function validMeta(): string {
  return JSON.stringify({
    name: "TestEngine",
    version: "1.0",
    date: "2024-06-01",
    year: 2024,
    originalAuthors: ["Author"],
    blurb: "Test engine blurb.",
    features: Array.from({ length: 8 }, (_, i) => ({
      key: `Feature_${i}`,
      label: `Feature ${i}`,
      group: "Search",
      implementation: `Impl ${i}`,
    })),
  });
}

function setupFakeRoot(root: string): void {
  mkdirSync(join(root, "adapted"), { recursive: true });
  mkdirSync(join(root, "helper"), { recursive: true });
  mkdirSync(join(root, "tools"), { recursive: true });
  writeFileSync(join(root, "adapted", "COPYING"), GPL3_TEXT);
  writeFileSync(join(root, "helper", "uci_wasi.h"), "/* helper */\n");
  for (const name of ["adapted.sh", "rustc-remap.sh", "toolchains.sh", "toolchains.txt"]) {
    writeFileSync(join(root, "tools", name), `# ${name}\n`);
  }
}

function setupAdaptedFolder(root: string, id: string, license: string, extraPin: string[] = []): string {
  const folder = join(root, "adapted", id);
  mkdirSync(folder, { recursive: true });
  const pin = [
    'url="https://github.com/example/engine"',
    "commit=0123456789abcdef0123456789abcdef01234567",
    `license=${license}`,
    "compare=bench",
    "nodes=123456",
    `module=${id}.wasm`,
    ...extraPin,
  ].join("\n");
  writeFileSync(join(folder, "pin"), `${pin}\n`);
  writeFileSync(join(folder, "meta.json"), validMeta());
  writeFileSync(join(folder, "build.sh"), "#!/bin/sh\n");
  writeFileSync(join(folder, "edits.patch"), "");
  return folder;
}

function listTarEntries(archivePath: string): string[] {
  return execFileSync("tar", ["-tzf", archivePath], { encoding: "utf8" })
    .split("\n")
    .filter(Boolean);
}

describe("license helpers", () => {
  it("distinguishes copyleft and explicit GPL-3 licenses", () => {
    assert.equal(isCopyleft("GPL-3.0-only"), true);
    assert.equal(isCopyleft("GPL-2.0-only"), true);
    assert.equal(isCopyleft("LGPL-3.0-or-later"), true);
    assert.equal(isCopyleft("MIT"), false);

    assert.equal(isGpl3("GPL-3.0-only"), true);
    assert.equal(isGpl3("GPL-3.0-or-later"), true);
    assert.equal(isGpl3("GPL-2.0-only"), false);
    assert.equal(isGpl3("GPL-2.0-or-later"), false);
    assert.equal(isGpl3("LGPL-3.0-only"), false);
    assert.equal(isGpl3("AGPL-3.0-only"), false);
  });
});

describe("findUpstreamLicense", () => {
  it("finds licenses in pin dir, single top-level archive folder, and doc/", () => {
    withTempDir((dir) => {
      // 1. Inside pin.dir (e.g. src/Copying.txt)
      const repoWithDir = join(dir, "repo-dir");
      mkdirSync(join(repoWithDir, "src"), { recursive: true });
      writeFileSync(join(repoWithDir, "README.md"), "readme");
      writeFileSync(join(repoWithDir, "src", "Copying.txt"), GPL2_TEXT);
      assert.equal(findUpstreamLicense(repoWithDir, "src"), join(repoWithDir, "src", "Copying.txt"));

      // 2. Inside single non-.git top-level directory (release archive)
      const archiveRepo = join(dir, "archive-repo");
      mkdirSync(join(archiveRepo, ".git"), { recursive: true });
      mkdirSync(join(archiveRepo, "gnuchess-5.07"), { recursive: true });
      writeFileSync(join(archiveRepo, "gnuchess-5.07", "COPYING"), GPL2_TEXT);
      assert.equal(findUpstreamLicense(archiveRepo), join(archiveRepo, "gnuchess-5.07", "COPYING"));

      // 3. Inside doc/ (e.g. Arasan's doc/license.txt)
      const docRepo = join(dir, "doc-repo");
      mkdirSync(join(docRepo, "src"), { recursive: true });
      mkdirSync(join(docRepo, "doc"), { recursive: true });
      writeFileSync(join(docRepo, "doc", "license.txt"), "MIT License\n");
      assert.equal(findUpstreamLicense(docRepo, "src"), join(docRepo, "doc", "license.txt"));

      // 4. Inside single top-level directory's doc/
      const archiveDocRepo = join(dir, "archive-doc-repo");
      mkdirSync(join(archiveDocRepo, "engine-1.0", "doc"), { recursive: true });
      writeFileSync(join(archiveDocRepo, "engine-1.0", "doc", "LICENSE.txt"), "BSD License\n");
      assert.equal(findUpstreamLicense(archiveDocRepo), join(archiveDocRepo, "engine-1.0", "doc", "LICENSE.txt"));

      // 5. A pin dir's license wins over the root's, for one program inside a repo of many (unix-history-repo)
      const monoRepo = join(dir, "mono-repo");
      mkdirSync(join(monoRepo, "usr", "src", "games", "chess"), { recursive: true });
      writeFileSync(join(monoRepo, "LICENSE"), "the repo's own license\n");
      mkdirSync(join(monoRepo, "usr", "src", "games", "chess", "DOCUMENTATION"));
      writeFileSync(join(monoRepo, "usr", "src", "games", "chess", "DOCUMENTATION", "COPYING"), GPL2_TEXT);
      assert.equal(
        findUpstreamLicense(monoRepo, "usr/src/games/chess"),
        join(monoRepo, "usr", "src", "games", "chess", "DOCUMENTATION", "COPYING"),
      );
      // and the root's license still serves a pin dir that has none (Stockfish's src/)
      writeFileSync(join(repoWithDir, "Copying.txt"), GPL2_TEXT);
      mkdirSync(join(repoWithDir, "lib"));
      assert.equal(findUpstreamLicense(repoWithDir, "lib"), join(repoWithDir, "Copying.txt"));
    });
  });
});

describe("packageEngine", () => {
  it("packages Corresponding Source with tools, gomod, cargo cache, and fetched nets while excluding build artifacts", () => {
    withTempDir((dir) => {
      setupFakeRoot(dir);
      writeFileSync(join(dir, "tools", "simde.sh"), "# optional simde.sh\n");

      const id = "demo-1.0";
      const folder = setupAdaptedFolder(dir, id, "GPL-3.0-or-later");
      const workDir = join(dir, "tmp", "adapted", id);
      mkdirSync(join(workDir, "repo"), { recursive: true });
      mkdirSync(join(workDir, "edited"), { recursive: true });
      mkdirSync(join(workDir, "out"), { recursive: true });
      writeFileSync(join(workDir, "repo", "COPYING"), GPL3_TEXT);
      writeFileSync(join(workDir, "edited", "main.c"), "int main(void) { return 0; }\n");
      writeFileSync(join(workDir, "out", `${id}.wasm`), MINIMAL_WASM);

      // Fetched assets that MUST be included
      mkdirSync(join(workDir, "cargo", "registry", "cache"), { recursive: true });
      mkdirSync(join(workDir, "cargo", "registry", "src"), { recursive: true });
      writeFileSync(join(workDir, "cargo", "registry", "cache", "crate.crate"), "crate-data");
      writeFileSync(join(workDir, "cargo", "registry", "src", "unpacked.rs"), "fn main() {}");

      mkdirSync(join(workDir, "gomod", "pkg"), { recursive: true });
      writeFileSync(join(workDir, "gomod", "pkg", "mod.go"), "package mod\n");
      // Go module caches are read-only by default; verify packaging and stage cleanup handle them.
      chmodSync(join(workDir, "gomod", "pkg", "mod.go"), 0o444);
      chmodSync(join(workDir, "gomod", "pkg"), 0o555);

      mkdirSync(join(workDir, "fetched"), { recursive: true });
      writeFileSync(join(workDir, "fetched", "extra.bin"), "weights");
      writeFileSync(join(workDir, "default.net"), "net-bytes");
      writeFileSync(join(workDir, "nn-1234.nnue"), "nnue-bytes");
      writeFileSync(join(workDir, "sys.json"), '{"Sum":"h1:abc"}\n');

      // Build and transient artifacts that MUST be excluded
      for (const excludedDir of [
        "native",
        "edited-native",
        "gated",
        "shim",
        "gopath",
        "gocache",
        "zig-cache",
        "zig-cache-native",
        "native-install",
        "module-install",
        "obj",
      ]) {
        mkdirSync(join(workDir, excludedDir), { recursive: true });
        writeFileSync(join(workDir, excludedDir, "artifact.txt"), "transient");
      }
      writeFileSync(join(workDir, "tbprobe.o"), "object");
      writeFileSync(join(workDir, "net.part"), "partial");
      writeFileSync(join(workDir, "build.log"), "log");
      writeFileSync(join(workDir, "declaration.txt"), "requires=exception-handling\n");
      writeFileSync(join(workDir, "profile.txt"), "profile\n");
      writeFileSync(join(workDir, "archive"), "tarball");
      writeFileSync(join(workDir, "verbatim"), FAKE_ELF);

      const outBase = join(dir, "dist");
      const { outDir, packaged } = packageEngine({ folder, root: dir, out: outBase });
      assert.deepEqual(packaged, [`${id}.wasm`, `${id}.meta.json`, `${id}-LICENSE.txt`, `${id}-source.tar.gz`]);

      const entries = listTarEntries(join(outDir, `${id}-source.tar.gz`));
      assert.ok(entries.includes(`${id}-source/tools/rustc-remap.sh`));
      assert.ok(entries.includes(`${id}-source/tools/adapted.sh`));
      assert.ok(entries.includes(`${id}-source/tools/toolchains.sh`));
      assert.ok(entries.includes(`${id}-source/tools/toolchains.txt`));
      assert.ok(entries.includes(`${id}-source/tools/simde.sh`));
      assert.ok(entries.includes(`${id}-source/cargo/registry/cache/crate.crate`));
      assert.ok(entries.includes(`${id}-source/gomod/pkg/mod.go`));
      assert.ok(entries.includes(`${id}-source/fetched/extra.bin`));
      assert.ok(entries.includes(`${id}-source/default.net`));
      assert.ok(entries.includes(`${id}-source/nn-1234.nnue`));
      assert.ok(entries.includes(`${id}-source/sys.json`));

      // Verify exclusions
      assert.ok(!entries.some((e) => e.includes("/cargo/registry/src")));
      for (const excluded of [
        "/out/",
        "/native/",
        "/edited-native/",
        "/gated/",
        "/shim/",
        "/gopath/",
        "/gocache/",
        "/zig-cache",
        "/native-install/",
        "/module-install/",
        "/obj/",
        "tbprobe.o",
        "net.part",
        "build.log",
        "declaration.txt",
        "profile.txt",
        `${id}-source/archive`,
        `${id}-source/verbatim`,
      ]) {
        assert.ok(!entries.some((e) => e.includes(excluded)), `unexpected excluded entry matching ${excluded}`);
      }
    });
  });

  it("refuses to substitute GPLv3 adapted/COPYING for GPL-2.0 engines", () => {
    withTempDir((dir) => {
      setupFakeRoot(dir);
      const id = "legacy-2.0";
      const folder = setupAdaptedFolder(dir, id, "GPL-2.0-only");
      const workDir = join(dir, "tmp", "adapted", id);
      mkdirSync(join(workDir, "repo"), { recursive: true });
      mkdirSync(join(workDir, "edited"), { recursive: true });
      mkdirSync(join(workDir, "out"), { recursive: true });
      writeFileSync(join(workDir, "edited", "main.c"), "int main(void) { return 0; }\n");
      writeFileSync(join(workDir, "out", `${id}.wasm`), MINIMAL_WASM);

      // No license file at all: must throw instead of falling back to GPLv3 adapted/COPYING.
      assert.throws(
        () => packageEngine({ folder, root: dir, out: join(dir, "dist"), noSource: true }),
        /no upstream license file found.*GPL-2\.0-only/,
      );

      // License file present, but not containing the GPL text: must throw instead of appending GPLv3.
      writeFileSync(join(workDir, "repo", "LICENSE"), "Licensed under GPL-2.0-only.\n");
      assert.throws(
        () => packageEngine({ folder, root: dir, out: join(dir, "dist"), noSource: true }),
        /does not contain the GNU General Public License text/,
      );

      // Full GPLv2 text present: succeeds and ships GPLv2 text, never GPLv3.
      writeFileSync(join(workDir, "repo", "LICENSE"), GPL2_TEXT);
      const { outDir } = packageEngine({ folder, root: dir, out: join(dir, "dist"), noSource: true });
      const shipped = readFileSync(join(outDir, `${id}-LICENSE.txt`), "utf8");
      assert.match(shipped, /Version 2, June 1991/);
      assert.doesNotMatch(shipped, /Version 3, 29 June 2007/);
    });
  });

  it("produces bit-for-bit identical Corresponding Source archives across runs", () => {
    withTempDir((dir) => {
      setupFakeRoot(dir);
      const id = "repro-1.0";
      const folder = setupAdaptedFolder(dir, id, "GPL-3.0-only");
      const workDir = join(dir, "tmp", "adapted", id);
      const repoDir = join(workDir, "repo");
      mkdirSync(repoDir, { recursive: true });
      mkdirSync(join(workDir, "edited"), { recursive: true });
      mkdirSync(join(workDir, "out"), { recursive: true });

      writeFileSync(join(repoDir, "COPYING"), GPL3_TEXT);
      execFileSync("git", ["-C", repoDir, "init", "-q"]);
      execFileSync("git", ["-C", repoDir, "add", "COPYING"]);
      execFileSync("git", ["-C", repoDir, "-c", "commit.gpgSign=false", "commit", "-q", "--no-verify", "-m", "init"], {
        env: {
          ...process.env,
          GIT_AUTHOR_NAME: "archive",
          GIT_AUTHOR_EMAIL: "archive",
          GIT_COMMITTER_NAME: "archive",
          GIT_COMMITTER_EMAIL: "archive",
          GIT_AUTHOR_DATE: "@1700000000 +0000",
          GIT_COMMITTER_DATE: "@1700000000 +0000",
        },
      });

      writeFileSync(join(workDir, "edited", "main.c"), "int main(void) { return 0; }\n");
      writeFileSync(join(workDir, "out", `${id}.wasm`), MINIMAL_WASM);

      const first = packageEngine({ folder, root: dir, out: join(dir, "dist-1") });
      const firstBytes = readFileSync(join(first.outDir, `${id}-source.tar.gz`));

      // Advance file mtimes between runs; the archive must still be byte-for-byte identical.
      const future = new Date(Date.now() + 60_000);
      utimesSync(join(workDir, "edited", "main.c"), future, future);

      const second = packageEngine({ folder, root: dir, out: join(dir, "dist-2") });
      const secondBytes = readFileSync(join(second.outDir, `${id}-source.tar.gz`));

      assert.equal(Buffer.compare(firstBytes, secondBytes), 0);
    });
  });

  it("supports SIMDe attribution via a shared SIMDe directory and simde-headers.txt", () => {
    withTempDir((dir) => {
      setupFakeRoot(dir);
      const id = "simde-demo-1.0";
      const folder = setupAdaptedFolder(dir, id, "GPL-3.0-only");
      const workDir = join(dir, "tmp", "adapted", id);
      const sharedSimde = join(dir, "tmp", "simde");

      mkdirSync(join(sharedSimde, "x86"), { recursive: true });
      writeFileSync(join(sharedSimde, "COPYING"), "SIMDe MIT License\n");
      writeFileSync(
        join(sharedSimde, "x86", "sse2.h"),
        "/*\n * Copyright:\n *   2017-2020 SIMDe Authors\n */\n",
      );

      mkdirSync(join(workDir, "repo"), { recursive: true });
      mkdirSync(join(workDir, "edited"), { recursive: true });
      mkdirSync(join(workDir, "out"), { recursive: true });
      writeFileSync(join(workDir, "repo", "COPYING"), GPL3_TEXT);
      writeFileSync(join(workDir, "edited", "main.c"), "int main(void) { return 0; }\n");
      writeFileSync(join(workDir, "out", `${id}.wasm`), MINIMAL_WASM);
      writeFileSync(join(workDir, "simde-headers.txt"), "x86/sse2.h\n");

      const { outDir } = packageEngine({ folder, root: dir, out: join(dir, "dist") });
      const licenseText = readFileSync(join(outDir, `${id}-LICENSE.txt`), "utf8");
      assert.match(licenseText, /SIMDe MIT License/);
      assert.match(licenseText, /x86\/sse2\.h/);
      assert.match(licenseText, /2017-2020 SIMDe Authors/);

      const entries = listTarEntries(join(outDir, `${id}-source.tar.gz`));
      assert.ok(entries.includes(`${id}-source/simde/COPYING`));
      assert.ok(entries.includes(`${id}-source/simde/x86/sse2.h`));
      assert.ok(!entries.includes(`${id}-source/simde-headers.txt`));
    });
  });

  it("accepts the GNU Chess General Public License header and packages Corresponding Source", () => {
    withTempDir((dir) => {
      setupFakeRoot(dir);
      const id = "gnuchess-3.1";
      const folder = setupAdaptedFolder(dir, id, "LicenseRef-GNU-Chess-GPL");
      const workDir = join(dir, "tmp", "adapted", id);
      mkdirSync(join(workDir, "repo"), { recursive: true });
      mkdirSync(join(workDir, "edited"), { recursive: true });
      mkdirSync(join(workDir, "out"), { recursive: true });
      writeFileSync(
        join(folder, "LICENSE"),
        "\t\t GNU CHESS GENERAL PUBLIC LICENSE\n\n Copyright (C) 1986,1987 Free Software Foundation, Inc.\n",
      );
      writeFileSync(join(workDir, "edited", "gnuchess.c"), "int main(void) { return 0; }\n");
      writeFileSync(join(workDir, "out", `${id}.wasm`), MINIMAL_WASM);

      const { outDir, packaged } = packageEngine({ folder, root: dir, out: join(dir, "dist") });
      assert.ok(packaged.includes(`${id}-source.tar.gz`));
      const licenseText = readFileSync(join(outDir, `${id}-LICENSE.txt`), "utf8");
      assert.match(licenseText, /GNU CHESS GENERAL PUBLIC LICENSE/);
    });
  });
});
