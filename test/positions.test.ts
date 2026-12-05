// SPDX-License-Identifier: MIT
// Copyright (c) 2026 the uci-over-wasi contributors. The license's text is in LICENSE.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { parseArgs, parseOption, searchPosition } from "../tools/positions.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

describe("parseOption", () => {
  it("parses Name=Value pairs including spaces and extra equals signs", () => {
    assert.deepEqual(parseOption("Hash=16"), { name: "Hash", value: "16" });
    assert.deepEqual(parseOption("Move Overhead = 25"), { name: "Move Overhead", value: "25" });
    assert.deepEqual(parseOption("EvalFile=a=b.nnue"), { name: "EvalFile", value: "a=b.nnue" });
    assert.deepEqual(parseOption("SyzygyPath="), { name: "SyzygyPath", value: "" });
  });

  it("rejects missing equals or empty option names", () => {
    assert.equal(parseOption("Hash"), undefined);
    assert.equal(parseOption("=16"), undefined);
    assert.equal(parseOption("   =16"), undefined);
  });
});

describe("parseArgs", () => {
  it("parses UCI flags and repeated --option entries", () => {
    const parsed = parseArgs([
      "--option",
      "Hash=32",
      "--option",
      "OwnBook=false",
      "positions.txt",
      "depth 8",
      "./engine",
      "--uci",
    ]);
    assert.ok(parsed);
    assert.equal(parsed.xboard, "");
    assert.deepEqual(parsed.options, [
      { name: "Hash", value: "32" },
      { name: "OwnBook", value: "false" },
    ]);
    assert.equal(parsed.file, "positions.txt");
    assert.equal(parsed.go, "depth 8");
    assert.deepEqual(parsed.command, ["./engine", "--uci"]);
  });

  it("takes --times beside the UCI and XBoard forms", () => {
    assert.equal(parseArgs(["--times", "t.txt", "pos.txt", "depth 4", "./e"])?.times, "t.txt");
    assert.equal(parseArgs(["--times", "t.txt", "--xboard", "sd", "pos.txt", "depth 4", "./e"])?.times, "t.txt");
    assert.equal(parseArgs(["pos.txt", "depth 4", "./e"])?.times, undefined);
  });

  it("rejects --option with --xboard and malformed options", () => {
    assert.equal(parseArgs(["--xboard", "sd", "--option", "Hash=16", "pos.txt", "depth 4", "./e"]), undefined);
    assert.equal(parseArgs(["--option", "BadOption", "pos.txt", "depth 4", "./e"]), undefined);
    assert.equal(parseArgs(["--nodes", "Nodes=(\\d+)", "pos.txt", "depth 4", "./e"]), undefined);
  });
});

describe("searchPosition UCI handshake", () => {
  it("waits for uciok, sends options and isready, waits for readyok before position and second readyok before go", async () => {
    const dir = mkdtempSync(join(tmpdir(), "positions-test-"));
    try {
      const logFile = join(dir, "transcript.txt");
      const mockEngine = join(dir, "mock-uci.ts");
      writeFileSync(
        mockEngine,
        `import { appendFileSync } from "node:fs";
import { createInterface } from "node:readline";
const logPath = process.argv[2]!;
let initialized = false;
let currentPos = "startpos";
const rl = createInterface({ input: process.stdin });
rl.on("line", (raw) => {
  const line = raw.trim();
  appendFileSync(logPath, line + "\\n");
  if (line === "uci") {
    console.log("id name MockEngine");
    console.log("uciok");
  } else if (line === "isready") {
    if (!initialized) {
      initialized = true;
      currentPos = "startpos";
    }
    console.log("readyok");
  } else if (line.startsWith("position ")) {
    currentPos = line.slice("position ".length);
  } else if (line.startsWith("go ")) {
    const nodes = currentPos === "startpos moves e2e4" ? 4321 : 9999;
    console.log("info depth 4 nodes " + nodes + " score cp 12");
    console.log("bestmove e7e5");
  } else if (line === "quit") {
    process.exit(0);
  }
});
`,
      );

      const result = await searchPosition("startpos moves e2e4", "depth 4", [process.execPath, mockEngine, logFile], {
        options: [
          { name: "Hash", value: "32" },
          { name: "OwnBook", value: "false" },
        ],
      });
      assert.deepEqual({ nodes: result.nodes, move: result.move }, { nodes: 4321, move: "e7e5" });
      assert.ok(result.ms >= 0);
      assert.deepEqual(readFileSync(logFile, "utf8").trim().split("\n"), [
        "uci",
        "setoption name Hash value 32",
        "setoption name OwnBook value false",
        "isready",
        "position startpos moves e2e4",
        "isready",
        "go depth 4",
        "quit",
      ]);

      // Verify CLI invocation with multiple --option flags over a position file.
      const posFile = join(dir, "positions.txt");
      writeFileSync(posFile, "startpos moves e2e4\nstartpos\n");
      const cli = spawnSync(
        process.execPath,
        [
          join(root, "tools/positions.ts"),
          "--option",
          "Hash=16",
          posFile,
          "depth 4",
          process.execPath,
          mockEngine,
          join(dir, "cli-log.txt"),
        ],
        { encoding: "utf8" },
      );
      assert.equal(cli.status, 0, cli.stderr);
      assert.equal(cli.stdout.trim(), "4321 e7e5\n9999 e7e5\ntotal 14320");

      // --times writes one time per position to its file and leaves the printed rows unchanged.
      const timesFile = join(dir, "times.txt");
      const timed = spawnSync(
        process.execPath,
        [join(root, "tools/positions.ts"), "--times", timesFile, posFile, "depth 4", process.execPath, mockEngine,
          join(dir, "timed-log.txt")],
        { encoding: "utf8" },
      );
      assert.equal(timed.status, 0, timed.stderr);
      assert.equal(timed.stdout, cli.stdout);
      const times = readFileSync(timesFile, "utf8").trim().split("\n");
      assert.equal(times.length, 2);
      for (const t of times) assert.match(t, /^\d+$/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("fails clearly if the engine exits before uciok", async () => {
    const dir = mkdtempSync(join(tmpdir(), "positions-fail-"));
    try {
      const mockEngine = join(dir, "early-exit.ts");
      writeFileSync(mockEngine, `process.exit(0);\n`);
      await assert.rejects(
        () => searchPosition("startpos", "depth 1", [process.execPath, mockEngine]),
        /ended before uciok/,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
