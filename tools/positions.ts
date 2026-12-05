// SPDX-License-Identifier: MIT
// Copyright (c) 2026 the uci-over-wasi contributors. The license's text is in LICENSE.
/**
 * An engine's move and node count over a position file, each position in a fresh process, for comparing an adapted
 * engine with its native build where the native bench does not repeat (helper/README.md § Checking an adapted engine).
 *
 *   bun tools/positions.ts [--times <file>] [--option "Name=Value"]... <positions.txt> "<go arguments>" <engine command...>
 *   bun tools/positions.ts [--times <file>] --xboard <sd|depth> [--nodes <regex>] <positions.txt> "depth <n>" <engine command...>
 *
 * Each line of the file is what follows `position`, such as `fen <FEN>` or `startpos moves e2e4`. For each one it
 * sends `uci`, waits for `uciok`, sends any `--option` flags as `setoption name <Name> value <Value>` followed by
 * `isready`, waits for `readyok`, sends `position` and `isready`, waits for the second `readyok`, sends `go` with the
 * arguments, and reads to `bestmove`. It prints one row per position, the last `info` line's node count and the move,
 * then the total. Two builds that play the same search print the same text. A search that prints no node count fails
 * the run, because its row would compare the move alone.
 *
 * --xboard drives a native XBoard engine, for an adapted engine whose module speaks UCI through the XBoard shim
 * (helper/uci_xboard.h). It sends the lines the shim sends for the same UCI lines, the depth as `sd N` or, for an
 * engine that refuses sd, as `depth N`, and reads to the engine's `move MOVE` or `N. ... MOVE` line. The node count
 * is the last thinking line's, or with --nodes the first group of the regex's last match in the output. The engine
 * runs in an empty folder of its own, since an XBoard engine may read and write files there. A protocol 1 engine
 * has no setboard, so its file holds `startpos` lines only.
 *
 * --times writes each search's time in milliseconds to a file, one line per position, and leaves the printed rows
 * as they are. A UCI search is timed from `go` to `bestmove`. An XBoard engine gets its setup and its search in one
 * write, so its time runs from that write to its exit after its move, less a second run's time from the write of
 * the setup lines alone to its exit.
 */
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { xboardLines, xboardMove, xboardSetupLines } from "./xboard.ts";

/** one UCI setoption pair parsed from `--option "Name=Value"` */
export type UciOption = { name: string; value: string };

/** parsed CLI arguments for tools/positions.ts */
export type ParsedArgs = {
  xboard: "" | "sd" | "depth";
  xboardEdit: boolean;
  xboardSan: boolean;
  xboardUsermove: boolean;
  nodesPattern?: RegExp;
  options: UciOption[];
  /** where --times writes each search's time */
  times?: string;
  file: string;
  go: string;
  command: string[];
};

/** parses a `Name=Value` string into a UCI option, or undefined if malformed */
export function parseOption(raw: string): UciOption | undefined {
  const eq = raw.indexOf("=");
  if (eq <= 0) return undefined;
  const name = raw.slice(0, eq).trim();
  if (!name) return undefined;
  return { name, value: raw.slice(eq + 1).trim() };
}

/** parses CLI flags and positional arguments, or returns undefined on invalid usage */
export function parseArgs(argv: readonly string[]): ParsedArgs | undefined {
  const args = [...argv];
  let xboard: "" | "sd" | "depth" = "";
  let xboardEdit = false;
  let xboardSan = false;
  let xboardUsermove = false;
  let nodesPattern: RegExp | undefined;
  const options: UciOption[] = [];
  let times: string | undefined;
  let bad = false;
  while (args[0]?.startsWith("--")) {
    const flag = args.shift();
    if (flag === "--xboard-edit") {
      xboardEdit = true;
      continue;
    }
    if (flag === "--xboard-san") {
      xboardSan = true;
      continue;
    }
    if (flag === "--xboard-usermove") {
      xboardUsermove = true;
      continue;
    }
    const value = args.shift() ?? "";
    if (flag === "--xboard" && (value === "sd" || value === "depth")) {
      xboard = value;
    } else if (flag === "--nodes" && value) {
      nodesPattern = new RegExp(value, "g");
    } else if (flag === "--times" && value) {
      times = value;
    } else if (flag === "--option") {
      const opt = parseOption(value);
      if (opt) options.push(opt);
      else bad = true;
    } else {
      bad = true;
    }
  }
  const [file, go, ...command] = args;
  const depth = /^depth (\d+)$/.exec(go ?? "")?.[1];
  if (
    bad ||
    !file ||
    !go ||
    !command.length ||
    (xboard && !depth) ||
    ((nodesPattern || xboardEdit || xboardSan || xboardUsermove) && !xboard) ||
    (options.length > 0 && !!xboard)
  ) {
    return undefined;
  }
  return { xboard, xboardEdit, xboardSan, xboardUsermove, nodesPattern, options, times, file, go, command };
}

/** the longest one search may take before the run fails */
const LIMIT_MS = 300_000;
/** the parent of the XBoard engines' empty folders, in this repo's tmp/ */
const SCRATCH = join(dirname(import.meta.dirname), "tmp", "positions-xboard");

/**
 * runs one search in a fresh engine process and returns its reported node count and move, and its time in
 * milliseconds: from `go` to `bestmove` for a UCI engine, from the first write to the exit for an XBoard engine
 */
export function searchPosition(
  position: string,
  go: string,
  command: readonly string[],
  opts: {
    xboard?: "" | "sd" | "depth";
    xboardEdit?: boolean;
    xboardSan?: boolean;
    xboardUsermove?: boolean;
    nodesPattern?: RegExp;
    options?: readonly UciOption[];
    limitMs?: number;
  } = {},
): Promise<{ nodes: number; move: string; ms: number }> {
  const xboard = opts.xboard ?? "";
  const nodesPattern = opts.nodesPattern;
  const options = opts.options ?? [];
  const limitMs = opts.limitMs ?? LIMIT_MS;
  const depth = /^depth (\d+)$/.exec(go)?.[1];

  return new Promise((resolve, reject) => {
    let cwd: string | undefined;
    if (xboard) {
      mkdirSync(SCRATCH, { recursive: true });
      cwd = mkdtempSync(join(SCRATCH, "run-"));
    }
    const engine = spawn(command[0]!, command.slice(1), { stdio: ["pipe", "pipe", "ignore"], cwd });
    const timer = setTimeout(() => {
      engine.kill("SIGKILL");
      reject(new Error(`no bestmove in ${limitMs} ms: ${position}`));
    }, limitMs);
    const decoder = new TextDecoder();
    const sent = xboard
      ? xboardLines(position, xboard, depth!, {
          edit: opts.xboardEdit,
          san: opts.xboardSan,
          usermove: opts.xboardUsermove,
        })
      : undefined;
    let text = "", output = "", nodes = 0, move = "";
    let began = performance.now(), ms = 0;
    let stage: "uci" | "init" | "position" | "search" = "uci";

    const handleLine = (raw: string) => {
      const line = raw.trim();
      if (sent) {
        output += line + "\n";
        const thinking = /^(\d+)\.?\s+(-?\d+)\s+(\d+)\s+(\d+)(\s|$)/.exec(line);
        if (thinking && !nodesPattern) nodes = Number(thinking[4]);
        const played = /^move\s+(\S+)/.exec(line) ?? /^\d+\.\s*\.\.\.\s*(\S+)/.exec(line);
        if (played && !move) {
          move = xboardMove(played[1]!, sent.board) ?? "0000";
          if (nodesPattern) for (const m of output.matchAll(nodesPattern)) nodes = Number(m[1]);
          engine.stdin.end("quit\n");
        }
        return;
      }
      if (stage === "uci") {
        if (line === "uciok") {
          stage = "init";
          const init = options.map((o) => `setoption name ${o.name} value ${o.value}\n`).join("") + "isready\n";
          engine.stdin.write(init);
        }
        return;
      }
      if (stage === "init") {
        if (line === "readyok") {
          stage = "position";
          engine.stdin.write(`position ${position}\nisready\n`);
        }
        return;
      }
      if (stage === "position") {
        if (line === "readyok") {
          stage = "search";
          began = performance.now();
          engine.stdin.write(`go ${go}\n`);
        }
        return;
      }
      const count = /^info .*\bnodes\s+(\d+)/.exec(line);
      if (count) nodes = Number(count[1]);
      if (!move && (line === "bestmove" || line.startsWith("bestmove "))) {
        ms = performance.now() - began;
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
      // an XBoard run is timed to its exit after quit, as xboardSetupMs times the setup run, so the two cancel
      if (sent) ms = performance.now() - began;
      if (cwd) rmSync(cwd, { recursive: true, force: true });
      text += decoder.decode();
      if (text !== "") handleLine(text);
      if (code !== 0) reject(new Error(`the engine ${signal ? `died of ${signal}` : `exited with ${code}`}: ${position}`));
      else if (!sent && stage === "uci") reject(new Error(`the engine ended before uciok: ${position}`));
      else if (!sent && (stage === "init" || stage === "position")) reject(new Error(`the engine ended before readyok: ${position}`));
      else if (!move) reject(new Error(`the engine ended with no bestmove: ${position}`));
      else if (!nodes) reject(new Error(`the engine printed no node count: ${position}`));
      else resolve({ nodes, move, ms });
    });
    engine.stdin.on("error", () => {});
    // An XBoard engine gets its lines at once, and nothing more until its move: one that polls its input takes a
    // waiting line, or the end of input, as an interruption.
    if (sent) {
      began = performance.now();
      engine.stdin.write(sent.lines.map((l) => l + "\n").join(""));
    }
    // A UCI engine may initialize options and tables during the uci/isready handshake before accepting a position.
    else engine.stdin.write("uci\n");
  });
}

/**
 * the milliseconds an XBoard engine takes from the write of the setup lines of `position` alone, and quit, to its exit,
 * which a timed XBoard search less this leaves as the search's own time
 */
export function xboardSetupMs(
  position: string,
  command: readonly string[],
  opts: { xboardEdit?: boolean; xboardSan?: boolean; xboardUsermove?: boolean; limitMs?: number } = {},
): Promise<number> {
  const limitMs = opts.limitMs ?? LIMIT_MS;
  const lines = xboardSetupLines(position, { edit: opts.xboardEdit, san: opts.xboardSan, usermove: opts.xboardUsermove });
  mkdirSync(SCRATCH, { recursive: true });
  const cwd = mkdtempSync(join(SCRATCH, "run-"));
  return new Promise((resolve, reject) => {
    const engine = spawn(command[0]!, command.slice(1), { stdio: ["pipe", "ignore", "ignore"], cwd });
    // timed from the write of the lines to the exit, as searchPosition times an XBoard search
    const began = performance.now();
    const timer = setTimeout(() => {
      engine.kill("SIGKILL");
      reject(new Error(`no exit in ${limitMs} ms after the setup lines: ${position}`));
    }, limitMs);
    engine.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    engine.on("close", () => {
      clearTimeout(timer);
      rmSync(cwd, { recursive: true, force: true });
      resolve(performance.now() - began);
    });
    engine.stdin.on("error", () => {});
    engine.stdin.end([...lines, "quit"].map((l) => l + "\n").join(""));
  });
}

if (import.meta.main) {
  const parsed = parseArgs(process.argv.slice(2));
  if (!parsed) {
    console.error('usage: bun tools/positions.ts [--option "Name=Value"]... <positions.txt> "<go arguments>" <engine command...>');
    console.error('       bun tools/positions.ts --xboard <sd|depth> [--nodes <regex>] <positions.txt> "depth <n>" <engine command...>');
    process.exit(2);
  }
  let total = 0;
  const times: number[] = [];
  for (const position of readFileSync(parsed.file, "utf8").split("\n").map((l) => l.trim()).filter(Boolean)) {
    const { nodes, move, ms } = await searchPosition(position, parsed.go, parsed.command, {
      xboard: parsed.xboard,
      xboardEdit: parsed.xboardEdit,
      xboardSan: parsed.xboardSan,
      xboardUsermove: parsed.xboardUsermove,
      nodesPattern: parsed.nodesPattern,
      options: parsed.options,
    });
    total += nodes;
    console.log(`${nodes} ${move}`);
    if (parsed.times) {
      const setup = parsed.xboard
        ? await xboardSetupMs(position, parsed.command, {
            xboardEdit: parsed.xboardEdit,
            xboardSan: parsed.xboardSan,
            xboardUsermove: parsed.xboardUsermove,
          })
        : 0;
      times.push(Math.max(0, Math.round(ms - setup)));
    }
  }
  console.log(`total ${total}`);
  if (parsed.times) writeFileSync(parsed.times, times.map((t) => `${t}\n`).join(""));
}
