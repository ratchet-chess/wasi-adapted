// SPDX-License-Identifier: MIT
// Copyright (c) 2026 the uci-over-wasi contributors. The license's text is in LICENSE.
/**
 * What tools/positions.ts --xboard sends a native XBoard engine and reads back: the lines helper/uci_xboard.c sends
 * for the same UCI lines, and the engine's move as a UCI move.
 */

/** a move of an XBoard engine as a UCI move: coordinates, long algebraic form, or castling by the side `white` */
export function xboardMove(token: string, white: boolean): string | undefined {
  const t = token.replace(/[!?+#]+$/, "").replace(/0/g, "O");
  const rank = white ? "1" : "8";
  if (/^O-O$/i.test(t)) return `e${rank}g${rank}`;
  if (/^O-O-O$/i.test(t)) return `e${rank}c${rank}`;
  const m = /^[PNBRQK]?([a-h][1-8])[-x:]?([a-h][1-8])=?([QRBNqrbn])?$/.exec(t);
  return m ? m[1] + m[2] + (m[3]?.toLowerCase() ?? "") : undefined;
}

/** the XBoard lines the shim sends for `position <position>` and `go depth <depth>`, and the side to move at the root */
export function xboardLines(position: string, depthCommand: "sd" | "depth", depth: string): { lines: string[]; white: boolean } {
  const lines = ["xboard", "protover 2"];
  // the shim probes sd on a protocol 1 engine, the one kind that refuses it
  if (depthCommand === "depth") lines.push("sd 99");
  lines.push("easy", "post", "new", "force");
  const words = position.split(/\s+/);
  let white = true, i = 1;
  if (words[0] === "fen") {
    const fen = [];
    while (i < words.length && words[i] !== "moves" && fen.length < 6) fen.push(words[i++]);
    white = fen[1] !== "b";
    lines.push(`setboard ${fen.join(" ")}`);
  }
  if (words[i] === "moves") {
    for (const m of words.slice(i + 1)) {
      lines.push(m);
      white = !white;
    }
  }
  lines.push("level 0 1440 0", "time 8640000", "otim 8640000", `${depthCommand} ${depth}`, "go");
  return { lines, white };
}
