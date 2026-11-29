// SPDX-License-Identifier: MIT
// Copyright (c) 2026 the uci-over-wasi contributors. The license's text is in LICENSE.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { xboardLines, xboardMove } from "../tools/xboard.ts";

describe("xboardMove", () => {
  it("reads coordinates and long algebraic moves", () => {
    assert.equal(xboardMove("e2e4", true), "e2e4");
    assert.equal(xboardMove("Ng1-f3", true), "g1f3");
    assert.equal(xboardMove("Bc8xg4", false), "c8g4");
    assert.equal(xboardMove("e7e8q", true), "e7e8q");
    assert.equal(xboardMove("Pe7-e8Q", true), "e7e8q");
    assert.equal(xboardMove("e2-e1=N+", false), "e2e1n");
  });
  it("reads castling for the side that plays it", () => {
    assert.equal(xboardMove("o-o", true), "e1g1");
    assert.equal(xboardMove("O-O-O", false), "e8c8");
    assert.equal(xboardMove("0-0", false), "e8g8");
  });
  it("refuses SAN", () => {
    assert.equal(xboardMove("Nf3", true), undefined);
    assert.equal(xboardMove("exd5", true), undefined);
  });
});

describe("xboardLines", () => {
  it("sends the moves and a protocol 1 engine's depth, with the side to move", () => {
    const { lines, white } = xboardLines("startpos moves e2e4 e7e5 g1f3", "depth", "6");
    assert.deepEqual(lines, ["xboard", "protover 2", "sd 99", "easy", "post", "new", "force", "e2e4", "e7e5", "g1f3",
      "level 0 1440 0", "time 8640000", "otim 8640000", "depth 6", "go"]);
    assert.equal(white, false);
  });
  it("sets a FEN by setboard, and its side to move", () => {
    const { lines, white } = xboardLines("fen 7k/8/6K1/8/8/8/8/R7 b - - 0 1 moves h8g8", "sd", "4");
    assert.ok(lines.includes("setboard 7k/8/6K1/8/8/8/8/R7 b - - 0 1"));
    assert.ok(!lines.includes("sd 99"));
    assert.equal(lines.at(-2), "sd 4");
    assert.equal(white, true);
  });
});
