// SPDX-License-Identifier: MIT
// Copyright (c) 2026 the uci-over-wasi contributors. The license's text is in LICENSE.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { archiveSource, buildAdaptedMeta, buildMetaBundle, MODULE_SPEED_FILE, parsePin, type PinFields } from "../tools/meta.ts";

function withTempFolder(fn: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), "wasi-adapted-meta-"));
  try {
    fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const VALID_PIN = [
  'url="https://github.com/example/engine"',
  "commit=0123456789abcdef0123456789abcdef01234567",
  "license=MIT",
  "compare=bench",
  "nodes=123456",
  "module=engine.wasm",
].join("\n");

function validMeta(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    name: "Engine",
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
    ...overrides,
  };
}

describe("parsePin", () => {
  it("parses valid pins and strips only matching quotes", () => {
    withTempFolder((dir) => {
      const p = join(dir, "pin");
      writeFileSync(p, `${VALID_PIN}\ngo="depth 8'\n`);
      const parsed = parsePin(p);
      assert.equal(parsed.url, "https://github.com/example/engine");
      assert.equal(parsed.nodes, "123456");
    });
  });

  it("rejects missing required fields and non-numeric bench nodes", () => {
    withTempFolder((dir) => {
      const p = join(dir, "pin");
      writeFileSync(p, "url=https://github.com/example/engine\ncommit=abc\n");
      assert.throws(() => parsePin(p), /missing license/);

      writeFileSync(p, VALID_PIN.replace("nodes=123456", "nodes=abc"));
      assert.throws(() => parsePin(p), /numeric nodes/);
    });
  });
});

describe("parsePin for an archive", () => {
  const ARCHIVE_PIN = VALID_PIN.replace(
    /url=.*\ncommit=.*/,
    `url=https://example.org/engine-1.0.tar.gz\nsha256=${"ab".repeat(32)}`,
  );

  it("takes sha256 in place of commit, and exactly one of them", () => {
    withTempFolder((dir) => {
      const p = join(dir, "pin");
      writeFileSync(p, ARCHIVE_PIN);
      const parsed = parsePin(p);
      assert.equal(parsed.sha256, "ab".repeat(32));
      assert.equal(parsed.commit, undefined);

      writeFileSync(p, `${ARCHIVE_PIN}\ncommit=abc`);
      assert.throws(() => parsePin(p), /set commit, or sha256/);
      writeFileSync(p, ARCHIVE_PIN.replace(/sha256=.*/, ""));
      assert.throws(() => parsePin(p), /set commit, or sha256/);
      writeFileSync(p, ARCHIVE_PIN.replace(/sha256=.*/, "sha256=abc"));
      assert.throws(() => parsePin(p), /64 hex digits/);
    });
  });

  it("cites the archive and its sha256 as the upstream source", () => {
    withTempFolder((dir) => {
      writeFileSync(join(dir, "pin"), ARCHIVE_PIN);
      writeFileSync(join(dir, "meta.json"), JSON.stringify(validMeta()));
      const { meta } = buildAdaptedMeta(dir, dir);
      const upstream = meta.sources[0];
      assert.equal(upstream.role, "archive");
      assert.equal(upstream.url, "https://example.org/engine-1.0.tar.gz");
      assert.equal(upstream.sha256, "ab".repeat(32));
      assert.equal(upstream.commit, undefined);
      assert.match(meta.fidelity?.referenceOf ?? "", /release archive \(sha256 abababababab\)/);
    });
  });
});

describe("archiveSource", () => {
  const pin = (url: string, extra: Partial<PinFields> = {}): PinFields => ({
    url,
    sha256: "ab".repeat(32),
    license: "MIT",
    compare: "positions",
    module: "engine.wasm",
    ...extra,
  });

  it("names a Wayback capture's site, file and date", () => {
    const s = archiveSource(pin("https://web.archive.org/web/20020206050500id_/http://gully.borriss.com/g2.tgz"), "C");
    assert.equal(s.label, "g2.tgz from gully.borriss.com");
    assert.match(s.note, /the C source, as the Wayback Machine captured it on 2002-02-06$/);
  });

  it("names a Debian snapshot's date", () => {
    const s = archiveSource(
      pin("https://snapshot.debian.org/archive/debian/20080218T000000Z/pool/main/d/dreamchess/dreamchess_0.2.0.orig.tar.gz"),
    );
    assert.equal(s.label, "dreamchess_0.2.0.orig.tar.gz from Debian");
    assert.match(s.note, /snapshot archive held it on 2008-02-18$/);
  });

  it("names a shar pin's newsgroup and issues", () => {
    const s = archiveSource(
      pin("https://archive.org/download/usenet-comp/comp.sources.games.mbox.zip", {
        shar: "v03i038 v03i039",
        mbox: "comp.sources.games.mbox",
      }),
      "C",
    );
    assert.equal(s.label, "comp.sources.games v03i038, v03i039");
    assert.match(s.note, /^Usenet postings of the C source as shell archives/);
  });

  it("names any other archive's file and host", () => {
    assert.equal(archiveSource(pin("https://ftp.gnu.org/gnu/chess/gnuchess-5.07.tar.gz")).label, "gnuchess-5.07.tar.gz from ftp.gnu.org");
  });
});

describe("buildAdaptedMeta's protocol, credits, sources and hardware", () => {
  it("takes the protocol from the pin and credits the archive that kept the source", () => {
    withTempFolder((dir) => {
      writeFileSync(
        join(dir, "pin"),
        `url=https://web.archive.org/web/20060519210948id_/http://www.tgreiner.net:80/amy-0.8.7.tar.gz\nsha256=${"ab".repeat(32)}\nlicense=GPL-2.0-or-later\ncompare=positions\nmodule=amy.wasm\nnative=xboard`,
      );
      writeFileSync(join(dir, "meta.json"), JSON.stringify(validMeta()));
      const { meta } = buildAdaptedMeta(dir, dir);
      assert.equal(meta.protocol, "xboard");
      assert.equal(meta.sources[0].label, "amy-0.8.7.tar.gz from www.tgreiner.net");
      assert.deepEqual(meta.credits?.map((c) => c.name), ["Internet Archive's Wayback Machine"]);
    });
    withTempFolder((dir) => {
      writeFileSync(join(dir, "pin"), VALID_PIN);
      writeFileSync(join(dir, "meta.json"), JSON.stringify(validMeta()));
      const { meta } = buildAdaptedMeta(dir, dir);
      assert.equal(meta.protocol, "uci");
      assert.equal(meta.credits, undefined);
    });
  });

  it("appends the sidecar's sources, credits and hardware, and rejects malformed entries", () => {
    withTempFolder((dir) => {
      writeFileSync(join(dir, "pin"), VALID_PIN);
      const record = { label: "release", url: "https://www.tuhs.org/x.tar.gz", role: "record", sha256: "cd".repeat(32) };
      const hardware = [{ platform: "VAX 8650", speed: "about 500 nodes per second" }];
      const credits = [{ name: "A keeper", role: "kept the tape" }];
      writeFileSync(join(dir, "meta.json"), JSON.stringify(validMeta({ sources: [record], hardware, credits })));
      const { meta } = buildAdaptedMeta(dir, dir);
      assert.deepEqual(meta.sources.at(-1), record);
      assert.deepEqual(meta.hardware, hardware);
      assert.deepEqual(meta.credits?.map((c) => c.name), ["The Unix Heritage Society", "A keeper"]);

      for (const [field, value] of [
        ["sources", [{ ...record, role: "mirror" }]],
        ["hardware", [{ platform: "VAX 8650" }]],
        ["credits", [{ name: "A keeper" }]],
      ] as const) {
        writeFileSync(join(dir, "meta.json"), JSON.stringify(validMeta({ [field]: value })));
        assert.throws(() => buildAdaptedMeta(dir, dir), new RegExp(`invalid ${field} entry`));
      }
    });
  });
});

describe("buildAdaptedMeta's goForms", () => {
  it("emits go forms with {n} or null, and rejects any other", () => {
    withTempFolder((dir) => {
      writeFileSync(join(dir, "pin"), VALID_PIN);
      const goForms = { depth: "depth {n} movetime 1000000", movetime: null };
      writeFileSync(join(dir, "meta.json"), JSON.stringify(validMeta({ goForms })));
      assert.deepEqual(buildAdaptedMeta(dir, dir).meta.goForms, goForms);
      for (const bad of [{}, { depth: "depth 5" }, { ponder: null }, { nodes: 3 }]) {
        writeFileSync(join(dir, "meta.json"), JSON.stringify(validMeta({ goForms: bad })));
        assert.throws(() => buildAdaptedMeta(dir, dir), /goForms/);
      }
    });
  });
});

describe("buildAdaptedMeta's fenFields", () => {
  it("emits 4 or 5, and rejects any other", () => {
    withTempFolder((dir) => {
      writeFileSync(join(dir, "pin"), VALID_PIN);
      writeFileSync(join(dir, "meta.json"), JSON.stringify(validMeta({ fenFields: 4 })));
      assert.equal(buildAdaptedMeta(dir, dir).meta.fenFields, 4);
      for (const bad of [6, 0, "4", null]) {
        writeFileSync(join(dir, "meta.json"), JSON.stringify(validMeta({ fenFields: bad })));
        assert.throws(() => buildAdaptedMeta(dir, dir), /fenFields/);
      }
    });
  });
});

describe("buildAdaptedMeta's knownIssues", () => {
  it("emits a list of sentences, and rejects any other", () => {
    withTempFolder((dir) => {
      writeFileSync(join(dir, "pin"), VALID_PIN);
      const knownIssues = ["It resigns with bestmove 0000."];
      writeFileSync(join(dir, "meta.json"), JSON.stringify(validMeta({ knownIssues })));
      assert.deepEqual(buildAdaptedMeta(dir, dir).meta.knownIssues, knownIssues);
      for (const bad of [[], "It resigns.", [""], [3]]) {
        writeFileSync(join(dir, "meta.json"), JSON.stringify(validMeta({ knownIssues: bad })));
        assert.throws(() => buildAdaptedMeta(dir, dir), /knownIssues/);
      }
    });
  });
});

describe("buildAdaptedMeta", () => {
  it("builds valid EngineMeta and rejects invalid sidecars or private path leaks", () => {
    withTempFolder((dir) => {
      writeFileSync(join(dir, "pin"), VALID_PIN);
      writeFileSync(join(dir, "meta.json"), JSON.stringify(validMeta()));
      const { meta } = buildAdaptedMeta(dir, dir);
      assert.equal(meta.kind, "adapted");
      assert.equal(meta.name, "Engine");
      assert.equal(meta.version, "1.0");
      assert.equal(meta.fidelity?.status, "exact");
      assert.match(meta.fidelity?.headline ?? "", /123,456/);

      writeFileSync(join(dir, "meta.json"), JSON.stringify(validMeta({ name: "" })));
      assert.throws(() => buildAdaptedMeta(dir, dir), /missing name/);

      writeFileSync(join(dir, "meta.json"), JSON.stringify(validMeta({ extra: 1 })));
      assert.throws(() => buildAdaptedMeta(dir, dir), /unknown field/);

      writeFileSync(join(dir, "meta.json"), JSON.stringify(validMeta({ year: 2023 })));
      assert.throws(() => buildAdaptedMeta(dir, dir), /does not match date/);

      writeFileSync(join(dir, "meta.json"), JSON.stringify(validMeta({ historical: true, eval: "hce" })));
      const withFlags = buildAdaptedMeta(dir, dir).meta;
      assert.equal(withFlags.historical, true);
      assert.equal(withFlags.eval, "hce");

      writeFileSync(join(dir, "meta.json"), JSON.stringify(validMeta({ historical: "yes" })));
      assert.throws(() => buildAdaptedMeta(dir, dir), /historical must be a boolean/);

      writeFileSync(join(dir, "meta.json"), JSON.stringify(validMeta({ eval: "mcts" })));
      assert.throws(() => buildAdaptedMeta(dir, dir), /eval must be one of/);

      writeFileSync(join(dir, "meta.json"), JSON.stringify(validMeta({ blurb: "from <artifacts>/notes" })));
      assert.throws(() => buildAdaptedMeta(dir, dir), /private path/);
    });
  });

  it("builds a combined MetaBundle linking each engine to its latest release tag", () => {
    withTempFolder((dir) => {
      const a = join(dir, "adapted", "alpha-1.0");
      const b = join(dir, "adapted", "beta-2.0");
      mkdirSync(a, { recursive: true });
      mkdirSync(b, { recursive: true });
      writeFileSync(join(a, "pin"), VALID_PIN);
      writeFileSync(join(a, "meta.json"), JSON.stringify(validMeta({ name: "Alpha", eval: "hce", historical: true })));
      writeFileSync(join(b, "pin"), VALID_PIN);
      writeFileSync(join(b, "meta.json"), JSON.stringify(validMeta({ name: "Beta", eval: "nnue" })));

      const { bundle, count } = buildMetaBundle(dir, ["alpha-1.0", "alpha-1.0-r2", "beta-2.0"]);
      assert.equal(count, 2);
      assert.equal(bundle.format, 1);
      assert.deepEqual(Object.keys(bundle.engines), ["alpha-1.0", "beta-2.0"]);
      assert.equal(bundle.engines["alpha-1.0"]?.historical, true);
      assert.equal(bundle.engines["alpha-1.0"]?.eval, "hce");
      assert.match(bundle.engines["alpha-1.0"]?.sources[1]?.url ?? "", /\/tree\/alpha-1\.0-r2\/adapted\/alpha-1\.0$/);
      assert.equal(bundle.engines["beta-2.0"]?.historical, undefined);
      assert.equal(bundle.engines["beta-2.0"]?.eval, "nnue");
    });
  });
});

describe("moduleSpeed", () => {
  const speed = {
    percentOfNative: 64,
    nativeMs: 6400,
    moduleMs: 10000,
    timed: "the searches of 24 positions, from go to bestmove",
    baseline: "the comparison build; build.sh sets -march=x86-64",
    runtime: "Bun 1.4.4",
    cpu: "Example CPU",
    date: "2026-12-05",
  };

  it("is absent without the file and copied from it when present", () => {
    withTempFolder((dir) => {
      writeFileSync(join(dir, "pin"), VALID_PIN);
      writeFileSync(join(dir, "meta.json"), JSON.stringify(validMeta()));
      assert.equal(buildAdaptedMeta(dir, dir).meta.moduleSpeed, undefined);
      writeFileSync(join(dir, MODULE_SPEED_FILE), JSON.stringify(speed));
      assert.deepEqual(buildAdaptedMeta(dir, dir).meta.moduleSpeed, speed);
    });
  });

  it("rejects a file of another shape", () => {
    withTempFolder((dir) => {
      writeFileSync(join(dir, "pin"), VALID_PIN);
      writeFileSync(join(dir, "meta.json"), JSON.stringify(validMeta()));
      for (const bad of [{ ...speed, percentOfNative: 64.5 }, { ...speed, extra: 1 }, { ...speed, date: "today" }]) {
        writeFileSync(join(dir, MODULE_SPEED_FILE), JSON.stringify(bad));
        assert.throws(() => buildAdaptedMeta(dir, dir));
      }
    });
  });
});
