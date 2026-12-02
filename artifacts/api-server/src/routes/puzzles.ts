import { Router, type IRouter, type Request, type Response } from "express";
import { db, puzzlesTable, puzzleAttemptsTable, gamesTable } from "@workspace/db";
import { eq, count, desc, sql, and, gte, inArray } from "drizzle-orm";
import { requireAuth, requirePremium } from "../middlewares/authMiddleware";
import { Chess } from "chess.js";
import { withSetupMove, markSetupFixed, fromLichessApi } from "../lib/puzzleSetup";
import { analyzePuzzle } from "../lib/chessMotifs";

/** A review stores the better move and the engine's line in SAN ("Qxf7+", sometimes with
 *  " — why" after it). Puzzles need UCI, and the shortest part of the line (ending on the
 *  member's move) that actually wins: mate, or at least two pawns of material. */
function solutionFromReview(fen: string, m: { betterMove?: string; bestLineSan?: unknown }): string[] | null {
  const line = Array.isArray(m.bestLineSan) && m.bestLineSan.length ? (m.bestLineSan as unknown[]).map(String) : [];
  const first = String(m.betterMove ?? "").split(/\s+—\s+|\s+-\s+/)[0].trim();
  const sans = (line.length ? line : first ? [first] : []).slice(0, 7);
  let c: Chess;
  try { c = new Chess(fen); } catch { return null; }
  const uci: string[] = [];
  for (const san of sans) {
    try { const mv = c.move(san); uci.push(`${mv.from}${mv.to}${mv.promotion ?? ""}`); } catch { break; }
  }
  for (let n = 1; n <= uci.length; n += 2) {
    const a = analyzePuzzle(fen, uci.slice(0, n));
    if (a.legal && (a.mateIn !== null || a.materialGain >= 2)) return uci.slice(0, n);
  }
  return null;
}

const router: IRouter = Router();


// Maps a weakness category / theme group to the actual Lichess theme tags
// to match against. Mirrors the grouping used when curating the imported
// puzzle set, so "targeted" puzzles genuinely correspond to what's in the
// database. Matched via ILIKE substring against the comma-separated themes
// column, so e.g. "endgame" alone also correctly catches rookEndgame,
// pawnEndgame, bishopEndgame, etc. (they all contain that substring).
const THEME_GROUP_KEYWORDS: Record<string, string[]> = {
  opening: ["opening"],
  endgame: ["endgame"],
  tactics: [
    "fork", "pin", "skewer", "discoveredAttack", "discoveredCheck", "doubleCheck",
    "deflection", "attraction", "sacrifice", "hangingPiece", "trappedPiece",
    "xRayAttack", "zwischenzug", "intermezzo", "clearance", "interference",
    "mateIn1", "mateIn2", "mateIn3", "mateIn4", "mateIn5", "backRankMate",
    "smotheredMate",
  ],
  positional: [
    "middlegame", "advantage", "positionalSacrifice", "quietMove",
    "defensiveMove", "exposedKing", "kingsideAttack", "queensideAttack", "advancedPawn",
  ],
};

// Maps the weakness category labels used elsewhere in the app (Analysis
// page, opponent scouting) to a theme group above.
const WEAKNESS_CATEGORY_TO_GROUP: Record<string, string> = {
  "opening preparation": "opening",
  "endgame technique": "endgame",
  "tactical awareness": "tactics",
  "positional play": "positional",
  "defensive play": "positional",
};

function themeGroupCondition(group: string) {
  const keywords = THEME_GROUP_KEYWORDS[group];
  if (!keywords) return null;
  const conditions = keywords.map((kw) => sql`${puzzlesTable.themes} ILIKE ${"%" + kw + "%"}`);
  return sql`(${sql.join(conditions, sql` OR `)})`;
}

async function checkPremiumStatus(userId: string): Promise<boolean> {
  try {
    const { storage } = await import("../lib/storage");
    const user = await storage.getUser(userId);
    if (!user) return false;

    const adminEmails = ["smagooding@gmail.com", "goodingsls@live.com"];
    if (user.isAdmin || adminEmails.includes(user.email?.toLowerCase() ?? "")) return true;

    if (user.stripeCustomerId) {
      let sub: any = null;
      try {
        sub = await storage.getSubscriptionByCustomerId(user.stripeCustomerId);
      } catch {
        const { getUncachableStripeClient } = await import("../lib/stripeClient");
        const stripe = await getUncachableStripeClient();
        const subs = await stripe.subscriptions.list({ customer: user.stripeCustomerId, status: "all", limit: 1 });
        if (subs.data.length > 0) sub = subs.data[0];
      }
      if (sub && ["active", "trialing"].includes(sub.status)) return true;
    }

    if (user.createdAt) {
      const elapsed = Date.now() - new Date(user.createdAt).getTime();
      if (elapsed < 3 * 86400000) return true;
    }

    return false;
  } catch {
    return false;
  }
}

async function getTodayAttemptCount(userId: string): Promise<number> {
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const [result] = await db
    .select({ count: count() })
    .from(puzzleAttemptsTable)
    .where(and(
      eq(puzzleAttemptsTable.userId, userId),
      gte(puzzleAttemptsTable.attemptedAt, todayStart),
    ));
  return result?.count ?? 0;
}

router.get("/puzzles/next", requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id;
    // No daily cap enforced here anymore -- puzzles have no AI/API cost,
    // same reasoning as accessControl.ts's FREE_TIER_LIMITS. premium and
    // todayCount are still computed and returned below (in `daily`)
    // purely for display -- e.g. a "Pro" badge or a "solved today" count
    // -- with limit always null now rather than conditionally capped.
    const { hasFullAccess } = await import("../lib/accessControl");
    const { full: premium } = await hasFullAccess(userId);
    const todayCount = await getTodayAttemptCount(userId);

    const attempted = await db
      .select({ puzzleId: puzzleAttemptsTable.puzzleId })
      .from(puzzleAttemptsTable)
      .where(eq(puzzleAttemptsTable.userId, userId));

    const attemptedIds = attempted.map(a => a.puzzleId);

    const excludeParam = typeof req.query.exclude === "string" ? req.query.exclude : "";
    const sessionExclude = excludeParam
      .split(",")
      .map(s => parseInt(s.trim()))
      .filter(n => !isNaN(n));

    const allExcluded = [...new Set([...attemptedIds, ...sessionExclude])];

    // Optional weakness-targeted mode: ?theme=opening|endgame|tactics|positional
    // or ?weakness=Opening%20Preparation (matches the category labels used
    // on the Analysis page directly).
    const themeParam = typeof req.query.theme === "string" ? req.query.theme : null;
    const weaknessParam = typeof req.query.weakness === "string" ? req.query.weakness.toLowerCase() : null;
    const targetGroup = themeParam && THEME_GROUP_KEYWORDS[themeParam]
      ? themeParam
      : weaknessParam && WEAKNESS_CATEGORY_TO_GROUP[weaknessParam]
        ? WEAKNESS_CATEGORY_TO_GROUP[weaknessParam]
        : null;
    const themeCondition = targetGroup ? themeGroupCondition(targetGroup) : null;

    // Optional exact puzzle-type filter: ?puzzleTheme=mateIn2 (or fork, pin,
    // etc). Distinct from the broad ?theme= groups above -- this matches a
    // single specific Lichess theme tag exactly, for the "Puzzle Type"
    // picker on the Puzzles page (e.g. Mate in 1/2/3).
    const puzzleThemeParam = typeof req.query.puzzleTheme === "string" ? req.query.puzzleTheme : null;
    const exactThemeCondition = puzzleThemeParam
      ? sql`${puzzlesTable.themes} ILIKE ${"%" + puzzleThemeParam + "%"}`
      : null;

    // Optional ELO/rating range filter: ?minRating=1200&maxRating=1600
    const minRatingParam = typeof req.query.minRating === "string" ? parseInt(req.query.minRating, 10) : null;
    const maxRatingParam = typeof req.query.maxRating === "string" ? parseInt(req.query.maxRating, 10) : null;
    const ratingConditions = [
      ...(minRatingParam !== null && !isNaN(minRatingParam) ? [sql`${puzzlesTable.rating} >= ${minRatingParam}`] : []),
      ...(maxRatingParam !== null && !isNaN(maxRatingParam) ? [sql`${puzzlesTable.rating} <= ${maxRatingParam}`] : []),
    ];

    // Optional piece-type filter for sacrifice puzzles -- Lichess's
    // "sacrifice" theme tag doesn't distinguish which piece was given up,
    // so this checks the actual first solving move's piece type against a
    // pool of candidates rather than a single random pick.
    const pieceTypeParam = typeof req.query.pieceType === "string" ? req.query.pieceType : null;
    const needsPieceTypeCheck = pieceTypeParam === "queen" || pieceTypeParam === "rook";
    // Requiring a piece type only makes sense for sacrifice puzzles, so
    // this always requires the 'sacrifice' theme tag on top of whatever
    // else is selected (e.g. mateIn2 + queen -> mates that are ALSO
    // queen sacrifices, not just any mate).
    const sacrificeThemeCondition = needsPieceTypeCheck ? sql`${puzzlesTable.themes} ILIKE ${"%sacrifice%"}` : null;

    let pieceTypeMatched: boolean | null = null;

    let puzzle;
    if (needsPieceTypeCheck) {
      pieceTypeMatched = false;
      const excludeCondition = allExcluded.length > 0
        ? sql`${puzzlesTable.id} NOT IN (${sql.join(allExcluded.map(id => sql`${id}`), sql`, `)})`
        : null;
      const candidates = await db
        .select()
        .from(puzzlesTable)
        .where(and(
          eq(puzzlesTable.archived, false),
          ...(excludeCondition ? [excludeCondition] : []),
          ...(themeCondition ? [themeCondition] : []),
          ...(exactThemeCondition ? [exactThemeCondition] : []),
          ...(sacrificeThemeCondition ? [sacrificeThemeCondition] : []),
          ...ratingConditions,
        ))
        .orderBy(sql`RANDOM()`)
        .limit(120);

      const targetPiece = pieceTypeParam === "queen" ? "q" : "r";
      for (const candidate of candidates) {
        try {
          const rawMoves = candidate.moves.split(" ");
          if (rawMoves.length < 2) continue;
          const replay = new Chess(candidate.fen);
          // moves[0] is the setup/blunder move (already established
          // elsewhere in this route), so the solver's actual moves start
          // at index 1. A sacrifice can happen on ANY move in the
          // solution, not just the first one -- checking only the first
          // move (the earlier version of this check) missed real matches
          // whenever the sacrifice came later in the combination, which
          // is common for longer mate sequences specifically.
          let found = false;
          for (let i = 0; i < rawMoves.length; i++) {
            const uci = rawMoves[i];
            const from = uci.slice(0, 2);
            const to = uci.slice(2, 4);
            const promotion = uci.length > 4 ? uci[4] : undefined;
            if (i > 0) {
              // Check this solving move's piece BEFORE applying it, and
              // confirm it's an actual sacrifice -- not just a move of
              // the right piece type, but that piece landing on a square
              // where the opponent's immediate next move recaptures it.
              // Checking only "does this piece type move somewhere in
              // the solution" (the earlier version) matched puzzles
              // where e.g. a queen simply relocates or delivers the
              // final mate, even when the piece actually given up
              // earlier in the line was a rook.
              const piece = replay.get(from as any);
              if (piece?.type === targetPiece) {
                const nextUci = rawMoves[i + 1];
                if (nextUci) {
                  const nextTo = nextUci.slice(2, 4);
                  if (nextTo === to) {
                    found = true;
                    break;
                  }
                }
              }
            }
            try {
              replay.move({ from, to, promotion });
            } catch {
              found = false;
              break;
            }
          }
          if (found) {
            puzzle = candidate;
            pieceTypeMatched = true;
            break;
          }
        } catch {
          continue;
        }
      }
      // Fall through to the normal random pick below if no match was
      // found in the pool -- better to serve any sacrifice puzzle than
      // nothing, and the pool is randomized each time so retrying (e.g.
      // hitting "Next Puzzle") has a real chance of finding a match.
    }

    if (!puzzle && allExcluded.length > 0) {
      const result = await db
        .select()
        .from(puzzlesTable)
        .where(and(
          eq(puzzlesTable.archived, false),
          sql`${puzzlesTable.id} NOT IN (${sql.join(allExcluded.map(id => sql`${id}`), sql`, `)})`,
          ...(themeCondition ? [themeCondition] : []),
          ...(exactThemeCondition ? [exactThemeCondition] : []),
          ...ratingConditions,
        ))
        .orderBy(sql`RANDOM()`)
        .limit(1);
      puzzle = result[0];
    } else if (!puzzle) {
      // Nothing to exclude yet (brand new user) — any non-archived puzzle
      // is fair game.
      const result = await db
        .select()
        .from(puzzlesTable)
        .where(and(
          eq(puzzlesTable.archived, false),
          ...(themeCondition ? [themeCondition] : []),
          ...(exactThemeCondition ? [exactThemeCondition] : []),
          ...ratingConditions,
        ))
        .orderBy(sql`RANDOM()`)
        .limit(1);
      puzzle = result[0];
    }

    if (!puzzle) {
      // Themed requests fall back to the general pool rather than hitting
      // Lichess's live API for a specific theme (which would need its own
      // query support) — better to serve something than nothing.
      const fetched = await fetchAndStoreLichessPuzzle(allExcluded);
      if (fetched) puzzle = fetched;
    }

    if (!puzzle) {
      res.status(404).json({ error: "No puzzles available" });
      return;
    }

    // IMPORTANT: this puzzle data follows the standard Lichess export
    // format, where the FIRST move in `moves` is the historical blunder
    // move that was actually played in-game (not something to "solve") --
    // the real puzzle begins at the second move. We auto-apply that first
    // move server-side and serve the resulting position + the remaining
    // moves as "the puzzle", so the side shown as "to move" is always the
    // side that actually finds the tactic / delivers the mate, matching
    // what a player expects and what filters like "Mate in 2" imply.
    let solverFen: string;
    let solverMoves: string;
    try {
      const validationChess = new Chess(puzzle.fen);
      const firstMove = puzzle.moves.split(" ")[0];
      const from = firstMove.slice(0, 2);
      const to = firstMove.slice(2, 4);
      const promo = firstMove.length > 4 ? firstMove[4] : undefined;
      const result = validationChess.move({ from, to, promotion: promo });
      if (!result) {
        req.log.warn({ puzzleId: puzzle.id }, "Skipping invalid puzzle - first move illegal");
        await db.delete(puzzlesTable).where(eq(puzzlesTable.id, puzzle.id));
        res.redirect(307, `/api/puzzles/next${req.url.includes("?") ? "&" + req.url.split("?")[1] : ""}`);
        return;
      }
      solverFen = validationChess.fen();
      solverMoves = puzzle.moves.split(" ").slice(1).join(" ");
      if (!solverMoves) {
        // Nothing left to solve after stripping the setup move -- skip.
        req.log.warn({ puzzleId: puzzle.id }, "Skipping puzzle - no solver moves after setup move");
        await db.delete(puzzlesTable).where(eq(puzzlesTable.id, puzzle.id));
        res.redirect(307, `/api/puzzles/next${req.url.includes("?") ? "&" + req.url.split("?")[1] : ""}`);
        return;
      }
    } catch (e) {
      req.log.warn({ puzzleId: puzzle.id }, "Skipping invalid puzzle - validation error");
      await db.delete(puzzlesTable).where(eq(puzzlesTable.id, puzzle.id));
      res.redirect(307, `/api/puzzles/next${req.url.includes("?") ? "&" + req.url.split("?")[1] : ""}`);
      return;
    }

    res.json({
      pieceTypeMatched,
      puzzle: {
        id: puzzle.id,
        fen: solverFen,
        moves: solverMoves,
        rating: puzzle.rating,
        themes: puzzle.themes?.split(",").filter(Boolean) ?? [],
        source: puzzle.source,
        lichessId: puzzle.lichessId,
        explanation: puzzle.explanation ?? null,
      },
      daily: {
        used: todayCount,
        limit: null, // No cap anymore, regardless of premium status.
        premium,
      },
    });
  } catch (err: any) {
    req.log.error({ error: err.message }, "Failed to get next puzzle");
    res.status(500).json({ error: "Failed to get puzzle" });
  }
});

router.get("/puzzles/stats", requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id;

    const [totalResult] = await db
      .select({ count: count() })
      .from(puzzleAttemptsTable)
      .where(eq(puzzleAttemptsTable.userId, userId));

    const [solvedResult] = await db
      .select({ count: count() })
      .from(puzzleAttemptsTable)
      .where(and(
        eq(puzzleAttemptsTable.userId, userId),
        eq(puzzleAttemptsTable.solved, true),
      ));

    const todayCount = await getTodayAttemptCount(userId);

    const recent = await db
      .select({
        solved: puzzleAttemptsTable.solved,
        attemptedAt: puzzleAttemptsTable.attemptedAt,
      })
      .from(puzzleAttemptsTable)
      .where(eq(puzzleAttemptsTable.userId, userId))
      .orderBy(desc(puzzleAttemptsTable.attemptedAt))
      .limit(20);

    let streak = 0;
    for (const r of recent) {
      if (r.solved) streak++;
      else break;
    }

    const total = totalResult?.count ?? 0;
    const solved = solvedResult?.count ?? 0;
    const { hasFullAccess } = await import("../lib/accessControl");
    const { full: premium } = await hasFullAccess(userId);

    res.json({
      total,
      solved,
      failed: total - solved,
      accuracy: total > 0 ? Math.round((solved / total) * 100) : 0,
      streak,
      todayCount,
      dailyLimit: null, // No cap anymore, regardless of premium status.
      used: todayCount,
      premium,
    });
  } catch {
    res.status(500).json({ error: "Failed to get puzzle stats" });
  }
});

// Archive of puzzles this user has already solved -- built on top of the
// existing puzzle_attempts tracking, not a new table. Supports revisiting
// past solves.
router.get("/puzzles/solved", requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id;
    const limit = Math.min(parseInt(req.query.limit as string, 10) || 50, 200);

    const solved = await db
      .select({
        puzzleId: puzzleAttemptsTable.puzzleId,
        attemptedAt: puzzleAttemptsTable.attemptedAt,
        timeMs: puzzleAttemptsTable.timeMs,
        fen: puzzlesTable.fen,
        moves: puzzlesTable.moves,
        rating: puzzlesTable.rating,
        themes: puzzlesTable.themes,
      })
      .from(puzzleAttemptsTable)
      .innerJoin(puzzlesTable, eq(puzzleAttemptsTable.puzzleId, puzzlesTable.id))
      .where(and(eq(puzzleAttemptsTable.userId, userId), eq(puzzleAttemptsTable.solved, true)))
      .orderBy(desc(puzzleAttemptsTable.attemptedAt))
      .limit(limit);

    res.json({
      puzzles: solved.map(p => ({
        id: p.puzzleId,
        fen: p.fen,
        moves: p.moves,
        rating: p.rating,
        themes: p.themes?.split(",").filter(Boolean) ?? [],
        solvedAt: p.attemptedAt,
        timeMs: p.timeMs,
      })),
    });
  } catch (err: any) {
    res.status(500).json({ error: "Failed to load solved puzzles", details: err.message });
  }
});

// Pattern Collection: how many puzzles of each tactic the member has tried and solved.
const PATTERN_THEMES = ["fork", "pin", "skewer", "discoveredAttack", "hangingPiece", "sacrifice", "backRankMate", "deflection", "attraction", "doubleCheck", "mateIn1", "mateIn2", "endgame", "promotion"];
router.get("/puzzles/patterns", requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id;
    const rows = await db.execute(sql`
      WITH a AS (SELECT DISTINCT ON (pa.puzzle_id) pa.puzzle_id, pa.solved FROM puzzle_attempts pa WHERE pa.user_id = ${userId} ORDER BY pa.puzzle_id, pa.solved DESC)
      SELECT t.theme, count(*)::int AS tried, count(*) FILTER (WHERE a.solved)::int AS solved
      FROM a JOIN puzzles p ON p.id = a.puzzle_id
      CROSS JOIN LATERAL unnest(string_to_array(coalesce(p.themes, ''), ',')) AS t(theme)
      WHERE t.theme IN (${sql.join(PATTERN_THEMES.map((t) => sql`${t}`), sql`, `)})
      GROUP BY t.theme`);
    const by = new Map((rows.rows as { theme: string; tried: number; solved: number }[]).map((r) => [r.theme, r]));
    res.json({ patterns: PATTERN_THEMES.map((t) => ({ theme: t, tried: by.get(t)?.tried ?? 0, solved: by.get(t)?.solved ?? 0 })) });
  } catch (err: any) {
    req.log.error({ error: err.message }, "Failed to get puzzle patterns");
    res.status(500).json({ error: "Failed to get patterns" });
  }
});

router.get("/puzzles/my-puzzles", requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id;
    const { storage } = await import("../lib/storage");
    const user = await storage.getUser(userId);
    const primaryUsername = user?.chesscomUsername || user?.lichessUsername;

    if (!primaryUsername) {
      res.json({ puzzles: [] });
      return;
    }

    const userGames = await db
      .select({ id: gamesTable.id, white: gamesTable.whiteUsername, black: gamesTable.blackUsername, playedAt: gamesTable.playedAt })
      .from(gamesTable)
      .where(eq(gamesTable.username, primaryUsername.toLowerCase()))
      .orderBy(desc(gamesTable.playedAt))
      .limit(200);
    const gameInfo = new Map(userGames.map((g) => [g.id, g]));
    const me = primaryUsername.toLowerCase();

    const userGameIds = userGames.map(g => g.id);

    if (userGameIds.length === 0) {
      res.json({ puzzles: [] });
      return;
    }

    const gamePuzzles = await db
      .select()
      .from(puzzlesTable)
      .where(and(
        eq(puzzlesTable.source, "game"),
        eq(puzzlesTable.archived, false),
        inArray(puzzlesTable.gameId, userGameIds),
      ))
      .orderBy(desc(puzzlesTable.createdAt))
      .limit(50);

    const attempted = await db
      .select({ puzzleId: puzzleAttemptsTable.puzzleId, solved: puzzleAttemptsTable.solved })
      .from(puzzleAttemptsTable)
      .where(eq(puzzleAttemptsTable.userId, userId));

    const attemptMap = new Map<number, boolean>();
    for (const a of attempted) attemptMap.set(a.puzzleId, a.solved);

    res.json({
      puzzles: gamePuzzles.map(p => ({
        id: p.id,
        fen: p.fen,
        rating: p.rating,
        themes: p.themes?.split(",").filter(Boolean) ?? [],
        gameId: p.gameId,
        moveNumber: p.moveNumber,
        opponent: (() => { const g = gameInfo.get(p.gameId ?? -1); return g ? ((g.white ?? "").toLowerCase() === me ? g.black : g.white) : null; })(),
        playedAt: gameInfo.get(p.gameId ?? -1)?.playedAt ?? null,
        attempted: attemptMap.has(p.id),
        solved: attemptMap.get(p.id) ?? false,
      })),
    });
  } catch {
    res.status(500).json({ error: "Failed to get game puzzles" });
  }
});

router.get("/puzzles/:id", requireAuth, async (req: Request, res: Response) => {
  try {
    const puzzleId = parseInt(req.params.id as string);
    if (isNaN(puzzleId)) {
      res.status(400).json({ error: "Invalid puzzle ID" });
      return;
    }

    const [puzzle] = await db
      .select()
      .from(puzzlesTable)
      .where(and(eq(puzzlesTable.id, puzzleId), eq(puzzlesTable.archived, false)))
      .limit(1);

    if (!puzzle) {
      res.status(404).json({ error: "Puzzle not found" });
      return;
    }

    // Same fix as /puzzles/next: strip the historical setup move so the
    // fen shown and moves returned always start from the actual solver's
    // turn, not the opponent's blunder move.
    let solverFen = puzzle.fen;
    let solverMoves = puzzle.moves;
    try {
      const validationChess = new Chess(puzzle.fen);
      const rawMoves = puzzle.moves.split(" ");
      const firstMove = rawMoves[0];
      const from = firstMove.slice(0, 2);
      const to = firstMove.slice(2, 4);
      const promo = firstMove.length > 4 ? firstMove[4] : undefined;
      const result = validationChess.move({ from, to, promotion: promo });
      if (result && rawMoves.length > 1) {
        solverFen = validationChess.fen();
        solverMoves = rawMoves.slice(1).join(" ");
      }
    } catch {
      // Fall back to raw fen/moves if the setup move can't be applied for
      // any reason -- better to serve something than a 500 here.
    }

    res.json({
      id: puzzle.id,
      fen: solverFen,
      moves: solverMoves,
      rating: puzzle.rating,
      themes: puzzle.themes?.split(",").filter(Boolean) ?? [],
      source: puzzle.source,
    });
  } catch {
    res.status(500).json({ error: "Failed to get puzzle" });
  }
});

router.post("/puzzles/:id/solve", requireAuth, async (req: Request, res: Response) => {
  try {
    const puzzleId = parseInt(req.params.id as string);
    const { move, moveIndex, timeMs } = req.body;

    if (!move || typeof move !== "string") {
      res.status(400).json({ error: "move (UCI string) is required" });
      return;
    }

    const [puzzle] = await db
      .select()
      .from(puzzlesTable)
      .where(and(eq(puzzlesTable.id, puzzleId), eq(puzzlesTable.archived, false)))
      .limit(1);

    if (!puzzle) {
      res.status(404).json({ error: "Puzzle not found" });
      return;
    }

    // Matches what /puzzles/next now serves: the stored `moves` still
    // includes the historical setup move at index 0, so it must be
    // stripped here too, or move indices would be off by one relative to
    // what the client is tracking.
    const solutionMoves = puzzle.moves.split(" ").slice(1);
    const idx = typeof moveIndex === "number" ? moveIndex : 0;
    const expectedMove = solutionMoves[idx]?.toLowerCase();
    const playedMove = move.toLowerCase();

    const isCorrect = playedMove === expectedMove ||
      (playedMove.length === 4 && expectedMove?.startsWith(playedMove));

    const isLastMove = idx >= solutionMoves.length - 1 ||
      (idx + 1 < solutionMoves.length && idx + 2 >= solutionMoves.length);

    const puzzleSolved = isCorrect && (idx + 2 >= solutionMoves.length);

    let opponentMove: string | null = null;
    if (isCorrect && idx + 1 < solutionMoves.length && !puzzleSolved) {
      opponentMove = solutionMoves[idx + 1];
    }

    if (puzzleSolved) {
      await db.insert(puzzleAttemptsTable)
        .values({ userId: req.user!.id, puzzleId, solved: true, timeMs: timeMs ?? null })
        .onConflictDoUpdate({
          target: [puzzleAttemptsTable.userId, puzzleAttemptsTable.puzzleId],
          set: { solved: true, timeMs: timeMs ?? null, attemptedAt: new Date() },
        });
    } else if (!isCorrect) {
      // Record the struggle even without a solve, so this puzzle isn't
      // served back indefinitely — but never downgrade an already-solved
      // puzzle back to unsolved if the user is just replaying it.
      await db.insert(puzzleAttemptsTable)
        .values({ userId: req.user!.id, puzzleId, solved: false, timeMs: timeMs ?? null })
        .onConflictDoNothing();
    }

    res.json({
      correct: isCorrect,
      solved: puzzleSolved,
      opponentMove,
      nextMoveIndex: isCorrect ? idx + 2 : idx,
      solution: (!isCorrect || puzzleSolved) ? solutionMoves : undefined,
    });
  } catch (err: any) {
    req.log.error({ error: err.message }, "Failed to solve puzzle");
    res.status(500).json({ error: "Failed to submit solution" });
  }
});

// Premium-gated: this is exactly the kind of OpenAI-billed feature that
// should be reserved for paying users, not something any logged-in free
// account can trigger by clicking a button.
router.post("/puzzles/:id/explain", requireAuth, requirePremium, async (req: Request, res: Response) => {
  try {
    const puzzleId = parseInt(req.params.id as string);
    const [puzzle] = await db
      .select()
      .from(puzzlesTable)
      .where(and(eq(puzzlesTable.id, puzzleId), eq(puzzlesTable.archived, false)))
      .limit(1);

    if (!puzzle) {
      res.status(404).json({ error: "Puzzle not found" });
      return;
    }

    if (puzzle.explanation) {
      res.json({ explanation: puzzle.explanation });
      return;
    }

    const { generatePuzzleExplanation } = await import("../lib/puzzleSeed");
    const explanation = await generatePuzzleExplanation(puzzle);
    if (explanation) {
      await db.update(puzzlesTable).set({ explanation }).where(eq(puzzlesTable.id, puzzleId));
    }
    res.json({ explanation: explanation ?? "" });
  } catch (err: any) {
    req.log.error({ error: err.message }, "Failed to generate puzzle explanation");
    res.status(500).json({ error: "Failed to generate explanation" });
  }
});

const REOPEN_THEMES: Record<string, string> = {
  fork: "a fork", pin: "a pin", skewer: "a skewer", discoveredAttack: "a discovered attack", hangingPiece: "a hanging piece",
  backRankMate: "a back-rank mate", deflection: "a deflection", attraction: "an attraction", doubleCheck: "a double check",
  mateIn1: "a mate in 1", mateIn2: "a mate in 2", promotion: "a promotion",
};

router.post("/puzzles/generate-from-games", requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id;
    // No usage limit here -- verified these puzzles are derived purely
    // from already-reviewed games' stored engine data (reviewData,
    // itself already free), with no incremental OpenAI/AI call anywhere
    // in this route or in puzzleVerifier.ts.
    const { storage } = await import("../lib/storage");
    const user = await storage.getUser(userId);
    const primaryUsername = user?.chesscomUsername || user?.lichessUsername;
    if (!primaryUsername) {
      res.status(400).json({ error: "Link a Chess.com or Lichess username to your account first." });
      return;
    }

    const reviewedGames = await db
      .select()
      .from(gamesTable)
      .where(and(
        eq(gamesTable.username, primaryUsername.toLowerCase()),
        eq(gamesTable.analyzed, true),
        sql`${gamesTable.reviewData} IS NOT NULL`,
      ))
      .orderBy(desc(gamesTable.playedAt))
      .limit(20);

    let generated = 0;
    const MAX_NEW = 12; // per call: keeps it quick on a small server; the next visit makes more

    const newCases: { themes: string[]; gameId: number }[] = [];

    interface ReviewMove {
      color?: string;
      classification?: string;
      betterMove?: string;
      fen?: string;
      moveNumber?: number;
    }
    interface ReviewData { moves?: ReviewMove[] }

    for (const game of reviewedGames) {
      if (generated >= MAX_NEW) break;
      const rd = game.reviewData as ReviewData | ReviewMove[] | null;
      const moves: ReviewMove[] | undefined = Array.isArray(rd) ? rd : rd?.moves;
      if (!moves || moves.length === 0) continue;

      const playerColor = game.whiteUsername?.toLowerCase() === primaryUsername.toLowerCase() ? "white" : "black";
      const colorChar = playerColor === "white" ? "w" : "b";

      type FullMove = ReviewMove & { betterMove: string; fen: string; bestLineSan?: unknown };
      const candidateMoves: FullMove[] = moves.filter((m): m is FullMove =>
        (m.color === colorChar || m.color === playerColor) &&
        ["blunder", "mistake", "missed_win"].includes(m.classification ?? "") &&
        typeof m.betterMove === "string" && m.betterMove.length > 0 &&
        typeof m.fen === "string" && m.fen.length > 0,
      );

      const { verifyPuzzle } = await import("../lib/puzzleVerifier");
      for (const move of candidateMoves) {
        if (generated >= MAX_NEW) break;
        const solution = solutionFromReview(move.fen, move);
        if (!solution) continue;
        // Stored like every other puzzle: from just before the opponent's move that set it up.
        const shaped = withSetupMove(game.pgn, move.fen, solution.join(" "));
        if (!shaped) continue;
        const existingPuzzle = await db.select({ id: puzzlesTable.id }).from(puzzlesTable)
          .where(and(eq(puzzlesTable.gameId, game.id), sql`${puzzlesTable.fen} IN (${shaped.fen}, ${move.fen})`)).limit(1);
        if (existingPuzzle.length > 0) continue;

        const verdict = await verifyPuzzle(move.fen, solution, { claims: { themes: [move.classification ?? "blunder"] } });
        if (!verdict.ok) {
          req.log.debug({ gameId: game.id, reasons: verdict.reasons }, "game-puzzle candidate rejected");
          continue;
        }
        const src: ReviewMove = move;
        const detected = verdict.detectedThemes.slice();
        const claimed = src.classification === "blunder" ? ["blunder"] : ["mistake"];
        const themesCsv = Array.from(new Set([...claimed, ...detected, "tactical"])).join(",");

        const [ins] = await db.insert(puzzlesTable).values({
          fen: shaped.fen,
          moves: shaped.moves,
          rating: game.whiteRating || game.blackRating || 1200,
          themes: themesCsv,
          source: "game",
          gameId: game.id,
          moveNumber: src.moveNumber ?? null,
        }).returning({ id: puzzlesTable.id });
        if (ins) await markSetupFixed(ins.id);
        if (ins) newCases.push({ themes: themesCsv.split(","), gameId: game.id });
        generated++;
      }
    }

    // "Case reopened": a new mistake of a kind this member has already fixed once (a solved
    // case from their own games) gets a push, because it's the most personal reminder we have.
    if (newCases.length) {
      try {
        const solved = await db.execute(sql`SELECT DISTINCT unnest(string_to_array(p.themes, ',')) AS t FROM puzzle_attempts pa JOIN puzzles p ON p.id = pa.puzzle_id
          WHERE pa.user_id = ${userId} AND pa.solved AND p.source = 'game'`);
        const fixedBefore = new Set((solved.rows as { t: string }[]).map((r) => r.t));
        const hit = newCases.flatMap((c) => c.themes.filter((t) => REOPEN_THEMES[t] && fixedBefore.has(t)).map((t) => ({ t, gameId: c.gameId })))[0];
        if (hit) {
          const [g] = await db.select({ w: gamesTable.whiteUsername, b: gamesTable.blackUsername }).from(gamesTable).where(eq(gamesTable.id, hit.gameId)).limit(1);
          const me = primaryUsername.toLowerCase();
          const opp = g ? ((g.w ?? "").toLowerCase() === me ? g.b : g.w) : null;
          const { sendPushToUser } = await import("../lib/pushNotifications");
          await sendPushToUser(userId, {
            title: "Case reopened",
            body: `You missed ${REOPEN_THEMES[hit.t]} again${opp ? ` vs ${opp}` : ""}. You've solved this one before: close it again.`,
            url: "/puzzles/hub?tab=cases",
            tag: "case-reopened",
          });
        }
      } catch (err: any) { req.log.warn({ error: err.message }, "case reopened check failed"); }
    }

    res.json({ generated, message: `Generated ${generated} puzzles from your games` });
  } catch (err: any) {
    req.log.error({ error: err.message }, "Failed to generate game puzzles");
    res.status(500).json({ error: "Failed to generate puzzles" });
  }
});

router.get("/puzzles/quality", async (_req: Request, res: Response) => {
  try {
    const [totalRow] = await db.select({ c: count() }).from(puzzlesTable);
    const [archivedRow] = await db.select({ c: count() }).from(puzzlesTable).where(eq(puzzlesTable.archived, true));
    const total = totalRow?.c ?? 0;
    const archived = archivedRow?.c ?? 0;
    const valid = total - archived;
    const passRate = total > 0 ? valid / total : 1;

    // Rolling-window: last 200 puzzles by id (proxy for "fresh batch").
    const recent = await db
      .select({ id: puzzlesTable.id, archived: puzzlesTable.archived })
      .from(puzzlesTable)
      .orderBy(desc(puzzlesTable.id))
      .limit(200);
    const recentTotal = recent.length;
    const recentArchived = recent.filter(r => r.archived).length;
    const recentValid = recentTotal - recentArchived;
    const passRateRecent = recentTotal > 0 ? recentValid / recentTotal : 1;

    res.json({
      total,
      valid,
      archived,
      passRate,
      window: recentTotal,
      passRateRecent,
    });
  } catch {
    res.status(500).json({ error: "failed" });
  }
});

router.post("/admin/puzzles/cleanup-sweep", requireAuth, async (req: Request, res: Response) => {
  if (!req.user?.isAdmin) {
    res.status(403).json({ error: "Admin only" });
    return;
  }
  try {
    const useEngine = req.body?.useEngine !== false;
    const limit = Math.min(parseInt(req.body?.limit ?? "500"), 5000);
    const { verifyPuzzle } = await import("../lib/puzzleVerifier");

    const all = await db
      .select()
      .from(puzzlesTable)
      .where(eq(puzzlesTable.archived, false))
      .limit(limit);

    const stats: Record<string, { total: number; passed: number; archived: number }> = {};
    let archivedCount = 0;
    for (const p of all) {
      const source = p.source ?? "unknown";
      stats[source] ??= { total: 0, passed: 0, archived: 0 };
      stats[source].total++;
      const verdict = await verifyPuzzle(p.fen, p.moves.split(" "), { useEngine, engineDepth: 12 });
      if (verdict.ok) {
        stats[source].passed++;
      } else {
        stats[source].archived++;
        archivedCount++;
        await db.update(puzzlesTable).set({ archived: true }).where(eq(puzzlesTable.id, p.id));
      }
    }

    res.json({ scanned: all.length, archived: archivedCount, byCategory: stats });
  } catch (err: any) {
    req.log.error({ error: err.message }, "puzzle cleanup sweep failed");
    res.status(500).json({ error: err.message });
  }
});

router.post("/puzzles/seed", requireAuth, async (req: Request, res: Response) => {
  if (!req.user?.isAdmin) {
    res.status(403).json({ error: "Admin only" });
    return;
  }

  try {
    const { seedPuzzlesIfNeeded } = await import("../lib/puzzleSeed");
    seedPuzzlesIfNeeded(300).catch(err => console.error("[puzzles] Seed error:", err));
    res.json({ message: "Puzzle seeding started in background" });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// NOTE: lichess.org/api/puzzle/daily returns Lichess's single "Puzzle of the
// Day" — identical for every visitor to lichess.org until the next calendar
// day. Using it here as a per-request "give me a new puzzle" fallback meant
// this app could only ever gain ~1 new puzzle system-wide per day, and once
// a user had solved it, they'd cycle back to the same handful of daily
// puzzles collected across days. puzzle/next is Lichess's actual "serve a
// puzzle for training" endpoint and should return varied puzzles per call —
// worth confirming this behaves as expected once deployed (I can't make
// outbound network calls to verify from this environment). If Lichess ever
// changes or rate-limits this, the real fix is a one-time bulk import from
// Lichess's public puzzle database (database.lichess.org/#puzzles, several
// million puzzles as a CSV) rather than fetching one at a time at runtime.
async function fetchAndStoreLichessPuzzle(excludeIds: number[] = []) {
  const MAX_ATTEMPTS = 8;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    try {
      const res = await fetch("https://lichess.org/api/puzzle/next", {
        headers: { Accept: "application/json" },
      });
      if (!res.ok) {
        if (res.status === 429) await new Promise(r => setTimeout(r, 300 + attempt * 200));
        continue;
      }
      const data: any = await res.json();

      // Stored like every other puzzle: from just before the opponent's setup move.
      const shaped = fromLichessApi(data);
      if (!shaped) continue;
      const fen = shaped.solverFen;

      const [existing] = await db
        .select()
        .from(puzzlesTable)
        .where(eq(puzzlesTable.lichessId, data.puzzle.id))
        .limit(1);

      if (existing) {
        if (excludeIds.includes(existing.id)) continue; // already attempted — try again
        return existing;
      }

      const { verifyPuzzle } = await import("../lib/puzzleVerifier");
      const verdict = await verifyPuzzle(fen, data.puzzle.solution, {
        claims: { themes: Array.isArray(data.puzzle.themes) ? data.puzzle.themes : [] },
      });
      if (!verdict.ok) continue;

      const [inserted] = await db.insert(puzzlesTable).values({
        lichessId: data.puzzle.id,
        fen: shaped.fen,
        moves: shaped.moves,
        rating: data.puzzle.rating,
        themes: data.puzzle.themes.join(","),
        source: "lichess",
      }).onConflictDoNothing().returning();

      if (inserted) return inserted;

      // Lost a race with a concurrent request that inserted the same
      // puzzle first — just return their row instead of erroring out.
      const [raceWinner] = await db
        .select()
        .from(puzzlesTable)
        .where(eq(puzzlesTable.lichessId, data.puzzle.id))
        .limit(1);
      if (raceWinner && !excludeIds.includes(raceWinner.id)) return raceWinner;
      continue;
    } catch {
      continue;
    }
  }
  return null;
}

export default router;
