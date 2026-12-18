// Badges a member has earned, kept once each in user_badges (earned_at, seen = shown in the
// pop-up). Two kinds: progress badges (worked out from what they've done, below) and game
// badges (an opening or a tactic from one game, lib/gameBadges). Only earned badges are shown.
import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { logger } from "./logger";
import { badgesFromGame, type EarnedBadge } from "./gameBadges";

const rows = <T,>(r: unknown) => ((r as { rows?: unknown[] })?.rows ?? []) as T[];

let ready: Promise<void> | null = null;
export function ensureBadgeTables(): Promise<void> {
  ready ??= (async () => {
    await db.execute(sql`CREATE TABLE IF NOT EXISTS user_badges (
      user_id varchar NOT NULL, badge_id varchar NOT NULL, name text NOT NULL, descr text NOT NULL DEFAULT '', icon varchar NOT NULL DEFAULT 'badge',
      kind varchar NOT NULL DEFAULT 'progress', source varchar, seen boolean NOT NULL DEFAULT false, earned_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (user_id, badge_id))`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS idx_user_badges_unseen ON user_badges (user_id) WHERE NOT seen`);
  })().catch((e) => { ready = null; throw e; });
  return ready;
}

/** Saves the badges not already earned; returns just the new ones. */
export async function awardBadges(uid: string, list: EarnedBadge[], source: string | null, seen = false): Promise<EarnedBadge[]> {
  if (!list.length) return [];
  await ensureBadgeTables();
  const fresh: EarnedBadge[] = [];
  for (const b of list) {
    const r = rows<{ badge_id: string }>(await db.execute(sql`INSERT INTO user_badges (user_id, badge_id, name, descr, icon, kind, source, seen)
      VALUES (${uid}, ${b.id}, ${b.name}, ${b.desc}, ${b.icon}, ${b.kind}, ${source}, ${seen}) ON CONFLICT DO NOTHING RETURNING badge_id`));
    if (r.length) fresh.push(b);
  }
  return fresh;
}

/** A finished game on ChessScout.net: the opening and tactic badges it earned the player. */
export async function awardGameBadges(uid: string, pgn: string, side: "w" | "b", result: "win" | "loss" | "draw" | null, source: string): Promise<EarnedBadge[]> {
  try { return await awardBadges(uid, badgesFromGame(pgn, side, result), source); }
  catch (err) { logger.warn({ err, uid }, "[badges] game badges failed"); return []; }
}

const P = (id: string, name: string, desc: string, icon: string, have: number, need: number) => ({ b: { id, name, desc, icon, kind: "progress" as const }, ok: have >= need });
const PIECES = ["Pawn", "Knight", "Bishop", "Rook", "Queen", "King", "Bronze King", "Silver King", "Gold King", "Emerald King"];

/** Every progress badge, worked out from what the member has done. */
async function progressBadges(uid: string): Promise<{ b: EarnedBadge; ok: boolean }[]> {
  const one = async <T,>(q: ReturnType<typeof sql>, fb: T): Promise<T> => { try { return (rows<T>(await db.execute(q))[0] ?? fb); } catch { return fb; } };
  const n = (x: { n: number | null }) => Number(x.n ?? 0);
  const [names] = rows<{ c: string | null; l: string | null }>(await db.execute(sql`SELECT lower(chesscom_username) c, lower(lichess_username) l FROM users WHERE id = ${uid}`));
  const mine = [names?.c, names?.l].filter(Boolean) as string[];
  const fixed = await one<{ n: number }>(sql`SELECT count(*)::int AS n FROM (SELECT p.game_id FROM puzzles p JOIN games g ON g.id = p.game_id AND g.user_id = ${uid}
      LEFT JOIN puzzle_attempts pa ON pa.puzzle_id = p.id AND pa.user_id = ${uid} WHERE p.source = 'game' GROUP BY p.game_id HAVING bool_and(coalesce(pa.solved, false))) x`, { n: 0 });
  const themes = rows<{ solved: number }>(await db.execute(sql`
      WITH a AS (SELECT DISTINCT puzzle_id FROM puzzle_attempts WHERE user_id = ${uid} AND solved)
      SELECT count(*)::int AS solved FROM a JOIN puzzles p ON p.id = a.puzzle_id CROSS JOIN LATERAL unnest(string_to_array(coalesce(p.themes,''), ',')) t
      WHERE t IN ('fork','pin','skewer','discoveredAttack','hangingPiece','backRankMate','deflection','mateIn1','mateIn2','sacrifice') GROUP BY t`).catch(() => ({ rows: [] })));
  const solved = await one<{ n: number }>(sql`SELECT count(DISTINCT puzzle_id)::int AS n FROM puzzle_attempts WHERE user_id = ${uid} AND solved`, { n: 0 });
  const streak = await one<{ n: number }>(sql`WITH d AS (SELECT day, day - (row_number() OVER (ORDER BY day))::int AS grp FROM user_activity_days WHERE user_id = ${uid})
      SELECT coalesce(max(c), 0)::int AS n FROM (SELECT count(*) AS c FROM d GROUP BY grp) x`, { n: 0 });
  const bots = await one<{ n: number }>(sql`SELECT count(DISTINCT bot)::int AS n FROM bot_results WHERE user_id = ${uid} AND result = 'win' AND NOT takeback`, { n: 0 });
  const daily = await one<{ n: number }>(sql`SELECT count(*)::int AS n FROM daily_scout_results WHERE user_id = ${uid} AND solved`, { n: 0 });
  const three = await one<{ n: number }>(sql`SELECT count(*)::int AS n FROM daily_three WHERE user_id = ${uid} AND solved >= 3`, { n: 0 });
  const sprint = await one<{ n: number }>(sql`SELECT best AS n FROM sprint_bests WHERE user_id = ${uid}`, { n: 0 });
  const live = await one<{ games: number; wins: number }>(sql`SELECT count(*)::int AS games,
      count(*) FILTER (WHERE (white_user_id = ${uid} AND result = 'white') OR (black_user_id = ${uid} AND result = 'black'))::int AS wins
      FROM live_games WHERE (white_user_id = ${uid} OR black_user_id = ${uid}) AND white_user_id IS NOT NULL AND black_user_id IS NOT NULL
      AND termination <> 'aborted'`, { games: 0, wins: 0 });
  const scout = await one<{ n: number }>(sql`SELECT round(max(rating))::int AS n FROM user_live_ratings WHERE user_id = ${uid} AND games_played > 0`, { n: 0 });
  const steps = rows<{ step: string }>(await db.execute(sql`SELECT step FROM learn_path_steps WHERE user_id = ${uid}`).catch(() => ({ rows: [] })));
  let reviewed = 0, brilliant = 0;
  if (mine.length) {
    const r = await one<{ reviewed: number; brilliant: number }>(sql`SELECT count(*)::int AS reviewed,
        count(*) FILTER (WHERE jsonb_path_exists(review_data, '$.moves[*] ? (@.classification == "brilliant" && @.color == $c)',
          jsonb_build_object('c', CASE WHEN lower(white_username) = lower(username) THEN 'white' ELSE 'black' END)))::int AS brilliant
        FROM games WHERE user_id = ${uid} AND lower(username) IN (${sql.join(mine.map((m) => sql`${m}`), sql`, `)}) AND review_data IS NOT NULL`, { reviewed: 0, brilliant: 0 });
    reviewed = r.reviewed; brilliant = r.brilliant;
  }
  const best = Math.max(0, ...themes.map((t) => t.solved));
  const gold = themes.filter((t) => t.solved >= 50).length;
  const levelDone = (lv: number) => { const k = steps.filter((s) => s.step.startsWith(`L${lv}-`)).map((s) => s.step); return k.includes(`L${lv}-bot`) && k.includes(`L${lv}-review`) && k.length >= 7; };

  return [
    P("first-review", "First review", "Have one of your games reviewed", "analysis", reviewed, 1),
    P("reviews-25", "25 reviews", "Have 25 of your games reviewed", "analysis", reviewed, 25),
    P("reviews-100", "100 reviews", "Have 100 of your games reviewed", "analysis", reviewed, 100),
    P("first-brilliant", "First brilliant move", "Play a brilliant move in a reviewed game", "badge", brilliant, 1),
    P("brilliant-10", "Brilliant ten", "Play 10 brilliant moves in reviewed games", "badge", brilliant, 10),
    P("fixed-1", "Case closed", "Close every case from one of your games", "lookup", n(fixed), 1),
    P("fixed-10", "Fixed 10 games", "Close every case from 10 of your games", "lookup", n(fixed), 10),
    P("puzzles-10", "Puzzle starter", "Solve 10 puzzles", "puzzles", n(solved), 10),
    P("puzzles-100", "100 puzzles", "Solve 100 puzzles", "puzzles", n(solved), 100),
    P("puzzles-500", "500 puzzles", "Solve 500 puzzles", "puzzles", n(solved), 500),
    P("gold-pattern", "Gold pattern", "Solve 50 puzzles of one tactic", "tactics", best, 50),
    P("gold-3", "Pattern collector", "Reach Gold in 3 tactics", "puzzles", gold, 3),
    P("streak-3", "Three in a row", "Use ChessScout.net 3 days in a row", "streak", n(streak), 3),
    P("streak-7", "One week", "Use ChessScout.net 7 days in a row", "streak", n(streak), 7),
    P("streak-30", "One month", "Use ChessScout.net 30 days in a row", "streak", n(streak), 30),
    P("streak-100", "100 days", "Use ChessScout.net 100 days in a row", "streak", n(streak), 100),
    P("bots-1", "First bot win", "Beat a practice bot", "bots", n(bots), 1),
    P("bots-5", "Bot hunter", "Beat 5 different practice bots", "bots", n(bots), 5),
    P("bots-10", "Bot slayer", "Beat 10 different practice bots", "bots", n(bots), 10),
    P("daily-1", "Daily Scout", "Solve a Daily Scout", "opponents", n(daily), 1),
    P("daily-7", "Daily Scout regular", "Solve 7 Daily Scouts", "opponents", n(daily), 7),
    P("daily-30", "Daily Scout devotee", "Solve 30 Daily Scouts", "opponents", n(daily), 30),
    P("three-1", "Today's 3", "Finish Today's 3", "puzzles", n(three), 1),
    P("three-7", "Today's 3 week", "Finish Today's 3 on 7 days", "puzzles", n(three), 7),
    P("sprint-10", "Sprinter", "Score 10 in a Scout Sprint", "rush", n(sprint), 10),
    P("sprint-25", "Speed demon", "Score 25 in a Scout Sprint", "rush", n(sprint), 25),
    P("live-1", "First game", "Play a game against another member", "play", live.games, 1),
    P("live-win-1", "First win", "Beat another member", "play", live.wins, 1),
    P("live-win-10", "10 wins", "Beat other members 10 times", "play", live.wins, 10),
    P("live-50", "Regular", "Play 50 games against members", "play", live.games, 50),
    P("scout-1000", "Scout 1000", "Reach a Scout rating of 1000", "badge", n(scout), 1000),
    P("scout-1500", "Scout 1500", "Reach a Scout rating of 1500", "badge", n(scout), 1500),
    P("scout-2000", "Scout 2000", "Reach a Scout rating of 2000", "badge", n(scout), 2000),
    ...PIECES.map((p, i) => P(`path-${i + 1}`, `${p} level`, `Finish Level ${i + 1} of the Learn Path`, "trail", levelDone(i + 1) ? 1 : 0, 1)),
  ].map((x) => ({ b: x.b as EarnedBadge, ok: x.ok }));
}

const lastCheck = new Map<string, number>();
/** Saves newly earned progress badges (at most every 2 minutes per member). The first time,
 *  everything already earned is saved as seen, so nobody gets a pile of pop-ups at once. */
export async function checkProgressBadges(uid: string, force = false): Promise<void> {
  const t = lastCheck.get(uid) ?? 0;
  if (!force && Date.now() - t < 120_000) return;
  lastCheck.set(uid, Date.now());
  if (lastCheck.size > 20_000) lastCheck.clear();
  try {
    await ensureBadgeTables();
    const first = rows<{ x: number }>(await db.execute(sql`SELECT 1 AS x FROM user_badges WHERE user_id = ${uid} AND badge_id = '_start'`)).length === 0;
    const earned = (await progressBadges(uid)).filter((x) => x.ok).map((x) => x.b);
    await awardBadges(uid, earned, null, first);
    if (first) await awardBadges(uid, [{ id: "_start", name: "_start", desc: "", icon: "badge", kind: "progress" }], null, true);
  } catch (err) { logger.warn({ err, uid }, "[badges] progress check failed"); }
}

export type BadgeRow = { id: string; name: string; desc: string; icon: string; kind: string; source: string | null; earnedAt: string };
export async function listBadges(uid: string, where: ReturnType<typeof sql> = sql`true`): Promise<BadgeRow[]> {
  await ensureBadgeTables();
  return rows<BadgeRow>(await db.execute(sql`SELECT badge_id AS id, name, descr AS "desc", icon, kind, source, earned_at AS "earnedAt"
    FROM user_badges WHERE user_id = ${uid} AND badge_id <> '_start' AND ${where} ORDER BY earned_at DESC`));
}
export async function markSeen(uid: string, ids: string[]): Promise<void> {
  if (!ids.length) return;
  await db.execute(sql`UPDATE user_badges SET seen = true WHERE user_id = ${uid} AND badge_id IN (${sql.join(ids.slice(0, 100).map((i) => sql`${i}`), sql`, `)})`);
}
