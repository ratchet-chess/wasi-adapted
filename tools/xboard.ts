// SPDX-License-Identifier: MIT
// Copyright (c) 2026 the uci-over-wasi contributors. The license's text is in LICENSE.
/**
 * What tools/positions.ts --xboard sends a native XBoard engine and reads back: the lines helper/uci_xboard.c sends
 * for the same UCI lines, and the engine's move as a UCI move (coordinates, long algebraic, castling, or SAN).
 */

export interface Board {
  /** 64 squares (rank 0..7 * 8 + file 0..7): '.' empty, PNBRQK white, pnbrqk black */
  sq: string[];
  white: boolean;
  /** bits: 1=K, 2=Q, 4=k, 8=q */
  castle: number;
  /** en passant target square 0..63, or -1 */
  ep: number;
}

const isWhitePc = (c: string): boolean => c >= "A" && c <= "Z";
const isBlackPc = (c: string): boolean => c >= "a" && c <= "z";
const isOwnPc = (c: string, white: boolean): boolean => (white ? isWhitePc(c) : isBlackPc(c));
const isOppPc = (c: string, white: boolean): boolean => (white ? isBlackPc(c) : isWhitePc(c));

export function boardFromFen(fen: string): Board {
  const sq = new Array<string>(64).fill(".");
  const parts = fen.trim().split(/\s+/);
  let r = 7, f = 0;
  for (const ch of parts[0] ?? "") {
    if (ch === "/") {
      r--;
      f = 0;
    } else if (ch >= "1" && ch <= "8") {
      f += Number(ch);
    } else if (r >= 0 && r < 8 && f >= 0 && f < 8) {
      sq[r * 8 + f] = ch;
      f++;
    }
  }
  const white = (parts[1] ?? "w").toLowerCase() !== "b";
  let castle = 0;
  const cstr = parts[2] ?? "-";
  if (cstr.includes("K")) castle |= 1;
  if (cstr.includes("Q")) castle |= 2;
  if (cstr.includes("k")) castle |= 4;
  if (cstr.includes("q")) castle |= 8;
  const epStr = parts[3] ?? "-";
  const ep = /^[a-h][1-8]$/.test(epStr) ? (epStr.charCodeAt(1) - 49) * 8 + (epStr.charCodeAt(0) - 97) : -1;
  return { sq, white, castle, ep };
}

export function boardStartpos(): Board {
  return boardFromFen("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1");
}

function boardAttacked(b: Board, sq: number, byWhite: boolean): boolean {
  const r = Math.floor(sq / 8), f = sq % 8;
  const pr = byWhite ? r - 1 : r + 1;
  const pawn = byWhite ? "P" : "p";
  if (pr >= 0 && pr < 8) {
    if (f > 0 && b.sq[pr * 8 + f - 1] === pawn) return true;
    if (f < 7 && b.sq[pr * 8 + f + 1] === pawn) return true;
  }
  const knight = byWhite ? "N" : "n";
  for (const [dr, df] of [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]]) {
    const nr = r + dr!, nf = f + df!;
    if (nr >= 0 && nr < 8 && nf >= 0 && nf < 8 && b.sq[nr * 8 + nf] === knight) return true;
  }
  const king = byWhite ? "K" : "k";
  for (let dr = -1; dr <= 1; dr++) {
    for (let df = -1; df <= 1; df++) {
      if (!dr && !df) continue;
      const nr = r + dr, nf = f + df;
      if (nr >= 0 && nr < 8 && nf >= 0 && nf < 8 && b.sq[nr * 8 + nf] === king) return true;
    }
  }
  const rook = byWhite ? "R" : "r", queen = byWhite ? "Q" : "q", bishop = byWhite ? "B" : "b";
  for (const [dr, df] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
    for (let nr = r + dr!, nf = f + df!; nr >= 0 && nr < 8 && nf >= 0 && nf < 8; nr += dr!, nf += df!) {
      const c = b.sq[nr * 8 + nf]!;
      if (c !== ".") {
        if (c === rook || c === queen) return true;
        break;
      }
    }
  }
  for (const [dr, df] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
    for (let nr = r + dr!, nf = f + df!; nr >= 0 && nr < 8 && nf >= 0 && nf < 8; nr += dr!, nf += df!) {
      const c = b.sq[nr * 8 + nf]!;
      if (c !== ".") {
        if (c === bishop || c === queen) return true;
        break;
      }
    }
  }
  return false;
}

function boardApply(b: Board, from: number, to: number, promo: string): void {
  let pc = b.sq[from]!;
  const t = pc.toUpperCase();
  const fr = Math.floor(from / 8), ff = from % 8, tr = Math.floor(to / 8), tf = to % 8;
  const oldEp = b.ep;
  b.ep = -1;
  b.sq[from] = ".";
  if (t === "P" && ff !== tf && to === oldEp && b.sq[to] === ".") b.sq[fr * 8 + tf] = ".";
  if (t === "P" && Math.abs(tr - fr) === 2) b.ep = ((fr + tr) / 2) * 8 + ff;
  if (t === "K" && Math.abs(tf - ff) === 2) {
    if (tf === 6) {
      b.sq[fr * 8 + 5] = b.sq[fr * 8 + 7]!;
      b.sq[fr * 8 + 7] = ".";
    } else if (tf === 2) {
      b.sq[fr * 8 + 3] = b.sq[fr * 8 + 0]!;
      b.sq[fr * 8 + 0] = ".";
    }
  }
  if (promo) pc = b.white ? promo.toUpperCase() : promo.toLowerCase();
  b.sq[to] = pc;
  if (from === 4 || to === 4) b.castle &= ~(1 | 2);
  if (from === 7 || to === 7) b.castle &= ~1;
  if (from === 0 || to === 0) b.castle &= ~2;
  if (from === 60 || to === 60) b.castle &= ~(4 | 8);
  if (from === 63 || to === 63) b.castle &= ~4;
  if (from === 56 || to === 56) b.castle &= ~8;
  b.white = !b.white;
}

function boardPseudoLegal(b: Board, from: number, to: number, promo: string): boolean {
  if (from < 0 || from >= 64 || to < 0 || to >= 64 || from === to) return false;
  const pc = b.sq[from]!, dst = b.sq[to]!;
  if (!isOwnPc(pc, b.white) || isOwnPc(dst, b.white)) return false;
  const t = pc.toUpperCase();
  const fr = Math.floor(from / 8), ff = from % 8, tr = Math.floor(to / 8), tf = to % 8;
  const dr = tr - fr, df = tf - ff, adr = Math.abs(dr), adf = Math.abs(df);
  if (t !== "P" && promo) return false;
  if (t === "P") {
    const dir = b.white ? 1 : -1;
    const startR = b.white ? 1 : 6;
    const promR = b.white ? 7 : 0;
    if ((promo !== "") !== (tr === promR)) return false;
    if (df === 0 && dr === dir && dst === ".") return true;
    if (df === 0 && fr === startR && dr === 2 * dir && dst === "." && b.sq[(fr + dir) * 8 + ff] === ".") return true;
    if (adf === 1 && dr === dir && (isOppPc(dst, b.white) || to === b.ep)) return true;
    return false;
  }
  if (t === "N") return (adr === 1 && adf === 2) || (adr === 2 && adf === 1);
  if (t === "K") {
    if (adr <= 1 && adf <= 1) return true;
    const home = b.white ? 0 : 7;
    if (fr === home && ff === 4 && dr === 0 && adf === 2) {
      const rook = b.white ? "R" : "r";
      if (tf === 6) {
        return Boolean(b.castle & (b.white ? 1 : 4)) &&
          b.sq[home * 8 + 5] === "." && b.sq[home * 8 + 6] === "." && b.sq[home * 8 + 7] === rook &&
          !boardAttacked(b, home * 8 + 4, !b.white) && !boardAttacked(b, home * 8 + 5, !b.white) &&
          !boardAttacked(b, home * 8 + 6, !b.white);
      }
      if (tf === 2) {
        return Boolean(b.castle & (b.white ? 2 : 8)) &&
          b.sq[home * 8 + 1] === "." && b.sq[home * 8 + 2] === "." && b.sq[home * 8 + 3] === "." &&
          b.sq[home * 8 + 0] === rook &&
          !boardAttacked(b, home * 8 + 4, !b.white) && !boardAttacked(b, home * 8 + 3, !b.white) &&
          !boardAttacked(b, home * 8 + 2, !b.white);
      }
    }
    return false;
  }
  if (t === "B" && adr !== adf) return false;
  if (t === "R" && dr !== 0 && df !== 0) return false;
  if (t === "Q" && dr !== 0 && df !== 0 && adr !== adf) return false;
  const sr = Math.sign(dr), sf = Math.sign(df);
  for (let nr = fr + sr, nf = ff + sf; nr !== tr || nf !== tf; nr += sr, nf += sf) {
    if (b.sq[nr * 8 + nf] !== ".") return false;
  }
  return true;
}

function boardIsLegal(b: Board, from: number, to: number, promo: string): boolean {
  if (!boardPseudoLegal(b, from, to, promo)) return false;
  const tmp: Board = { sq: [...b.sq], white: b.white, castle: b.castle, ep: b.ep };
  boardApply(tmp, from, to, promo);
  const ksq = tmp.sq.indexOf(b.white ? "K" : "k");
  return ksq >= 0 && !boardAttacked(tmp, ksq, !b.white);
}

function parseUciCoords(m: string): { from: number; to: number; promo: string } | undefined {
  const hit = /^([a-h])([1-8])([a-h])([1-8])([qrbnQRBN])?$/.exec(m);
  if (!hit) return undefined;
  return {
    from: (hit[2]!.charCodeAt(0) - 49) * 8 + (hit[1]!.charCodeAt(0) - 97),
    to: (hit[4]!.charCodeAt(0) - 49) * 8 + (hit[3]!.charCodeAt(0) - 97),
    promo: (hit[5] ?? "").toLowerCase(),
  };
}

/** formats a UCI move on `b` as SAN */
export function uciToSan(b: Board, uci: string): string {
  const c = parseUciCoords(uci);
  if (!c || !isOwnPc(b.sq[c.from]!, b.white)) return uci;
  const t = b.sq[c.from]!.toUpperCase();
  const ff = c.from % 8, fr = Math.floor(c.from / 8), tf = c.to % 8, tr = Math.floor(c.to / 8);
  const dst = String.fromCharCode(97 + tf) + String.fromCharCode(49 + tr);
  if (t === "K" && Math.abs(tf - ff) === 2) return tf === 6 ? "O-O" : "O-O-O";
  if (t === "P") {
    const cap = ff !== tf ? String.fromCharCode(97 + ff) + "x" : "";
    const prom = c.promo ? "=" + c.promo.toUpperCase() : "";
    return cap + dst + prom;
  }
  let ambig = false, sameF = false, sameR = false;
  for (let f2 = 0; f2 < 64; f2++) {
    if (f2 === c.from || b.sq[f2] !== b.sq[c.from]) continue;
    if (!boardIsLegal(b, f2, c.to, "")) continue;
    ambig = true;
    if (f2 % 8 === ff) sameF = true;
    if (Math.floor(f2 / 8) === fr) sameR = true;
  }
  const dis = !ambig
    ? ""
    : !sameF
      ? String.fromCharCode(97 + ff)
      : !sameR
        ? String.fromCharCode(49 + fr)
        : String.fromCharCode(97 + ff) + String.fromCharCode(49 + fr);
  return t + dis + (b.sq[c.to] !== "." ? "x" : "") + dst;
}

/**
 * A move of an XBoard engine as a UCI move: coordinates, long algebraic form, castling by the side `white`,
 * or SAN when a `Board` is passed.
 */
export function xboardMove(token: string, sideOrBoard: boolean | Board): string | undefined {
  const white = typeof sideOrBoard === "boolean" ? sideOrBoard : sideOrBoard.white;
  const t = token.replace(/[!?+#]+$/, "").replace(/e\.p\.$/, "");
  const castle = t.replace(/0/g, "O");
  const rank = white ? "1" : "8";
  if (/^O-O$/i.test(castle)) return `e${rank}g${rank}`;
  if (/^O-O-O$/i.test(castle)) return `e${rank}c${rank}`;
  const m = /^[PNBRQK]?([a-h][1-8])[-x:]?([a-h][1-8])[=/]?([QRBNqrbn])?$/.exec(t);
  if (m) return m[1]! + m[2]! + (m[3]?.toLowerCase() ?? "");
  if (typeof sideOrBoard === "boolean") return undefined;

  const b = sideOrBoard;
  const san = /^([PNBRQK])?([a-h])?([1-8])?[-x:]?([a-h])([1-8])(?:[=/]?([QRBNqrbn]))?$/.exec(t);
  if (!san) return undefined;
  const piece = san[1] ?? "P";
  const wantF = san[2] ? san[2].charCodeAt(0) - 97 : -1;
  const wantR = san[3] ? san[3].charCodeAt(0) - 49 : -1;
  const to = (san[5]!.charCodeAt(0) - 49) * 8 + (san[4]!.charCodeAt(0) - 97);
  const promo = (san[6] ?? "").toLowerCase();
  for (let from = 0; from < 64; from++) {
    const c = b.sq[from]!;
    if (!isOwnPc(c, b.white) || c.toUpperCase() !== piece) continue;
    if (wantF >= 0 && from % 8 !== wantF) continue;
    if (wantR >= 0 && Math.floor(from / 8) !== wantR) continue;
    if (!boardIsLegal(b, from, to, promo)) continue;
    return String.fromCharCode(97 + (from % 8)) + String.fromCharCode(49 + Math.floor(from / 8)) + san[4] + san[5] + promo;
  }
  return undefined;
}

export interface XboardLineOpts {
  /** emit protocol-1 `edit` lines for FENs instead of `setboard` */
  edit?: boolean;
  /** format input moves as SAN instead of coordinates */
  san?: boolean;
  /** prefix input moves with `usermove ` */
  usermove?: boolean;
}

/** the XBoard lines the shim sends for `position <position>` and `go depth <depth>`, with root board and side to move */
export function xboardLines(
  position: string,
  depthCommand: "sd" | "depth",
  depth: string,
  opts: XboardLineOpts = {},
): { lines: string[]; white: boolean; board: Board } {
  const { lines, board } = xboardSetup(position, opts);
  lines.push("level 0 1440 0", "time 8640000", "otim 8640000", `sd ${depth}`);
  // the shim gives `depth N` after an engine refuses `sd N`
  if (depthCommand === "depth") lines.push(`depth ${depth}`);
  lines.push("go");
  return { lines, white: board.white, board };
}

/** the lines of xboardLines up to the clock and the search: the engine's setup for `position <position>` alone */
export function xboardSetupLines(position: string, opts: XboardLineOpts = {}): string[] {
  return xboardSetup(position, opts).lines;
}

function xboardSetup(position: string, opts: XboardLineOpts): { lines: string[]; board: Board } {
  const lines = ["xboard", "protover 2", "easy", "post", "new", "force"];
  const words = position.split(/\s+/);
  let board = boardStartpos();
  let i = 1;
  if (words[0] === "fen") {
    const fen = [];
    while (i < words.length && words[i] !== "moves" && fen.length < 6) fen.push(words[i++]);
    const fenStr = fen.join(" ");
    board = boardFromFen(fenStr);
    if (opts.edit) {
      if (!board.white) {
        const m = opts.san ? "a3" : "a2a3";
        lines.push(opts.usermove ? `usermove ${m}` : m);
      }
      lines.push("edit", "#");
      for (let sq = 0; sq < 64; sq++) {
        if (isWhitePc(board.sq[sq]!)) {
          lines.push(`${board.sq[sq]}${String.fromCharCode(97 + (sq % 8))}${Math.floor(sq / 8) + 1}`);
        }
      }
      lines.push("c");
      for (let sq = 0; sq < 64; sq++) {
        if (isBlackPc(board.sq[sq]!)) {
          lines.push(`${board.sq[sq]!.toUpperCase()}${String.fromCharCode(97 + (sq % 8))}${Math.floor(sq / 8) + 1}`);
        }
      }
      lines.push(".");
    } else {
      lines.push(`setboard ${fenStr}`);
    }
  }
  if (words[i] === "moves") {
    for (const m of words.slice(i + 1)) {
      const out = opts.san ? uciToSan(board, m) : m;
      lines.push(opts.usermove ? `usermove ${out}` : out);
      const coords = parseUciCoords(m);
      if (coords) boardApply(board, coords.from, coords.to, coords.promo);
    }
  }
  return { lines, board };
}
