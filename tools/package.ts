// SPDX-License-Identifier: MIT
// Copyright (c) 2026 the uci-over-wasi contributors. The license's text is in LICENSE.
/**
 * Packages a checked adapted engine build into `<out>/<id>/` with:
 *   <id>.wasm           the WASI module, renamed from `pin`'s `module=` to the folder id
 *   <id>.meta.json      public EngineMeta provenance built by tools/meta.ts
 *   <id>-LICENSE.txt    upstream copyright/license notice, or the folder's LICENSE where the tree has none (and GPL
 *                       text for GPL-3 engines, after another license file), then the folder's NOTICE if it has one,
 *                       then SIMDe's if the build used it
 *   <id>-source.tar.gz  deterministic Corresponding Source archive for GPL/LGPL/AGPL engines, without prebuilt binaries
 *   SHA256SUMS          sha256 digests for all packaged files
 *
 *   bun tools/package.ts adapted/stockfish-10 [--wasm <path>] [--tree <dir>] [--license-file <path>] [--out tmp/dist] [--no-source] [--tag <tag>]
 *
 * --tag names the release tag the adaptation links point at: the folder id (the default), or a revision's
 * `<id>-r<N>`.
 *
 * Run `tools/adapted.sh check adapted/<folder>` first unless passing `--wasm <path>`.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  closeSync,
  copyFileSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { adaptationUrl, buildAdaptedMeta, MODULE_SPEED_FILE, parsePin } from "./meta.ts";

/** Reports whether `license` is a copyleft license that requires Corresponding Source. */
export function isCopyleft(license: string): boolean {
  return /\b(?:A|L)?GPL\b/i.test(license);
}

/** Reports whether `license` explicitly names GNU GPL version 3 (not GPL-2, LGPL, or AGPL). */
export function isGpl3(license: string): boolean {
  return /\bGPL-3\b/i.test(license);
}

const LICENSE_NAMES = [
  "license",
  "license.txt",
  "license.md",
  "license-mit",
  "copying",
  "copying.txt",
  "copying.md",
  "copyright",
  "copyright.txt",
];

function findLicenseInDir(dir: string): string | undefined {
  if (!existsSync(dir)) return undefined;
  const entries = readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile());
  for (const want of LICENSE_NAMES) {
    const hit = entries.find((e) => e.name.toLowerCase() === want);
    if (hit) return join(dir, hit.name);
  }
  return undefined;
}

const DOC_DIR_NAMES = ["doc", "documentation"];

function findDocDir(dir: string): string | undefined {
  if (!existsSync(dir)) return undefined;
  const hit = readdirSync(dir, { withFileTypes: true }).find(
    (e) => e.isDirectory() && DOC_DIR_NAMES.includes(e.name.toLowerCase()),
  );
  return hit ? join(dir, hit.name) : undefined;
}

/**
 * Finds an upstream license file in `treeDir/<pinDir>`, `treeDir`, or a single non-`.git` top-level directory
 * inside `treeDir` (common for release archives), each with its `doc/` or `DOCUMENTATION/` folder before the next.
 * The pin's dir comes first, because a pin can name one program's folder inside a repo of many, whose root license
 * is not that program's (gnuchess-1989-08's DOCUMENTATION/COPYING inside unix-history-repo).
 */
export function findUpstreamLicense(treeDir: string, pinDir?: string): string | undefined {
  if (!existsSync(treeDir)) return undefined;
  const bases: string[] = [];
  const addBase = (dir: string) => {
    const abs = resolve(dir);
    if (!bases.includes(abs) && existsSync(abs) && statSync(abs).isDirectory()) {
      bases.push(abs);
    }
  };
  if (pinDir && pinDir !== ".") {
    addBase(join(treeDir, pinDir));
  }
  addBase(treeDir);
  const nonGit = readdirSync(treeDir, { withFileTypes: true }).filter((e) => e.name !== ".git");
  if (nonGit.length === 1 && nonGit[0]!.isDirectory()) {
    addBase(join(treeDir, nonGit[0]!.name));
  }
  for (const dir of bases) {
    const hit = findLicenseInDir(dir);
    if (hit) return hit;
    const docDir = findDocDir(dir);
    const docHit = docDir ? findLicenseInDir(docDir) : undefined;
    if (docHit) return docHit;
  }
  return undefined;
}

const PREBUILT_EXTENSIONS = [".o", ".obj", ".a", ".lib", ".so", ".dll", ".dylib", ".exe"];

/**
 * A binary that is not source: an object, a library, or an executable by its header (ELF, PE, Mach-O), whether
 * upstream committed it or the build left it in the tree. A net or other data file has none of these headers.
 */
export function isPrebuilt(path: string): boolean {
  if (!lstatSync(path).isFile()) return false;
  if (PREBUILT_EXTENSIONS.some((ext) => path.toLowerCase().endsWith(ext))) return true;
  const fd = openSync(path, "r");
  try {
    const head = Buffer.alloc(512);
    const n = readSync(fd, head, 0, head.length, 0);
    if (n >= 4 && head.readUInt32BE(0) === 0x7f454c46) return true; // ELF
    if (n >= 4 && [0xfeedface, 0xfeedfacf, 0xcefaedfe, 0xcffaedfe].includes(head.readUInt32BE(0))) return true; // Mach-O
    if (n >= 0x40 && head.toString("latin1", 0, 2) === "MZ") {
      const pe = head.readUInt32LE(0x3c);
      return pe + 4 <= n && head.toString("latin1", pe, pe + 4) === "PE\0\0";
    }
    return false;
  } finally {
    closeSync(fd);
  }
}

/** The distinct lines of every `Copyright:` block in a SIMDe header's license comments. */
function simdeCopyrights(header: string): string[] {
  const lines: string[] = [];
  let inBlock = false;
  for (const line of readFileSync(header, "utf8").split("\n")) {
    const text = line.replace(/^\s*\*\s?/, "").trim();
    if (/^\s*\*\s*Copyright:\s*$/.test(line)) {
      inBlock = true;
    } else if (inBlock && /^\s*\*/.test(line) && !line.includes("*/") && text !== "") {
      if (!lines.includes(text)) lines.push(text);
    } else {
      inBlock = false;
    }
  }
  return lines;
}

function shimIncludes(shimDir: string): string[] {
  if (!existsSync(shimDir)) return [];
  return readdirSync(shimDir)
    .filter((name) => name.endsWith(".h"))
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .flatMap((name) => [...readFileSync(join(shimDir, name), "utf8").matchAll(/#include\s+"([^"]+)"/g)].map((m) => m[1]!));
}

/**
 * Builds the SIMDe MIT attribution notice when the build compiled SIMDe headers, supporting both a per-engine
 * `workDir/simde` + `workDir/shim/*.h` layout and a shared SIMDe directory with `workDir/simde-headers.txt` or
 * `workDir/shim/*.h`.
 */
export function resolveSimdeNotice(workDir: string, root: string, id: string): { notice: string; simdeDir?: string } {
  const workSimdeDir = join(workDir, "simde");
  const simdeHeadersFile = join(workDir, "simde-headers.txt");
  const sharedSimdeDir = process.env.SIMDE_DIR ? resolve(process.env.SIMDE_DIR) : join(root, "tmp/simde");
  const shimDir = join(workDir, "shim");

  let simdeDir: string | undefined;
  if (existsSync(workSimdeDir)) {
    simdeDir = workSimdeDir;
  } else if (existsSync(simdeHeadersFile)) {
    if (!existsSync(sharedSimdeDir)) {
      throw new Error(`${simdeHeadersFile} names SIMDe headers, but no SIMDe directory exists at ${sharedSimdeDir}`);
    }
    simdeDir = sharedSimdeDir;
  } else if (existsSync(sharedSimdeDir) && shimIncludes(shimDir).some((h) => existsSync(join(sharedSimdeDir, h)))) {
    simdeDir = sharedSimdeDir;
  }

  if (!simdeDir) return { notice: "" };

  const copying = join(simdeDir, "COPYING");
  if (!existsSync(copying)) {
    throw new Error(`${simdeDir} has no COPYING; the folder's fetch.sh must fetch SIMDe's license with its headers`);
  }

  const fromManifest = existsSync(simdeHeadersFile)
    ? readFileSync(simdeHeadersFile, "utf8")
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0 && !line.startsWith("#"))
    : [];
  for (const header of fromManifest) {
    if (!existsSync(join(simdeDir, header))) {
      throw new Error(`${simdeHeadersFile} names ${header}, which is not in ${simdeDir}`);
    }
  }
  const fromShim = shimIncludes(shimDir).filter((path) => existsSync(join(simdeDir, path)));
  const included = [...new Set([...fromManifest, ...fromShim])];
  if (included.length === 0) {
    throw new Error(
      `no shim/*.h or simde-headers.txt in ${workDir} includes a SIMDe header; run tools/adapted.sh check adapted/${id} first, whose build writes it`,
    );
  }
  const holders = [...new Set(included.flatMap((path) => simdeCopyrights(join(simdeDir, path))))];
  const notice = [
    "",
    "---",
    "",
    "The module contains code compiled from SIMDe (https://github.com/simd-everywhere/simde), under the MIT License:",
    "",
    readFileSync(copying, "utf8").trimEnd(),
    "",
    `The SIMDe headers it compiled (${included.join(", ")}) name these copyright holders:`,
    "",
    ...holders.map((holder) => `  ${holder}`),
    "",
  ].join("\n");
  return { notice, simdeDir };
}

/** Build and transient entries in `workDir` excluded from Corresponding Source archives. */
const WORK_EXCLUDE_NAMES = new Set([
  "repo",
  "native",
  "edited",
  "edited-native",
  "gated",
  "out",
  "shim",
  "gopath",
  "gocache",
  "native-install",
  "module-install",
  "obj",
  "declaration.txt",
  "profile.txt",
  "simde-headers.txt",
  "archive",
]);

/** Top-level stage entries assembled directly by packaging. */
const STAGE_RESERVED_NAMES = new Set(["src", "adapted", "helper", "tools", "LICENSE.txt"]);

/** Scripts copied from `tools/` so Corresponding Source rebuilds offline. */
const REQUIRED_TOOLS = ["adapted.sh", "rustc-remap.sh", "toolchains.sh", "toolchains.txt"];
const OPTIONAL_TOOLS = ["simde.sh", "stamp.sh"];

function isExcludedWorkEntry(name: string): boolean {
  if (WORK_EXCLUDE_NAMES.has(name) || STAGE_RESERVED_NAMES.has(name)) return true;
  if (name.startsWith("zig-cache")) return true;
  if (name.endsWith(".o") || name.endsWith(".part") || name.endsWith(".log") || name.endsWith(".wasm")) return true;
  return false;
}

/** Restores user write bits recursively so `rmSync` can clean copied read-only caches such as `gomod/`. */
function makeWritable(path: string): void {
  if (!existsSync(path)) return;
  const st = lstatSync(path);
  if (st.isSymbolicLink()) return;
  if (st.isDirectory()) {
    chmodSync(path, st.mode | 0o700);
    for (const entry of readdirSync(path)) {
      makeWritable(join(path, entry));
    }
  } else {
    chmodSync(path, st.mode | 0o200);
  }
}

function resolveSourceEpoch(workDir: string, treeDir: string): string {
  for (const candidate of [join(workDir, "repo"), treeDir]) {
    if (existsSync(join(candidate, ".git"))) {
      try {
        const out = execFileSync("git", ["-C", candidate, "log", "-1", "--format=%ct"], {
          encoding: "utf8",
          stdio: ["ignore", "pipe", "ignore"],
        }).trim();
        if (/^\d+$/.test(out)) return out;
      } catch {
        // Fall through to SOURCE_DATE_EPOCH or epoch 0 when git history is unavailable.
      }
    }
  }
  if (process.env.SOURCE_DATE_EPOCH && /^\d+$/.test(process.env.SOURCE_DATE_EPOCH)) {
    return process.env.SOURCE_DATE_EPOCH;
  }
  return "0";
}

function sha256(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

export interface PackageOptions {
  folder: string;
  root?: string;
  wasm?: string;
  tree?: string;
  licenseFile?: string;
  out?: string;
  noSource?: boolean;
  tag?: string;
  workDir?: string;
}

export interface PackageResult {
  outDir: string;
  packaged: string[];
  sums: string;
}

/**
 * Packages one checked adapted engine folder into `<out>/<id>/` and returns the output directory, file list,
 * and `SHA256SUMS` contents.
 *
 *   const { outDir, sums } = packageEngine({ folder: "adapted/stockfish-10" });
 */
export function packageEngine(opts: PackageOptions): PackageResult {
  const root = opts.root ? resolve(opts.root) : resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const absFolder = resolve(opts.folder);
  const id = basename(absFolder);
  const pinPath = join(absFolder, "pin");
  if (!existsSync(pinPath)) throw new Error(`no pin file at ${pinPath}`);

  const pin = parsePin(pinPath);
  const workDir = opts.workDir ? resolve(opts.workDir) : join(root, "tmp/adapted", id);
  const wasmSrc = resolve(opts.wasm ?? join(workDir, "out", pin.module));
  if (!existsSync(wasmSrc)) {
    throw new Error(`no WASI build at ${wasmSrc}; run tools/adapted.sh check adapted/${id} first or pass --wasm`);
  }
  const wasmBytes = readFileSync(wasmSrc);
  if (wasmBytes.length < 4 || wasmBytes[0] !== 0x00 || wasmBytes[1] !== 0x61 || wasmBytes[2] !== 0x73 || wasmBytes[3] !== 0x6d) {
    throw new Error(`${wasmSrc} is not a WebAssembly module`);
  }

  const tag = opts.tag ?? id;
  if (tag !== id && !tag.startsWith(`${id}-r`)) throw new Error(`--tag ${tag} is not a release tag of ${id}`);
  const { meta } = buildAdaptedMeta(absFolder, root, tag);
  const metaJson = `${JSON.stringify(meta, null, 2)}\n`;

  // Resolve upstream license notice
  const treeDir = opts.tree
    ? resolve(opts.tree)
    : existsSync(join(workDir, "repo"))
      ? join(workDir, "repo")
      : join(workDir, "edited");
  const explicitLicense = opts.licenseFile ? resolve(opts.licenseFile) : undefined;
  if (explicitLicense && !existsSync(explicitLicense)) {
    throw new Error(`--license-file not found: ${explicitLicense}`);
  }
  // A folder's LICENSE quotes the engine's terms where its tree has no license file, such as terms stated in a header.
  const folderLicense = join(absFolder, "LICENSE");
  const foundLicense =
    explicitLicense ?? findUpstreamLicense(treeDir, pin.dir) ?? (existsSync(folderLicense) ? folderLicense : undefined);
  let licenseBody: string;
  if (foundLicense) {
    licenseBody = readFileSync(foundLicense, "utf8");
  } else if (isGpl3(pin.license) && existsSync(join(root, "adapted/COPYING"))) {
    // adapted/COPYING is GNU GPL version 3; never substitute it for GPL-2.0, LGPL, or AGPL engines.
    licenseBody = readFileSync(join(root, "adapted/COPYING"), "utf8");
  } else {
    throw new Error(
      `no upstream license file found for ${id} (${pin.license}) in ${treeDir}; add adapted/${id}/LICENSE, run tools/adapted.sh fetch adapted/${id}, or pass --license-file`,
    );
  }

  // A GPL engine whose license file is another text, such as the LGPL's while its files name the GPL, ships the
  // GPL's text after it. Only GPL-3 engines may append adapted/COPYING (which is GPLv3).
  const namesGpl = /\bGPL\b/i.test(pin.license);
  const gplTitle = /^\s*GNU(?:\s+CHESS)?\s+GENERAL PUBLIC LICENSE\s*$/m;
  let gplNotice = "";
  if (namesGpl && !gplTitle.test(licenseBody)) {
    if (isGpl3(pin.license)) {
      const copying = join(root, "adapted/COPYING");
      if (!existsSync(copying) || !gplTitle.test(readFileSync(copying, "utf8"))) {
        throw new Error(`${copying} is not the GPL's text`);
      }
      gplNotice = [
        "",
        "---",
        "",
        `The engine's files name the license ${pin.license}, whose text follows:`,
        "",
        readFileSync(copying, "utf8").trimEnd(),
        "",
      ].join("\n");
    } else {
      throw new Error(
        `license file for ${id} (${pin.license}) does not contain the GNU General Public License text; add adapted/${id}/LICENSE with the ${pin.license} text or pass --license-file`,
      );
    }
  }

  // SIMDe's headers compile into the module, so its MIT notice goes with every package of an engine built on them.
  const simde = resolveSimdeNotice(workDir, root, id);

  // A notice the engine's own files ask to travel with it, beyond its license file, such as a training-data credit.
  const noticePath = join(absFolder, "NOTICE");
  const folderNotice = existsSync(noticePath) ? `\n---\n\n${readFileSync(noticePath, "utf8").trimEnd()}\n` : "";

  const licenseHeader = [
    `Engine: ${id}`,
    `Upstream: ${pin.url} (${pin.commit ? `commit ${pin.commit}` : `sha256 ${pin.sha256}`})`,
    `License: ${pin.license}`,
    `Adaptation: ${adaptationUrl(id, tag)}`,
    "",
    "---",
    "",
  ].join("\n");
  const fullLicenseText = `${licenseHeader}${licenseBody.trimEnd()}\n${gplNotice}${folderNotice}${simde.notice}`;

  const withSource = isCopyleft(pin.license) && !opts.noSource;
  const editedDir = join(workDir, "edited");
  if (withSource && !existsSync(editedDir)) {
    throw new Error(
      `copyleft engine ${id} (${pin.license}) requires patched source at ${editedDir} for Corresponding Source; run tools/adapted.sh check adapted/${id} first (or pass --no-source for local smoke tests)`,
    );
  }

  const outBase = resolve(opts.out ?? join(root, "tmp/dist"));
  const outDir = join(outBase, id);
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });

  const packaged: string[] = [];
  const wasmName = `${id}.wasm`;
  const metaName = `${id}.meta.json`;
  const licenseName = `${id}-LICENSE.txt`;

  copyFileSync(wasmSrc, join(outDir, wasmName));
  packaged.push(wasmName);

  writeFileSync(join(outDir, metaName), metaJson);
  packaged.push(metaName);

  writeFileSync(join(outDir, licenseName), fullLicenseText);
  packaged.push(licenseName);

  // Corresponding Source for GPL/LGPL/AGPL engines: the edited tree, the folder, the helper, the scripts and
  // toolchain pins that give build.sh its environment, and every dependency or net fetch.sh left in workDir.
  if (withSource) {
    const stageRoot = join(outBase, `.stage-${id}`);
    const stageDir = join(stageRoot, `${id}-source`);
    if (existsSync(stageRoot)) {
      makeWritable(stageRoot);
      rmSync(stageRoot, { recursive: true, force: true });
    }
    try {
      mkdirSync(stageDir, { recursive: true });
      cpSync(editedDir, join(stageDir, "src"), {
        recursive: true,
        filter: (p) => {
          const name = basename(p);
          return name !== ".git" && name !== "target" && !name.endsWith(".wasm") && !isPrebuilt(p);
        },
      });
      // module-speed.json is a measurement, not source, and a re-measure must not change the archive
      cpSync(absFolder, join(stageDir, "adapted", id), {
        recursive: true,
        filter: (p) => basename(p) !== MODULE_SPEED_FILE,
      });
      cpSync(join(root, "helper"), join(stageDir, "helper"), { recursive: true });
      for (const tool of REQUIRED_TOOLS) {
        cpSync(join(root, "tools", tool), join(stageDir, "tools", tool));
      }
      for (const tool of OPTIONAL_TOOLS) {
        const src = join(root, "tools", tool);
        if (existsSync(src)) cpSync(src, join(stageDir, "tools", tool));
      }
      // Copy fetched caches and assets from workDir (cargo without registry/src, simde, gomod, fetched/, nets, etc.)
      // while skipping build outputs, transient caches, and prebuilt binaries.
      if (existsSync(workDir)) {
        const entries = readdirSync(workDir, { withFileTypes: true }).sort((a, b) =>
          a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
        );
        for (const entry of entries) {
          if (isExcludedWorkEntry(entry.name)) continue;
          const rawSrc = join(workDir, entry.name);
          const src = entry.isSymbolicLink() ? realpathSync(rawSrc) : rawSrc;
          const dest = join(stageDir, entry.name);
          if (entry.name === "cargo") {
            // Cargo's unpacked registry/src is left out: an offline build unpacks it again from registry/cache.
            const unpacked = join(src, "registry", "src");
            cpSync(src, dest, {
              recursive: true,
              filter: (p) => p !== unpacked && !basename(p).endsWith(".part") && !isPrebuilt(p),
            });
          } else if (lstatSync(src).isDirectory()) {
            cpSync(src, dest, {
              recursive: true,
              filter: (p) => {
                const name = basename(p);
                return name !== ".git" && !name.endsWith(".part") && !name.endsWith(".wasm") && !isPrebuilt(p);
              },
            });
          } else if (!isPrebuilt(src)) {
            cpSync(src, dest);
          }
        }
      }
      // When SIMDe came from a shared directory outside workDir, include it so Corresponding Source rebuilds offline.
      if (simde.simdeDir && !existsSync(join(stageDir, "simde"))) {
        cpSync(simde.simdeDir, join(stageDir, "simde"), {
          recursive: true,
          filter: (p) => basename(p) !== ".git" && !isPrebuilt(p),
        });
      }
      writeFileSync(join(stageDir, "LICENSE.txt"), fullLicenseText);
      const sourceName = `${id}-source.tar.gz`;
      const sourceEpoch = resolveSourceEpoch(workDir, treeDir);
      execFileSync(
        "tar",
        [
          "--sort=name",
          `--mtime=@${sourceEpoch}`,
          "--owner=0",
          "--group=0",
          "--numeric-owner",
          "-I",
          "gzip -n",
          "-cf",
          join(outDir, sourceName),
          "-C",
          stageRoot,
          `${id}-source`,
        ],
        { stdio: ["ignore", "pipe", "inherit"] },
      );
      packaged.push(sourceName);
    } finally {
      if (existsSync(stageRoot)) {
        makeWritable(stageRoot);
        rmSync(stageRoot, { recursive: true, force: true });
      }
    }
  }

  const sums = packaged.map((name) => `${sha256(join(outDir, name))}  ${name}`).join("\n") + "\n";
  writeFileSync(join(outDir, "SHA256SUMS"), sums);

  return { outDir, packaged, sums };
}

function usage(): never {
  console.error(
    "usage: bun tools/package.ts <adapted/folder> [--wasm <path>] [--tree <dir>] [--license-file <path>] [--out <dir>] [--no-source] [--tag <tag>]",
  );
  process.exit(2);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const valueFlags = new Set(["--wasm", "--tree", "--license-file", "--out", "--tag"]);
  const opt = (flag: string): string | undefined => {
    const idx = args.indexOf(flag);
    if (idx < 0) return undefined;
    const val = args[idx + 1];
    if (!val || val.startsWith("--")) {
      console.error(`${flag} requires a value`);
      process.exit(2);
    }
    return val;
  };
  const noSource = args.includes("--no-source");
  const folder = args.find((a, i) => !a.startsWith("--") && !valueFlags.has(args[i - 1] ?? ""));
  if (!folder) usage();

  const { outDir, sums } = packageEngine({
    folder,
    wasm: opt("--wasm"),
    tree: opt("--tree"),
    licenseFile: opt("--license-file"),
    out: opt("--out"),
    noSource,
    tag: opt("--tag"),
  });
  process.stdout.write(`${outDir}\n${sums}`);
}
