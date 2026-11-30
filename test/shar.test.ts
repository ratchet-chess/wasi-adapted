// SPDX-License-Identifier: MIT
// Copyright (c) 2026 the uci-over-wasi contributors. The license's text is in LICENSE.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { extractShar, parseMbox, sharsFromMbox } from "../tools/shar.ts";

const part = (issue: string, date: string, body: string) =>
  `From -1\nFrom: someone\nSubject: ${issue}:  game - a game, Part01/01\nDate: ${date}\n\n${body}\n`;

const shar1 = [
  "#! /bin/sh",
  "# This is a shell archive.",
  "if test -f README -a \"${1}\" != \"-c\" ; then ",
  "  echo shar: Will not over-write existing file \\\"README\\\"",
  "else",
  "echo shar: Extracting \\\"README\\\" \\(6 characters\\)",
  "sed \"s/^X//\" >README <<'END_OF_README'",
  "Xhello",
  "END_OF_README",
  "if test 6 -ne `wc -c <README`; then",
  "    echo shar: \\\"README\\\" unpacked with wrong size!",
  "fi",
  "fi",
  "exit 0",
].join("\n");

const shar2 = [
  "#! /bin/sh",
  "sed 's/^X//' >src/a.c <<'END_OF_a.c'",
  "Xint a;",
  "X",
  "END_OF_a.c",
  "if test 8 -ne `wc -c <src/a.c`; then",
  "fi",
  "cat >NOTES <<\"EOF\"",
  "plain",
  "EOF",
].join("\n");

describe("parseMbox", () => {
  it("splits messages at From lines and reads their headers", () => {
    const msgs = parseMbox(part("v01i001", "12 Jan 88 20:00:51 GMT", "body one") + "\n" + part("v01i002", "18 Jan 88 16:01:29 GMT", "body two"));
    assert.equal(msgs.length, 2);
    assert.equal(msgs[0]!.headers.get("subject"), "v01i001:  game - a game, Part01/01");
    assert.equal(msgs[1]!.body.trim(), "body two");
  });
});

describe("extractShar", () => {
  it("reads sed and cat here-documents as files, without running the script", () => {
    assert.deepEqual(extractShar(shar1), [{ name: "README", content: "hello\n" }]);
    assert.deepEqual(extractShar(shar2), [
      { name: "src/a.c", content: "int a;\n\n" },
      { name: "NOTES", content: "plain\n" },
    ]);
  });

  it("refuses a file whose size differs from its shar's count", () => {
    assert.throws(() => extractShar(shar1.replace("test 6 -ne", "test 7 -ne")), /has 6 bytes, its shar says 7/);
  });

  it("refuses a name that leaves the tree", () => {
    assert.throws(() => extractShar("sed \"s/^X//\" >../evil <<'E'\nXx\nE"), /leaves the tree/);
    assert.throws(() => extractShar("sed \"s/^X//\" >/etc/evil <<'E'\nXx\nE"), /leaves the tree/);
  });

  it("refuses a here-document with no end line", () => {
    assert.throws(() => extractShar("sed \"s/^X//\" >README <<'END'\nXhello"), /no end line/);
  });
});

describe("sharsFromMbox", () => {
  const mbox = part("v01i001", "12 Jan 88 20:00:51 GMT", shar1) + "\n" + part("v01i002", "18 Jan 88 16:01:29 GMT", shar2);

  it("takes the named issues in order and dates them by the newest", () => {
    const { files, date } = sharsFromMbox(mbox, ["v01i001", "v01i002"]);
    assert.deepEqual(files.map((f) => f.name), ["README", "src/a.c", "NOTES"]);
    assert.equal(date, Date.UTC(1988, 0, 18, 16, 1, 29) / 1000);
  });

  it("refuses a missing issue, an issue two messages claim, and two parts that write one file", () => {
    assert.throws(() => sharsFromMbox(mbox, ["v01i003"]), /no issue v01i003/);
    assert.throws(() => sharsFromMbox(mbox, ["<1@x>"]), /not an issue/);
    const twice = mbox + "\n" + part("v01i001", "13 Jan 88 20:00:51 GMT", shar1);
    assert.throws(() => sharsFromMbox(twice, ["v01i001"]), /2 messages claim issue v01i001/);
    assert.throws(() => sharsFromMbox(mbox, ["v01i001", "v01i001"]), /two shar parts write README/);
  });
});
