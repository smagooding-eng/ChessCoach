// How the newer features are used. Page visits come from page_views (pv_people, so admin and
// excluded accounts don't count); what people DO inside a feature comes from feature_events
// (POST /fe, sent by lib/featureEvents in the app) and the features' own tables.
//   GET /admin/feature-usage?days=7
import { Router, type IRouter, type Request, type Response } from "express";
import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { requireAdmin, requireAuth } from "../middlewares/authMiddleware";
import { logger } from "../lib/logger";
import { ensureBadgeTables } from "../lib/badges";

const router: IRouter = Router();
const rows = <T,>(r: unknown) => ((r as { rows?: unknown[] })?.rows ?? []) as T[];
const WORD = /^[a-z0-9][a-z0-9_-]{0,39}$/;

let ready: Promise<void> | null = null;
function ensure(): Promise<void> {
  ready ??= (async () => {
    await db.execute(sql`CREATE TABLE IF NOT EXISTS feature_events (id bigserial PRIMARY KEY, user_id varchar, visitor_id varchar,
      feature varchar(40) NOT NULL, action varchar(40) NOT NULL, meta varchar(80), created_at timestamptz NOT NULL DEFAULT now())`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS idx_feature_events_time ON feature_events (created_at DESC, feature)`);
  })().catch((e) => { ready = null; throw e; });
  return ready;
}

router.post("/fe", async (req: Request, res: Response) => {
  const f = String(req.body?.f ?? ""), a = String(req.body?.a ?? "");
  const m = typeof req.body?.m === "string" ? req.body.m.slice(0, 80) : null;
  const v = typeof req.body?.v === "string" ? req.body.v.slice(0, 64) : null;
  if (!WORD.test(f) || !WORD.test(a)) { res.status(400).json({ error: "Bad event" }); return; }
  try {
    await ensure();
    await db.execute(sql`INSERT INTO feature_events (user_id, visitor_id, feature, action, meta) VALUES (${req.user?.id ?? null}, ${v}, ${f}, ${a}, ${m})`);
    res.json({ ok: true });
  } catch (err) { logger.warn({ err }, "[fe] save failed"); res.json({ ok: false }); }
});

// The one-time "ChessScout.net has had a big update" note: members who joined before the update,
// once (any device), until mid-January.
const UPDATE_DAY = "2026-12-18T00:00:00Z", UPDATE_UNTIL = Date.parse("2027-01-15T00:00:00Z");
router.get("/me/whats-new", requireAuth, async (req: Request, res: Response) => {
  try {
    if (Date.now() > UPDATE_UNTIL) { res.json({ show: false }); return; }
    await ensure();
    const [r] = rows<{ show: boolean }>(await db.execute(sql`SELECT (u.created_at < ${UPDATE_DAY}::timestamptz)
      AND NOT EXISTS (SELECT 1 FROM feature_events e WHERE e.user_id = u.id AND e.feature = 'whats_new' AND e.action = 'shown') AS show
      FROM users u WHERE u.id = ${req.user!.id}`));
    res.json({ show: !!r?.show });
  } catch { res.json({ show: false }); }
});

// The features' pages (prefix match on the path).
const PAGES: [string, string][] = [
  ["Learn Path", "/path"], ["Progress & Skill Map", "/progress"], ["Report card", "/report-card"], ["Today's 3", "/daily-three"],
  ["Daily Scout", "/daily"], ["Puzzle hub", "/puzzles/hub"], ["Scout Sprint", "/sprint"], ["Scout a Legend", "/legends"],
  ["Field Notes", "/field-notes"], ["Bot of the month", "/bot-challenge"], ["Spot the square", "/coordinates"],
  ["Live play", "/live"], ["Practice bots", "/practice"], ["Game review", "/games/"],
];

router.get("/admin/feature-usage", requireAdmin, async (req: Request, res: Response) => {
  const days = Math.max(1, Math.min(90, Number(req.query.days) || 7));
  const since = sql`now() - make_interval(days => ${days})`;
  const safe = async <T,>(q: ReturnType<typeof sql>): Promise<T[]> => { try { return rows<T>(await db.execute(q)); } catch (err) { logger.warn({ err }, "[feature-usage] part failed"); return []; } };
  try {
    await ensure(); await ensureBadgeTables();
    const active = (await safe<{ n: number }>(sql`SELECT count(DISTINCT user_id)::int n FROM pv_people WHERE user_id IS NOT NULL AND created_at > ${since}`))[0]?.n ?? 0;
    const pages = [];
    for (const [name, prefix] of PAGES) {
      const exact = prefix.endsWith("/") ? sql`path LIKE ${prefix + "%"}` : sql`(path = ${prefix} OR path LIKE ${prefix + "/%"} OR path LIKE ${prefix + "?%"})`;
      const [r] = await safe<{ users: number; views: number; repeat: number }>(sql`SELECT count(DISTINCT user_id)::int users, count(*)::int views,
          (SELECT count(*)::int FROM (SELECT user_id FROM pv_people WHERE user_id IS NOT NULL AND created_at > ${since} AND ${exact}
            GROUP BY user_id HAVING count(DISTINCT created_at::date) >= 2) x) repeat
        FROM pv_people WHERE user_id IS NOT NULL AND created_at > ${since} AND ${exact}`);
      pages.push({ name, path: prefix, users: r?.users ?? 0, views: r?.views ?? 0, repeatUsers: r?.repeat ?? 0, pctOfActive: active ? Math.round(((r?.users ?? 0) / active) * 1000) / 10 : 0 });
    }

    // Learn Path: how far people get
    const pathSteps = await safe<{ kind: string; users: number }>(sql`SELECT regexp_replace(step, '^L\\d+-', '') kind, count(DISTINCT user_id)::int users
      FROM learn_path_steps WHERE done_at > ${since} GROUP BY 1 ORDER BY 2 DESC`);
    const pathLevels = await safe<{ level: number; started: number; finished: number }>(sql`WITH s AS (SELECT user_id, substring(step from '^L(\\d+)-')::int lv, step FROM learn_path_steps)
      SELECT lv AS level, count(DISTINCT user_id)::int started,
        count(DISTINCT user_id) FILTER (WHERE user_id IN (SELECT user_id FROM s s2 WHERE s2.lv = s.lv GROUP BY user_id HAVING bool_or(step LIKE '%-bot') AND bool_or(step LIKE '%-review') AND count(*) >= 7))::int finished
      FROM s GROUP BY lv ORDER BY lv`);
    const [pathTotals] = await safe<{ users: number; steps: number; new_users: number }>(sql`SELECT count(DISTINCT user_id)::int users, count(*)::int steps,
      count(DISTINCT user_id) FILTER (WHERE done_at > ${since})::int new_users FROM learn_path_steps`);

    const [daily] = await safe<{ players: number; solved: number }>(sql`SELECT count(DISTINCT user_id)::int players, count(*) FILTER (WHERE solved)::int solved FROM daily_scout_results WHERE created_at > ${since}`);
    const [three] = await safe<{ started: number; finished: number; users: number }>(sql`SELECT count(*)::int started, count(*) FILTER (WHERE solved >= 3)::int finished, count(DISTINCT user_id)::int users FROM daily_three WHERE created_at > ${since}`);
    const [sprint] = await safe<{ players: number; best: number }>(sql`SELECT count(*)::int players, coalesce(max(best), 0)::int best FROM sprint_bests WHERE updated_at > ${since}`);
    const [live] = await safe<{ member: number; bot: number; players: number }>(sql`SELECT count(*) FILTER (WHERE white_user_id IS NOT NULL AND black_user_id IS NOT NULL)::int member,
      count(*) FILTER (WHERE white_user_id IS NULL OR black_user_id IS NULL)::int bot,
      (SELECT count(DISTINCT u) FROM (SELECT white_user_id u FROM live_games WHERE finished_at > ${since} UNION SELECT black_user_id FROM live_games WHERE finished_at > ${since}) x WHERE u IS NOT NULL)::int players
      FROM live_games WHERE finished_at > ${since}`);
    const badgeKinds = await safe<{ kind: string; earned: number; users: number }>(sql`SELECT kind, count(*)::int earned, count(DISTINCT user_id)::int users
      FROM user_badges WHERE badge_id <> '_start' AND earned_at > ${since} GROUP BY kind ORDER BY 2 DESC`);
    const topBadges = await safe<{ name: string; kind: string; users: number }>(sql`SELECT name, kind, count(*)::int users FROM user_badges
      WHERE badge_id <> '_start' AND earned_at > ${since} GROUP BY name, kind ORDER BY 3 DESC LIMIT 15`);
    const events = await safe<{ feature: string; action: string; users: number; times: number }>(sql`SELECT feature, action, count(DISTINCT coalesce(user_id, visitor_id))::int users, count(*)::int times
      FROM feature_events WHERE created_at > ${since} GROUP BY 1, 2 ORDER BY 1, 3 DESC`);

    res.json({ days, activeMembers: active, pages, learnPath: { totals: pathTotals ?? null, steps: pathSteps, levels: pathLevels },
      dailyScout: daily ?? null, todaysThree: three ?? null, sprint: sprint ?? null, live: live ?? null, badges: { kinds: badgeKinds, top: topBadges }, events });
  } catch (err) { logger.error({ err }, "[feature-usage] failed"); res.status(500).json({ error: "Failed" }); }
});

export default router;
