// SPDX-License-Identifier: MIT
// Copyright (c) 2026 the uci-over-wasi contributors. The license's text is in LICENSE.
/**
 * An engine's move and node count over a position file, each position in a fresh process, for comparing an adapted
 * engine with its native build where the native bench does not repeat (helper/README.md § Checking an adapted engine).
 *
 *   bun tools/positions.ts <positions.txt> "<go arguments>" <engine command...>
 *   bun tools/positions.ts --xboard <sd|depth> [--nodes <regex>] <positions.txt> "depth <n>" <engine command...>
 *
 * Each line of the file is what follows `position`, such as `fen <FEN>` or `startpos moves e2e4`. For each one it
 * sends `uci` and `position`, waits for `readyok`, sends `go` with the arguments, and reads to `bestmove`. It prints one row
 * per position, the last `info` line's node count and the move, then the total. Two builds that play the same
 * search print the same text. A search that prints no node count fails the run, because its row would compare
 * the move alone.
 *
 * --xboard drives a native XBoard engine, for an adapted engine whose module speaks UCI through the XBoard shim
 * (helper/uci_xboard.h). It sends the lines the shim sends for the same UCI lines, the depth as `sd N` or, for an
 * engine that refuses sd, as `depth N`, and reads to the engine's `move MOVE` or `N. ... MOVE` line. The node count
 * is the last thinking line's, or with --nodes the first group of the regex's last match in the output. The engine
 * runs in an empty folder of its own, since an XBoard engine may read and write files there. A protocol 1 engine
 * has no setboard, so its file holds `startpos` lines only.
 */
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { xboardLines, xboardMove } from "./xboard.ts";

const args = process.argv.slice(2);
let xboard: "" | "sd" | "depth" = "", nodesPattern: RegExp | undefined, bad = false;
while (args[0]?.startsWith("--")) {
  const flag = args.shift(), value = args.shift() ?? "";
  if (flag === "--xboard" && (value === "sd" || value === "depth")) xboard = value;
  else if (flag === "--nodes" && value) nodesPattern = new RegExp(value, "g");
  else bad = true;
}
const [file, go, ...command] = args;
const depth = /^depth (\d+)$/.exec(go ?? "")?.[1];
if (bad || !file || !go || !command.length || (xboard && !depth) || (nodesPattern && !xboard)) {
  console.error('usage: bun tools/positions.ts <positions.txt> "<go arguments>" <engine command...>');
  console.error('       bun tools/positions.ts --xboard <sd|depth> [--nodes <regex>] <positions.txt> "depth <n>" <engine command...>');
  process.exit(2);
}
/** the longest one search may take before the run fails */
const LIMIT_MS = 300_000;
/** the parent of the XBoard engines' empty folders, in this repo's tmp/ */
const SCRATCH = join(dirname(import.meta.dirname), "tmp", "positions-xboard");

function search(position: string): Promise<{ nodes: number; move: string }> {
  return new Promise((resolve, reject) => {
    let cwd: string | undefined;
    if (xboard) {
      mkdirSync(SCRATCH, { recursive: true });
      cwd = mkdtempSync(join(SCRATCH, "run-"));
    }
    const engine = spawn(command[0], command.slice(1), { stdio: ["pipe", "pipe", "ignore"], cwd });
    const timer = setTimeout(() => { engine.kill("SIGKILL"); reject(new Error(`no bestmove in ${LIMIT_MS} ms: ${position}`)); }, LIMIT_MS);
    const decoder = new TextDecoder();
    const sent = xboard ? xboardLines(position, xboard, depth!) : undefined;
    let text = "", output = "", nodes = 0, move = "";
    const handleLine = (raw: string) => {
      const line = raw.trim();
      if (sent) {
        output += line + "\n";
        const thinking = /^(\d+)\.?\s+(-?\d+)\s+(\d+)\s+(\d+)(\s|$)/.exec(line);
        if (thinking && !nodesPattern) nodes = Number(thinking[4]);
        const played = /^move\s+(\S+)/.exec(line) ?? /^\d+\.\s*\.\.\.\s*(\S+)/.exec(line);
        if (played && !move) {
          move = xboardMove(played[1], sent.white) ?? "0000";
          if (nodesPattern) for (const m of output.matchAll(nodesPattern)) nodes = Number(m[1]);
          engine.stdin.end("quit\n");
        }
        return;
      }
      if (line === "readyok") engine.stdin.write(`go ${go}\n`);
      const count = /^info .*\bnodes\s+(\d+)/.exec(line);
      if (count) nodes = Number(count[1]);
      if (line === "bestmove" || line.startsWith("bestmove ")) {
        move = line.split(/\s+/)[1] ?? "";
        engine.stdin.end("quit\n");
      }
    };
    engine.stdout.on("data", (chunk: Buffer) => {
      text += decoder.decode(chunk, { stream: true });
      for (let end = text.indexOf("\n"); end >= 0; end = text.indexOf("\n")) {
        handleLine(text.slice(0, end));
        text = text.slice(end + 1);
      }
    });
    engine.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    engine.on("close", (code, signal) => {
      clearTimeout(timer);
      if (cwd) rmSync(cwd, { recursive: true, force: true });
      text += decoder.decode();
      if (text !== "") handleLine(text);
      if (code !== 0) reject(new Error(`the engine ${signal ? `died of ${signal}` : `exited with ${code}`}: ${position}`));
      else if (!move) reject(new Error(`the engine ended with no bestmove: ${position}`));
      else if (!nodes) reject(new Error(`the engine printed no node count: ${position}`));
      else resolve({ nodes, move });
    });
    engine.stdin.on("error", () => {});
    // An XBoard engine gets its lines at once, and nothing more until its move: one that polls its input takes a
    // waiting line, or the end of input, as an interruption.
    if (sent) engine.stdin.write(sent.lines.map((l) => l + "\n").join(""));
    // a module may expect `uci` first (docs/uci-over-wasi.md § What a module does with each line)
    else engine.stdin.write(`uci\nposition ${position}\nisready\n`);
  });
}

let total = 0;
for (const position of readFileSync(file, "utf8").split("\n").map((l) => l.trim()).filter(Boolean)) {
  const { nodes, move } = await search(position);
  total += nodes;
  console.log(`${nodes} ${move}`);
}
console.log(`total ${total}`);
