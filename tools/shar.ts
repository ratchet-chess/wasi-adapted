// SPDX-License-Identifier: MIT
// Copyright (c) 2026 the uci-over-wasi contributors. The license's text is in LICENSE.
/**
 * Unpacks a release that survives only as Usenet shell archives (shar) inside an mbox, without running them.
 *
 * A shar is a shell script that writes each file through a here-document. This reads the here-documents as text, the
 * way `unshar` would without a shell: each `sed "s/^X//" >name <<'END'` or `cat >name <<'END'` block becomes a file,
 * and a shar's `wc -c` byte count for that file must match. Nothing else in the script is run or read.
 *
 *   bun tools/shar.ts <mbox> <out> <issue>...
 *
 * writes the files of the named postings' shars into <out>, in the order given, and prints the newest of those
 * messages' Date headers as seconds since the epoch, for the tree's commit date. A posting is named by its moderated
 * group's issue, `v03i038`, which opens its Subject header (`Subject: v03i038:  gnuchess ...`); an issue that two
 * messages claim is refused. tools/adapted.sh runs it for a pin that sets `shar`.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";

/** one message of an mbox: its headers by lowercased name, and its body */
export interface MboxMessage {
  headers: Map<string, string>;
  body: string;
}

/** splits an mbox at its `From ` separator lines; a body line that starts with `From ` would be escaped as `>From ` */
export function parseMbox(text: string): MboxMessage[] {
  const messages: MboxMessage[] = [];
  const lines = text.split("\n");
  let start = -1;
  const flush = (end: number) => {
    if (start < 0) return;
    const chunk = lines.slice(start + 1, end);
    const blank = chunk.findIndex((l) => l === "" || l === "\r");
    const headerLines = blank < 0 ? chunk : chunk.slice(0, blank);
    const headers = new Map<string, string>();
    let last = "";
    for (const line of headerLines) {
      if (/^[ \t]/.test(line) && last) {
        headers.set(last, `${headers.get(last)} ${line.trim()}`);
        continue;
      }
      const colon = line.indexOf(":");
      if (colon <= 0) continue;
      last = line.slice(0, colon).toLowerCase();
      if (!headers.has(last)) headers.set(last, line.slice(colon + 1).trim());
    }
    const body = blank < 0 ? "" : chunk.slice(blank + 1).join("\n");
    messages.push({ headers, body });
  };
  for (let i = 0; i < lines.length; i++) {
    if (lines[i]!.startsWith("From ") && (i === 0 || lines[i - 1] === "" || lines[i - 1] === "\r")) {
      flush(i);
      start = i;
    }
  }
  flush(lines.length);
  return messages;
}

/** one file a shar writes */
export interface SharFile {
  name: string;
  content: string;
}

const HEREDOC = /^(sed\s+(['"])s\/\^(.)\/\/\2|cat)\s+(.*)$/;

/** the name and delimiter of a here-document opening line, such as `sed "s/^X//" >README <<'END_OF_README'` */
function heredocOpening(line: string): { name: string; delimiter: string; strip: string } | undefined {
  const m = HEREDOC.exec(line.trim());
  if (!m) return undefined;
  const strip = m[3] ?? "";
  const rest = m[4]!;
  const out = /(?:^|\s)>\s*(['"]?)([^\s'"<>]+)\1/.exec(rest);
  const doc = /<<\s*(['"]?)([^\s'"<>]+)\1/.exec(rest);
  if (!out || !doc) return undefined;
  return { name: out[2]!, delimiter: doc[2]!, strip };
}

/** a shar's file name as a safe relative path, or an error for an absolute name or one that leaves the tree */
function safeName(name: string): string {
  const n = normalize(name.replace(/^\.\//, ""));
  if (n.startsWith("/") || n === ".." || n.startsWith("../") || n.includes("/../")) {
    throw new Error(`shar file name ${name} leaves the tree`);
  }
  return n;
}

/** the files one shar writes, each checked against the shar's own `wc -c` count where it states one */
export function extractShar(body: string): SharFile[] {
  const lines = body.split("\n");
  const files: SharFile[] = [];
  for (let i = 0; i < lines.length; i++) {
    const open = heredocOpening(lines[i]!);
    if (!open) continue;
    const content: string[] = [];
    let j = i + 1;
    for (; j < lines.length && lines[j] !== open.delimiter; j++) {
      const line = lines[j]!;
      content.push(open.strip && line.startsWith(open.strip) ? line.slice(open.strip.length) : line);
    }
    if (j >= lines.length) throw new Error(`shar file ${open.name} has no end line ${open.delimiter}`);
    const name = safeName(open.name);
    const text = content.length ? `${content.join("\n")}\n` : "";
    const count = /test\s+(\d+)\s+-ne\s+`wc\s+-c\s*<\s*['"]?([^\s'"`]+)['"]?\s*`/.exec(lines[j + 1] ?? "");
    if (count && safeName(count[2]!) === name) {
      const bytes = Buffer.byteLength(text, "latin1");
      if (bytes !== Number(count[1])) throw new Error(`shar file ${name} has ${bytes} bytes, its shar says ${count[1]}`);
    }
    files.push({ name, content: text });
    i = j;
  }
  return files;
}

/** the shar files of the named issues, in the order named, and the newest message's date in epoch seconds */
export function sharsFromMbox(text: string, ids: string[]): { files: SharFile[]; date: number } {
  for (const id of ids) {
    if (!/^v\d+i\d+$/.test(id)) throw new Error(`${id} is not an issue such as v03i038`);
  }
  const byIssue = new Map<string, MboxMessage[]>();
  for (const msg of parseMbox(text)) {
    const issue = /^(v\d+i\d+):/.exec(msg.headers.get("subject") ?? "")?.[1];
    if (issue) byIssue.set(issue, [...(byIssue.get(issue) ?? []), msg]);
  }
  const files: SharFile[] = [];
  let date = 0;
  for (const id of ids) {
    const found = byIssue.get(id) ?? [];
    if (!found.length) throw new Error(`the mbox has no issue ${id}`);
    if (found.length > 1) throw new Error(`${found.length} messages claim issue ${id}`);
    const msg = found[0]!;
    const parts = extractShar(msg.body);
    if (!parts.length) throw new Error(`issue ${id} holds no shar file`);
    files.push(...parts);
    const t = Date.parse(msg.headers.get("date") ?? "");
    if (Number.isNaN(t)) throw new Error(`issue ${id} has no readable Date header`);
    date = Math.max(date, Math.floor(t / 1000));
  }
  const seen = new Set<string>();
  for (const f of files) {
    if (seen.has(f.name)) throw new Error(`two shar parts write ${f.name}`);
    seen.add(f.name);
  }
  return { files, date };
}

if (import.meta.main) {
  const [mbox, out, ...ids] = process.argv.slice(2);
  if (!mbox || !out || !ids.length) {
    console.error("usage: bun tools/shar.ts <mbox> <out> <issue>...");
    process.exit(2);
  }
  // latin1 keeps every byte as one character, so byte counts and file contents survive 8-bit text
  const { files, date } = sharsFromMbox(readFileSync(mbox, "latin1"), ids);
  for (const f of files) {
    const path = join(out, f.name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, f.content, "latin1");
  }
  console.log(date);
}
