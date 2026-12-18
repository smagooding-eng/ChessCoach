import { Chess } from "chess.js";
import { logger } from "./logger";
import { cloudEval } from "./lichessApi";
import { spawn, ChildProcessWithoutNullStreams } from "child_process";
import os from "os";
import { AsyncLocalStorage } from "node:async_hooks";

const IS_PROD = process.env.NODE_ENV === "production";

// All tunable via env vars so engine strength/speed can be adjusted per-host
// (e.g. a beefier Render plan) without a code change and redeploy.
// Defaults: deeper than before (18 vs the old 15) since analysis quality
// depends heavily on search depth, but kept well short of "as deep as
// possible" because Render's free tier gives this process a single shared
// vCPU — depth grows the time-per-position roughly exponentially, and full
// game reviews evaluate every ply in the game.
const ANALYSIS_DEPTH = parseInt(process.env.ENGINE_DEPTH || "") || (IS_PROD ? 18 : 20);
/** Use Lichess cloud analysis for positions it has (LICHESS_CLOUD_EVAL=0 turns it off). */
const CLOUD_EVAL = process.env.LICHESS_CLOUD_EVAL !== "0";
const ENGINE_MULTIPV = parseInt(process.env.ENGINE_MULTIPV || "") || 3;
const ENGINE_THREADS = parseInt(process.env.ENGINE_THREADS || "") || (IS_PROD ? 1 : 2);
const ENGINE_HASH_MB = parseInt(process.env.ENGINE_HASH_MB || "") || (IS_PROD ? 32 : 256);
// Each Stockfish process holds its own copy of the neural net (~50MB) plus its hash.
// Up to four of them stayed alive forever and, with the server, went past Render's
// 512MB. An engine now shuts itself down after this long unused and starts again
// (in well under a second) the next time it's needed.
const ENGINE_IDLE_MS = parseInt(process.env.ENGINE_IDLE_MS || "") || 3 * 60_000;
const SIDE_IDLE_MS = parseInt(process.env.SIDE_ENGINE_IDLE_MS || "") || 60_000;
export const SIDE_HASH_MB = parseInt(process.env.SIDE_ENGINE_HASH_MB || "") || 16;
/** Each position stops at the depth or after this long, whichever comes first, so a
 *  deep setting can't make one tricky position hold a review up for seconds. */
const ENGINE_MOVETIME_MS = parseInt(process.env.ENGINE_MOVETIME_MS || "") || 1500;
/** How many review engines run side by side (one game each). A member's own review
 *  can use any of them; background reviews leave one free for members. */
const ENGINE_POOL = Math.max(1, Math.min(8, parseInt(process.env.ENGINE_POOL || "") || 1));
const ENGINE_TIMEOUT_MS = parseInt(process.env.ENGINE_TIMEOUT_MS || "") || (IS_PROD ? 20000 : 30000);

export type EngineClassification =
  | "checkmate"
  | "brilliant"
  | "great"
  | "best"
  | "excellent"
  | "good"
  | "book"
  | "inaccuracy"
  | "mistake"
  | "blunder"
  | "missed_win";

export interface StockfishEval {
  cp: number;
  bestMoveUci: string;
  secondBestUci: string;
  depth: number;
}

export interface PositionEval {
  cpWhite: number;
  bestMoveUci: string;
  secondBestUci: string;
  bestMoveSan: string | null;
  /** SAN sequence of the engine's principal variation, starting with bestMoveSan.
   *  Up to 6 plies. Empty if PV could not be parsed. */
  bestLineSan: string[];
  depth: number;
}

/** Convert a UCI principal-variation sequence into SAN strings by walking the moves. */
function uciSequenceToSan(startFen: string, uciMoves: string[], maxPlies = 6): string[] {
  const out: string[] = [];
  try {
    const chess = new Chess(startFen);
    for (const uci of uciMoves) {
      if (out.length >= maxPlies) break;
      if (!uci || uci.length < 4) break;
      const from = uci.slice(0, 2);
      const to = uci.slice(2, 4);
      const promotion = uci.length === 5 ? (uci[4] as "q" | "r" | "b" | "n") : undefined;
      const m = chess.move({ from, to, ...(promotion ? { promotion } : {}) });
      if (!m) break;
      out.push(m.san);
    }
  } catch {
    // ignore — return whatever we have so far
  }
  return out;
}

function uciToSan(fen: string, uci: string): string | null {
  try {
    const chess = new Chess(fen);
    const from = uci.slice(0, 2);
    const to = uci.slice(2, 4);
    const promotion = uci.length === 5 ? uci[4] as "q" | "r" | "b" | "n" : undefined;
    const result = chess.move({ from, to, ...(promotion ? { promotion } : {}) });
    return result?.san ?? null;
  } catch {
    return null;
  }
}

export { uciToSan };

export const winPct = (cp: number) => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);

// Converts an average win%-loss (or centipawn-loss, both are used
// interchangeably as loss-severity inputs elsewhere in this codebase) into
// a 0-100 accuracy score. This used to be duplicated in two different
// files with two different (and both wrong) exponent constants — one used
// -0.065, the other -0.075 — meaning the app computed genuinely different
// accuracy numbers for identical underlying performance depending on which
// code path happened to render it. -0.075 was the more recently and
// explicitly calibrated value (tuned against real chess.com reference
// games, see prior comment history), so that's the one kept here as the
// single source of truth.
export const accuracyFromAvgLoss = (avgLoss: number) =>
  Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.075 * avgLoss) - 3.1668));

// Used when a move's real engine cpLoss isn't available (e.g. classification
// came from a fallback path) — a representative win%-loss stand-in per
// classification, so accuracy can still be estimated. This exact table was
// independently duplicated with different numbers in four different
// places (two backend files, the frontend, and the separate analyze-pgn
// function) — guaranteed to silently disagree for identical underlying
// moves. This is now the single source of truth.
export const CLASSIFICATION_FALLBACK_LOSS: Record<EngineClassification, number> = {
  checkmate: 0, brilliant: 0, great: 0, best: 0, excellent: 0.5, book: 0.7, good: 2,
  inaccuracy: 8, mistake: 16, blunder: 33, missed_win: 25,
};

/** Estimated win%-loss for one reviewed move — real cpLoss when the engine
 *  evaluated it, otherwise the classification's fallback severity. */
export function estimatedLossForMove(m: {
  classification: EngineClassification;
  cpLoss?: number | null;
  engineAvailable?: boolean;
}): number {
  if (m.cpLoss != null && m.engineAvailable) return m.cpLoss;
  const base = CLASSIFICATION_FALLBACK_LOSS[m.classification] ?? 2;
  const isGoodTierUnverified =
    !m.engineAvailable && ["good", "book", "excellent", "best", "great"].includes(m.classification);
  return Math.max(base, isGoodTierUnverified ? 3 : base);
}

export class StockfishProcess {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private buffer = "";
  private resolveFunc: ((lines: string[]) => void) | null = null;
  private rejectFunc: ((err: Error) => void) | null = null;
  private collectedLines: string[] = [];
  private waitForToken = "";
  private pendingTimers: ReturnType<typeof setTimeout>[] = [];
  private dead = false;
  // Fires when the process dies unexpectedly. Previously the exit/error
  // handlers reset the module-level globalEngine/engineInitPromise
  // directly -- fine when there's only ever one instance, but a second,
  // independent StockfishProcess (e.g. for a bulk background job) would
  // then incorrectly reset the *live* engine's singleton state on its own
  // exit, potentially dropping an in-flight real user request. Each
  // instance now only touches its own state; callers that need to react
  // to a dead engine (like getEngine() below) wire that up via this hook.
  private onDead?: () => void;

  // The extra engines (bots, explorer, bulk) get a small hash table: four engines
  // with 64MB each, plus the server itself, went past Render's 512MB.
  private hashMB: number;
  private idleMs: number;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  constructor(onDead?: () => void, opts?: { hashMB?: number; idleMs?: number }) {
    this.onDead = onDead;
    this.hashMB = opts?.hashMB ?? ENGINE_HASH_MB;
    this.idleMs = opts?.idleMs ?? (opts?.hashMB != null ? SIDE_IDLE_MS : ENGINE_IDLE_MS);
  }

  /** Restart the idle countdown; when it runs out with nothing in flight, the process quits. */
  private touch(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      if (this.dead || !this.proc) return;
      if (this.resolveFunc) { this.touch(); return; } // still searching
      this.dead = true;
      this.onDead?.();
      this.destroy();
    }, this.idleMs);
    this.idleTimer.unref?.();
  }

  private clearTimers(): void {
    for (const t of this.pendingTimers) clearTimeout(t);
    this.pendingTimers = [];
  }

  private doResolve(): void {
    if (this.resolveFunc) {
      this.clearTimers();
      this.resolveFunc(this.collectedLines);
      this.resolveFunc = null;
      this.rejectFunc = null;
      this.collectedLines = [];
    }
  }

  private doReject(err: Error): void {
    if (this.rejectFunc) {
      this.clearTimers();
      this.rejectFunc(err);
      this.resolveFunc = null;
      this.rejectFunc = null;
      this.collectedLines = [];
    }
  }

  async init(): Promise<void> {
    const hashMB = this.hashMB;
    const threads = ENGINE_THREADS;

    this.proc = spawn("stockfish", [], { stdio: ["pipe", "pipe", "pipe"] });
    // Stockfish runs at the lowest priority: on Render's half a CPU a long review
    // otherwise starves the server itself, and Render's 5-second health check fails.
    try { if (this.proc.pid) os.setPriority(this.proc.pid, 19); } catch { /* not allowed here */ }

    this.proc.on("exit", (code, signal) => {
      // An idle shutdown already told the owner; telling it again could clear a
      // newer engine that replaced this one.
      const already = this.dead;
      if (!already) logger.warn({ code, signal }, "Stockfish process exited");
      this.dead = true;
      this.proc = null;
      if (!already) this.onDead?.();
      this.doReject(new Error(`Stockfish exited: code=${code} signal=${signal}`));
    });

    this.proc.on("error", (err) => {
      logger.error({ err }, "Stockfish process error");
      const already = this.dead;
      this.dead = true;
      this.proc = null;
      if (!already) this.onDead?.();
      this.doReject(err);
    });

    this.proc.stdout.on("data", (data: Buffer) => {
      this.buffer += data.toString();
      const lines = this.buffer.split("\n");
      this.buffer = lines.pop() ?? "";
      for (const line of lines) {
        this.collectedLines.push(line);
        if (this.waitForToken && line.includes(this.waitForToken)) {
          this.doResolve();
        }
      }
    });
    this.proc.stderr.on("data", (data: Buffer) => {
      logger.debug({ stderr: data.toString() }, "Stockfish stderr");
    });

    await this.sendAndWait("uci", "uciok");
    await this.sendAndWait(`setoption name Hash value ${hashMB}`, "");
    await this.sendAndWait(`setoption name Threads value ${threads}`, "");
    await this.sendAndWait(`setoption name MultiPV value ${ENGINE_MULTIPV}`, "");
    await this.sendAndWait("isready", "readyok");
    logger.info({ hashMB, threads, multiPv: ENGINE_MULTIPV, depth: ANALYSIS_DEPTH, env: IS_PROD ? "production" : "development" }, "Stockfish engine initialized");
  }

  async newGame(): Promise<void> {
    await this.sendAndWait("ucinewgame", "");
    await this.sendAndWait("isready", "readyok");
  }

  private sendAndWait(command: string, token: string): Promise<string[]> {
    this.touch();
    return new Promise((resolve, reject) => {
      if (!this.proc || this.dead) { reject(new Error("Stockfish not started or dead")); return; }
      this.collectedLines = [];
      this.waitForToken = token;
      this.resolveFunc = resolve;
      this.rejectFunc = reject;
      this.proc.stdin.write(command + "\n");

      if (!token) {
        this.pendingTimers.push(setTimeout(() => this.doResolve(), 50));
      }

      this.pendingTimers.push(setTimeout(() => {
        logger.warn({ command, token }, "Stockfish command timed out");
        if (token === "bestmove" && this.proc) {
          this.proc.stdin.write("stop\n");
          setTimeout(() => this.doResolve(), 500);
        } else {
          this.doResolve();
        }
      }, ENGINE_TIMEOUT_MS));
    });
  }

  async evaluate(fen: string, depth: number = ANALYSIS_DEPTH): Promise<PositionEval> {
    if (!this.proc || this.dead) throw new Error("Stockfish not started or dead");

    await this.sendAndWait(`position fen ${fen}`, "");
    await this.sendAndWait("isready", "readyok");

    const lines = await this.sendAndWait(`go depth ${depth} movetime ${ENGINE_MOVETIME_MS}`, "bestmove");

    let bestCp = 0;
    let bestMoveUci = "";
    let secondBestUci = "";
    let bestDepth = 0;
    let secondBestDepth = 0;
    let bestPvUciSeq: string[] = [];

    const isBlackToMove = fen.includes(" b ");

    for (const line of lines) {
      if (!line.startsWith("info") || !line.includes("score")) continue;
      if (line.includes("upperbound") || line.includes("lowerbound")) continue;

      const depthMatch = line.match(/\bdepth (\d+)/);
      const pvMatch = line.match(/\bmultipv (\d+)/);
      const pvNum = pvMatch ? parseInt(pvMatch[1]) : 1;
      const lineDepth = depthMatch ? parseInt(depthMatch[1]) : 0;

      const cpMatch = line.match(/\bscore cp (-?\d+)/);
      const mateMatch = line.match(/\bscore mate (-?\d+)/);

      let cpValue = 0;
      if (cpMatch) {
        cpValue = parseInt(cpMatch[1]);
      } else if (mateMatch) {
        const mateIn = parseInt(mateMatch[1]);
        cpValue = mateIn > 0 ? 10000 - mateIn : -10000 - mateIn;
      } else {
        continue;
      }

      const pvLine = line.match(/ pv (.+)$/);
      const pvTokens = pvLine ? pvLine[1].split(/\s+/).filter(Boolean) : [];
      const firstMove = pvTokens[0] ?? "";

      if (pvNum === 1 && lineDepth >= bestDepth) {
        bestCp = isBlackToMove ? -cpValue : cpValue;
        bestMoveUci = firstMove;
        bestDepth = lineDepth;
        if (pvTokens.length > 0) bestPvUciSeq = pvTokens;
      } else if (pvNum === 2 && lineDepth >= secondBestDepth) {
        secondBestUci = firstMove;
        secondBestDepth = lineDepth;
      }
    }

    const bestmoveLine = lines.find(l => l.startsWith("bestmove"));
    if (bestmoveLine && !bestMoveUci) {
      bestMoveUci = bestmoveLine.split(" ")[1] ?? "";
    }

    const bestMoveSan = bestMoveUci ? uciToSan(fen, bestMoveUci) : null;
    const bestLineSan = bestPvUciSeq.length > 0
      ? uciSequenceToSan(fen, bestPvUciSeq, 6)
      : (bestMoveSan ? [bestMoveSan] : []);

    return { cpWhite: bestCp, bestMoveUci, secondBestUci, bestMoveSan, bestLineSan, depth: bestDepth };
  }

  // Best move for a bot opponent: Stockfish with its built-in strength limiter
  // (UCI_LimitStrength + UCI_Elo), thinking for a short fixed time. Returns the
  // move in UCI form (e.g. "e2e4"), or null if the engine returned none.
  async bestMoveAtElo(fen: string, elo: number, movetimeMs: number): Promise<string | null> {
    if (!this.proc || this.dead) throw new Error("Stockfish not started or dead");
    // Stockfish ignores UCI_Elo values below its minimum (1320 in recent builds,
    // 1350 in older ones), so never ask for less than 1350.
    const clamped = Math.max(1350, Math.min(3190, Math.round(elo)));
    await this.sendAndWait("setoption name UCI_LimitStrength value true", "");
    await this.sendAndWait(`setoption name UCI_Elo value ${clamped}`, "");
    await this.sendAndWait(`position fen ${fen}`, "");
    await this.sendAndWait("isready", "readyok");
    const lines = await this.sendAndWait(`go movetime ${Math.round(movetimeMs)}`, "bestmove");
    const line = lines.find((l) => l.startsWith("bestmove"));
    const uci = line?.split(" ")[1];
    return uci && uci !== "(none)" ? uci : null;
  }

  /** Every legal move scored in one search (MultiPV over all of them), from the
   *  side to move's point of view. Stops at `depth` or after `movetimeMs`,
   *  whichever comes first; each move keeps its deepest score. */
  async scoreAllMoves(fen: string, legalCount: number, depth: number, movetimeMs: number): Promise<{ moves: { uci: string; cp: number | null; mate: number | null; depth: number }[]; depth: number }> {
    if (!this.proc || this.dead) throw new Error("Stockfish not started or dead");
    await this.sendAndWait(`setoption name MultiPV value ${Math.max(1, Math.min(250, legalCount))}`, "");
    await this.sendAndWait(`position fen ${fen}`, "");
    await this.sendAndWait("isready", "readyok");
    const lines = await this.sendAndWait(`go depth ${depth} movetime ${Math.round(movetimeMs)}`, "bestmove");
    const best = new Map<string, { uci: string; cp: number | null; mate: number | null; depth: number }>();
    let maxDepth = 0;
    for (const line of lines) {
      if (!line.startsWith("info") || !line.includes(" score ") || !line.includes(" pv ")) continue;
      if (line.includes("upperbound") || line.includes("lowerbound")) continue;
      const d = parseInt(line.match(/\bdepth (\d+)/)?.[1] ?? "0");
      const uci = line.match(/ pv (\S+)/)?.[1];
      if (!uci) continue;
      const cp = line.match(/\bscore cp (-?\d+)/);
      const mate = line.match(/\bscore mate (-?\d+)/);
      if (!cp && !mate) continue;
      const prev = best.get(uci);
      if (prev && prev.depth > d) continue;
      best.set(uci, { uci, cp: cp ? parseInt(cp[1]) : null, mate: mate ? parseInt(mate[1]) : null, depth: d });
      if (d > maxDepth) maxDepth = d;
    }
    return { moves: [...best.values()], depth: maxDepth };
  }

  destroy(): void {
    if (this.idleTimer) { clearTimeout(this.idleTimer); this.idleTimer = null; }
    if (this.proc) {
      this.proc.stdin.write("quit\n");
      this.proc.kill();
      this.proc = null;
    }
  }
}

// The engine process talks over one stdin/stdout pipe (sendAndWait), which is NOT safe for
// two callers at once, so each engine runs one batch of positions at a time. There are
// ENGINE_POOL of them: a member waiting on their own review ("interactive") goes first
// and may use any engine; everything else (bulk and catch-up reviews, puzzles, courses)
// queues behind and leaves one engine free whenever there is more than one.
const lane = new AsyncLocalStorage<"interactive">();
/** Run fn as a member's own review: it jumps the queue for an engine. */
export function asInteractive<T>(fn: () => Promise<T>): Promise<T> { return lane.run("interactive", fn); }

type Slot = { engine: StockfishProcess | null; init: Promise<void> | null; busy: boolean; bg?: boolean };
/** Engines background work may hold at once (the rest are kept for members' own reviews). */
const ENGINE_BG_MAX = Math.max(1, parseInt(process.env.ENGINE_BG_MAX || "") || 1);
const slots: Slot[] = Array.from({ length: ENGINE_POOL }, () => ({ engine: null, init: null, busy: false }));
const waitFront: (() => void)[] = [];
const waitBack: (() => void)[] = [];

function freeSlot(interactive: boolean): Slot | null {
  if (!interactive && ENGINE_POOL > 1) {
    const bg = slots.filter((x) => x.busy && x.bg).length;
    const free = slots.filter((x) => !x.busy).length;
    // background work: at most ENGINE_BG_MAX engines, and never the last free one
    if (bg >= Math.min(ENGINE_BG_MAX, ENGINE_POOL - 1) || free <= 1) return null;
  }
  return slots.find((x) => !x.busy) ?? null;
}
function wake(): void {
  while (waitFront.length && freeSlot(true)) waitFront.shift()!();
  while (waitBack.length && freeSlot(false)) waitBack.shift()!();
}
async function withEngineQueue<T>(fn: (slot: Slot) => Promise<T>): Promise<T> {
  const interactive = lane.getStore() === "interactive";
  let slot = freeSlot(interactive);
  while (!slot) {
    await new Promise<void>((r) => (interactive ? waitFront : waitBack).push(r));
    slot = freeSlot(interactive);
  }
  slot.busy = true; slot.bg = !interactive;
  try { return await fn(slot); } finally { slot.busy = false; slot.bg = false; wake(); }
}

async function getEngine(slot: Slot): Promise<StockfishProcess> {
  if (slot.engine && !slot.engine["dead"]) return slot.engine;
  if (slot.engine?.["dead"]) { slot.engine = null; slot.init = null; }
  if (slot.init) { await slot.init; return slot.engine!; }
  const e = new StockfishProcess(() => { if (slot.engine === e) { slot.engine = null; slot.init = null; } });
  slot.engine = e;
  slot.init = e.init().catch((err) => {
    logger.error({ err }, "Failed to initialize Stockfish");
    if (slot.engine === e) { slot.engine = null; slot.init = null; }
    throw err;
  });
  await slot.init;
  return e;
}

// Bots get their OWN engine process (and queue). The shared engine above is used
// for game review / course generation and must never have a strength limit left
// switched on, so bot moves can't borrow it.
let botStockfish: StockfishProcess | null = null;
let botStockfishInit: Promise<void> | null = null;
let botQueue: Promise<unknown> = Promise.resolve();

async function getBotStockfish(): Promise<StockfishProcess> {
  if (botStockfish && !botStockfish["dead"]) return botStockfish;
  if (botStockfish?.["dead"]) { botStockfish = null; botStockfishInit = null; }
  if (botStockfishInit) { await botStockfishInit; return botStockfish!; }
  botStockfish = new StockfishProcess(() => { botStockfish = null; botStockfishInit = null; }, { hashMB: SIDE_HASH_MB });
  botStockfishInit = botStockfish.init().catch((err) => {
    logger.error({ err }, "Failed to initialize bot Stockfish");
    botStockfish = null;
    botStockfishInit = null;
    throw err;
  });
  await botStockfishInit;
  return botStockfish!;
}

// UCI move for a bot of the given rating, thinking briefly (longer for stronger bots).
export function stockfishBotMove(fen: string, elo: number): Promise<string | null> {
  // 200ms at 1200 up to ~1s for the 2600/3000 bots (still well inside the
  // client's 6s timeout).
  const movetimeMs = Math.max(200, Math.min(1000, 200 + (elo - 1200) * 0.4));
  const run = async () => (await getBotStockfish()).bestMoveAtElo(fen, elo, movetimeMs);
  const result = botQueue.then(run, run);
  botQueue = result.then(() => undefined, () => undefined);
  return result;
}

export async function evaluateAllPositions(
  fens: string[],
  depth: number = ANALYSIS_DEPTH,
  onProgress?: (done: number, total: number, evalsSoFar?: number[]) => void,
): Promise<PositionEval[]> {
  const interactive = lane.getStore() === "interactive";
  return withEngineQueue(async (slot) => {
    // A member's own review borrows every other free engine too and splits the game
    // between them (each takes a stretch of moves), so it finishes several times sooner.
    const extra = interactive && fens.length >= 12 ? slots.filter((x) => !x.busy) : [];
    for (const x of extra) x.busy = true;
    try {
      if (!extra.length) return await evaluateAllPositionsUnqueued(slot, fens, depth, onProgress);
      const parts = [slot, ...extra];
      const size = Math.ceil(fens.length / parts.length);
      const chunks = parts.map((_, i) => fens.slice(i * size, (i + 1) * size));
      const done = chunks.map(() => 0);
      const sofar: number[][] = chunks.map(() => []);
      const report = () => {
        if (!onProgress) return;
        // the evaluations in order, as far as they run without a gap
        const evals: number[] = [];
        for (let i = 0; i < chunks.length; i++) { evals.push(...sofar[i]); if (sofar[i].length < chunks[i].length) break; }
        onProgress(Math.max(1, done.reduce((a, b) => a + b, 0)), fens.length, evals);
      };
      const res = await Promise.all(chunks.map((c, i) => c.length
        ? evaluateAllPositionsUnqueued(parts[i], c, depth, (d, _t, ev) => { done[i] = d; if (ev) sofar[i] = ev; report(); })
        : Promise.resolve([] as PositionEval[])));
      const all = res.flat();
      onProgress?.(fens.length, fens.length, all.map((r) => r.cpWhite));
      return all;
    } finally {
      for (const x of extra) x.busy = false;
      if (extra.length) wake();
    }
  });
}

async function evaluateAllPositionsUnqueued(
  slot: Slot,
  fens: string[],
  depth: number = ANALYSIS_DEPTH,
  onProgress?: (done: number, total: number, evalsSoFar?: number[]) => void,
): Promise<PositionEval[]> {
  let engine = await getEngine(slot);
  const results: PositionEval[] = [];
  // say we've started, so the page shows "Move 1 of N" instead of "Starting the engine"
  onProgress?.(1, fens.length, []);

  try {
    await engine.newGame();
  } catch (err) {
    logger.warn({ err }, "Engine newGame failed, reinitializing");
    slot.engine = null;
    slot.init = null;
    engine = await getEngine(slot);
    await engine.newGame();
  }

  // Lichess's cloud analysis covers most opening positions at far more depth than we'd
  // run: use it while it has the positions, and stop asking once the game leaves it.
  let cloudMisses = 0;
  for (let i = 0; i < fens.length; i++) {
    if (CLOUD_EVAL && cloudMisses < 2) {
      const ce = await cloudEval(fens[i]).catch(() => null);
      const pv = ce?.pvs?.[0];
      if (ce && pv && ce.depth >= depth && (pv.cp != null || pv.mate != null)) {
        const uciSeq = pv.moves.split(" ").filter(Boolean);
        const cpWhite = pv.mate != null ? (pv.mate > 0 ? 10000 - pv.mate : -10000 - pv.mate) : pv.cp!;
        const bestMoveSan = uciSeq[0] ? uciToSan(fens[i], uciSeq[0]) : null;
        results.push({ cpWhite, bestMoveUci: uciSeq[0] ?? "", secondBestUci: ce.pvs[1]?.moves.split(" ")[0] ?? "", bestMoveSan, bestLineSan: uciSequenceToSan(fens[i], uciSeq, 6), depth: ce.depth });
        cloudMisses = 0;
        if (onProgress && i % 2 === 0) onProgress(i + 1, fens.length, results.map((r) => r.cpWhite));
        continue;
      }
      cloudMisses++;
    }
    try {
      const ev = await engine.evaluate(fens[i], depth);
      results.push(ev);
    } catch (err) {
      logger.warn({ err, fen: fens[i], idx: i }, "Engine eval failed for position");
      results.push({ cpWhite: 0, bestMoveUci: "", secondBestUci: "", bestMoveSan: null, bestLineSan: [], depth: 0 });
    }
    if (onProgress && i % 2 === 0) onProgress(i + 1, fens.length, results.map((r) => r.cpWhite));
  }
  if (onProgress) onProgress(fens.length, fens.length, results.map((r) => r.cpWhite));

  return results;
}

export function classifyFromWinPctLoss(
  winPctLoss: number,
  isTopEngineMove: boolean,
  isSecondEngineMove: boolean,
  isOpeningRange: boolean,
  _wasBalanced: boolean,
  playerWinPctBefore: number = 50,
  isInBook: boolean = false,
  playerWinPctAfter: number = 50,
  legalMoveCount: number = 20,
  cpBefore: number = 0,
  cpAfter: number = 0,
  playerColor: "white" | "black" = "white",
): EngineClassification {
  // Book moves should only register during the opening phase. Once we've
  // left the opening, even if the position somehow matches a book entry,
  // we classify on engine merit (best/excellent/good/etc.) instead.
  if (isInBook && isOpeningRange) {
    return "book";
  }

  const wasWinning = playerWinPctBefore >= 70;
  const isNowLosing = playerWinPctAfter <= 40;
  const hadMateOrCrush = playerWinPctBefore >= 90;

  if (wasWinning && isNowLosing && winPctLoss > 25) {
    return "missed_win";
  }
  if (hadMateOrCrush && winPctLoss > 20) {
    return "missed_win";
  }

  const playerCpBefore = playerColor === "white" ? cpBefore : -cpBefore;
  const playerCpAfter = playerColor === "white" ? cpAfter : -cpAfter;
  const cpLossRaw = playerCpBefore - playerCpAfter;

  const alreadyDecided = playerWinPctBefore < 10 || playerWinPctBefore > 90;

  // Chess.com-aligned bad-move thresholds (slightly more lenient than before
  // to match their distribution observed across reference games).
  if (winPctLoss > 30) {
    if (alreadyDecided) return "mistake";
    return "blunder";
  }
  if (winPctLoss > 15) {
    if (alreadyDecided) return "inaccuracy";
    return "mistake";
  }
  if (winPctLoss > 6) {
    return "inaccuracy";
  }

  if (alreadyDecided && cpLossRaw > 0 && !isTopEngineMove) {
    if (cpLossRaw > 400) return "blunder";
    if (cpLossRaw > 200) return "mistake";
    if (cpLossRaw > 100) return "inaccuracy";
  }

  if (isTopEngineMove) {
    // Brilliant must be RARE: requires (a) the player was in a roughly
    // balanced or worse position, (b) a huge win-pct swing in their favor
    // (≥15 points) AND (c) the engine eval after the move shows a material
    // / positional gain on the order of a queen (≥600 cp). Downstream the
    // move must also pass `isSacrificialMove`. Anything weaker downgrades
    // to best/excellent.
    const playerCpSwing = -cpLossRaw; // positive when the player gained
    if (
      winPctLoss < -15 &&
      playerWinPctBefore >= 15 &&
      playerWinPctBefore <= 65 &&
      playerCpSwing >= 600
    ) {
      return "brilliant";
    }

    // "Great" mirrors chess.com: only the SOLE saving move in a position
    // where every other legal reply is materially worse. We approximate by
    // requiring an extremely small legal-move count (≤3) AND a clear
    // positive swing for the player (winPctLoss ≤ -3 means the player
    // gained ≥3 win-pct points by playing the engine top move).
    if (legalMoveCount <= 3 && winPctLoss <= -3) {
      return "great";
    }

    return "best";
  }

  // Non-top engine move buckets, widened to mirror chess.com:
  if (winPctLoss <= 2) return "excellent";
  if (winPctLoss <= 6) return "good";

  return "good";
}

const PIECE_VALUES: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

export function isSacrificialMove(fenBefore: string, san: string): boolean {
  try {
    const chess = new Chess(fenBefore);
    const moveResult = chess.move(san);
    if (!moveResult) return false;

    const opponentMoves = chess.moves({ verbose: true });
    const movedPieceValue = PIECE_VALUES[moveResult.piece] || 0;

    const threatsToLandingSquare = opponentMoves.filter(
      (m: any) => m.to === moveResult.to
    );
    if (threatsToLandingSquare.length > 0 && movedPieceValue >= 3) {
      return true;
    }

    if (moveResult.captured) {
      const capturedValue = PIECE_VALUES[moveResult.captured] || 0;
      if (movedPieceValue > capturedValue + 1 && threatsToLandingSquare.length > 0) {
        return true;
      }
    }

    const opponentCaptures = opponentMoves.filter((m: any) => m.captured);
    for (const cap of opponentCaptures) {
      const victimValue = PIECE_VALUES[cap.captured!] || 0;
      if (victimValue >= 3) {
        const defenderPos = new Chess(chess.fen());
        defenderPos.move(cap.san);
        const recaptures = defenderPos.moves({ verbose: true }).filter(
          (m: any) => m.to === cap.to
        );
        if (recaptures.length === 0) {
          return true;
        }
        const bestRecaptureValue = Math.min(...recaptures.map((m: any) => PIECE_VALUES[m.piece] || 0));
        if (bestRecaptureValue > victimValue) {
          return true;
        }
      }
    }

    return false;
  } catch {
    return false;
  }
}


// ── Position explorer ──────────────────────────────────────────────────────
// Its own engine process and queue, so exploring never waits behind a game
// review (and a review never waits behind exploring). Results are cached by
// position, since people step back and forth through the same lines.
const EXPLORE_DEPTH = parseInt(process.env.EXPLORE_DEPTH || "") || 18;
const EXPLORE_MOVETIME_MS = parseInt(process.env.EXPLORE_MOVETIME_MS || "") || (IS_PROD ? 2200 : 1500);
let exploreEngine: StockfishProcess | null = null;
let exploreInit: Promise<void> | null = null;
let exploreQueue: Promise<unknown> = Promise.resolve();
let exploreWaiting = 0;
const exploreCache = new Map<string, ExploreResult>();

export interface ExploreMove { uci: string; san: string; from: string; to: string; cp: number | null; mate: number | null }
export interface ExploreResult { fen: string; turn: "w" | "b"; moves: ExploreMove[]; depth: number }

async function getExploreEngine(): Promise<StockfishProcess> {
  if (exploreEngine && !exploreEngine["dead"]) return exploreEngine;
  if (exploreEngine?.["dead"]) { exploreEngine = null; exploreInit = null; }
  if (exploreInit) { await exploreInit; return exploreEngine!; }
  exploreEngine = new StockfishProcess(() => { exploreEngine = null; exploreInit = null; }, { hashMB: SIDE_HASH_MB });
  exploreInit = exploreEngine.init().catch((err) => {
    logger.error({ err }, "Failed to initialize explorer Stockfish");
    exploreEngine = null;
    exploreInit = null;
    throw err;
  });
  await exploreInit;
  return exploreEngine!;
}

export class ExplorerBusyError extends Error {}

/** Stockfish's score for every legal move in a position (side to move's view). */
export async function exploreAllMoves(fenIn: string): Promise<ExploreResult> {
  const chess = new Chess(fenIn);
  const fen = chess.fen();
  const key = fen.split(" ").slice(0, 4).join(" ");
  const hit = exploreCache.get(key);
  if (hit) return { ...hit, fen };
  const legal = chess.moves({ verbose: true });
  const turn = chess.turn() as "w" | "b";
  if (legal.length === 0) return { fen, turn, moves: [], depth: 0 };
  if (exploreWaiting >= 6) throw new ExplorerBusyError("The engine is busy, try again in a moment.");
  exploreWaiting++;
  const run = async () => {
    try { return await (await getExploreEngine()).scoreAllMoves(fen, legal.length, EXPLORE_DEPTH, EXPLORE_MOVETIME_MS); }
    finally { exploreWaiting--; }
  };
  const p = exploreQueue.then(run, run);
  exploreQueue = p.then(() => undefined, () => undefined);
  const scored = await p;
  const byUci = new Map(scored.moves.map((m) => [m.uci, m]));
  const moves: ExploreMove[] = legal.map((m) => {
    const uci = m.from + m.to + (m.promotion ?? "");
    const s = byUci.get(uci);
    return { uci, san: m.san, from: m.from, to: m.to, cp: s?.cp ?? null, mate: s?.mate ?? null };
  });
  const result: ExploreResult = { fen, turn, moves, depth: scored.depth };
  if (scored.moves.length >= Math.min(legal.length, 1)) {
    exploreCache.set(key, result);
    if (exploreCache.size > 3000) exploreCache.delete(exploreCache.keys().next().value as string);
  }
  return result;
}


/** Content Studio: a whole game played by the engine in one go -- each side
 *  plays its best or its worst move -- using quick searches, with every
 *  position's move scores returned so the app can grade the moves. */
export async function exploreAutoGame(startFen: string, modes: { w: "best" | "worst"; b: "best" | "worst" }, maxPlies = 80, movetimeMs = 400): Promise<{ sans: string[]; analyses: ExploreResult[] }> {
  if (exploreWaiting >= 6) throw new ExplorerBusyError("The engine is busy, try again in a moment.");
  exploreWaiting++;
  const run = async () => {
    try {
      const engine = await getExploreEngine();
      const chess = new Chess(startFen);
      const sans: string[] = [];
      const analyses: ExploreResult[] = [];
      for (let ply = 0; ply < Math.min(200, maxPlies); ply++) {
        if (chess.isGameOver()) break;
        const fen = chess.fen();
        const legal = chess.moves({ verbose: true });
        const scored = await engine.scoreAllMoves(fen, legal.length, 14, movetimeMs);
        const byUci = new Map(scored.moves.map((m) => [m.uci, m]));
        const moves: ExploreMove[] = legal.map((m) => {
          const uci = m.from + m.to + (m.promotion ?? "");
          const sc = byUci.get(uci);
          return { uci, san: m.san, from: m.from, to: m.to, cp: sc?.cp ?? null, mate: sc?.mate ?? null };
        });
        const val = (m: ExploreMove) => (m.mate != null ? (m.mate > 0 ? 100000 - m.mate : -100000 - m.mate) : (m.cp ?? 0));
        const withScore = moves.filter((m) => m.cp != null || m.mate != null);
        const pool = withScore.length ? withScore : moves;
        const mode = chess.turn() === "w" ? modes.w : modes.b;
        const pick = pool.reduce((a, b) => (mode === "best" ? (val(b) > val(a) ? b : a) : (val(b) < val(a) ? b : a)));
        analyses.push({ fen, turn: chess.turn() as "w" | "b", moves, depth: scored.depth });
        chess.move(pick.san);
        sans.push(pick.san);
      }
      return { sans, analyses };
    } finally { exploreWaiting--; }
  };
  const p = exploreQueue.then(run, run);
  exploreQueue = p.then(() => undefined, () => undefined);
  return p;
}
