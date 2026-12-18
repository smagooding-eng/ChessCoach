// Live Play server: WebSocket transport, matchmaking, game state machine, bot fallback.
// Supports two modes: 'casual' (no rating change) and 'ranked' (Glicko-2 update).

import { openingFromMoves } from "./openingName";
import { awardGameBadges } from "./badges";
import type { Server as HttpServer, IncomingMessage } from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { Chess } from 'chess.js';
import crypto from 'crypto';
import { db, gamesTable } from '@workspace/db';
import { sql } from 'drizzle-orm';
import { getSession, SESSION_COOKIE } from './auth';
import { logger } from './logger';
import { getBotMove, botThinkMs } from './botEngine';
import { findPersonaForRating, getAllPersonas, type Persona } from './personaPool';
import { updateRating, DEFAULT_RATING } from './glicko2';
import { fetchChessComProfile } from './chesscom';
import { fetchLichessProfile } from './lichess';
import { usersTable, gameChallengesTable } from '@workspace/db';
import { eq, and } from 'drizzle-orm';
import { notifyUser } from './notify';
import { announceSeek } from './seekBroadcast';

export type TimeControlId = 'bullet_1_0' | 'bullet_2_1' | 'blitz_3_0' | 'blitz_3_2' | 'blitz_5_0' | 'blitz_5_3' | 'rapid_10_0' | 'rapid_10_5' | 'rapid_15_0' | 'rapid_15_10' | 'classical_30_0' | 'classical_30_20';
export type Mode = 'casual' | 'ranked';

interface TimeControlSpec { id: TimeControlId; initialMs: number; incrementMs: number; label: string; }
// Every Lichess quick-pairing clock (so a search can be handed to Lichess's matching pool), plus 15+0.
const TIME_CONTROLS: Record<TimeControlId, TimeControlSpec> = {
  bullet_1_0: { id: 'bullet_1_0', initialMs: 1 * 60 * 1000, incrementMs: 0 * 1000, label: '1 min' },
  bullet_2_1: { id: 'bullet_2_1', initialMs: 2 * 60 * 1000, incrementMs: 1 * 1000, label: '2 | 1' },
  blitz_3_0: { id: 'blitz_3_0', initialMs: 3 * 60 * 1000, incrementMs: 0 * 1000, label: '3 min' },
  blitz_3_2: { id: 'blitz_3_2', initialMs: 3 * 60 * 1000, incrementMs: 2 * 1000, label: '3 | 2' },
  blitz_5_0: { id: 'blitz_5_0', initialMs: 5 * 60 * 1000, incrementMs: 0 * 1000, label: '5 min' },
  blitz_5_3: { id: 'blitz_5_3', initialMs: 5 * 60 * 1000, incrementMs: 3 * 1000, label: '5 | 3' },
  rapid_10_0: { id: 'rapid_10_0', initialMs: 10 * 60 * 1000, incrementMs: 0 * 1000, label: '10 min' },
  rapid_10_5: { id: 'rapid_10_5', initialMs: 10 * 60 * 1000, incrementMs: 5 * 1000, label: '10 | 5' },
  rapid_15_0: { id: 'rapid_15_0', initialMs: 15 * 60 * 1000, incrementMs: 0 * 1000, label: '15 min' },
  rapid_15_10: { id: 'rapid_15_10', initialMs: 15 * 60 * 1000, incrementMs: 10 * 1000, label: '15 | 10' },
  classical_30_0: { id: 'classical_30_0', initialMs: 30 * 60 * 1000, incrementMs: 0 * 1000, label: '30 min' },
  classical_30_20: { id: 'classical_30_20', initialMs: 30 * 60 * 1000, incrementMs: 20 * 1000, label: '30 | 20' },
};

// No automatic bot: after this long in the queue the client offers a clearly
// labeled bot game (casual only) that the player can choose to start.
const BOT_OFFER_MS = 20 * 1000;
// Until there are enough real players around, a search with no one to play
// starts a bot game on its own after this long.
// Real people first: 30 s looking for a ChessScout opponent (members with notifications get
// told someone's looking), then (Lichess connected) 20 s more on Lichess, then a bot.
const AUTO_BOT_MS = Math.max(30 * 1000, parseInt(process.env.LIVE_AUTO_BOT_MS || "") || 0);
// also searching Lichess (from the start): Lichess lobby games take a while, so wait well past that
const LICHESS_BOT_MS = 90 * 1000;
// Other ChessScout players are on Live play right now (free, not in a game): give them a
// good chance to take the game before Lichess or a bot does.
const HANDOFF_PEOPLE_HERE_MS = 45 * 1000;
// No Lichess connected (nothing else to search): a bot after 7 seconds, 20 when
// someone else here is free and might take the game.
const QUICK_BOT_MS = 7 * 1000, QUICK_BOT_PEOPLE_HERE_MS = 20 * 1000;
function othersFreeHere(userId: string): number {
  let n = 0;
  for (const u of userSockets.keys()) if (u !== userId && !userActiveGame.has(u)) n++;
  return n;
}
// Searchers who went to play on Lichess (their screen tells us), so a late joiner hears why.
const onLichessSince = new Map<string, number>();
// A ChessScout player wants to play someone who's in a bot game: waiting for them to switch.
interface SwitchAsk { joinerId: string; joinerName: string; joinerWs: WebSocket; gameId: string; timer: ReturnType<typeof setTimeout> }
const switchAsks = new Map<string, SwitchAsk>(); // seekerId -> ask
const DISCONNECT_GRACE_MS = 30 * 1000;    // opponent disconnect → 30s to reconnect
const WIDEN_INTERVAL_MS = 2_000;          // periodic match scanner
const HUMAN_COUNTRIES = [
  'US','CA','GB','DE','FR','IT','ES','NL','BR','AR','MX','PL','RU','UA','TR','IN','PH',
  'AU','NZ','ZA','SE','NO','DK','FI','PT','GR','JP','KR','VN','CL','CO','PE','RO','HU','CZ','BE','IE','CH',
];
function hashStr(s: string): number { let h = 0; for (let i = 0; i < s.length; i++) { h = (h * 31 + s.charCodeAt(i)) | 0; } return h >>> 0; }
// Same title distribution as bots so titles never act as a "human vs bot" tell.
const HUMAN_TITLES: (string | null)[] = [null,null,null,null,null,null,null,null,null,null,null,null,null,null,null,null,null,null,null,'NM','CM','FM','IM'];

interface HumanProfileData { country: string; title: string | null; avatar: string; memberSinceYear: number }

function defaultHumanProfile(userId: string, username: string, createdAtIso?: string): HumanProfileData {
  const h = hashStr(userId);
  // Only real data is shown for people: no invented country or title.
  // (Country/title come from their linked chess.com / Lichess profile when
  // available; otherwise they're left blank.)
  const country = '';
  const title: string | null = null;
  void HUMAN_COUNTRIES; void HUMAN_TITLES;
  const memberSinceYear = createdAtIso ? new Date(createdAtIso).getFullYear() : (2014 + ((h >>> 13) % 11));
  const avatar = `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(username)}&backgroundType=gradientLinear`;
  return { country, title, avatar, memberSinceYear };
}

// Cache of resolved human profile data per userId. Real data fetched once per
// process from chess.com / lichess (when the user has a linked handle), then
// merged with deterministic defaults so every field is always populated —
// matching the bot persona shape exactly. Bots get the same treatment via
// personaPool, so flag/title/avatar can never be used as a "this is a bot" tell.
const humanProfileCache = new Map<string, HumanProfileData>();
const humanProfileInflight = new Map<string, Promise<HumanProfileData>>();

async function resolveHumanProfile(userId: string, username: string): Promise<HumanProfileData> {
  const cached = humanProfileCache.get(userId);
  if (cached) return cached;
  const inflight = humanProfileInflight.get(userId);
  if (inflight) return inflight;
  const p = (async () => {
    const fallback = defaultHumanProfile(userId, username);
    let chesscom: string | null = null;
    let lichess: string | null = null;
    let dbCreatedAt: Date | null = null;
    try {
      const rows = await db.select({
        chesscomUsername: usersTable.chesscomUsername,
        lichessUsername: usersTable.lichessUsername,
        createdAt: usersTable.createdAt,
        profileImageUrl: usersTable.profileImageUrl,
      }).from(usersTable).where(eq(usersTable.id, userId)).limit(1);
      const u = rows[0];
      if (u) {
        chesscom = u.chesscomUsername ?? null;
        lichess = u.lichessUsername ?? null;
        dbCreatedAt = u.createdAt ?? null;
        if (u.profileImageUrl) fallback.avatar = u.profileImageUrl;
      }
    } catch (e) {
      logger.warn({ e, userId }, 'resolveHumanProfile: user lookup failed');
    }
    if (dbCreatedAt) fallback.memberSinceYear = new Date(dbCreatedAt).getFullYear();

    let country: string | undefined;
    let title: string | undefined;
    let avatar: string | undefined;

    // Bound external fetches so a slow chess.com / lichess response can't
    // delay match start. If the timeout fires, fallback values are used; the
    // result is cached either way so subsequent matches benefit from a
    // background refresh on next request.
    const withTimeout = <T,>(p: Promise<T>, ms: number): Promise<T | null> =>
      new Promise(resolve => {
        let done = false;
        const timer = setTimeout(() => { if (!done) { done = true; resolve(null); } }, ms);
        p.then(v => { if (!done) { done = true; clearTimeout(timer); resolve(v); } })
         .catch(() => { if (!done) { done = true; clearTimeout(timer); resolve(null); } });
      });

    if (chesscom) {
      const cp = await withTimeout(fetchChessComProfile(chesscom), 1500);
      if (cp) {
        if (cp.country && /^[A-Za-z]{2}$/.test(cp.country)) country = cp.country.toUpperCase();
        if (cp.title) title = cp.title;
        if (cp.avatar) avatar = cp.avatar;
        if (cp.joined) fallback.memberSinceYear = new Date(cp.joined * 1000).getFullYear();
      }
    }
    if ((!country || !title) && lichess) {
      const lp = await withTimeout(fetchLichessProfile(lichess), 1500);
      if (lp) {
        if (!country && lp.country && /^[A-Za-z]{2}$/.test(lp.country)) country = lp.country.toUpperCase();
        if (!title && lp.title) title = lp.title;
        if (lp.createdAt) fallback.memberSinceYear = new Date(lp.createdAt).getFullYear();
      }
    }

    const resolved: HumanProfileData = {
      country: country ?? fallback.country,
      title: title ?? fallback.title,
      // A picture the player uploaded themselves wins over their Chess.com avatar.
      avatar: (fallback.avatar && fallback.avatar.includes('/api/avatars/')) ? fallback.avatar : (avatar ?? fallback.avatar),
      memberSinceYear: fallback.memberSinceYear,
    };
    humanProfileCache.set(userId, resolved);
    humanProfileInflight.delete(userId);
    return resolved;
  })();
  humanProfileInflight.set(userId, p);
  return p;
}

interface Player {
  kind: 'human' | 'bot';
  userId?: string;
  username: string;
  rating: number;
  country: string;
  title: string | null;
  avatar: string;
  memberSinceYear: number;
  personaId?: string;
}

interface LiveGame {
  id: string;
  mode: Mode;
  white: Player;
  black: Player;
  tc: TimeControlSpec;
  chess: Chess;
  whiteTimeMs: number;
  blackTimeMs: number;
  lastTickAt: number;
  status: 'active' | 'finished';
  result?: 'white' | 'black' | 'draw';
  termination?: 'checkmate' | 'resignation' | 'timeout' | 'stalemate' | 'draw_repetition' | 'draw_50' | 'draw_insufficient' | 'draw_agreement' | 'abandoned';
  startedAt: number;
  finishedAt?: number;
  sanMoves: string[];
  ratingSnapshots: { white?: { userId: string; rating: number; rd: number; vol: number }; black?: { userId: string; rating: number; rd: number; vol: number } };
  ratingAfter: { white?: { rating: number; rd: number; vol: number }; black?: { rating: number; rd: number; vol: number } };
  expireTimer?: ReturnType<typeof setTimeout>;
  botTimer?: ReturnType<typeof setTimeout>;
  ratingDelta: { white: number; black: number };
  // DB ids in the unified games table after persistence (for deep-linking to Review)
  dbGameIds: { white?: number; black?: number };
  // Pending draw offer from a side; cleared after one move
  drawOfferFrom?: 'w' | 'b';
  // Per-side ply at which a draw offer was last made. Used to enforce
  // "single offer per side per side-to-move" — a side cannot re-offer
  // (after a decline or otherwise) until at least one move has been
  // played to advance the ply. Indexed by side.
  lastDrawOfferPly: { w: number; b: number };
  // Abandonment: a player who leaves the game (switches app/tab, closes it,
  // or loses connection) has 30s to come back or they lose. `away` holds the
  // deadline for each side that's currently gone; the timers live in
  // disconnectTimers.
  disconnectTimers: { w?: ReturnType<typeof setTimeout>; b?: ReturnType<typeof setTimeout> };
  away: { w?: AwayInfo; b?: AwayInfo };
  // Last time each side's app said "I'm here and on screen", and whether
  // their app sends those heartbeats at all (older builds don't).
  lastSeen: { w: number; b: number };
  heartbeat: { w: boolean; b: boolean };
  // Rematch: which side has asked, the new game once it starts, and who has
  // gone back to the lobby (so offers to them fail fast).
  rematchFrom?: 'w' | 'b';
  rematchGameId?: string;
  leftAfter: { w: boolean; b: boolean };
  // Arena tournament this game belongs to (scored on finish, no rematch).
  tournamentId?: string;
  // Bot games: the one takeback allowed per game has been used.
  takebackUsed?: boolean;
}

interface AwayInfo { deadline: number; reason: 'left' | 'offline' }

interface WaitingPlayer {
  userId: string;
  username: string;
  rating: number;
  ws: WebSocket;
  tc: TimeControlSpec;
  mode: Mode;
  joinedAt: number;
}

const games = new Map<string, LiveGame>();
const subscribers = new Map<string, Set<WebSocket>>();        // gameId -> sockets
const userActiveGame = new Map<string, string>();             // userId -> gameId
const userSockets = new Map<string, Set<WebSocket>>();        // userId -> sockets
// queues keyed by `${tcId}:${mode}`
const queues = new Map<string, WaitingPlayer[]>();
function queueKey(tc: TimeControlId, mode: Mode) { return `${tc}:${mode}`; }
for (const id of Object.keys(TIME_CONTROLS) as TimeControlId[]) {
  for (const m of ['casual', 'ranked'] as Mode[]) queues.set(queueKey(id, m), []);
}
// "Play anyone": players happy with any clock wait in `any:<mode>`. They're
// matched with whoever is searching at the same mode (taking that player's
// clock), or with each other at 10 minutes. With few people online this
// keeps everyone in one pool instead of eight.
const FLEX_DEFAULT_TC: TimeControlId = 'rapid_10_0';
const flexKey = (mode: Mode) => `any:${mode}`;
for (const m of ['casual', 'ranked'] as Mode[]) queues.set(flexKey(m), []);
export const FLEX_LABEL = 'Any clock';

const wsUser = new WeakMap<WebSocket, { userId: string; username: string }>();

function send(ws: WebSocket, msg: any) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}

function broadcast(gameId: string, msg: any) {
  const set = subscribers.get(gameId);
  if (!set) return;
  for (const ws of set) send(ws, msg);
}

function gamePublicState(g: LiveGame) {
  let whiteTimeMs = g.whiteTimeMs;
  let blackTimeMs = g.blackTimeMs;
  if (g.status === 'active') {
    const elapsed = Date.now() - g.lastTickAt;
    if (g.chess.turn() === 'w') whiteTimeMs = Math.max(0, whiteTimeMs - elapsed);
    else blackTimeMs = Math.max(0, blackTimeMs - elapsed);
  }
  return {
    id: g.id,
    mode: g.mode,
    fen: g.chess.fen(),
    sanMoves: g.sanMoves,
    turn: g.chess.turn() as 'w' | 'b',
    status: g.status,
    result: g.result,
    termination: g.termination,
    whiteTimeMs,
    blackTimeMs,
    increment: g.tc.incrementMs,
    timeControl: { id: g.tc.id, initial: g.tc.initialMs, increment: g.tc.incrementMs, label: g.tc.label },
    white: publicPlayer(g.white),
    black: publicPlayer(g.black),
    drawOfferFrom: g.drawOfferFrom,
    ratingDelta: g.status === 'finished' ? g.ratingDelta : undefined,
    dbGameIds: g.status === 'finished' ? g.dbGameIds : undefined,
    away: g.status === 'active' ? { w: g.away.w, b: g.away.b } : {},
    serverNow: Date.now(),
    rematchFrom: g.status === 'finished' ? g.rematchFrom : undefined,
    tournamentId: g.tournamentId,
    takebackUsed: !!g.takebackUsed,
  };
}

function publicPlayer(p: Player) {
  // Bots are always labeled (isBot) so players know who they're playing.
  return {
    username: p.username,
    rating: Math.round(p.rating),
    country: p.country,
    title: p.title,
    avatar: p.avatar,
    memberSinceYear: p.memberSinceYear,
    isBot: p.kind === 'bot',
    // lets the other player add you as a friend after the game
    userId: p.kind === 'human' ? p.userId : undefined,
  };
}

interface DbResult<T> { rows?: T[] }
function rowsOf<T>(res: unknown): T[] {
  if (Array.isArray(res)) return res as T[];
  const r = res as DbResult<T>;
  return r?.rows ?? [];
}

interface RatingRow { rating: number | string; rd: number | string; vol: number | string; games_played: number | string }
export async function loadUserRating(userId: string, tc: TimeControlId | string): Promise<{ rating: number; rd: number; vol: number; gamesPlayed: number }> {
  const res = await db.execute(sql`SELECT rating, rd, vol, games_played FROM user_live_ratings WHERE user_id = ${userId} AND time_control = ${tc}`);
  const rows = rowsOf<RatingRow>(res);
  if (rows.length > 0) {
    const r = rows[0];
    return { rating: Number(r.rating), rd: Number(r.rd), vol: Number(r.vol), gamesPlayed: Number(r.games_played) };
  }
  return { ...DEFAULT_RATING, gamesPlayed: 0 };
}

export async function saveUserRating(userId: string, tc: TimeControlId | string, rating: number, rd: number, vol: number, gamesPlayedDelta: number) {
  await db.execute(sql`
    INSERT INTO user_live_ratings (user_id, time_control, rating, rd, vol, games_played, updated_at)
    VALUES (${userId}, ${tc}, ${rating}, ${rd}, ${vol}, ${gamesPlayedDelta}, now())
    ON CONFLICT (user_id, time_control) DO UPDATE SET
      rating = EXCLUDED.rating, rd = EXCLUDED.rd, vol = EXCLUDED.vol,
      games_played = user_live_ratings.games_played + ${gamesPlayedDelta},
      updated_at = now()
  `);
}

export async function seedRatingFromImports(userId: string, tc: TimeControlId | string): Promise<{ rating: number; rd: number; vol: number; gamesPlayed: number }> {
  const existing = await loadUserRating(userId, tc);
  // Once a member has played a rated game here, their ChessScout rating is their own.
  if (existing.gamesPlayed > 0) return existing;
  // Until then it starts from the average of their current Chess.com and Lichess ratings
  // (each platform's most recent game), refreshed every time so it follows new imports.
  try {
    interface Row { rating: number | string | null }
    const res = await db.execute(sql`
      WITH me AS (
        SELECT LOWER(chesscom_username) AS u FROM users WHERE id = ${userId} AND chesscom_username IS NOT NULL
        UNION ALL
        SELECT LOWER(lichess_username) FROM users WHERE id = ${userId} AND lichess_username IS NOT NULL
      )
      SELECT (SELECT CASE WHEN LOWER(g.white_username) = me.u THEN g.white_rating ELSE g.black_rating END
                FROM games g
               WHERE g.username = me.u AND g.platform <> 'chessscout'
                 AND (CASE WHEN LOWER(g.white_username) = me.u THEN g.white_rating ELSE g.black_rating END) > 0
               ORDER BY g.played_at DESC LIMIT 1) AS rating
        FROM me
    `);
    const ratings = rowsOf<Row>(res).map((r) => Number(r.rating)).filter((n) => n > 0);
    if (ratings.length > 0) {
      const avg = Math.round(ratings.reduce((a, b) => a + b, 0) / ratings.length);
      const seeded = Math.max(400, Math.min(2800, avg));
      if (seeded !== Math.round(existing.rating) || existing.rd !== 200) await saveUserRating(userId, tc, seeded, 200, DEFAULT_RATING.vol, 0);
      return { rating: seeded, rd: 200, vol: DEFAULT_RATING.vol, gamesPlayed: 0 };
    }
  } catch (e) {
    logger.warn({ e }, 'seedRatingFromImports failed');
  }
  if (existing.rating !== DEFAULT_RATING.rating) return existing; // e.g. seeded from the onboarding game
  // No imports: persist the 1200 baseline so matchmaking and rating snapshot agree.
  await saveUserRating(userId, tc, 1200, 350, DEFAULT_RATING.vol, 0);
  return { rating: 1200, rd: 350, vol: DEFAULT_RATING.vol, gamesPlayed: 0 };
}

/**
 * Seeds a new user's initial rating from the outcome of the onboarding
 * practice-bot game (played against the 1200-rated bot), for users who
 * don't yet have imported game history to seed from. Only applies if no
 * real rating exists yet — never overwrites an established one. Uses a
 * modest adjustment (not import-level confidence) and doesn't count as a
 * played game, matching the same convention as import-based seeding.
 */
export async function seedRatingFromOnboardingGame(userId: string, outcome: 'win' | 'loss' | 'draw'): Promise<number> {
  const delta = outcome === 'win' ? 80 : outcome === 'loss' ? -80 : 0;
  const seeded = Math.max(600, Math.min(2400, 1200 + delta));

  for (const tc of Object.keys(TIME_CONTROLS) as TimeControlId[]) {
    const existing = await loadUserRating(userId, tc);
    if (existing.gamesPlayed > 0) continue; // never overwrite an established rating
    await saveUserRating(userId, tc, seeded, 300, DEFAULT_RATING.vol, 0);
  }
  return seeded;
}

function generateGameId() { return crypto.randomBytes(8).toString('hex'); }

async function createGame(white: Player, black: Player, tc: TimeControlSpec, mode: Mode): Promise<LiveGame> {
  const game: LiveGame = {
    id: generateGameId(),
    mode, white, black, tc,
    chess: new Chess(),
    whiteTimeMs: tc.initialMs,
    blackTimeMs: tc.initialMs,
    lastTickAt: Date.now(),
    status: 'active',
    startedAt: Date.now(),
    sanMoves: [],
    ratingSnapshots: {},
    ratingAfter: {},
    ratingDelta: { white: 0, black: 0 },
    dbGameIds: {},
    lastDrawOfferPly: { w: -1, b: -1 },
    disconnectTimers: {},
    away: {},
    lastSeen: { w: Date.now(), b: Date.now() },
    heartbeat: { w: false, b: false },
    leftAfter: { w: false, b: false },
  };

  for (const color of ['white', 'black'] as const) {
    const p = color === 'white' ? white : black;
    if (p.kind === 'human' && p.userId) {
      const cur = await loadUserRating(p.userId, tc.id);
      game.ratingSnapshots[color] = { userId: p.userId, rating: cur.rating, rd: cur.rd, vol: cur.vol };
    }
  }

  games.set(game.id, game);
  if (white.kind === 'human' && white.userId) userActiveGame.set(white.userId, game.id);
  if (black.kind === 'human' && black.userId) userActiveGame.set(black.userId, game.id);
  scheduleExpire(game);
  scheduleBotIfNeeded(game);
  return game;
}

function scheduleExpire(g: LiveGame) {
  if (g.expireTimer) clearTimeout(g.expireTimer);
  if (g.status !== 'active') return;
  const turn = g.chess.turn();
  const remaining = turn === 'w' ? g.whiteTimeMs : g.blackTimeMs;
  const elapsed = Date.now() - g.lastTickAt;
  const ms = Math.max(0, remaining - elapsed);
  g.expireTimer = setTimeout(() => {
    if (g.status !== 'active') return;
    finishGame(g, turn === 'w' ? 'black' : 'white', 'timeout');
  }, ms + 50);
}

function scheduleBotIfNeeded(g: LiveGame) {
  if (g.botTimer) { clearTimeout(g.botTimer); g.botTimer = undefined; }
  if (g.status !== 'active') return;
  const turn = g.chess.turn();
  const player = turn === 'w' ? g.white : g.black;
  if (player.kind !== 'bot') return;
  const moves = g.chess.moves();
  if (moves.length === 0) return;
  const think = botThinkMs(player.rating, moves.length);
  g.botTimer = setTimeout(() => {
    if (g.status !== 'active') return;
    if (g.chess.turn() !== turn) return;
    // Never leave a bot game stuck: if the engine has no answer, play any legal move.
    let san: string | null = null;
    try { san = getBotMove(g.chess.fen(), player.rating); } catch (err) { logger.warn({ err, gameId: g.id }, 'bot move failed'); }
    if (!san || !applyMoveInternal(g, san)) {
      const legal = g.chess.moves();
      if (legal.length && g.status === 'active' && g.chess.turn() === turn) applyMoveInternal(g, legal[Math.floor(Math.random() * legal.length)]);
    }
  }, think);
}

function applyMoveInternal(g: LiveGame, san: string): boolean {
  const now = Date.now();
  const elapsed = now - g.lastTickAt;
  const turnBefore = g.chess.turn();
  const remainingBefore = turnBefore === 'w' ? g.whiteTimeMs : g.blackTimeMs;
  if (remainingBefore - elapsed <= 0) {
    finishGame(g, turnBefore === 'w' ? 'black' : 'white', 'timeout');
    return false;
  }
  const moveResult = g.chess.move(san);
  if (!moveResult) return false;
  const moverColor = moveResult.color;
  if (moverColor === 'w') g.whiteTimeMs = Math.max(0, g.whiteTimeMs - elapsed) + g.tc.incrementMs;
  else g.blackTimeMs = Math.max(0, g.blackTimeMs - elapsed) + g.tc.incrementMs;
  g.lastTickAt = now;
  g.sanMoves.push(moveResult.san);
  // Any active draw offer is auto-declined when the offerer's opponent moves
  if (g.drawOfferFrom && g.drawOfferFrom !== moverColor) g.drawOfferFrom = undefined;
  // The mover making a move clears their own offer too (no double-offer spam)
  if (g.drawOfferFrom === moverColor) g.drawOfferFrom = undefined;

  if (g.chess.isCheckmate()) { finishGame(g, moverColor === 'w' ? 'white' : 'black', 'checkmate'); return true; }
  if (g.chess.isStalemate()) { finishGame(g, 'draw', 'stalemate'); return true; }
  if (g.chess.isThreefoldRepetition()) { finishGame(g, 'draw', 'draw_repetition'); return true; }
  if (g.chess.isInsufficientMaterial()) { finishGame(g, 'draw', 'draw_insufficient'); return true; }
  if (g.chess.isDraw()) { finishGame(g, 'draw', 'draw_50'); return true; }

  scheduleExpire(g);
  scheduleBotIfNeeded(g);
  broadcast(g.id, { type: 'state', state: gamePublicState(g) });
  return true;
}

function finishGame(g: LiveGame, result: 'white' | 'black' | 'draw', termination: NonNullable<LiveGame['termination']>) {
  if (g.status === 'finished') return;
  g.status = 'finished';
  g.result = result;
  g.termination = termination;
  g.finishedAt = Date.now();
  if (g.expireTimer) { clearTimeout(g.expireTimer); g.expireTimer = undefined; }
  if (g.botTimer) { clearTimeout(g.botTimer); g.botTimer = undefined; }
  if (g.disconnectTimers.w) { clearTimeout(g.disconnectTimers.w); g.disconnectTimers.w = undefined; }
  if (g.disconnectTimers.b) { clearTimeout(g.disconnectTimers.b); g.disconnectTimers.b = undefined; }
  g.away = {};

  void persistFinishedGame(g)
    .then(() => broadcast(g.id, { type: 'state', state: gamePublicState(g) }))
    .catch(err => {
      logger.error({ err, gameId: g.id }, 'persistFinishedGame failed');
      broadcast(g.id, { type: 'state', state: gamePublicState(g) });
    });

  if (g.white.kind === 'human' && g.white.userId) userActiveGame.delete(g.white.userId);
  if (g.black.kind === 'human' && g.black.userId) userActiveGame.delete(g.black.userId);
  if (g.tournamentId) void recordTournamentResult(g).catch(err => logger.warn({ err, gameId: g.id }, 'tournament result failed'));
  for (const p of [g.white, g.black]) {
    if (p.kind === 'human' && p.userId) void startPendingForCreator(p.userId).catch(() => {});
  }

  setTimeout(() => {
    games.delete(g.id);
    subscribers.delete(g.id);
  }, 5 * 60 * 1000);
}

async function persistFinishedGame(g: LiveGame) {
  // Aborted: over after only one or two moves. Like Chess.com it doesn't count: no rating
  // change and not saved to anyone's games (tournament games still count).
  if (g.sanMoves.length < 3 && !g.tournamentId) return;
  const wScore = g.result === 'white' ? 1 : g.result === 'draw' ? 0.5 : 0;
  const bScore = 1 - wScore;
  const ws = g.ratingSnapshots.white;
  const bs = g.ratingSnapshots.black;

  // Games between two members always count toward ChessScout ratings (Glicko-2), whatever the
  // queue they came from; a casual tournament stays unrated. Ranked games against bots count too.
  const twoMembers = g.white.kind === 'human' && g.black.kind === 'human' && !!ws && !!bs;
  if (g.mode === 'ranked' || (twoMembers && !g.tournamentId)) {
    if (ws) {
      const opp = bs ? { rating: bs.rating, rd: bs.rd, vol: bs.vol } : { rating: g.black.rating, rd: 80, vol: DEFAULT_RATING.vol };
      const newW = updateRating({ rating: ws.rating, rd: ws.rd, vol: ws.vol }, opp, wScore);
      g.ratingDelta.white = Math.round(newW.rating - ws.rating);
      g.ratingAfter.white = newW;
      await saveUserRating(ws.userId, g.tc.id, newW.rating, newW.rd, newW.vol, 1);
    }
    if (bs) {
      const opp = ws ? { rating: ws.rating, rd: ws.rd, vol: ws.vol } : { rating: g.white.rating, rd: 80, vol: DEFAULT_RATING.vol };
      const newB = updateRating({ rating: bs.rating, rd: bs.rd, vol: bs.vol }, opp, bScore);
      g.ratingDelta.black = Math.round(newB.rating - bs.rating);
      g.ratingAfter.black = newB;
      await saveUserRating(bs.userId, g.tc.id, newB.rating, newB.rd, newB.vol, 1);
    }
  }

  // Build PGN
  const pgnChess = new Chess();
  for (const san of g.sanMoves) pgnChess.move(san);
  pgnChess.header(
    'Event', `ChessScout ${g.mode === 'ranked' ? 'Ranked' : 'Casual'} ${g.tc.label}`,
    'Site', 'ChessScout.net',
    'Date', new Date(g.startedAt).toISOString().slice(0, 10).replace(/-/g, '.'),
    'White', g.white.username,
    'Black', g.black.username,
    'Result', g.result === 'white' ? '1-0' : g.result === 'black' ? '0-1' : '1/2-1/2',
    'WhiteElo', String(Math.round(g.white.rating)),
    'BlackElo', String(Math.round(g.black.rating)),
    'TimeControl', `${Math.floor(g.tc.initialMs / 1000)}+${Math.floor(g.tc.incrementMs / 1000)}`,
    'Termination', g.termination ?? '',
  );
  const pgn = pgnChess.pgn();

  // Persist live_games row (canonical record)
  try {
    await db.execute(sql`
      INSERT INTO live_games (
        id, mode, time_control, white_user_id, black_user_id,
        white_username, black_username, white_persona_id, black_persona_id,
        result, termination, pgn,
        white_rating_before, black_rating_before, white_rating_after, black_rating_after,
        started_at, finished_at
      ) VALUES (
        ${g.id}, ${g.mode}, ${g.tc.id},
        ${g.white.userId ?? null}, ${g.black.userId ?? null},
        ${g.white.username}, ${g.black.username},
        ${g.white.personaId ?? null}, ${g.black.personaId ?? null},
        ${g.result}, ${g.termination}, ${pgn},
        ${ws?.rating ?? null}, ${bs?.rating ?? null},
        ${g.ratingAfter.white?.rating ?? null}, ${g.ratingAfter.black?.rating ?? null},
        ${new Date(g.startedAt).toISOString()}, ${new Date(g.finishedAt!).toISOString()}
      )
    `);
  } catch (e) {
    logger.warn({ e, gameId: g.id }, 'failed to persist live_games row');
  }

  // Badges from this game (its opening, tactics played): each member's new ones are shown on
  // the game-over screen (GET /me/badges/game?source=live:ID).
  for (const [side, pl] of [['w', g.white], ['b', g.black]] as const) {
    if (pl.kind !== 'human' || !pl.userId) continue;
    const res = g.result === 'draw' ? 'draw' : (g.result === 'white') === (side === 'w') ? 'win' : 'loss';
    void awardGameBadges(pl.userId, pgn, side, res, `live:${g.id}`);
  }

  // Dual-write per human player into the unified games table so it appears in Dashboard/Games/Review.
  const playedAtIso = new Date(g.startedAt);
  const tcLabel = `${Math.floor(g.tc.initialMs / 60000)}+${Math.floor(g.tc.incrementMs / 1000)}`;
  for (const side of ['white', 'black'] as const) {
    const p = side === 'white' ? g.white : g.black;
    if (p.kind !== 'human' || !p.userId) continue;
    const playedAsWhite = side === 'white';
    const won = (g.result === 'white' && playedAsWhite) || (g.result === 'black' && !playedAsWhite);
    const lost = (g.result === 'black' && playedAsWhite) || (g.result === 'white' && !playedAsWhite);
    const resultStr = won ? 'win' : lost ? 'loss' : 'draw';
    try {
      const inserted = await db.insert(gamesTable).values({
        userId: p.userId,
        username: (side === 'white' ? g.black : g.white).kind === 'bot' ? `${p.username.toLowerCase()} (bot games)` : p.username.toLowerCase(),
        pgn,
        whiteUsername: g.white.username,
        blackUsername: g.black.username,
        whiteRating: Math.round(g.white.rating),
        blackRating: Math.round(g.black.rating),
        result: resultStr,
        timeControl: tcLabel,
        opening: openingFromMoves(pgn)?.name ?? null,
        eco: openingFromMoves(pgn)?.eco ?? null,
        playedAt: playedAtIso,
        url: null,
        // A game against a bot is listed under Bots, not ChessScout games.
        platform: (side === 'white' ? g.black : g.white).kind === 'bot' ? 'bot' : 'chessscout',
      }).returning({ id: gamesTable.id });
      const insertedId = inserted[0]?.id;
      if (typeof insertedId === 'number') g.dbGameIds[side] = insertedId;
    } catch (e) {
      logger.warn({ e, gameId: g.id, userId: p.userId }, 'failed to persist live game into games table');
    }
  }
}

// --- Matchmaking with widening bracket ---

function matchWindowFor(joinedAt: number): number {
  const waitedSec = (Date.now() - joinedAt) / 1000;
  // start at 100, +50 every 5s, max 800
  return Math.min(800, 100 + Math.floor(waitedSec / 5) * 50);
}

function tryMatchInQueue(key: string) {
  const queue = queues.get(key)!;
  if (queue.length < 2) return;
  // Sort by joinedAt to prioritize longest waiters
  const sorted = [...queue].sort((a, b) => a.joinedAt - b.joinedAt);
  for (let i = 0; i < sorted.length; i++) {
    const a = sorted[i];
    if (userActiveGame.has(a.userId)) continue;
    const aWin = matchWindowFor(a.joinedAt);
    for (let j = i + 1; j < sorted.length; j++) {
      const b = sorted[j];
      // Never pair someone with themselves (two searches from the same account)
      if (b.userId === a.userId || userActiveGame.has(b.userId)) continue;
      const bWin = matchWindowFor(b.joinedAt);
      const window = Math.max(aWin, bWin);
      if (Math.abs(a.rating - b.rating) <= window) {
        // Match!
        const idxA = queue.indexOf(a);
        const idxB = queue.indexOf(b);
        if (idxA < 0 || idxB < 0) return;
        // Remove highest index first
        if (idxA > idxB) { queue.splice(idxA, 1); queue.splice(idxB, 1); }
        else { queue.splice(idxB, 1); queue.splice(idxA, 1); }
        void startHumanMatch(a, b);
        return;
      }
    }
  }
}

async function startHumanMatch(a: WaitingPlayer, b: WaitingPlayer) {
  if (a.userId === b.userId) {
    // Same account twice (shouldn't happen any more): no game against themselves;
    // the newest search gets a normal opponent instead of being left waiting.
    const newer = a.joinedAt >= b.joinedAt ? a : b;
    void spawnBotMatch(newer.ws, newer.userId, newer.username, newer.tc.id as TimeControlId).catch(() => {});
    return;
  }
  const whiteFirst = Math.random() < 0.5;
  const [aProfile, bProfile] = await Promise.all([
    resolveHumanProfile(a.userId, a.username),
    resolveHumanProfile(b.userId, b.username),
  ]);
  const aPlayer: Player = { kind: 'human', userId: a.userId, username: a.username, rating: a.rating, ...aProfile };
  const bPlayer: Player = { kind: 'human', userId: b.userId, username: b.username, rating: b.rating, ...bProfile };
  const game = await createGame(whiteFirst ? aPlayer : bPlayer, whiteFirst ? bPlayer : aPlayer, a.tc, a.mode);
  subscribeWs(a.ws, game.id);
  subscribeWs(b.ws, game.id);
  send(a.ws, { type: 'match_found', state: gamePublicState(game), color: whiteFirst ? 'w' : 'b' });
  send(b.ws, { type: 'match_found', state: gamePublicState(game), color: whiteFirst ? 'b' : 'w' });
}

// A flexible player takes the longest-waiting player at any clock (same mode,
// within the rating window); the game uses that player's clock.
function tryMatchFlex(mode: Mode) {
  const flex = queues.get(flexKey(mode))!;
  for (const a of [...flex].sort((x, y) => x.joinedAt - y.joinedAt)) {
    if (userActiveGame.has(a.userId)) continue;
    let best: { w: WaitingPlayer; list: WaitingPlayer[] } | null = null;
    for (const [key, list] of queues) {
      if (key.startsWith('any:') || !key.endsWith(`:${mode}`)) continue;
      for (const b of list) {
        if (b.userId === a.userId || userActiveGame.has(b.userId)) continue;
        const window = Math.max(matchWindowFor(a.joinedAt), matchWindowFor(b.joinedAt));
        if (Math.abs(a.rating - b.rating) > window) continue;
        if (!best || b.joinedAt < best.w.joinedAt) best = { w: b, list };
      }
    }
    if (best) {
      flex.splice(flex.indexOf(a), 1);
      best.list.splice(best.list.indexOf(best.w), 1);
      void startHumanMatch(best.w, a);
      return;
    }
  }
}
function tryMatchAll() {
  for (const key of queues.keys()) tryMatchInQueue(key);
  tryMatchFlex('casual');
  tryMatchFlex('ranked');
}

setInterval(tryMatchAll, WIDEN_INTERVAL_MS).unref();

async function joinQueue(ws: WebSocket, userId: string, username: string, tcIdIn: TimeControlId | 'any', mode: Mode, noAutoBot = false, quickBot = false) {
  const flex = tcIdIn === 'any';
  const tcId: TimeControlId = flex ? FLEX_DEFAULT_TC : tcIdIn;
  const existing = userActiveGame.get(userId);
  if (existing) {
    const g = games.get(existing);
    if (g) {
      send(ws, { type: 'match_found', state: gamePublicState(g), color: g.white.userId === userId ? 'w' : 'b' });
      subscribeWs(ws, g.id);
      return;
    }
  }
  cancelQueue(userId);
  const tc = TIME_CONTROLS[tcId];
  if (!tc) { send(ws, { type: 'error', message: 'Invalid time control' }); return; }
  if (mode !== 'casual' && mode !== 'ranked') { send(ws, { type: 'error', message: 'Invalid mode' }); return; }

  const seed = await seedRatingFromImports(userId, tcId);
  const myRating = seed.rating;
  onLichessSince.delete(userId);
  // People here who could take the game: Lichess / the bot wait a little longer.
  const peopleHere = othersFreeHere(userId) > 0;
  const handoffMs = quickBot && !noAutoBot ? (peopleHere ? QUICK_BOT_PEOPLE_HERE_MS : QUICK_BOT_MS) : peopleHere ? HANDOFF_PEOPLE_HERE_MS : AUTO_BOT_MS;

  // A second search from the same account may have started while we were looking up the
  // rating (double tap, phone + computer, reconnect): only the newest one waits.
  if (userActiveGame.has(userId)) {
    const g = games.get(userActiveGame.get(userId)!);
    if (g) { subscribeWs(ws, g.id); send(ws, { type: 'match_found', state: gamePublicState(g), color: g.white.userId === userId ? 'w' : 'b' }); }
    return;
  }
  cancelQueue(userId);

  const key = flex ? flexKey(mode) : queueKey(tcId, mode);
  const queue = queues.get(key)!;
  const joinedAt0 = Date.now();
  queue.push({ userId, username, rating: myRating, ws, tc, mode, joinedAt: joinedAt0 });
  send(ws, { type: 'queued', tcId: flex ? 'any' : tcId, mode, botOfferMs: BOT_OFFER_MS, autoBotMs: handoffMs, handoffMs });
  // Nobody to play after a short wait: start a game against a bot opponent (a little later
  // when the app is also looking for a real game on Lichess).
  const joinedAt = joinedAt0;
  setTimeout(() => {
    if (userActiveGame.has(userId)) return;
    const still = (queues.get(key) ?? []).find((w) => w.userId === userId && w.joinedAt === joinedAt);
    if (!still || still.ws.readyState !== WebSocket.OPEN) return;
    void spawnBotMatch(still.ws, userId, username, flex ? 'any' : tcId).catch(() => {});
  }, noAutoBot ? Math.max(LICHESS_BOT_MS, handoffMs) : handoffMs);
  // Try immediate match (same clock first, then anyone flexible)
  tryMatchInQueue(key);
  if (queue.some(w => w.userId === userId)) tryMatchFlex(mode);
  // Still waiting? Tell everyone with notifications on.
  if (queue.some(w => w.userId === userId)) {
    announceSeek({ kind: 'live', seekerId: userId, seekerName: username, timeControl: flex ? 'any' : tcId, label: flex ? FLEX_LABEL : tc.label, mode, rating: myRating },
      (uid) => userActiveGame.has(uid));
  }
}

// Someone tapped a "<name> is looking for a game" alert. If that player is
// still searching, they play each other right away; otherwise the tapper is
// told it's gone (and the app offers to challenge them instead).
async function joinSeek(ws: WebSocket, userId: string, username: string, seekerId: string) {
  if (!seekerId || seekerId === userId) { send(ws, { type: 'seek_gone', seekerId, self: true }); return; }
  if (userActiveGame.has(userId)) {
    const g = games.get(userActiveGame.get(userId)!);
    const opp = g ? (g.white.userId === userId ? g.black : g.white) : undefined;
    // Your own bot game gives way to a real player (bot games are casual).
    if (g && g.status === 'active' && opp?.kind === 'bot') await pauseBotGame(g, userId);
    else if (g) { subscribeWs(ws, g.id); send(ws, { type: 'match_found', state: gamePublicState(g), color: g.white.userId === userId ? 'w' : 'b' }); return; }
  }
  let seeker: WaitingPlayer | undefined;
  let list: WaitingPlayer[] | undefined;
  for (const l of queues.values()) {
    const w = l.find(x => x.userId === seekerId);
    if (w) { seeker = w; list = l; break; }
  }
  if (!seeker || !list || seeker.ws.readyState !== WebSocket.OPEN || userActiveGame.has(seekerId)) {
    // Playing a bot (a stand-in because nobody was around): ask them to switch to you.
    const gid = userActiveGame.get(seekerId);
    const g = gid ? games.get(gid) : undefined;
    const opp = g ? (g.white.userId === seekerId ? g.black : g.white) : undefined;
    if (g && g.status === 'active' && opp?.kind === 'bot' && userSockets.has(seekerId) && !switchAsks.has(seekerId)) {
      cancelQueue(userId);
      const timer = setTimeout(() => {
        const a = switchAsks.get(seekerId);
        if (!a || a.joinerId !== userId) return;
        switchAsks.delete(seekerId);
        for (const sw of userSockets.get(seekerId) ?? []) send(sw, { type: 'switch_offer_gone' });
        send(ws, { type: 'seek_gone', seekerId, reason: 'declined' });
      }, 25_000);
      switchAsks.set(seekerId, { joinerId: userId, joinerName: username, joinerWs: ws, gameId: g.id, timer });
      for (const sw of userSockets.get(seekerId) ?? []) send(sw, { type: 'switch_offer', from: username });
      send(ws, { type: 'seek_waiting', seekerId, reason: 'bot' });
      return;
    }
    const lichessAt = onLichessSince.get(seekerId);
    const reason = lichessAt && Date.now() - lichessAt < 40 * 60_000 ? 'lichess' : userActiveGame.has(seekerId) ? 'game' : 'gone';
    send(ws, { type: 'seek_gone', seekerId, reason });
    return;
  }
  // Claim them before any await so a second tapper can't get them too.
  list.splice(list.indexOf(seeker), 1);
  cancelQueue(userId);
  const seed = await seedRatingFromImports(userId, seeker.tc.id);
  const me: WaitingPlayer = { userId, username, rating: seed.rating, ws, tc: seeker.tc, mode: seeker.mode, joinedAt: Date.now() };
  if (seeker.ws.readyState !== WebSocket.OPEN || userActiveGame.has(seekerId)) { send(ws, { type: 'seek_gone', seekerId }); return; }
  await startHumanMatch(seeker, me);
}

// The player in a bot game said yes to the ChessScout player who wants a game: the bot game
// is paused and saved (position and both clocks) to finish later, and the real one starts.
async function acceptSwitch(ws: WebSocket, userId: string, username: string) {
  const a = switchAsks.get(userId);
  if (!a) { send(ws, { type: 'switch_offer_gone' }); return; }
  clearTimeout(a.timer); switchAsks.delete(userId);
  if (a.joinerWs.readyState !== WebSocket.OPEN || userActiveGame.has(a.joinerId)) { send(ws, { type: 'switch_offer_gone' }); return; }
  const g = games.get(a.gameId);
  const tc = g?.tc ?? TIME_CONTROLS[FLEX_DEFAULT_TC];
  if (g && g.status === 'active') await pauseBotGame(g, userId);
  const [seedMe, seedThem] = await Promise.all([seedRatingFromImports(userId, tc.id), seedRatingFromImports(a.joinerId, tc.id)]);
  if (a.joinerWs.readyState !== WebSocket.OPEN) { send(ws, { type: 'switch_offer_gone' }); return; }
  await startHumanMatch(
    { userId, username, rating: seedMe.rating, ws, tc, mode: 'casual', joinedAt: Date.now() },
    { userId: a.joinerId, username: a.joinerName, rating: seedThem.rating, ws: a.joinerWs, tc, mode: 'casual', joinedAt: Date.now() },
  );
}

// ── Paused bot games ────────────────────────────────────────────────────────
// A bot game put aside because a real player wanted a game. Saved exactly (moves, both clocks,
// the bot) and shown in the player's active games until they finish it. The only way a bot
// game ever shows up there.
let pausedTableReady: Promise<void> | null = null;
function ensurePausedTable(): Promise<void> {
  pausedTableReady ??= db.execute(sql`CREATE TABLE IF NOT EXISTS live_paused_bot_games (id VARCHAR PRIMARY KEY, user_id VARCHAR NOT NULL, data JSONB NOT NULL, paused_at TIMESTAMPTZ NOT NULL DEFAULT now())`).then(() => undefined).catch(() => { pausedTableReady = null; });
  return pausedTableReady;
}
type PausedData = { tc: TimeControlId; white: Player; black: Player; sanMoves: string[]; whiteTimeMs: number; blackTimeMs: number; startedAt: number; takebackUsed?: boolean };

async function pauseBotGame(g: LiveGame, userId: string) {
  if (g.status !== 'active') return;
  const elapsed = Date.now() - g.lastTickAt;
  const turn = g.chess.turn();
  const data: PausedData = {
    tc: g.tc.id as TimeControlId, white: g.white, black: g.black, sanMoves: [...g.sanMoves],
    whiteTimeMs: turn === 'w' ? Math.max(1000, g.whiteTimeMs - elapsed) : g.whiteTimeMs,
    blackTimeMs: turn === 'b' ? Math.max(1000, g.blackTimeMs - elapsed) : g.blackTimeMs,
    startedAt: g.startedAt, takebackUsed: g.takebackUsed,
  };
  // stop it here without finishing it (nothing is scored or saved to game history)
  g.status = 'finished';
  if (g.expireTimer) { clearTimeout(g.expireTimer); g.expireTimer = undefined; }
  if (g.botTimer) { clearTimeout(g.botTimer); g.botTimer = undefined; }
  if (g.disconnectTimers.w) { clearTimeout(g.disconnectTimers.w); g.disconnectTimers.w = undefined; }
  if (g.disconnectTimers.b) { clearTimeout(g.disconnectTimers.b); g.disconnectTimers.b = undefined; }
  userActiveGame.delete(userId);
  games.delete(g.id); subscribers.delete(g.id);
  try {
    await ensurePausedTable();
    await db.execute(sql`INSERT INTO live_paused_bot_games (id, user_id, data) VALUES (${g.id}, ${userId}, ${JSON.stringify(data)}::jsonb) ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, paused_at = now()`);
  } catch (err) { logger.warn({ err, gameId: g.id }, 'pause bot game failed'); }
}

/** The player's paused bot games, for their active games list. */
export async function listPausedBotGames(userId: string) {
  await ensurePausedTable();
  const r: any = await db.execute(sql`SELECT id, data, paused_at FROM live_paused_bot_games WHERE user_id = ${userId} ORDER BY paused_at DESC`);
  return (r.rows ?? r).map((row: any) => {
    const d: PausedData = typeof row.data === 'string' ? JSON.parse(row.data) : row.data;
    const meWhite = d.white.userId === userId;
    const bot = meWhite ? d.black : d.white;
    const turn = d.sanMoves.length % 2 === 0 ? 'w' : 'b';
    return {
      id: row.id, opponent: bot.username, opponentRating: bot.rating, color: meWhite ? 'w' : 'b', label: TIME_CONTROLS[d.tc]?.label ?? '',
      moves: Math.ceil(d.sanMoves.length / 2), yourMove: turn === (meWhite ? 'w' : 'b'),
      yourTimeMs: meWhite ? d.whiteTimeMs : d.blackTimeMs, theirTimeMs: meWhite ? d.blackTimeMs : d.whiteTimeMs, pausedAt: row.paused_at,
    };
  });
}

async function resumePausedBotGame(ws: WebSocket, userId: string, id: string) {
  if (userActiveGame.has(userId)) { send(ws, { type: 'error', message: 'Finish your current game first.' }); return; }
  await ensurePausedTable();
  const r: any = await db.execute(sql`DELETE FROM live_paused_bot_games WHERE id = ${id} AND user_id = ${userId} RETURNING data`);
  const row = (r.rows ?? r)[0];
  if (!row) { send(ws, { type: 'error', message: 'That game is no longer saved.' }); return; }
  const d: PausedData = typeof row.data === 'string' ? JSON.parse(row.data) : row.data;
  const tc = TIME_CONTROLS[d.tc] ?? TIME_CONTROLS[FLEX_DEFAULT_TC];
  cancelQueue(userId);
  const game = await createGame(d.white, d.black, tc, 'casual');
  if (game.botTimer) { clearTimeout(game.botTimer); game.botTimer = undefined; }
  for (const san of d.sanMoves) { try { game.chess.move(san); } catch { break; } }
  game.sanMoves = [...d.sanMoves];
  game.whiteTimeMs = d.whiteTimeMs; game.blackTimeMs = d.blackTimeMs;
  game.lastTickAt = Date.now(); game.startedAt = d.startedAt; game.takebackUsed = d.takebackUsed;
  scheduleExpire(game);
  scheduleBotIfNeeded(game);
  subscribeWs(ws, game.id);
  send(ws, { type: 'match_found', state: gamePublicState(game), color: d.white.userId === userId ? 'w' : 'b' });
}

function cancelQueue(userId: string) {
  // Remove every waiting entry for this account (there should only ever be one).
  for (const list of queues.values()) {
    for (let i = list.length - 1; i >= 0; i--) if (list[i].userId === userId) list.splice(i, 1);
  }
}

// Track the last bot persona served per user so they don't see the same one twice in a row.
const userLastPersona = new Map<string, string>();
// Which bot opponents each player has already met, so they never get the same
// one twice (kept in the database so a restart doesn't forget; once they've met
// them all, it starts over).
const metPersonas = new Map<string, Set<string>>();
let metTableReady: Promise<void> | null = null;
function ensureMetTable(): Promise<void> {
  metTableReady ??= db.execute(sql`CREATE TABLE IF NOT EXISTS live_bot_opponents (user_id VARCHAR NOT NULL, persona_id VARCHAR NOT NULL, met_at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY (user_id, persona_id))`).then(() => undefined).catch(() => { metTableReady = null; });
  return metTableReady;
}
async function personasMet(userId: string): Promise<Set<string>> {
  const hit = metPersonas.get(userId);
  if (hit) return hit;
  const set = new Set<string>();
  try {
    await ensureMetTable();
    const r: any = await db.execute(sql`SELECT persona_id FROM live_bot_opponents WHERE user_id = ${userId}`);
    for (const row of (Array.isArray(r) ? r : r?.rows ?? []) as { persona_id: string }[]) set.add(row.persona_id);
  } catch { /* start fresh */ }
  metPersonas.set(userId, set);
  return set;
}
function rememberMet(userId: string, personaId: string) {
  metPersonas.get(userId)?.add(personaId);
  void ensureMetTable().then(() => db.execute(sql`INSERT INTO live_bot_opponents (user_id, persona_id) VALUES (${userId}, ${personaId}) ON CONFLICT DO NOTHING`)).catch(() => {});
}
async function forgetMet(userId: string) {
  metPersonas.set(userId, new Set());
  try { await db.execute(sql`DELETE FROM live_bot_opponents WHERE user_id = ${userId}`); } catch { /* ignore */ }
}

// No one free to play: a bot opponent with an ordinary name and avatar, a
// rating close to the player's (different every time) and never one they've
// met before. It still carries a small "Bot" tag (isBot) and the game is
// always casual, so it never affects anyone's rating.
async function spawnBotMatch(ws: WebSocket, userId: string, username: string, tcIdIn: TimeControlId | 'any') {
  const tcId: TimeControlId = tcIdIn === 'any' ? FLEX_DEFAULT_TC : tcIdIn;
  cancelQueue(userId);
  const tc = TIME_CONTROLS[tcId];
  if (!tc) { send(ws, { type: 'error', message: 'Invalid time control' }); return; }
  if (userActiveGame.has(userId)) return;
  const seed = await seedRatingFromImports(userId, tcId);
  const userRating = seed.rating;
  const botRating = Math.round(Math.max(400, Math.min(2600, userRating + (Math.random() * 240 - 120))));
  let exclude = await personasMet(userId);
  if (exclude.size >= getAllPersonas().length - 1) { await forgetMet(userId); exclude = new Set(); }
  const last = userLastPersona.get(userId);
  if (last) exclude = new Set([...exclude, last]);
  const persona: Persona = findPersonaForRating(botRating, exclude);
  userLastPersona.set(userId, persona.id);
  rememberMet(userId, persona.id);
  const userProfile = await resolveHumanProfile(userId, username);
  const userPlayer: Player = { kind: 'human', userId, username, rating: userRating, ...userProfile };
  const botPlayer: Player = {
    kind: 'bot', username: persona.username, rating: botRating,
    country: persona.country, title: null,
    avatar: persona.avatar,
    memberSinceYear: persona.memberSinceYear, personaId: persona.id,
  };
  const userIsWhite = Math.random() < 0.5;
  const game = await createGame(userIsWhite ? userPlayer : botPlayer, userIsWhite ? botPlayer : userPlayer, tc, 'casual');
  subscribeWs(ws, game.id);
  send(ws, { type: 'match_found', state: gamePublicState(game), color: userIsWhite ? 'w' : 'b' });
}

// ── Challenge links (live) ─────────────────────────────────────────────────
// A friend opens /challenge/<code> and accepts. If the creator has the app
// open the game starts straight away; if not, they get a push notification
// and the game starts the moment they open Live play (the friend waits on a
// "waiting for <name>" screen meanwhile).
interface PendingChallenge { code: string; creatorUserId: string; acceptorUserId: string; acceptorUsername: string; acceptorWs: WebSocket; isRequest?: boolean }
const pendingChallenges = new Map<string, PendingChallenge>(); // code -> waiting acceptor

async function startChallengeGame(code: string): Promise<boolean> {
  const pending = pendingChallenges.get(code);
  if (!pending) return false;
  const creatorSockets = userSockets.get(pending.creatorUserId);
  if (!creatorSockets || creatorSockets.size === 0) return false;
  if (pending.acceptorWs.readyState !== WebSocket.OPEN) { pendingChallenges.delete(code); return false; }
  if (userActiveGame.has(pending.creatorUserId) || userActiveGame.has(pending.acceptorUserId)) return false;
  // Claim it before any await so two callers can't both start it.
  pendingChallenges.delete(code);
  const [ch] = await db.select().from(gameChallengesTable).where(eq(gameChallengesTable.code, code));
  const tc = ch ? TIME_CONTROLS[ch.timeControl as TimeControlId] : undefined;
  if (!ch || !tc || ch.gameId) return false;
  // A request through an open link only starts once the owner has accepted it.
  if (ch.parentCode && ch.status !== 'approved') {
    if (!pendingChallenges.has(code)) pendingChallenges.set(code, pending);
    return false;
  }
  cancelQueue(pending.creatorUserId);
  cancelQueue(pending.acceptorUserId);

  const mode: Mode = ch.mode === 'ranked' ? 'ranked' : 'casual';
  const [cr, ar] = await Promise.all([
    seedRatingFromImports(pending.creatorUserId, tc.id),
    seedRatingFromImports(pending.acceptorUserId, tc.id),
  ]);
  const [cp, ap] = await Promise.all([
    resolveHumanProfile(pending.creatorUserId, ch.creatorUsername),
    resolveHumanProfile(pending.acceptorUserId, pending.acceptorUsername),
  ]);
  const creator: Player = { kind: 'human', userId: pending.creatorUserId, username: ch.creatorUsername, rating: cr.rating, ...cp };
  const acceptor: Player = { kind: 'human', userId: pending.acceptorUserId, username: pending.acceptorUsername, rating: ar.rating, ...ap };
  const creatorWhite = ch.color === 'white' ? true : ch.color === 'black' ? false : Math.random() < 0.5;
  const game = await createGame(creatorWhite ? creator : acceptor, creatorWhite ? acceptor : creator, tc, mode);
  await db.update(gameChallengesTable).set({ gameId: game.id, status: 'started' }).where(eq(gameChallengesTable.code, code));

  for (const cws of creatorSockets) {
    subscribeWs(cws, game.id);
    send(cws, { type: 'match_found', state: gamePublicState(game), color: creatorWhite ? 'w' : 'b' });
  }
  subscribeWs(pending.acceptorWs, game.id);
  send(pending.acceptorWs, { type: 'match_found', state: gamePublicState(game), color: creatorWhite ? 'b' : 'w' });
  return true;
}

async function acceptLiveChallenge(ws: WebSocket, userId: string, username: string, code: string) {
  const [ch] = await db.select().from(gameChallengesTable).where(eq(gameChallengesTable.code, String(code)));
  if (!ch || ch.kind !== 'live') return send(ws, { type: 'error', message: 'Challenge not found' });
  if (ch.creatorUserId === userId) return send(ws, { type: 'error', message: "That's your own challenge — send the link to a friend." });
  if (ch.open) return send(ws, { type: 'error', message: 'Send a challenge request from the link page first' });
  // Request made through someone's open link: wait here until they accept.
  if (ch.parentCode) {
    if (ch.acceptedByUserId !== userId) return send(ws, { type: 'error', message: 'This challenge request belongs to someone else' });
    if (ch.status === 'declined') return send(ws, { type: 'error', message: `${ch.creatorUsername} declined your challenge` });
    if (ch.status === 'cancelled') return send(ws, { type: 'error', message: 'This request was withdrawn' });
    if (ch.status === 'started' || ch.gameId) return send(ws, { type: 'error', message: 'This challenge has already been played' });
    if (new Date(ch.expiresAt).getTime() < Date.now()) return send(ws, { type: 'error', message: 'This request has expired — send a new one' });
    if (userActiveGame.has(userId)) return send(ws, { type: 'error', message: 'Finish your current game first' });
    pendingChallenges.set(ch.code, { code: ch.code, creatorUserId: ch.creatorUserId, acceptorUserId: userId, acceptorUsername: username, acceptorWs: ws, isRequest: true });
    cancelQueue(userId);
    if (await startChallengeGame(ch.code)) return;
    send(ws, { type: 'challenge_waiting', code: ch.code, creator: ch.creatorUsername, request: ch.status !== 'approved' });
    return;
  }
  if (new Date(ch.expiresAt).getTime() < Date.now()) return send(ws, { type: 'error', message: 'This challenge has expired' });
  if (ch.status === 'cancelled') return send(ws, { type: 'error', message: 'This challenge was cancelled' });
  if (ch.status === 'declined') return send(ws, { type: 'error', message: 'You declined this challenge' });
  if (ch.status === 'started' || ch.gameId) return send(ws, { type: 'error', message: 'This challenge has already been played' });
  if (ch.status === 'accepted' && ch.acceptedByUserId !== userId) return send(ws, { type: 'error', message: 'Someone already accepted this challenge' });
  if (userActiveGame.has(userId)) return send(ws, { type: 'error', message: 'Finish your current game first' });

  const claimed = await db.update(gameChallengesTable).set({ status: 'accepted', acceptedByUserId: userId, acceptedByUsername: username })
    .where(and(eq(gameChallengesTable.code, ch.code), eq(gameChallengesTable.status, ch.status)))
    .returning({ code: gameChallengesTable.code });
  if (claimed.length === 0) return send(ws, { type: 'error', message: 'Someone already accepted this challenge' });
  pendingChallenges.set(ch.code, { code: ch.code, creatorUserId: ch.creatorUserId, acceptorUserId: userId, acceptorUsername: username, acceptorWs: ws });
  cancelQueue(userId);

  if (await startChallengeGame(ch.code)) return;
  // Creator isn't online -- tell them, and let the friend wait.
  send(ws, { type: 'challenge_waiting', code: ch.code, creator: ch.creatorUsername });
  notifyUser(ch.creatorUserId, {
    kind: 'challenge',
    title: 'Challenge accepted',
    body: `${username} accepted your ${TIME_CONTROLS[ch.timeControl as TimeControlId]?.label ?? ''} challenge and is waiting. Tap to play.`,
    url: '/live',
    open: true,
  }).catch(err => logger.warn({ err }, 'challenge accepted push failed'));
}

// Owner accepts a live request (from the request page -> /live?approve=CODE).
// Starts right away if the requester is waiting; otherwise tells them to come
// back and keeps the owner on a waiting screen.
async function approveLiveRequest(ws: WebSocket, userId: string, code: string) {
  const [ch] = await db.select().from(gameChallengesTable).where(eq(gameChallengesTable.code, String(code)));
  if (!ch || !ch.parentCode || ch.kind !== 'live' || ch.creatorUserId !== userId) return send(ws, { type: 'error', message: 'Challenge request not found' });
  if (ch.status === 'cancelled') return send(ws, { type: 'error', message: `${ch.acceptedByUsername ?? 'They'} withdrew the request` });
  if (ch.status === 'declined') return send(ws, { type: 'error', message: 'You declined this request' });
  if (ch.status === 'started' || ch.gameId) return send(ws, { type: 'error', message: 'This challenge has already been played' });
  if (new Date(ch.expiresAt).getTime() < Date.now()) return send(ws, { type: 'error', message: 'This request has expired' });
  if (userActiveGame.has(userId)) return send(ws, { type: 'error', message: 'Finish your current game first' });
  if (ch.status === 'requested') {
    await db.update(gameChallengesTable).set({ status: 'approved' })
      .where(and(eq(gameChallengesTable.code, ch.code), eq(gameChallengesTable.status, 'requested')));
  }
  cancelQueue(userId);
  if (await startChallengeGame(ch.code)) return;
  send(ws, { type: 'challenge_waiting', code: ch.code, creator: ch.acceptedByUsername ?? 'your opponent', approving: true });
  if (ch.acceptedByUserId) {
    notifyUser(ch.acceptedByUserId, {
      kind: 'challenge',
      title: 'Challenge accepted!',
      body: `${ch.creatorUsername} accepted your ${TIME_CONTROLS[ch.timeControl as TimeControlId]?.label ?? ''} challenge and is waiting. Tap to play now.`,
      url: `/live?challenge=${ch.code}`,
      open: true,
    }).catch(err => logger.warn({ err }, 'request approved push failed'));
  }
}

/** Tell someone waiting on a live request that it's off (declined/withdrawn). */
export function cancelLiveRequestWaiter(code: string, message: string) {
  const p = pendingChallenges.get(code);
  if (!p) return;
  pendingChallenges.delete(code);
  send(p.acceptorWs, { type: 'error', message });
}

function dropPendingForSocket(ws: WebSocket) {
  for (const [code, p] of pendingChallenges) {
    if (p.acceptorWs === ws) {
      pendingChallenges.delete(code);
      // reopen so the link works again
      void db.update(gameChallengesTable).set({ status: 'open', acceptedByUserId: null, acceptedByUsername: null })
        .where(and(eq(gameChallengesTable.code, code), eq(gameChallengesTable.status, 'accepted')))
        .catch(() => {});
    }
  }
}

async function startPendingForCreator(userId: string) {
  for (const p of pendingChallenges.values()) {
    if (p.creatorUserId === userId) await startChallengeGame(p.code);
  }
}

function subscribeWs(ws: WebSocket, gameId: string) {
  let set = subscribers.get(gameId);
  if (!set) { set = new Set(); subscribers.set(gameId, set); }
  set.add(ws);
}

function unsubscribeAll(ws: WebSocket) {
  for (const set of subscribers.values()) set.delete(ws);
}

function handleMove(ws: WebSocket, userId: string, gameId: string, san: string) {
  const g = games.get(gameId);
  if (!g) return send(ws, { type: 'error', message: 'Game not found' });
  if (g.status !== 'active') return;
  const turn = g.chess.turn();
  const player = turn === 'w' ? g.white : g.black;
  if (player.kind !== 'human' || player.userId !== userId) {
    return send(ws, { type: 'error', message: 'Not your turn' });
  }
  markBack(g, turn);
  const ok = applyMoveInternal(g, san);
  if (!ok) return send(ws, { type: 'error', message: 'Illegal move' });
}

// ── Abandonment ────────────────────────────────────────────────────────────
const AWAY_LIMIT_MS = DISCONNECT_GRACE_MS;   // 30s away = loss by abandonment
const HEARTBEAT_STALE_MS = 12_000;           // app pings every 5s while on screen
const socketVisible = new WeakMap<WebSocket, boolean>();

function sideOfUser(g: LiveGame, userId: string | undefined): 'w' | 'b' | null {
  if (!userId) return null;
  if (g.white.kind === 'human' && g.white.userId === userId) return 'w';
  if (g.black.kind === 'human' && g.black.userId === userId) return 'b';
  return null;
}

function markAway(g: LiveGame, side: 'w' | 'b', deadline: number, reason: AwayInfo['reason']) {
  if (g.status !== 'active') return;
  const player = side === 'w' ? g.white : g.black;
  if (player.kind !== 'human') return;
  const cur = g.away[side];
  if (cur) {
    // Already counting down: never extend it; just note a lost connection.
    if (reason === 'offline' && cur.reason !== 'offline') { cur.reason = 'offline'; broadcast(g.id, { type: 'state', state: gamePublicState(g) }); }
    return;
  }
  g.away[side] = { deadline, reason };
  if (g.disconnectTimers[side]) clearTimeout(g.disconnectTimers[side]!);
  g.disconnectTimers[side] = setTimeout(() => {
    g.disconnectTimers[side] = undefined;
    if (g.status !== 'active' || !g.away[side]) return;
    finishGame(g, side === 'w' ? 'black' : 'white', 'abandoned');
  }, Math.max(0, deadline - Date.now()));
  broadcast(g.id, { type: 'state', state: gamePublicState(g) });
  // Nudge them on their phone/desktop -- they're not looking at the game.
  if (player.userId) {
    const secs = Math.max(1, Math.round((deadline - Date.now()) / 1000));
    notifyUser(player.userId, {
      kind: 'live',
      title: 'Come back to your game!',
      body: `You'll lose by abandonment in ${secs} seconds.`,
      url: '/live',
      tag: `cs:live:${g.id}`,
    }).catch(() => {});
  }
}

function markBack(g: LiveGame, side: 'w' | 'b') {
  g.lastSeen[side] = Date.now();
  if (!g.away[side]) return;
  g.away[side] = undefined;
  if (g.disconnectTimers[side]) { clearTimeout(g.disconnectTimers[side]!); g.disconnectTimers[side] = undefined; }
  if (g.status === 'active') broadcast(g.id, { type: 'state', state: gamePublicState(g) });
}

/** Any of this user's sockets watching the game and on screen (besides `except`)? */
function hasVisibleSocket(g: LiveGame, userId: string, except?: WebSocket): boolean {
  const subs = subscribers.get(g.id);
  const mine = userSockets.get(userId);
  if (!subs || !mine) return false;
  for (const s of mine) {
    if (s === except || s.readyState !== WebSocket.OPEN) continue;
    if (subs.has(s) && socketVisible.get(s) !== false) return true;
  }
  return false;
}

// The app reports when the game goes off screen (other app/tab, phone
// locked) and pings every 5s while it's on screen.
function handlePresence(ws: WebSocket, userId: string, gameId: string, visible: boolean) {
  const g = games.get(gameId);
  if (!g || g.status !== 'active') return;
  const side = sideOfUser(g, userId);
  if (!side) return;
  socketVisible.set(ws, visible);
  if (visible) {
    g.heartbeat[side] = true;
    markBack(g, side);
  } else if (!hasVisibleSocket(g, userId, ws)) {
    markAway(g, side, Date.now() + AWAY_LIMIT_MS, 'left');
  }
}

// Catch apps that went away without saying so (phone suspended the page,
// browser killed the tab): no heartbeat for 12s counts as gone, with the
// 30s measured from the last time we heard from them.
setInterval(() => {
  const now = Date.now();
  for (const g of games.values()) {
    if (g.status !== 'active') continue;
    for (const side of ['w', 'b'] as const) {
      if (!g.heartbeat[side] || g.away[side]) continue;
      if (now - g.lastSeen[side] > HEARTBEAT_STALE_MS) {
        markAway(g, side, Math.max(g.lastSeen[side] + AWAY_LIMIT_MS, now + 5_000), 'left');
      }
    }
  }
}, 2_000).unref();

// ── Rematch ────────────────────────────────────────────────────────────────
// Either player can ask once the game is over; it starts when the other one
// says yes (straight away against a bot). Colors swap, same time control and
// mode.
async function handleRematchOffer(ws: WebSocket, userId: string, gameId: string) {
  const g = games.get(gameId);
  if (!g || g.status !== 'finished') return send(ws, { type: 'error', message: 'Rematch is no longer available' });
  const side = sideOfUser(g, userId);
  if (!side) return;
  if (g.rematchGameId) return;
  if (g.tournamentId) return send(ws, { type: 'error', message: 'No rematches in a tournament. Head back for your next pairing.' });
  const other: 'w' | 'b' = side === 'w' ? 'b' : 'w';
  const opp = other === 'w' ? g.white : g.black;
  if (opp.kind === 'human') {
    if (g.leftAfter[other] || !opp.userId || !userSockets.has(opp.userId)) {
      return send(ws, { type: 'error', message: 'Your opponent has left' });
    }
    if (userActiveGame.has(opp.userId)) return send(ws, { type: 'error', message: 'Your opponent is already in another game' });
  }
  if (userActiveGame.has(userId)) return send(ws, { type: 'error', message: 'Finish your current game first' });
  if (opp.kind === 'bot' || g.rematchFrom === other) { await startRematch(g); return; }
  g.rematchFrom = side;
  broadcast(g.id, { type: 'state', state: gamePublicState(g) });
}

function handleRematchDecline(userId: string, gameId: string) {
  const g = games.get(gameId);
  if (!g || g.status !== 'finished' || !g.rematchFrom) return;
  const side = sideOfUser(g, userId);
  if (!side) return;
  g.rematchFrom = undefined;
  broadcast(g.id, { type: 'rematch_declined', by: side });
  broadcast(g.id, { type: 'state', state: gamePublicState(g) });
}

// Player went back to the lobby after the game: cancel any rematch request.
function handleLeaveFinished(userId: string, gameId: string) {
  const g = games.get(gameId);
  if (!g || g.status !== 'finished') return;
  const side = sideOfUser(g, userId);
  if (!side) return;
  g.leftAfter[side] = true;
  if (g.rematchFrom) {
    g.rematchFrom = undefined;
    broadcast(g.id, { type: 'rematch_declined', by: side, left: true });
    broadcast(g.id, { type: 'state', state: gamePublicState(g) });
  }
}

async function startRematch(g: LiveGame) {
  if (g.rematchGameId) return;
  g.rematchGameId = 'starting';
  const refresh = async (p: Player): Promise<Player> => {
    if (p.kind !== 'human' || !p.userId) return p;
    const r = await loadUserRating(p.userId, g.tc.id).catch(() => null);
    return r ? { ...p, rating: r.rating } : p;
  };
  try {
    const [newWhite, newBlack] = await Promise.all([refresh(g.black), refresh(g.white)]);
    const ng = await createGame(newWhite, newBlack, g.tc, g.mode);
    g.rematchGameId = ng.id;
    g.rematchFrom = undefined;
    for (const s of subscribers.get(g.id) ?? []) {
      const uid = wsUser.get(s)?.userId;
      const color = uid ? sideOfUser(ng, uid) : null;
      if (!color) continue;
      subscribeWs(s, ng.id);
      send(s, { type: 'match_found', state: gamePublicState(ng), color });
    }
  } catch (err) {
    g.rematchGameId = undefined;
    logger.warn({ err, gameId: g.id }, 'rematch failed');
    broadcast(g.id, { type: 'error', message: "Couldn't start the rematch" });
  }
}

function handleResign(ws: WebSocket, userId: string, gameId: string) {
  const g = games.get(gameId);
  if (!g || g.status !== 'active') return;
  if (g.white.userId === userId) finishGame(g, 'black', 'resignation');
  else if (g.black.userId === userId) finishGame(g, 'white', 'resignation');
}

// Bot games only (always casual): one takeback per game -- your last move, plus the bot's
// reply if it already played. Time already used stays used.
function handleTakeback(ws: WebSocket, userId: string, gameId: string) {
  const g = games.get(gameId);
  if (!g || g.status !== 'active') return;
  const mySide: 'w' | 'b' | null = g.white.userId === userId ? 'w' : g.black.userId === userId ? 'b' : null;
  if (!mySide) return;
  const opp = mySide === 'w' ? g.black : g.white;
  if (opp.kind !== 'bot') return send(ws, { type: 'error', message: 'Takebacks are only for bot games' });
  if (g.takebackUsed) return send(ws, { type: 'error', message: 'You get one takeback per game' });
  const hist = g.chess.history({ verbose: true });
  const n = hist.length > 0 && hist[hist.length - 1].color !== mySide ? 2 : 1;
  if (hist.length < n || hist[hist.length - n].color !== mySide) return send(ws, { type: 'error', message: 'No move of yours to take back' });
  if (g.botTimer) { clearTimeout(g.botTimer); g.botTimer = undefined; }
  // Charge the side on move for the time it has used so far, then restart the clock for you.
  const now = Date.now();
  const elapsed = now - g.lastTickAt;
  if (g.chess.turn() === 'w') g.whiteTimeMs = Math.max(0, g.whiteTimeMs - elapsed);
  else g.blackTimeMs = Math.max(0, g.blackTimeMs - elapsed);
  g.lastTickAt = now;
  for (let i = 0; i < n; i++) { g.chess.undo(); g.sanMoves.pop(); }
  g.takebackUsed = true;
  g.drawOfferFrom = undefined;
  scheduleExpire(g);
  scheduleBotIfNeeded(g);
  broadcast(g.id, { type: 'state', state: gamePublicState(g) });
}

function handleDrawOffer(ws: WebSocket, userId: string, gameId: string) {
  const g = games.get(gameId);
  if (!g || g.status !== 'active') return;
  let mySide: 'w' | 'b' | null = null;
  if (g.white.userId === userId) mySide = 'w';
  else if (g.black.userId === userId) mySide = 'b';
  if (!mySide) return;
  // Server-authoritative draw rules:
  //  - You may only offer a draw on your own turn (matches standard chess UX
  //    and prevents spamming offers while the opponent is thinking).
  //  - Single offer per side per side-to-move: if you already have an offer
  //    standing on this turn, ignore re-offers; if your opponent already has
  //    one standing, you should accept/decline that instead of overwriting.
  if (g.chess.turn() !== mySide) return send(ws, { type: 'error', message: 'You can only offer a draw on your own turn' });
  if (g.drawOfferFrom) return; // an offer (yours or opponent's) is already pending — no overwrite
  // One offer per side per side-to-move: ply increases on every move, so a
  // decline followed by an immediate re-offer (same ply) is rejected here
  // until the offerer has actually moved and ply has advanced.
  const currentPly = g.sanMoves.length;
  if (g.lastDrawOfferPly[mySide] === currentPly) {
    return send(ws, { type: 'error', message: 'You already offered a draw this turn — make a move first' });
  }
  const oppPlayer = mySide === 'w' ? g.black : g.white;
  g.drawOfferFrom = mySide;
  g.lastDrawOfferPly[mySide] = currentPly;
  broadcast(g.id, { type: 'state', state: gamePublicState(g) });
  if (oppPlayer.kind === 'bot') {
    // Behave like a human: think for 1.5–4s, then accept (~15%) or decline.
    // In losing positions for the bot, accept rate goes up. We keep it lightweight.
    const delay = 1500 + Math.floor(Math.random() * 2500);
    setTimeout(() => {
      if (g.status !== 'active' || g.drawOfferFrom !== mySide) return;
      const accept = Math.random() < 0.15;
      if (accept) finishGame(g, 'draw', 'draw_agreement');
      else { g.drawOfferFrom = undefined; broadcast(g.id, { type: 'draw_declined' }); broadcast(g.id, { type: 'state', state: gamePublicState(g) }); }
    }, delay);
  }
}

function handleDrawAccept(ws: WebSocket, userId: string, gameId: string) {
  const g = games.get(gameId);
  if (!g || g.status !== 'active' || !g.drawOfferFrom) return;
  let mySide: 'w' | 'b' | null = null;
  if (g.white.userId === userId) mySide = 'w';
  else if (g.black.userId === userId) mySide = 'b';
  if (!mySide || mySide === g.drawOfferFrom) return;
  finishGame(g, 'draw', 'draw_agreement');
}

function handleDrawDecline(ws: WebSocket, userId: string, gameId: string) {
  const g = games.get(gameId);
  if (!g || !g.drawOfferFrom) return;
  let mySide: 'w' | 'b' | null = null;
  if (g.white.userId === userId) mySide = 'w';
  else if (g.black.userId === userId) mySide = 'b';
  if (!mySide || mySide === g.drawOfferFrom) return;
  g.drawOfferFrom = undefined;
  broadcast(g.id, { type: 'state', state: gamePublicState(g) });
}

// ── Quick messages: emojis and a few friendly phrases (nothing typed, so
// there's nothing to moderate). Bots don't answer.
export const LIVE_CHAT = ["👋", "👍", "😅", "😮", "🔥", "😂", "🤝", "🙏", "😬", "🤯", "♟️", "💪", "😎", "🤔", "😭", "👀", "💀", "🥲", "😤", "🙌", "❤️", "⏰", "🍀", "🫡", "Hi!", "Good luck!", "Have fun!", "Nice move!", "Wow!", "Well played!", "Oops!", "My bad", "Sorry, lag", "Thanks!", "Good game!", "Thanks for the game!", "Rematch?", "One more?", "Draw?", "Brb", "ChessScout is a free chess app: game reviews, puzzles and a coach", "I'm playing on chessscout.net, you could too!"];
const lastChatAt = new Map<string, number>();
function handleChat(userId: string, gameId: string, text: string) {
  const g = games.get(gameId);
  if (!g) return;
  const side = sideOfUser(g, userId);
  if (!side || !LIVE_CHAT.includes(text)) return;
  const key = `${gameId}:${side}`;
  const now = Date.now();
  if (now - (lastChatAt.get(key) ?? 0) < 1200) return;
  lastChatAt.set(key, now);
  if (lastChatAt.size > 5000) lastChatAt.clear();
  broadcast(g.id, { type: 'chat', gameId: g.id, from: side, text });
}

function handleSubscribe(ws: WebSocket, gameId: string) {
  const g = games.get(gameId);
  if (!g) return send(ws, { type: 'error', message: 'Game not found' });
  const userId = wsUser.get(ws)?.userId;
  let color: 'w' | 'b' | null = null;
  if (g.white.userId === userId) color = 'w';
  else if (g.black.userId === userId) color = 'b';
  if (!color) return send(ws, { type: 'error', message: 'Not a participant' });
  subscribeWs(ws, gameId);
  // Back in the game: stop any abandonment countdown for this side
  // (the app follows up with a presence message if it's actually hidden).
  socketVisible.set(ws, true);
  if (g.status === 'active') markBack(g, color);
  send(ws, { type: 'match_found', state: gamePublicState(g), color });
}

function handleSocketClose(ws: WebSocket) {
  dropPendingForSocket(ws);
  dropTournamentWaiter(ws);
  const info = wsUser.get(ws);
  if (info) {
    const set = userSockets.get(info.userId);
    if (set) {
      set.delete(ws);
      if (set.size === 0) userSockets.delete(info.userId);
    }
    cancelQueue(info.userId);
    // Disconnect grace for any active game where they're a participant
    if (!userSockets.has(info.userId)) {
      const gid = userActiveGame.get(info.userId);
      if (gid) {
        const g = games.get(gid);
        if (g && g.status === 'active') {
          const side: 'w' | 'b' | null =
            g.white.userId === info.userId ? 'w' :
            g.black.userId === info.userId ? 'b' : null;
          if (side) markAway(g, side, Date.now() + AWAY_LIMIT_MS, 'offline');
        }
      }
    }
  }
  unsubscribeAll(ws);
}

function parseCookie(req: IncomingMessage): Record<string, string> {
  const header = req.headers.cookie || '';
  const out: Record<string, string> = {};
  for (const part of header.split(';')) {
    const [k, ...rest] = part.trim().split('=');
    if (!k) continue;
    out[k] = decodeURIComponent(rest.join('='));
  }
  return out;
}

export function attachLiveServer(server: HttpServer) {
  const wss = new WebSocketServer({ noServer: true });

  // Hosts allowed to open the live-play WebSocket. Accepts entries written
  // either as bare hosts ("chessscout.net") or full URLs
  // ("https://chessscout.net/") -- previously only bare hosts matched, so a
  // full URL in LIVE_WS_ALLOWED_ORIGINS silently blocked every connection.
  // The frontend's CORS_ORIGIN and the ChessScout domains are always allowed.
  const toHost = (v: string): string | null => {
    const t = v.trim().replace(/\/+$/, '');
    if (!t) return null;
    try { return t.includes('://') ? new URL(t).host : t.toLowerCase(); } catch { return null; }
  };
  const allowedHosts = new Set<string>(['chessscout.net', 'www.chessscout.net', 'preview.chessscout.net']);
  for (const src of [process.env.LIVE_WS_ALLOWED_ORIGINS, process.env.CORS_ORIGIN]) {
    if (!src) continue;
    for (const part of src.split(',')) { const h = toHost(part); if (h) allowedHosts.add(h.toLowerCase()); }
  }

  function isOriginAllowed(origin: string | undefined): boolean {
    if (!origin) return false;
    let host: string;
    try { host = new URL(origin).host.toLowerCase(); } catch { return false; }
    // Same-origin loopback only in dev.
    if (process.env.NODE_ENV !== 'production') {
      if (host === 'localhost' || host.startsWith('localhost:')) return true;
      if (host === '127.0.0.1' || host.startsWith('127.0.0.1:')) return true;
      if (host === '0.0.0.0' || host.startsWith('0.0.0.0:')) return true;
    }
    return allowedHosts.has(host);
  }

  server.on('upgrade', async (req, socket, head) => {
    const url = req.url || '';
    if (!url.startsWith('/api/live/ws')) return;
    const origin = req.headers.origin as string | undefined;
    if (!isOriginAllowed(origin)) {
      logger.warn({ origin, allowed: [...allowedHosts] }, 'live ws: origin not allowed');
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n'); socket.destroy(); return;
    }
    let session: Awaited<ReturnType<typeof getSession>> = null;
    try {
      const cookies = parseCookie(req);
      let sid: string | undefined = cookies[SESSION_COOKIE];
      // Browsers that block cross-site cookies (Safari, some Android
      // webviews) can't send the session cookie to the API host, so the app
      // also passes its session token as ?token=.
      if (!sid) {
        try { sid = new URL(url, 'http://x').searchParams.get('token') ?? undefined; } catch { /* ignore */ }
      }
      if (sid) session = await getSession(sid);
    } catch {}
    if (!session?.user?.id) {
      logger.warn({ origin }, 'live ws: not signed in (no session cookie or token)');
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n'); socket.destroy(); return;
    }
    const userInfo: { userId: string; username: string } = {
      userId: session.user.id,
      username: session.user.scoutUsername || session.user.chesscomUsername || session.user.lichessUsername || (session.user.firstName || session.user.email?.split('@')[0] || 'Player'),
    };
    wss.handleUpgrade(req, socket, head, ws => {
      wsUser.set(ws, userInfo);
      let set = userSockets.get(userInfo.userId);
      if (!set) { set = new Set(); userSockets.set(userInfo.userId, set); }
      set.add(ws);
      wss.emit('connection', ws, req);
    });
  });

  wss.on('connection', (ws: WebSocket) => {
    const info = wsUser.get(ws);
    if (!info) { ws.close(); return; }
    send(ws, { type: 'hello', username: info.username });
    void startPendingForCreator(info.userId).catch(err => logger.warn({ err }, 'start pending challenge failed'));

    ws.on('message', async (raw) => {
      let msg: any;
      try { msg = JSON.parse(raw.toString()); } catch { return; }
      try {
        switch (msg.type) {
          case 'queue':
            await joinQueue(ws, info.userId, info.username, msg.timeControl, (msg.mode as Mode) || 'casual', msg.noAutoBot === true, msg.quickBot === true);
            break;
          case 'cancel':
            // Stop waiting on a request made through someone's open link.
            for (const [code, p] of pendingChallenges) {
              if (p.acceptorWs === ws && p.isRequest) {
                void db.update(gameChallengesTable).set({ status: 'cancelled' })
                  .where(and(eq(gameChallengesTable.code, code), eq(gameChallengesTable.status, 'requested')))
                  .catch(() => {});
              }
            }
            cancelQueue(info.userId);
            dropPendingForSocket(ws);
            send(ws, { type: 'queue_cancelled' });
            break;
          case 'join_seek':
            await joinSeek(ws, info.userId, info.username, String(msg.seekerId ?? ''));
            break;
          case 'on_lichess':
            onLichessSince.set(info.userId, Date.now());
            cancelQueue(info.userId);
            break;
          case 'resume_paused':
            if (typeof msg.id === 'string') await resumePausedBotGame(ws, info.userId, msg.id);
            break;
          case 'switch_accept':
            await acceptSwitch(ws, info.userId, info.username);
            break;
          case 'switch_decline': {
            const a = switchAsks.get(info.userId);
            if (a) { clearTimeout(a.timer); switchAsks.delete(info.userId); send(a.joinerWs, { type: 'seek_gone', seekerId: info.userId, reason: 'declined' }); }
            break;
          }
          case 'play_bot':
            await spawnBotMatch(ws, info.userId, info.username, msg.timeControl);
            break;
          case 'accept_challenge':
            await acceptLiveChallenge(ws, info.userId, info.username, msg.code);
            break;
          case 'approve_request':
            await approveLiveRequest(ws, info.userId, msg.code);
            break;
          case 'move':
            handleMove(ws, info.userId, msg.gameId, msg.san);
            break;
          case 'resign':
            handleResign(ws, info.userId, msg.gameId);
            break;
          case 'takeback':
            handleTakeback(ws, info.userId, msg.gameId);
            break;
          case 'draw_offer':
            handleDrawOffer(ws, info.userId, msg.gameId);
            break;
          case 'draw_accept':
            handleDrawAccept(ws, info.userId, msg.gameId);
            break;
          case 'draw_decline':
            handleDrawDecline(ws, info.userId, msg.gameId);
            break;
          case 'subscribe':
            handleSubscribe(ws, msg.gameId);
            break;
          case 'ping':
            send(ws, { type: 'pong' });
            break;
          case 'chat':
            handleChat(info.userId, String(msg.gameId ?? ''), String(msg.text ?? ''));
            break;
          case 'presence':
            handlePresence(ws, info.userId, msg.gameId, msg.visible !== false);
            break;
          case 'rematch_offer':
            await handleRematchOffer(ws, info.userId, msg.gameId);
            break;
          case 'rematch_decline':
            handleRematchDecline(info.userId, msg.gameId);
            break;
          case 'leave_game':
            handleLeaveFinished(info.userId, msg.gameId);
            break;
          case 'tournament_ready':
            await tournamentReady(ws, info.userId, info.username, String(msg.tournamentId ?? ''));
            break;
          case 'tournament_pause':
            tournamentPause(ws, info.userId, String(msg.tournamentId ?? ''));
            break;
        }
      } catch (err) {
        logger.error({ err, type: msg?.type }, 'live ws message error');
        send(ws, { type: 'error', message: 'Server error' });
      }
    });

    ws.on('close', () => handleSocketClose(ws));
  });

  logger.info('Live play WebSocket server attached on /api/live/ws');
}

export async function seedBotPersonas() {
  for (const p of getAllPersonas()) {
    try {
      await db.execute(sql`
        INSERT INTO bot_personas (id, username, rating, country, title, avatar, member_since_year)
        VALUES (${p.id}, ${p.username}, ${Math.round(p.rating)}, ${p.country}, ${p.title}, ${p.avatar}, ${p.memberSinceYear})
        ON CONFLICT (id) DO UPDATE SET
          rating = EXCLUDED.rating, country = EXCLUDED.country, title = EXCLUDED.title,
          avatar = EXCLUDED.avatar, member_since_year = EXCLUDED.member_since_year
      `);
    } catch (e) {
      logger.warn({ e, personaId: p.id }, 'persona upsert failed');
      break; // table likely missing; abort batch
    }
  }
}

// --- REST helpers ---
export async function getUserRatings(userId: string) {
  const out: Record<string, { rating: number; rd: number; gamesPlayed: number; isProvisional: boolean }> = {};
  for (const id of Object.keys(TIME_CONTROLS) as TimeControlId[]) {
    // Eagerly seed the per-time-control rating row from imports (or 1200 baseline)
    // so /live/ratings always reflects a stored, persistent value — even before
    // the user has queued for their first live game.
    const r = await seedRatingFromImports(userId, id);
    out[id] = {
      rating: Math.round(r.rating),
      rd: Math.round(r.rd),
      gamesPlayed: r.gamesPlayed,
      isProvisional: r.gamesPlayed < 8,
    };
  }
  return out;
}

/** A game in progress, for spectators (tournament watch pages). Null once it's over and gone from memory. */
export function getLiveGameState(gameId: string): ReturnType<typeof gamePublicState> | null {
  const g = games.get(gameId);
  return g ? gamePublicState(g) : null;
}

export function getActiveGameForUser(userId: string, opts: { endBotGame?: boolean } = {}): { state: ReturnType<typeof gamePublicState>; color: 'w' | 'b' } | null {
  const gid = userActiveGame.get(userId);
  if (!gid) return null;
  const g = games.get(gid);
  if (!g) return null;
  const color: 'w' | 'b' | null = g.white.userId === userId ? 'w' : g.black.userId === userId ? 'b' : null;
  if (!color) return null;
  // Asked from anywhere but the game screen: a bot game they walked away from is over
  // (casual, no rating), so there's nothing to come back to.
  const opp = color === 'w' ? g.black : g.white;
  if (opts.endBotGame && opp.kind === 'bot') {
    if (g.status === 'active') finishGame(g, color === 'w' ? 'black' : 'white', 'abandoned');
    return null;
  }
  return { state: gamePublicState(g), color };
}

interface LiveHistoryRow {
  id: string;
  mode: string;
  time_control: string;
  white_user_id: string | null;
  black_user_id: string | null;
  white_username: string;
  black_username: string;
  result: string;
  termination: string;
  white_rating_before: number | string | null;
  black_rating_before: number | string | null;
  white_rating_after: number | string | null;
  black_rating_after: number | string | null;
  started_at: string | Date;
  finished_at: string | Date;
  games_id: number | string | null;
}

export async function getUserLiveHistory(userId: string, limit: number) {
  const res = await db.execute(sql`
    SELECT
      lg.id, lg.mode, lg.time_control,
      lg.white_user_id, lg.black_user_id,
      lg.white_username, lg.black_username,
      lg.result, lg.termination,
      lg.white_rating_before, lg.black_rating_before,
      lg.white_rating_after, lg.black_rating_after,
      lg.started_at, lg.finished_at,
      g.id AS games_id
    FROM live_games lg
    LEFT JOIN games g ON g.platform IN ('chessscout', 'bot')
      AND g.played_at = lg.started_at
      AND (
        (lg.white_user_id = ${userId} AND LOWER(REPLACE(g.username, ' (bot games)', '')) = LOWER(lg.white_username))
        OR (lg.black_user_id = ${userId} AND LOWER(REPLACE(g.username, ' (bot games)', '')) = LOWER(lg.black_username))
      )
    WHERE lg.white_user_id = ${userId} OR lg.black_user_id = ${userId}
    ORDER BY lg.finished_at DESC
    LIMIT ${limit}
  `);
  const rows = rowsOf<LiveHistoryRow>(res);
  return rows.map(r => {
    const userIsWhite = r.white_user_id === userId;
    const myRatingBefore = userIsWhite ? r.white_rating_before : r.black_rating_before;
    const myRatingAfter = userIsWhite ? r.white_rating_after : r.black_rating_after;
    const oppRatingBefore = userIsWhite ? r.black_rating_before : r.white_rating_before;
    const myResult: 'win' | 'loss' | 'draw' =
      r.result === 'draw' ? 'draw'
      : (r.result === 'white' && userIsWhite) || (r.result === 'black' && !userIsWhite) ? 'win'
      : 'loss';
    return {
      id: r.id,
      gamesId: r.games_id != null ? Number(r.games_id) : null,
      mode: r.mode,
      timeControl: r.time_control,
      color: userIsWhite ? 'white' : 'black',
      opponentUsername: userIsWhite ? r.black_username : r.white_username,
      result: myResult,
      termination: r.termination,
      ratingBefore: myRatingBefore != null ? Math.round(Number(myRatingBefore)) : null,
      ratingAfter: myRatingAfter != null ? Math.round(Number(myRatingAfter)) : null,
      opponentRating: oppRatingBefore != null ? Math.round(Number(oppRatingBefore)) : null,
      startedAt: typeof r.started_at === 'string' ? r.started_at : r.started_at.toISOString(),
      finishedAt: typeof r.finished_at === 'string' ? r.finished_at : r.finished_at.toISOString(),
    };
  });
}

export function listTimeControls() {
  return Object.values(TIME_CONTROLS).map(tc => ({ id: tc.id, label: tc.label, initialMs: tc.initialMs, incrementMs: tc.incrementMs }));
}


// ── Presence for friends lists ─────────────────────────────────────────────
/** Has Live play open right now (any tab/device). */
export function isLiveConnected(userId: string): boolean { return userSockets.has(userId); }

/** Real counts for "players online": searching for a live game and playing one (people, not bots). */
export function liveActivity(): { searching: string[]; playing: string[] } {
  const searching = new Set<string>();
  for (const list of queues.values()) for (const w of list) if (w.ws.readyState === WebSocket.OPEN) searching.add(w.userId);
  return { searching: [...searching], playing: [...userActiveGame.keys()] };
}
/** In a live game right now. */
export function isInLiveGame(userId: string): boolean { return userActiveGame.has(userId); }

// ── Arena tournaments ──────────────────────────────────────────────────────
// An admin schedules a tournament (time control, start, end). While it runs,
// everyone who is on the tournament screen and not in a game sits in a pool;
// every couple of seconds the pool is paired (closest scores first, avoiding
// an immediate repeat opponent). Win 2, draw 1, loss 0. Games that start
// before the end still count when they finish.
interface TWaiter { userId: string; username: string; ws: WebSocket; since: number }
const tWaiting = new Map<string, Map<string, TWaiter>>();               // tournamentId -> userId -> waiter
const tLast = new Map<string, { opp: string; color: 'w' | 'b' }>();      // `${tid}:${userId}` -> last pairing
const T_STOP_PAIRING_MS = 60 * 1000;   // no new pairings in the last minute
// Rematching the opponent you just played is a last resort: only when no one
// else in the arena is mid-game (so nobody else is about to be free), or after
// both have waited this long.
const T_REPEAT_OK_MS = 60 * 1000;

interface TRow { id: string; name: string; time_control: string; mode: string; status: string; starts_at: string | Date; ends_at: string | Date | null; format?: string; kind?: string }

async function loadTournament(id: string): Promise<TRow | null> {
  if (!id) return null;
  return rowsOf<TRow>(await db.execute(sql`SELECT id, name, time_control, mode, status, starts_at, ends_at FROM tournaments WHERE id = ${id}`))[0] ?? null;
}

async function tournamentReady(ws: WebSocket, userId: string, username: string, tid: string) {
  const t = await loadTournament(tid);
  if (!t || t.status === 'cancelled') return send(ws, { type: 'error', message: 'Tournament not found' });
  if (t.status === 'finished') return send(ws, { type: 'tournament_over', tournamentId: tid });
  if (userActiveGame.has(userId)) return send(ws, { type: 'error', message: 'Finish your current game first' });
  const joined = rowsOf<{ withdrawn: boolean }>(await db.execute(sql`
    SELECT withdrawn FROM tournament_players WHERE tournament_id = ${tid} AND user_id = ${userId}`))[0];
  if (!joined || joined.withdrawn) return send(ws, { type: 'error', message: 'Join the tournament first' });
  cancelQueue(userId);
  let pool = tWaiting.get(tid);
  if (!pool) { pool = new Map(); tWaiting.set(tid, pool); }
  const prev = pool.get(userId);
  pool.set(userId, { userId, username, ws, since: prev?.since ?? Date.now() });
  send(ws, { type: 'tournament_waiting', tournamentId: tid, started: t.status === 'running' });
}

function tournamentPause(ws: WebSocket, userId: string, tid: string) {
  tWaiting.get(tid)?.delete(userId);
  send(ws, { type: 'tournament_paused', tournamentId: tid });
}

function dropTournamentWaiter(ws: WebSocket) {
  for (const pool of tWaiting.values()) {
    for (const [uid, w] of pool) if (w.ws === ws) pool.delete(uid);
  }
}

/** Who is waiting / playing in a tournament right now (for its standings page). */
export function tournamentLiveStatus(tid: string): { waiting: string[]; playing: Record<string, string> } {
  const waiting = [...(tWaiting.get(tid)?.keys() ?? [])];
  const playing: Record<string, string> = {};
  for (const g of games.values()) {
    if (g.tournamentId !== tid || g.status !== 'active') continue;
    if (g.white.userId) playing[g.white.userId] = g.black.username;
    if (g.black.userId) playing[g.black.userId] = g.white.username;
  }
  return { waiting, playing };
}

/** Admin cancelled it: send everyone waiting back to the lobby. */
export function closeTournamentPool(tid: string) {
  const pool = tWaiting.get(tid);
  if (!pool) return;
  for (const w of pool.values()) send(w.ws, { type: 'tournament_over', tournamentId: tid });
  tWaiting.delete(tid);
}

async function pairTournament(t: TRow) {
  const pool = tWaiting.get(t.id);
  if (!pool) return;
  for (const [uid, w] of pool) {
    if (w.ws.readyState !== WebSocket.OPEN) pool.delete(uid);
  }
  const free = [...pool.values()].filter(w => !userActiveGame.has(w.userId));
  if (free.length < 2) return;
  const tc = TIME_CONTROLS[t.time_control as TimeControlId];
  if (!tc) return;
  // Ranked: line players up by rating so neighbours (similar ratings) meet.
  // Casual: a random draw each time.
  if (t.mode === 'ranked') {
    const ratings = new Map(await Promise.all(free.map(async (w) => [w.userId, (await loadUserRating(w.userId, t.time_control)).rating] as const)));
    free.sort((a, b) => (ratings.get(b.userId) ?? DEFAULT_RATING.rating) - (ratings.get(a.userId) ?? DEFAULT_RATING.rating) || a.since - b.since);
  } else {
    for (let i = free.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [free[i], free[j]] = [free[j], free[i]]; }
  }
  const now = Date.now();
  // How often each pair has already met in this arena: the fewest wins, so
  // everyone gets spread across the field instead of the same two meeting
  // over and over.
  const met = new Map<string, number>();
  const pairKey = (x: string, y: string) => (x < y ? `${x}|${y}` : `${y}|${x}`);
  for (const r of rowsOf<{ white_user_id: string; black_user_id: string }>(await db.execute(sql`
    SELECT white_user_id, black_user_id FROM tournament_games WHERE tournament_id = ${t.id}`))) {
    const k = pairKey(r.white_user_id, r.black_user_id);
    met.set(k, (met.get(k) ?? 0) + 1);
  }
  // Others still mid-game here will be free soon: worth waiting for them
  // rather than rematching straight away.
  let othersPlaying = 0;
  for (const g of games.values()) if (g.tournamentId === t.id && g.status === 'active') othersPlaying++;
  const lastOpp = (id: string) => tLast.get(`${t.id}:${id}`)?.opp;
  const ratingOf = new Map<string, number>();
  if (t.mode === 'ranked') {
    for (const w of free) ratingOf.set(w.userId, (await loadUserRating(w.userId, t.time_control)).rating);
  }

  const used = new Set<string>();
  const pairs: [TWaiter, TWaiter][] = [];
  for (let i = 0; i < free.length; i++) {
    const a = free[i];
    if (used.has(a.userId)) continue;
    let pick: TWaiter | null = null;
    let best = Infinity;
    for (let j = 0; j < free.length; j++) {
      const b = free[j];
      if (b === a || used.has(b.userId)) continue;
      const rematch = lastOpp(a.userId) === b.userId || lastOpp(b.userId) === a.userId;
      if (rematch && othersPlaying > 0 && (now - a.since < T_REPEAT_OK_MS || now - b.since < T_REPEAT_OK_MS)) continue;
      // Fewest previous meetings first; then (ranked) closest rating; a
      // rematch only beats nothing.
      const times = met.get(pairKey(a.userId, b.userId)) ?? 0;
      const gap = t.mode === 'ranked' ? Math.abs((ratingOf.get(a.userId) ?? 1500) - (ratingOf.get(b.userId) ?? 1500)) : 0;
      const score = (rematch ? 1_000_000 : 0) + times * 10_000 + Math.min(gap, 9_999);
      if (score < best) { best = score; pick = b; }
    }
    if (!pick) continue;
    used.add(a.userId); used.add(pick.userId);
    pairs.push([a, pick]);
  }
  // Out of the pool before any await so the next tick can't pair them twice.
  for (const [a, b] of pairs) { pool.delete(a.userId); pool.delete(b.userId); }
  for (const [a, b] of pairs) {
    void startTournamentGame(t, tc, a, b).catch(err => {
      logger.warn({ err, tid: t.id }, 'tournament pairing failed');
      // put them back so they get paired again
      if (a.ws.readyState === WebSocket.OPEN) pool.set(a.userId, a);
      if (b.ws.readyState === WebSocket.OPEN) pool.set(b.userId, b);
    });
  }
}

async function startTournamentGame(t: TRow, tc: TimeControlSpec, a: TWaiter, b: TWaiter, opts: { aWhite?: boolean; matchId?: number } = {}): Promise<string> {
  const lastA = tLast.get(`${t.id}:${a.userId}`);
  const lastB = tLast.get(`${t.id}:${b.userId}`);
  // Alternate colours: whoever had white last time gets black (brackets set it).
  const aWhite = opts.aWhite ?? (lastA?.color === 'w' ? false : lastB?.color === 'w' ? true : lastA?.color === 'b' ? true : Math.random() < 0.5);
  const mode: Mode = t.mode === 'ranked' ? 'ranked' : 'casual';
  const [ar, br] = await Promise.all([seedRatingFromImports(a.userId, tc.id), seedRatingFromImports(b.userId, tc.id)]);
  const [ap, bp] = await Promise.all([resolveHumanProfile(a.userId, a.username), resolveHumanProfile(b.userId, b.username)]);
  if (userActiveGame.has(a.userId) || userActiveGame.has(b.userId)) throw new Error('player already in a game');
  const aPlayer: Player = { kind: 'human', userId: a.userId, username: a.username, rating: ar.rating, ...ap };
  const bPlayer: Player = { kind: 'human', userId: b.userId, username: b.username, rating: br.rating, ...bp };
  const white = aWhite ? aPlayer : bPlayer;
  const black = aWhite ? bPlayer : aPlayer;
  const game = await createGame(white, black, tc, mode);
  game.tournamentId = t.id;
  tLast.set(`${t.id}:${a.userId}`, { opp: b.userId, color: aWhite ? 'w' : 'b' });
  tLast.set(`${t.id}:${b.userId}`, { opp: a.userId, color: aWhite ? 'b' : 'w' });
  await db.execute(sql`
    INSERT INTO tournament_games (tournament_id, game_id, white_user_id, black_user_id, white_username, black_username, kind, match_id)
    VALUES (${t.id}, ${game.id}, ${white.userId!}, ${black.userId!}, ${white.username}, ${black.username}, 'live', ${opts.matchId ?? null})
    ON CONFLICT (game_id) DO NOTHING
  `).catch(err => logger.warn({ err }, 'tournament game insert failed'));
  subscribeWs(a.ws, game.id);
  subscribeWs(b.ws, game.id);
  send(a.ws, { type: 'match_found', state: gamePublicState(game), color: aWhite ? 'w' : 'b' });
  send(b.ws, { type: 'match_found', state: gamePublicState(game), color: aWhite ? 'b' : 'w' });
  return game.id;
}

async function recordTournamentResult(g: LiveGame) {
  const tid = g.tournamentId;
  if (!tid || !g.white.userId || !g.black.userId) return;
  const done = rowsOf<{ id: number }>(await db.execute(sql`
    UPDATE tournament_games SET result = ${g.result ?? 'draw'}, termination = ${g.termination ?? null}, finished_at = now()
    WHERE game_id = ${g.id} AND result IS NULL RETURNING id
  `));
  if (done.length === 0) return; // already scored
  const fmt = rowsOf<{ format: string }>(await db.execute(sql`SELECT format FROM tournaments WHERE id = ${tid}`))[0]?.format;
  if (fmt === 'bracket') {
    if (tournamentGameHook) await tournamentGameHook(tid, g.id, g.result ?? 'draw');
    return;
  }
  const sides: { userId: string; pts: number; w: number; d: number; l: number }[] = [
    { userId: g.white.userId, pts: g.result === 'white' ? 2 : g.result === 'draw' ? 1 : 0, w: g.result === 'white' ? 1 : 0, d: g.result === 'draw' ? 1 : 0, l: g.result === 'black' ? 1 : 0 },
    { userId: g.black.userId, pts: g.result === 'black' ? 2 : g.result === 'draw' ? 1 : 0, w: g.result === 'black' ? 1 : 0, d: g.result === 'draw' ? 1 : 0, l: g.result === 'white' ? 1 : 0 },
  ];
  for (const s of sides) {
    await db.execute(sql`
      UPDATE tournament_players SET score = score + ${s.pts}, games = games + 1,
        wins = wins + ${s.w}, draws = draws + ${s.d}, losses = losses + ${s.l}
      WHERE tournament_id = ${tid} AND user_id = ${s.userId}
    `);
  }
}

let tTickRunning = false;
async function tournamentTick() {
  if (tTickRunning || tWaiting.size === 0) return;
  tTickRunning = true;
  try {
    // Status changes (start / end) are handled by tournamentEngine; this only
    // pairs players in running live arenas.
    const running = rowsOf<TRow>(await db.execute(sql`
      SELECT id, name, time_control, mode, status, starts_at, ends_at, format, kind FROM tournaments
      WHERE status = 'running' AND format = 'arena' AND kind = 'live'`));
    for (const t of running) {
      if (t.ends_at && new Date(t.ends_at).getTime() - Date.now() < T_STOP_PAIRING_MS) continue;
      await pairTournament(t);
    }
  } catch (err) {
    logger.warn({ err }, 'tournament tick failed');
  } finally {
    tTickRunning = false;
  }
}

/** A tournament just started: tell everyone waiting on its page. */
export function notifyPoolStarted(tid: string) {
  for (const w of tWaiting.get(tid)?.values() ?? []) send(w.ws, { type: 'tournament_waiting', tournamentId: tid, started: true });
}

/** Is this player on the tournament screen, ready to play? */
export function isInTournamentPool(tid: string, userId: string): boolean {
  const w = tWaiting.get(tid)?.get(userId);
  return !!w && w.ws.readyState === WebSocket.OPEN && !userActiveGame.has(userId);
}

/** Bracket match: start the game if both players are ready. Returns the game id. */
export async function tryStartBracketGame(tid: string, matchId: number, aId: string, bId: string, aWhite: boolean): Promise<string | null> {
  const pool = tWaiting.get(tid);
  const a = pool?.get(aId);
  const b = pool?.get(bId);
  if (!pool || !a || !b || !isInTournamentPool(tid, aId) || !isInTournamentPool(tid, bId)) return null;
  const t = await loadTournament(tid);
  const tc = t ? TIME_CONTROLS[t.time_control as TimeControlId] : undefined;
  if (!t || !tc) return null;
  pool.delete(aId); pool.delete(bId);
  try {
    return await startTournamentGame(t, tc, a, b, { aWhite, matchId });
  } catch (err) {
    logger.warn({ err, tid }, 'bracket game start failed');
    if (a.ws.readyState === WebSocket.OPEN) pool.set(aId, a);
    if (b.ws.readyState === WebSocket.OPEN) pool.set(bId, b);
    return null;
  }
}

// Set by the tournament engine: a bracket game finished (avoids an import cycle).
let tournamentGameHook: ((tid: string, gameId: string, result: 'white' | 'black' | 'draw') => Promise<void>) | null = null;
export function setTournamentGameHook(fn: (tid: string, gameId: string, result: 'white' | 'black' | 'draw') => Promise<void>) { tournamentGameHook = fn; }
setInterval(() => { void tournamentTick(); }, 3000).unref();
