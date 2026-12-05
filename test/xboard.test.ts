// SPDX-License-Identifier: MIT
// Copyright (c) 2026 the uci-over-wasi contributors. The license's text is in LICENSE.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { boardFromFen, boardStartpos, uciToSan, xboardLines, xboardMove, xboardSetupLines } from "../tools/xboard.ts";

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
  it("refuses SAN without a board, and resolves SAN with a board", () => {
    assert.equal(xboardMove("Nf3", true), undefined);
    assert.equal(xboardMove("exd5", true), undefined);
    const start = boardStartpos();
    assert.equal(xboardMove("Nf3", start), "g1f3");
    assert.equal(xboardMove("e4", start), "e2e4");
    const pos = boardFromFen("rnbq1bk1/2p1Pppp/8/3Pp3/8/5N2/PPP2PPP/RNBQKB1R w KQ e6 0 1");
    assert.equal(xboardMove("dxe6", pos), "d5e6");
    assert.equal(xboardMove("Nbd2", pos), "b1d2");
    assert.equal(xboardMove("e8=Q+", pos), "e7e8q");
  });
});

describe("uciToSan", () => {
  it("formats standard, disambiguated, castling, en passant, and promotion moves", () => {
    const start = boardStartpos();
    assert.equal(uciToSan(start, "e2e4"), "e4");
    assert.equal(uciToSan(start, "g1f3"), "Nf3");
    const pos = boardFromFen("R6k/4P3/8/3Pp3/8/8/8/R3K2R w KQ e6 0 1");
    assert.equal(uciToSan(pos, "a1a4"), "R1a4");
    assert.equal(uciToSan(pos, "e1g1"), "O-O");
    assert.equal(uciToSan(pos, "d5e6"), "dxe6");
    assert.equal(uciToSan(pos, "e7e8q"), "e8=Q");
  });
});

describe("xboardLines", () => {
  it("sends the moves and a protocol 1 engine's depth, with the side to move", () => {
    const { lines, white } = xboardLines("startpos moves e2e4 e7e5 g1f3", "depth", "6");
    assert.deepEqual(lines, ["xboard", "protover 2", "easy", "post", "new", "force", "e2e4", "e7e5", "g1f3",
      "level 0 1440 0", "time 8640000", "otim 8640000", "sd 6", "depth 6", "go"]);
    assert.equal(white, false);
  });
  it("sets a FEN by setboard, and its side to move", () => {
    const { lines, white } = xboardLines("fen 7k/8/6K1/8/8/8/8/R7 b - - 0 1 moves h8g8", "sd", "4");
    assert.ok(lines.includes("setboard 7k/8/6K1/8/8/8/8/R7 b - - 0 1"));
    assert.ok(!lines.includes("depth 4"));
    assert.equal(lines.at(-2), "sd 4");
    assert.equal(white, true);
  });
  it("supports edit mode, SAN input, and usermove prefix", () => {
    const { lines, white, board } = xboardLines(
      "fen 7k/8/8/8/8/8/8/K7 b - - 0 1 moves h8g8",
      "sd",
      "4",
      { edit: true, san: true, usermove: true },
    );
    assert.ok(lines.includes("usermove a3"));
    const editIdx = lines.indexOf("edit");
    assert.ok(editIdx > 0);
    assert.deepEqual(lines.slice(editIdx, editIdx + 6), ["edit", "#", "Ka1", "c", "Kh8", "."]);
    assert.equal(lines[editIdx + 6], "usermove Kg8");
    assert.equal(white, true);
    assert.equal(xboardMove("Ka2", board), "a1a2");
  });
});

describe("xboardSetupLines", () => {
  it("is xboardLines up to the clock, for each line form", () => {
    for (const [position, opts] of [
      ["startpos moves e2e4 e7e5", {}],
      ["fen 7k/8/6K1/8/8/8/8/R7 b - - 0 1 moves h8g8", {}],
      ["fen 7k/8/8/8/8/8/8/K7 b - - 0 1 moves h8g8", { edit: true, san: true, usermove: true }],
    ] as const) {
      const setup = xboardSetupLines(position, opts);
      const { lines } = xboardLines(position, "sd", "4", opts);
      assert.deepEqual(lines.slice(0, setup.length), setup);
      assert.equal(lines[setup.length], "level 0 1440 0");
    }
  });
});
