// SPDX-License-Identifier: MIT
// Copyright (c) 2026 the uci-over-wasi contributors. The license's text is in LICENSE.
/**
 * Writes an adapted engine's module-speed.json: the module's speed as a percentage of its native build's, from the
 * times of the comparison `tools/adapted.sh speed` has just run and passed. tools/meta.ts puts it in <id>.meta.json.
 *
 *   bun tools/speed.ts <folder> <out>
 *
 * <out> is the check's output folder, tmp/adapted/<folder>/out. A positions folder's times are the searches'
 * (tools/positions.ts --times): native-times.txt and module-times.txt. A bench folder's are its two bench runs on
 * each side, native-bench-ms.txt and the checker's bench line in checker.txt, each side's faster run less its
 * fastest startup (uci to readyok, then quit). Both sides are timed in this runtime, so the record names it, with
 * the CPU, the day, and the architecture build.sh sets for the native build.
 */
import { spawn } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { MODULE_SPEED_FILE, parseModuleSpeed, parsePin, type ModuleSpeed } from "./meta.ts";

/** the least native time a figure is written for: a shorter comparison reads noise and the module's warm-up */
export const MIN_NATIVE_MS = 1000;
/** startup runs per side, of which the fastest is taken */
const STARTUPS = 3;
const STARTUP_LIMIT_MS = 120_000;
const HOST = resolve(dirname(import.meta.dirname), "host", "wasi", "main.ts");

/**
 * the architecture settings build.sh's native command lines name, as written, outside comments: targets and x86 ISA
 * flags
 */
export function buildArch(buildSh: string): string[] {
  const patterns = [
    /-march=\S+/g,
    /target-cpu=\S+/g,
    /\bARCH=\S+/g,
    /\bbuild=x86\S+/g,
    /\bGOAMD64=\S+/g,
    /-Dcpu=\S+/g,
    /(?<!\S)-m(?:popcnt|sse[0-9.]*|ssse3|avx[0-9a-z]*|bmi2?|lzcnt|fma)(?![\w.-])/g,
  ];
  const found = new Set<string>();
  for (const raw of buildSh.split("\n")) {
    const line = raw.trim();
    // a line that builds for wasm sets the module's target, not the native build's
    if (!line || line.startsWith("#") || /CC_WASI|CXX_WASI|wasm/.test(line)) continue;
    for (const p of patterns) for (const m of line.matchAll(p)) found.add(m[0].replace(/["';)\\]+$/, ""));
  }
  return [...found];
}

/** the record's baseline: the comparison build, and what build.sh sets for its architecture */
export function baselineOf(buildSh: string): string {
  const arch = buildArch(buildSh);
  return arch.length
    ? `the comparison build; build.sh sets ${arch.join(", ")}`
    : "the comparison build; build.sh names no architecture, so the compiler's default";
}

/**
 * the two run times in the checker's timed bench line, `... in A ms and B ms`; a gated folder's second checker run,
 * over the shipped module, prints a bench line with no times
 */
export function checkerBenchMs(checkerOutput: string): number[] {
  const timed = checkerOutput
    .split("\n")
    .filter((l) => /^pass\s+bench:/.test(l))
    .map((l) => /in (\d+) ms and (\d+) ms\s*$/.exec(l))
    .filter((m) => m !== null);
  if (timed.length !== 1) throw new Error(`the checker printed ${timed.length} timed bench lines, not one`);
  return [Number(timed[0]![1]), Number(timed[0]![2])];
}

/** reads a times file: one whole number of milliseconds per line */
export function readTimes(path: string): number[] {
  const out = readFileSync(path, "utf8").trim().split("\n").filter(Boolean).map(Number);
  if (!out.length || out.some((n) => !Number.isInteger(n) || n < 0)) throw new Error(`${path}: not one time per line`);
  return out;
}

/** the CPU's model name, from /proc/cpuinfo */
function cpuModel(): string {
  const m = /^model name\s*:\s*(.+)$/m.exec(readFileSync("/proc/cpuinfo", "utf8"));
  if (!m) throw new Error("/proc/cpuinfo names no CPU model");
  return m[1]!.trim().replace(/\s+/g, " ");
}

/** the milliseconds from a process's start to its exit, for `uci`, `isready` and then `quit` once `readyok` comes */
function startupMs(command: string[], cwd: string): Promise<number> {
  return new Promise((resolvePromise, reject) => {
    const began = performance.now();
    const engine = spawn(command[0]!, command.slice(1), { cwd, stdio: ["pipe", "pipe", "ignore"] });
    const timer = setTimeout(() => {
      engine.kill("SIGKILL");
      reject(new Error(`no readyok in ${STARTUP_LIMIT_MS} ms: ${command.join(" ")}`));
    }, STARTUP_LIMIT_MS);
    let text = "", ready = false;
    engine.stdout.on("data", (chunk: Buffer) => {
      text += chunk.toString();
      if (!ready && /^readyok\s*$/m.test(text)) {
        ready = true;
        engine.stdin.end("quit\n");
      }
    });
    engine.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    engine.on("close", (code) => {
      clearTimeout(timer);
      if (!ready) reject(new Error(`the engine exited with ${code} before readyok: ${command.join(" ")}`));
      else resolvePromise(performance.now() - began);
    });
    engine.stdin.on("error", () => {});
    engine.stdin.write("uci\nisready\n");
  });
}

async function fastestStartup(command: string[], cwd: string): Promise<number> {
  let best = Infinity;
  for (let i = 0; i < STARTUPS; i++) best = Math.min(best, await startupMs(command, cwd));
  return best;
}

/** the module's speed record from both sides' times; throws when the native side is too short to read */
export function moduleSpeedOf(
  nativeMs: number,
  moduleMs: number,
  rest: Omit<ModuleSpeed, "percentOfNative" | "nativeMs" | "moduleMs">,
): ModuleSpeed {
  if (nativeMs < MIN_NATIVE_MS) {
    throw new Error(`the native side took ${nativeMs} ms, under ${MIN_NATIVE_MS}: give the pin a longer go`);
  }
  if (moduleMs <= 0) throw new Error("the module side took no time");
  return {
    percentOfNative: Math.max(1, Math.round((100 * nativeMs) / moduleMs)),
    nativeMs,
    moduleMs,
    ...rest,
  };
}

async function main(folderArg: string, out: string): Promise<void> {
  const folder = resolve(folderArg);
  const pin = parsePin(join(folder, "pin"));
  const compared = join(out, pin.gate ? "gated.wasm" : pin.module);
  let nativeMs: number, moduleMs: number, timed: string;
  if (pin.compare === "positions") {
    const native = readTimes(join(out, "native-times.txt"));
    const module = readTimes(join(out, "module-times.txt"));
    if (native.length !== module.length) throw new Error("the two sides timed different numbers of positions");
    nativeMs = native.reduce((a, b) => a + b, 0);
    moduleMs = module.reduce((a, b) => a + b, 0);
    timed = pin.native === "xboard"
      ? `the searches of ${native.length} positions: the module from go to bestmove, the XBoard native build from its lines to its move less a run of its setup lines alone`
      : `the searches of ${native.length} positions, from go to bestmove`;
    console.log(`shortest native search ${Math.min(...native)} ms, longest ${Math.max(...native)} ms`);
  } else {
    const native = readTimes(join(out, "native-bench-ms.txt"));
    const module = checkerBenchMs(readFileSync(join(out, "checker.txt"), "utf8"));
    const nativeStart = await fastestStartup([join(out, "native")], out);
    const moduleStart = await fastestStartup([process.execPath, HOST, compared], out);
    nativeMs = Math.round(Math.min(...native) - nativeStart);
    moduleMs = Math.round(Math.min(...module) - moduleStart);
    timed = "the bench, the faster of two runs, less the fastest of three startups (uci to readyok)";
    console.log(`startup: native ${Math.round(nativeStart)} ms, module ${Math.round(moduleStart)} ms`);
  }
  const record = moduleSpeedOf(nativeMs, moduleMs, {
    timed,
    baseline: baselineOf(readFileSync(join(folder, "build.sh"), "utf8")),
    ...(pin.gate ? { gate: pin.gate } : {}),
    runtime: process.versions.bun ? `Bun ${process.versions.bun}` : `Node ${process.versions.node}`,
    cpu: cpuModel(),
    date: new Date().toISOString().slice(0, 10),
  });
  const path = join(folder, MODULE_SPEED_FILE);
  writeFileSync(path, JSON.stringify(record, null, 2) + "\n");
  parseModuleSpeed(path);
  console.log(`speed ${basename(folder)}: ${record.percentOfNative}% of native (${nativeMs} ms native, ${moduleMs} ms module)`);
}

if (import.meta.main) {
  const [folder, out] = process.argv.slice(2);
  if (!folder || !out || !existsSync(join(folder, "pin"))) {
    console.error("usage: bun tools/speed.ts <folder> <out>");
    process.exit(2);
  }
  try {
    await main(folder, out);
  } catch (err) {
    console.error(`speed ${basename(resolve(folder))}: ${err instanceof Error ? err.message : err}`);
    process.exit(1);
  }
}
