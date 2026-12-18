// Badges earned in one game: the opening you played, and tactics you pulled off on the board
// (a fork that won material, a pin, a skewer, a discovered or double check, en passant, an
// under-promotion, special mates...). Each badge can only be earned once (user_badges keeps it).
import { Chess } from "chess.js";
import { openingFromMoves } from "./openingName";

export type EarnedBadge = { id: string; name: string; desc: string; icon: string; kind: "opening" | "tactic" | "progress" };

type Sq = { r: number; f: number }; // r: 0 = rank 8 (board() order), f: 0 = a-file
type P = { type: string; color: "w" | "b" } | null;
const VAL: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
const sqName = (s: Sq) => "abcdefgh"[s.f] + (8 - s.r);
const toSq = (n: string): Sq => ({ f: n.charCodeAt(0) - 97, r: 8 - Number(n[1]) });
const inB = (r: number, f: number) => r >= 0 && r < 8 && f >= 0 && f < 8;

const T = (id: string, name: string, desc: string, icon = "tactics"): EarnedBadge => ({ id: `tactic:${id}`, name, desc, icon, kind: "tactic" });
export const TACTIC_BADGES = {
  fork: T("fork", "Fork", "Attack two pieces at once and win one of them"),
  royalFork: T("royal-fork", "Royal fork", "Fork the king and queen with a knight"),
  pin: T("pin", "Pin", "Pin a piece to its king"),
  skewer: T("skewer", "Skewer", "Check the king and win the piece behind it"),
  discovered: T("discovered-check", "Discovered check", "Move one piece to give check with another"),
  double: T("double-check", "Double check", "Give check with two pieces at once"),
  enPassant: T("en-passant", "En passant", "Capture a pawn en passant"),
  underpromo: T("underpromotion", "Under-promotion", "Promote a pawn to something other than a queen"),
  promote: T("promotion", "New queen", "Promote a pawn to a queen"),
  longCastle: T("long-castle", "Long castle", "Castle queenside"),
  mate: T("checkmate", "Checkmate", "Win a game by checkmate", "badge"),
  smothered: T("smothered-mate", "Smothered mate", "Checkmate with a knight while the king is boxed in by its own pieces", "badge"),
  backRank: T("back-rank-mate", "Back-rank mate", "Checkmate a king trapped on its back rank", "badge"),
  pawnMate: T("pawn-mate", "Pawn mate", "Deliver checkmate with a pawn", "badge"),
  miniature: T("miniature", "Miniature", "Checkmate in 20 moves or fewer", "badge"),
  queenSac: T("queen-sac", "Queen sacrifice", "Give up your queen and still win", "badge"),
};

function attacksFrom(b: P[][], s: Sq): Sq[] {
  const p = b[s.r][s.f]; if (!p) return [];
  const out: Sq[] = [];
  const ray = (dr: number, df: number, slide: boolean) => {
    let r = s.r + dr, f = s.f + df;
    while (inB(r, f)) { out.push({ r, f }); if (!slide || b[r][f]) break; r += dr; f += df; }
  };
  switch (p.type) {
    case "p": { const dr = p.color === "w" ? -1 : 1; for (const df of [-1, 1]) if (inB(s.r + dr, s.f + df)) out.push({ r: s.r + dr, f: s.f + df }); break; }
    case "n": for (const [dr, df] of [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]]) if (inB(s.r + dr, s.f + df)) out.push({ r: s.r + dr, f: s.f + df }); break;
    case "k": for (let dr = -1; dr <= 1; dr++) for (let df = -1; df <= 1; df++) if ((dr || df) && inB(s.r + dr, s.f + df)) out.push({ r: s.r + dr, f: s.f + df }); break;
    default: {
      const dirs = p.type === "b" ? [[1, 1], [1, -1], [-1, 1], [-1, -1]] : p.type === "r" ? [[1, 0], [-1, 0], [0, 1], [0, -1]] : [[1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]];
      for (const [dr, df] of dirs) ray(dr, df, true);
    }
  }
  return out;
}
function findKing(b: P[][], c: "w" | "b"): Sq | null {
  for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) { const p = b[r][f]; if (p && p.type === "k" && p.color === c) return { r, f }; }
  return null;
}
/** Squares of side's pieces that attack target. */
function attackersOf(b: P[][], target: Sq, side: "w" | "b"): Sq[] {
  const out: Sq[] = [];
  for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) {
    const p = b[r][f];
    if (p && p.color === side && attacksFrom(b, { r, f }).some((x) => x.r === target.r && x.f === target.f)) out.push({ r, f });
  }
  return out;
}
/** First two pieces along a ray from s (exclusive). */
function lineFrom(b: P[][], s: Sq, dr: number, df: number): { sq: Sq; p: NonNullable<P> }[] {
  const hits: { sq: Sq; p: NonNullable<P> }[] = [];
  let r = s.r + dr, f = s.f + df;
  while (inB(r, f) && hits.length < 2) { const p = b[r][f]; if (p) hits.push({ sq: { r, f }, p }); r += dr; f += df; }
  return hits;
}
const dirsFor = (t: string) => t === "b" ? [[1, 1], [1, -1], [-1, 1], [-1, -1]] : t === "r" ? [[1, 0], [-1, 0], [0, 1], [0, -1]] : t === "q" ? [[1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]] : [];

/**
 * The badges a player could earn from this game (the caller keeps only the new ones).
 * side: the player's colour. result: from the player's point of view.
 */
export function badgesFromGame(pgn: string, side: "w" | "b", result: "win" | "loss" | "draw" | null): EarnedBadge[] {
  const out = new Map<string, EarnedBadge>();
  const add = (b: EarnedBadge) => out.set(b.id, b);
  // the moves, read straight from the PGN text (headers, comments, variations, numbers dropped)
  const fen = /\[FEN "([^"]+)"\]/.exec(pgn)?.[1];
  const body = pgn.replace(/\[[^\]]*\]/g, " ").replace(/\{[^}]*\}/g, " ").replace(/\([^)]*\)/g, " ").replace(/\$\d+/g, " ");
  const sans = body.split(/\s+/).map((t) => t.replace(/^\d+\.(\.\.)?/, "")).filter((t) => t && !/^(1-0|0-1|1\/2-1\/2|\*)$/.test(t));
  const c = new Chess();
  if (fen) { try { c.load(fen); } catch { return []; } }
  for (const san of sans) { try { c.move(san); } catch { break; } }
  const hist = c.history({ verbose: true }) as { color: "w" | "b"; from: string; to: string; piece: string; captured?: string; promotion?: string; flags: string; san: string }[];
  if (hist.length < 6) return [];
  const opp = side === "w" ? "b" : "w";

  // the opening (from move 5 on, so a game abandoned on move 2 doesn't count)
  if (hist.length >= 10) {
    const op = openingFromMoves(hist.map((m) => m.san));
    if (op && op.name && op.name !== "Uncommon Opening") {
      const slug = op.name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
      add({ id: `opening:${slug}`, name: op.name, desc: `Played the ${op.name}`, icon: "openings", kind: "opening" });
    }
  }

  const g = new Chess();
  if (fen) g.load(fen);
  let lostQueen = false, tookQueen = false;
  for (let i = 0; i < hist.length; i++) {
    const m = hist[i];
    try { g.move(m.san); } catch { break; }
    const b = g.board() as P[][];
    if (m.color === opp) {
      if (m.captured === "q") lostQueen = true;
      continue;
    }
    if (m.captured === "q") tookQueen = true;
    if (m.flags.includes("e")) add(TACTIC_BADGES.enPassant);
    if (m.promotion) add(m.promotion === "q" ? TACTIC_BADGES.promote : TACTIC_BADGES.underpromo);
    if (m.flags.includes("q")) add(TACTIC_BADGES.longCastle);

    const to = toSq(m.to);
    const ek = findKing(b, opp);
    if (ek && g.inCheck() && !m.flags.includes("k") && !m.flags.includes("q")) {
      const checkers = attackersOf(b, ek, side);
      if (checkers.length >= 2) add(TACTIC_BADGES.double);
      else if (checkers.length === 1 && sqName(checkers[0]) !== m.to) add(TACTIC_BADGES.discovered);
    }

    // what the moved piece hits, for the fork / pin / skewer checks
    const moved = b[to.r][to.f];
    const nextOwn = hist[i + 2];
    const wonOn = (sqs: Sq[]) => !!nextOwn && !!nextOwn.captured && sqs.some((x) => sqName(x) === nextOwn.to);
    if (moved && moved.type !== "k") {
      const targets = attacksFrom(b, to).filter((x) => { const p = b[x.r][x.f]; return p && p.color === opp && (p.type === "k" || VAL[p.type] > VAL[moved.type] || (VAL[p.type] >= 3 && attackersOf(b, x, opp).length === 0)); });
      if (targets.length >= 2 && wonOn(targets.filter((x) => b[x.r][x.f]!.type !== "k"))) {
        add(TACTIC_BADGES.fork);
        const types = targets.map((x) => b[x.r][x.f]!.type);
        if (moved.type === "n" && types.includes("k") && types.includes("q")) add(TACTIC_BADGES.royalFork);
      }
      for (const [dr, df] of dirsFor(moved.type)) {
        const [first, second] = lineFrom(b, to, dr, df);
        if (!first || !second || first.p.color !== opp || second.p.color !== opp) continue;
        if (second.p.type === "k" && first.p.type !== "k" && first.p.type !== "p" && VAL[first.p.type] >= 3) add(TACTIC_BADGES.pin);
        if (first.p.type === "k" && (second.p.type === "q" || second.p.type === "r") && wonOn([second.sq])) add(TACTIC_BADGES.skewer);
      }
    }

    if (g.isCheckmate() && ek) {
      add(TACTIC_BADGES.mate);
      if (m.piece === "p") add(TACTIC_BADGES.pawnMate);
      if (Math.ceil((i + 1) / 2) <= 20) add(TACTIC_BADGES.miniature);
      if (m.piece === "n") {
        const around = [];
        for (let dr = -1; dr <= 1; dr++) for (let df = -1; df <= 1; df++) if ((dr || df) && inB(ek.r + dr, ek.f + df)) around.push(b[ek.r + dr][ek.f + df]);
        if (around.every((p) => p && p.color === opp)) add(TACTIC_BADGES.smothered);
      }
      const backR = opp === "w" ? 7 : 0, inFront = opp === "w" ? 6 : 1;
      if ((m.piece === "r" || m.piece === "q") && ek.r === backR && to.r === backR) {
        const front = [-1, 0, 1].filter((df) => inB(inFront, ek.f + df)).map((df) => b[inFront][ek.f + df]);
        if (front.every((p) => p && p.color === opp)) add(TACTIC_BADGES.backRank);
      }
    }
  }
  if (result === "win" && lostQueen && !tookQueen) add(TACTIC_BADGES.queenSac);
  return [...out.values()];
}
