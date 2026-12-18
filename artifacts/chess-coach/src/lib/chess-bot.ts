import { Chess } from 'chess.js';
import { isBookPosition } from './openingBook';
import { apiFetch } from './api';

const PIECE_VALUES: Record<string, number> = {
  p: 100, n: 320, b: 330, r: 500, q: 900, k: 20000,
};

const PAWN_TABLE = [
   0,  0,  0,  0,  0,  0,  0,  0,
  50, 50, 50, 50, 50, 50, 50, 50,
  10, 10, 20, 30, 30, 20, 10, 10,
   5,  5, 10, 25, 25, 10,  5,  5,
   0,  0,  0, 20, 20,  0,  0,  0,
   5, -5,-10,  0,  0,-10, -5,  5,
   5, 10, 10,-20,-20, 10, 10,  5,
   0,  0,  0,  0,  0,  0,  0,  0,
];

const KNIGHT_TABLE = [
  -50,-40,-30,-30,-30,-30,-40,-50,
  -40,-20,  0,  0,  0,  0,-20,-40,
  -30,  0, 10, 15, 15, 10,  0,-30,
  -30,  5, 15, 20, 20, 15,  5,-30,
  -30,  0, 15, 20, 20, 15,  0,-30,
  -30,  5, 10, 15, 15, 10,  5,-30,
  -40,-20,  0,  5,  5,  0,-20,-40,
  -50,-40,-30,-30,-30,-30,-40,-50,
];

const BISHOP_TABLE = [
  -20,-10,-10,-10,-10,-10,-10,-20,
  -10,  0,  0,  0,  0,  0,  0,-10,
  -10,  0, 10, 10, 10, 10,  0,-10,
  -10,  5,  5, 10, 10,  5,  5,-10,
  -10,  0, 10, 10, 10, 10,  0,-10,
  -10, 10, 10, 10, 10, 10, 10,-10,
  -10,  5,  0,  0,  0,  0,  5,-10,
  -20,-10,-10,-10,-10,-10,-10,-20,
];

const ROOK_TABLE = [
   0,  0,  0,  0,  0,  0,  0,  0,
   5, 10, 10, 10, 10, 10, 10,  5,
  -5,  0,  0,  0,  0,  0,  0, -5,
  -5,  0,  0,  0,  0,  0,  0, -5,
  -5,  0,  0,  0,  0,  0,  0, -5,
  -5,  0,  0,  0,  0,  0,  0, -5,
  -5,  0,  0,  0,  0,  0,  0, -5,
   0,  0,  0,  5,  5,  0,  0,  0,
];

const QUEEN_TABLE = [
  -20,-10,-10, -5, -5,-10,-10,-20,
  -10,  0,  0,  0,  0,  0,  0,-10,
  -10,  0,  5,  5,  5,  5,  0,-10,
   -5,  0,  5,  5,  5,  5,  0, -5,
    0,  0,  5,  5,  5,  5,  0, -5,
  -10,  5,  5,  5,  5,  5,  0,-10,
  -10,  0,  5,  0,  0,  0,  0,-10,
  -20,-10,-10, -5, -5,-10,-10,-20,
];

const KING_TABLE = [
  -30,-40,-40,-50,-50,-40,-40,-30,
  -30,-40,-40,-50,-50,-40,-40,-30,
  -30,-40,-40,-50,-50,-40,-40,-30,
  -30,-40,-40,-50,-50,-40,-40,-30,
  -20,-30,-30,-40,-40,-30,-30,-20,
  -10,-20,-20,-20,-20,-20,-20,-10,
   20, 20,  0,  0,  0,  0, 20, 20,
   20, 30, 10,  0,  0, 10, 30, 20,
];

const PST: Record<string, number[]> = {
  p: PAWN_TABLE,
  n: KNIGHT_TABLE,
  b: BISHOP_TABLE,
  r: ROOK_TABLE,
  q: QUEEN_TABLE,
  k: KING_TABLE,
};

function squareIndex(sq: string): number {
  const file = sq.charCodeAt(0) - 97;
  const rank = parseInt(sq[1]) - 1;
  return (7 - rank) * 8 + file;
}

function mirrorIndex(idx: number): number {
  const rank = Math.floor(idx / 8);
  const file = idx % 8;
  return (7 - rank) * 8 + file;
}

// Extra judgement used only when a bot is choosing its own move (the move-quality
// labels elsewhere in the app keep the plain evaluation): develop pieces, castle,
// don't wander with rooks and the queen in the opening.
let botMode = false;
function playingSense(chess: Chess, board: ReturnType<Chess['board']>): number {
  const n = chess.moveNumber();
  const at = (sq: string) => { const f = sq.charCodeAt(0) - 97, r = 8 - Number(sq[1]); return board[r][f]; };
  const is = (sq: string, color: 'w' | 'b', type: string) => { const p = at(sq); return !!p && p.color === color && p.type === type; };
  let queens = 0, minors = 0;
  for (const row of board) for (const p of row) { if (!p) continue; if (p.type === 'q') queens++; if (p.type === 'n' || p.type === 'b') minors++; }
  const middlegame = queens > 0 && minors >= 4;
  let sc = 0;
  for (const color of ['w', 'b'] as const) {
    const sign = color === 'w' ? 1 : -1, back = color === 'w' ? '1' : '8';
    let s2 = 0;
    // pieces still at home in the opening
    const undeveloped = ['b', 'c', 'f', 'g'].filter((f) => is(f + back, color, f === 'b' || f === 'g' ? 'n' : 'b')).length;
    if (n <= 16) s2 -= undeveloped * 14;
    // castled king is safe; a king stuck in the middle is not
    const kingSq = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((f) => f + back).find((sq) => is(sq, color, 'k'));
    if (middlegame) {
      if (kingSq === 'g' + back || kingSq === 'h' + back || kingSq === 'c' + back || kingSq === 'b' + back) s2 += 35;
      else if (!kingSq) s2 -= 30;                       // king walked off the back rank
      else if (n > 8 && (kingSq === 'e' + back || kingSq === 'd' + back || kingSq === 'f' + back)) s2 -= 25;
      // rooks and queen should wait until the minor pieces are out
      if (n <= 14 && kingSq === 'e' + back) {
        if (!is('a' + back, color, 'r')) s2 -= 18;
        if (!is('h' + back, color, 'r')) s2 -= 18;
      }
      if (n <= 10 && !is('d' + back, color, 'q') && undeveloped >= 2) s2 -= 22;
    }
    sc += sign * s2;
  }
  return sc;
}

function evaluate(chess: Chess): number {
  let score = 0;
  const board = chess.board();
  if (botMode) score += playingSense(chess, board);
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const piece = board[r][f];
      if (!piece) continue;
      const sq = String.fromCharCode(97 + f) + (8 - r);
      const idx = squareIndex(sq);
      const pst = PST[piece.type] ?? [];
      const val = PIECE_VALUES[piece.type] ?? 0;
      const positional = piece.color === 'w' ? (pst[idx] ?? 0) : (pst[mirrorIndex(idx)] ?? 0);
      const total = val + positional;
      score += piece.color === 'w' ? total : -total;
    }
  }
  return score;
}

// Cheap move ordering: captures and promotions first (better alpha-beta
// pruning), everything else after. Using SAN string markers ('x' for
// capture, '=' for promotion) avoids needing verbose move objects.
function orderMoves(moves: string[]): string[] {
  const captures: string[] = [];
  const rest: string[] = [];
  for (const m of moves) {
    if (m.includes('x') || m.includes('=')) captures.push(m);
    else rest.push(m);
  }
  return [...captures, ...rest];
}

const MATE_SCORE = 100000;

// Search time limit. A full-width search in a sharp position (lots of checks
// and captures) could run for many seconds on a phone and freeze the game, so
// the bot's search stops at a deadline and uses the deepest result it finished.
let searchDeadline = Infinity;
let searchNodes = 0;
const SEARCH_TIMEOUT = new Error('search timeout');

// At the end of the search, keep looking at captures until things are quiet, so the
// bot doesn't stop counting in the middle of a trade and hang a piece.
function quiesce(chess: Chess, alpha: number, beta: number, maximizing: boolean, qd: number): number {
  if ((++searchNodes & 511) === 0 && Date.now() > searchDeadline) throw SEARCH_TIMEOUT;
  const stand = evaluate(chess);
  if (qd <= 0) return stand;
  if (maximizing) { if (stand >= beta) return stand; if (stand > alpha) alpha = stand; }
  else { if (stand <= alpha) return stand; if (stand < beta) beta = stand; }
  const caps = chess.moves().filter((m) => m.includes('x') || m.includes('='));
  let best = stand;
  for (const m of caps) {
    chess.move(m);
    const v = quiesce(chess, alpha, beta, !maximizing, qd - 1);
    chess.undo();
    if (maximizing) { if (v > best) best = v; if (v > alpha) alpha = v; }
    else { if (v < best) best = v; if (v < beta) beta = v; }
    if (beta <= alpha) break;
  }
  return best;
}

function minimax(chess: Chess, depth: number, alpha: number, beta: number, maximizing: boolean): number {
  if ((++searchNodes & 511) === 0 && Date.now() > searchDeadline) throw SEARCH_TIMEOUT;
  if (depth === 0) {
    // Leaf: only checkmate matters here, and that needs the side to move to be
    // in check -- so skip the (expensive) full game-over test otherwise.
    if (chess.inCheck() && chess.moves().length === 0) return maximizing ? -MATE_SCORE : MATE_SCORE;
    return botMode ? quiesce(chess, alpha, beta, maximizing, 4) : evaluate(chess);
  }

  const legal = chess.moves();
  if (legal.length === 0) {
    if (chess.inCheck()) return maximizing ? -MATE_SCORE - depth : MATE_SCORE + depth;
    return 0; // stalemate
  }
  if (chess.isInsufficientMaterial() || chess.isThreefoldRepetition()) return 0;

  const moves = orderMoves(legal);

  if (maximizing) {
    let maxEval = -Infinity;
    for (const move of moves) {
      chess.move(move);
      const eval_ = minimax(chess, depth - 1, alpha, beta, false);
      chess.undo();
      maxEval = Math.max(maxEval, eval_);
      alpha = Math.max(alpha, eval_);
      if (beta <= alpha) break;
    }
    return maxEval;
  } else {
    let minEval = Infinity;
    for (const move of moves) {
      chess.move(move);
      const eval_ = minimax(chess, depth - 1, alpha, beta, true);
      chess.undo();
      minEval = Math.min(minEval, eval_);
      beta = Math.min(beta, eval_);
      if (beta <= alpha) break;
    }
    return minEval;
  }
}

export interface BotConfig {
  name: string;
  rating: number;
  depth: number;
  blunderRate: number;
  /** Beginner realism (local-engine bots only): chance the bot notices a
   *  capture that's on the board. Unnoticed captures aren't considered. */
  captureSight?: number;
  /** Chance the bot notices a mate-in-one when it has one. */
  mateSight?: number;
  /** Random wobble (centipawns) added to each move's score, so it doesn't
   *  always pick the textbook move among the ones it does see. */
  evalNoise?: number;
  description: string;
  avatar: string;
  personality: string;
}

export const BOTS: BotConfig[] = [
  {
    name: 'Tommy',
    rating: 400,
    depth: 1,
    blunderRate: 0.7,
    // A real 400: mostly aimless, misses most free pieces and most mates in one.
    captureSight: 0.25,
    mateSight: 0.3,
    evalNoise: 180,
    description: 'Just learned the rules last week. Makes lots of random moves.',
    avatar: 'https://api.dicebear.com/9.x/personas/svg?seed=Tommy&backgroundColor=b6e3f4',
    personality: 'Beginner',
  },
  {
    name: 'Rosa',
    rating: 800,
    depth: 1,
    blunderRate: 0.3,
    captureSight: 0.75,
    mateSight: 0.8,
    evalNoise: 30,
    description: 'Plays at the park on weekends. Knows the basics but misses tactics.',
    avatar: 'https://api.dicebear.com/9.x/personas/svg?seed=Rosa&backgroundColor=ffd5dc',
    personality: 'Casual',
  },
  {
    name: 'Derek',
    rating: 1000,
    depth: 2,
    blunderRate: 0.2,
    captureSight: 0.9,
    mateSight: 0.95,
    description: 'School chess club regular. Captures free pieces and controls the center.',
    avatar: 'https://api.dicebear.com/9.x/personas/svg?seed=Derek&backgroundColor=c0aede',
    personality: 'Improving',
  },
  {
    name: 'Mia',
    rating: 1200,
    depth: 2,
    blunderRate: 0.1,
    description: 'Local club champion. Solid fundamentals — rarely hangs pieces.',
    avatar: 'https://api.dicebear.com/9.x/personas/svg?seed=Mia&backgroundColor=ffdfbf',
    personality: 'Club Player',
  },
  {
    name: 'Viktor',
    rating: 1400,
    depth: 3,
    blunderRate: 0.08,
    description: 'Plays tournaments every month. Sees tactics 2-3 moves deep.',
    avatar: 'https://api.dicebear.com/9.x/personas/svg?seed=Viktor&backgroundColor=d1d4f9',
    personality: 'Tournament',
  },
  {
    name: 'Nadia',
    rating: 1600,
    depth: 3,
    blunderRate: 0.04,
    description: 'National-level competitor. Strong positional play and endgames.',
    avatar: 'https://api.dicebear.com/9.x/personas/svg?seed=Nadia&backgroundColor=b6e3f4',
    personality: 'Advanced',
  },
  {
    name: 'Grandmaster Chen',
    rating: 1800,
    depth: 4,
    blunderRate: 0.02,
    description: 'Former state champion. Deep calculation and relentless pressure.',
    avatar: 'https://api.dicebear.com/9.x/personas/svg?seed=Chen&backgroundColor=c9a15c',
    personality: 'Expert',
  },
  {
    name: 'Dr. Fischer',
    rating: 2000,
    depth: 4,
    blunderRate: 0.01,
    description: 'Near-master strength. Punishes the slightest inaccuracy.',
    avatar: 'https://api.dicebear.com/9.x/personas/svg?seed=Fischer&backgroundColor=c9a15c',
    personality: 'Master',
  },
  {
    name: 'IM Sato',
    rating: 2600,
    depth: 4,
    blunderRate: 0,
    description: 'International Master. Precise, patient and very hard to trick.',
    avatar: 'https://api.dicebear.com/9.x/personas/svg?seed=Sato&backgroundColor=c9a15c',
    personality: 'International Master',
  },
  {
    name: 'GM Ivanova',
    rating: 3000,
    depth: 4,
    blunderRate: 0,
    description: 'Grandmaster. Turns the smallest edge into a win.',
    avatar: 'https://api.dicebear.com/9.x/personas/svg?seed=Ivanova&backgroundColor=c9a15c',
    personality: 'Grandmaster',
  },
];

// The built-in search below only looks 1-4 moves ahead with a simple material
// evaluation, which plays far below 1200+ ratings. Bots at or above this rating
// get their move from real Stockfish on the server (limited to the bot's rating),
// and only fall back to the local search if the server can't answer in time.
const STOCKFISH_MIN_RATING = 1200;

async function serverBotMove(fen: string, elo: number): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await apiFetch('/api/bots/move', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fen, elo }),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = await res.json() as { san?: string };
    if (!data.san) return null;
    // Never trust the network blindly: the move must be legal in this exact position.
    new Chess(fen).move(data.san);
    return data.san;
  } catch {
    return null; // offline, timed out, or an illegal move came back -> local fallback
  } finally {
    clearTimeout(timer);
  }
}

// Positions the bots have recently played into, so they don't shuffle a piece back
// and forth (it isn't in the FEN, so it's remembered here for the session).
const recentPositions: { key: string; at: number }[] = [];
const posKey = (fen: string) => fen.split(' ').slice(0, 2).join(' ');
function rememberPosition(fen: string) {
  const now = Date.now();
  recentPositions.push({ key: posKey(fen), at: now });
  while (recentPositions.length > 40 || (recentPositions.length && now - recentPositions[0].at > 45 * 60_000)) recentPositions.shift();
}
const seenRecently = (fen: string) => { const k = posKey(fen); return recentPositions.some((p) => p.key === k); };
// The bot's own last move, to stop "Rg1, Rh1, Rg1…" (undoing its previous move).
let lastBot: { color: string; from: string; to: string; piece: string } | null = null;
function undoesLastMove(chess: Chess, from: string, to: string): boolean {
  if (!lastBot || lastBot.color !== chess.turn()) return false;
  const p = chess.get(lastBot.to as Parameters<Chess['get']>[0]);
  if (!p || p.color !== lastBot.color || p.type !== lastBot.piece) return false; // a different game
  return from === lastBot.to && to === lastBot.from;
}

export async function getBotMove(fen: string, bot: BotConfig): Promise<string | null> {
  rememberPosition(fen);
  const mv = await chooseBotMove(fen, bot);
  if (mv) {
    try { const c = new Chess(fen); const m = c.move(mv); lastBot = { color: m.color, from: m.from, to: m.to, piece: m.piece }; rememberPosition(c.fen()); } catch { /* ignore */ }
  }
  return mv;
}

async function chooseBotMove(fen: string, bot: BotConfig): Promise<string | null> {
  const chess = new Chess(fen);
  const moves = chess.moves();
  if (moves.length === 0) return null;

  if (bot.rating >= STOCKFISH_MIN_RATING) {
    const engineMove = await serverBotMove(fen, bot.rating);
    if (engineMove) return engineMove;
  }

  if (Math.random() < bot.blunderRate) {
    // a "human" slip: a random move, but not one that just walks back into a recent position
    const fresh = moves.filter((m) => { const v = chess.move(m); const f = chess.fen(); chess.undo(); return !seenRecently(f) && !undoesLastMove(chess, v.from, v.to); });
    const pool = fresh.length ? fresh : moves;
    return pool[Math.floor(Math.random() * pool.length)];
  }

  // Beginner bots don't see everything: drop the captures / mates they
  // "missed" this move. (1200+ bots never get here when the server engine
  // answers, and don't set these fields anyway.)
  let candidates = moves;
  if (bot.captureSight !== undefined || bot.mateSight !== undefined) {
    const notices = (p?: number) => p === undefined || Math.random() < p;
    const kept = moves.filter((m) => {
      if (m.includes('#')) return notices(bot.mateSight);
      if (m.includes('x')) return notices(bot.captureSight);
      return true;
    });
    if (kept.length > 0) candidates = kept;
  }
  const noise = () => {
    if (!bot.evalNoise) return 0;
    // Box-Muller normal sample
    const u = 1 - Math.random(), v = Math.random();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v) * bot.evalNoise;
  };

  const maximizing = chess.turn() === 'w';
  let bestMove = candidates[0];
  let bestEval = maximizing ? -Infinity : Infinity;

  let effectiveDepth = bot.depth;
  if (moves.length > 40) effectiveDepth = Math.min(effectiveDepth, 2);
  else if (moves.length > 30 && effectiveDepth > 3) effectiveDepth = 3;

  // Shuffle within each ordering tier (captures/promotions vs the rest) so
  // there's still variety among similarly-good moves, without losing the
  // pruning benefit of trying captures first.
  const ordered = orderMoves(candidates);
  const captureCount = ordered.findIndex(m => !m.includes('x') && !m.includes('='));
  const splitAt = captureCount === -1 ? ordered.length : captureCount;
  const shuffled = [
    ...ordered.slice(0, splitAt).sort(() => Math.random() - 0.5),
    ...ordered.slice(splitAt).sort(() => Math.random() - 0.5),
  ];

  // Iterative deepening under a time budget: search 1 ply, then 2, ... up to
  // the bot's depth, keeping the best move from the deepest search that
  // finished. Yields to the browser after every root move so the board,
  // clock and buttons stay responsive while the bot thinks.
  const BUDGET_MS = 1200;
  const started = Date.now();
  searchDeadline = started + BUDGET_MS;
  searchNodes = 0;
  botMode = true;
  // going back to a position from a few moves ago is almost never the plan
  const repeatPenalty = (move: string) => {
    const v = chess.move(move); const f = chess.fen(); chess.undo();
    const bad = seenRecently(f) || undoesLastMove(chess, v.from, v.to);
    return bad ? (maximizing ? -45 : 45) : 0;
  };
  let order = shuffled;
  try {
    for (let d = 1; d <= effectiveDepth; d++) {
      let iterBest = order[0];
      let iterEval = maximizing ? -Infinity : Infinity;
      const scored: { move: string; ev: number }[] = [];
      for (const move of order) {
        chess.move(move);
        let ev: number;
        try {
          ev = minimax(chess, d - 1, -Infinity, Infinity, !maximizing) + noise();
        } finally {
          chess.undo();
        }
        ev += repeatPenalty(move);
        scored.push({ move, ev });
        if (maximizing ? ev > iterEval : ev < iterEval) { iterEval = ev; iterBest = move; }
        await new Promise(resolve => setTimeout(resolve, 0));
        if (Date.now() > searchDeadline) throw SEARCH_TIMEOUT;
      }
      bestMove = iterBest;
      bestEval = iterEval;
      // Search the most promising moves first next time (better pruning).
      order = scored.sort((a, b) => (maximizing ? b.ev - a.ev : a.ev - b.ev)).map(x => x.move);
    }
  } catch (err) {
    if (err !== SEARCH_TIMEOUT) throw err;
    // Out of time: keep the best move from the last depth that completed.
  } finally {
    searchDeadline = Infinity;
    botMode = false;
  }

  return bestMove;
}

export function evaluatePosition(fen: string): number {
  return evaluate(new Chess(fen));
}

export interface MoveAnalysisResult {
  quality: 'checkmate' | 'brilliant' | 'great' | 'best' | 'excellent' | 'good' | 'book' | 'inaccuracy' | 'mistake' | 'blunder' | 'missed_win';
  evalBefore: number;
  evalAfter: number;
  cpLoss: number;
  bestMoveSan: string | null;
  pros: string[];
  cons: string[];
  summary: string;
}

// A real sacrifice check, not just "did this move capture something of
// lower value" -- that older check only caught sacrifices that happen to
// also be captures, and completely missed the classic pattern of placing
// a piece en prise with no capture involved (e.g. a knight dropped onto
// an outpost the opponent can take, setting up a mating attack). This
// checks whether the piece that just moved is now actually capturable by
// the opponent, for pieces worth at least a minor piece -- pawns being
// "sacrificed" for a tempo is normal and not what "Brilliant" is about.
function isRealSacrifice(fenAfterMove: string, movedPiece: string, toSquare: string): boolean {
  if (PIECE_VALUES[movedPiece] < PIECE_VALUES['n']) return false;
  try {
    const chess = new Chess(fenAfterMove);
    const opponentMoves = chess.moves({ verbose: true }) as Array<{ to: string }>;
    return opponentMoves.some((m) => m.to === toSquare);
  } catch {
    return false;
  }
}

// Move labels run while the bot may be mid-search: give them their own
// unlimited search so they never trip over the bot's deadline.
export function analyzeMoveQuality(fenBefore: string, san: string): MoveAnalysisResult {
  const saved = searchDeadline;
  searchDeadline = Infinity;
  try { return analyzeMoveQualityInner(fenBefore, san); }
  finally { searchDeadline = saved; }
}

function analyzeMoveQualityInner(fenBefore: string, san: string): MoveAnalysisResult {
  const chess = new Chess(fenBefore);
  const turn = chess.turn();
  const maximizing = turn === 'w';
  const depth = 2;

  const fenParts = fenBefore.split(' ');
  const fullMoveNum = parseInt(fenParts[5] || '1');
  const halfMoveCount = (fullMoveNum - 1) * 2 + (turn === 'b' ? 1 : 0);

  const evalBefore = evaluate(chess);

  const moveResult = chess.move(san);
  if (!moveResult) {
    return { quality: 'good', evalBefore, evalAfter: evalBefore, cpLoss: 0, bestMoveSan: null, pros: [], cons: [], summary: '' };
  }

  const evalAfter = evaluate(chess);
  const inCheck = chess.inCheck();
  const isMate = chess.isCheckmate();
  const fenAfterMove = chess.fen();
  chess.undo();

  if (isMate) {
    return {
      quality: 'checkmate', evalBefore, evalAfter, cpLoss: 0, bestMoveSan: null,
      pros: ['Checkmate!'], cons: [], summary: 'Checkmate! Game over.',
    };
  }

  const moves = chess.moves();

  if (moves.length > 50) {
    return {
      quality: 'good', evalBefore, evalAfter, cpLoss: 0, bestMoveSan: null,
      pros: ['Solid move'], cons: [], summary: 'A solid move.',
    };
  }

  const searchDepth = moves.length > 35 ? 1 : depth;

  // The real cost here was never move/game count -- it's that every move
  // analyzed does a full-width depth-2 search across every legal reply in
  // the position (up to 30-35 in a busy middlegame). Pre-ranking by a
  // cheap, non-recursive eval and only fully searching the strongest
  // candidates keeps this fast without losing accuracy on the move that
  // was actually played: it's always kept in the candidate set even if
  // its quick eval looks bad, since that's exactly what a real blunder
  // looks like and it must not get filtered out before being measured.
  const CANDIDATE_CAP = 14;
  let candidateMoves = moves;
  if (moves.length > CANDIDATE_CAP) {
    const ranked = moves.map((m) => {
      chess.move(m);
      const quickEval = evaluate(chess);
      chess.undo();
      return { m, quickEval };
    });
    ranked.sort((a, b) => (maximizing ? b.quickEval - a.quickEval : a.quickEval - b.quickEval));
    candidateMoves = ranked.slice(0, CANDIDATE_CAP).map((r) => r.m);
    if (!candidateMoves.includes(san) && moves.includes(san)) {
      candidateMoves.push(san);
    }
  }

  let bestMove = candidateMoves[0];
  let bestSearchEval = maximizing ? -Infinity : Infinity;
  let actualSearchEval = 0;
  const allEvals: number[] = [];

  for (const move of candidateMoves) {
    chess.move(move);
    const ev = minimax(chess, searchDepth - 1, -Infinity, Infinity, !maximizing);
    chess.undo();
    allEvals.push(ev);
    if (move === san) actualSearchEval = ev;
    if (maximizing ? ev > bestSearchEval : ev < bestSearchEval) {
      bestSearchEval = ev;
      bestMove = move;
    }
  }

  let cpLoss = maximizing ? (bestSearchEval - actualSearchEval) : (actualSearchEval - bestSearchEval);
  cpLoss = Math.max(0, cpLoss);

  const isBest = san === bestMove;

  const movesWithin10 = allEvals.filter(ev => Math.abs(ev - bestSearchEval) <= 10).length;
  const movesWithin30 = allEvals.filter(ev => Math.abs(ev - bestSearchEval) <= 30).length;
  const isComplexPosition = movesWithin10 <= 2 && moves.length > 5;

  const isOpening = halfMoveCount <= 16;
  // No move-count cutoff here, unlike the "great" classification below --
  // isBookPosition() only ever returns true for a position that's
  // actually in the opening-theory database, so it doesn't need an
  // artificial ply limit on top of it. Adding one caused real book lines
  // that run past move 8 (several genuinely do -- e.g. some King's
  // Indian main lines continue to move 10) to get wrongly rejected right
  // as they left an arbitrary cutoff, despite the position still being
  // 100% known theory.
  const isBookMove = isBookPosition(fenAfterMove);

  const evalSwing = maximizing ? (evalAfter - evalBefore) : (evalBefore - evalAfter);
  // A real sacrifice check (see isRealSacrifice above) instead of "did
  // this move capture something of lower value" -- that only caught
  // sacrifices that also happened to be captures. Also requires the
  // position to have been roughly balanced beforehand and a genuinely
  // large swing in the player's favor -- "Brilliant" on chess.com/Lichess
  // is rare by design (a strong sacrifice found in a roughly even fight),
  // not "the engine's top move happened to also give check".
  const isSacrifice = isRealSacrifice(fenAfterMove, moveResult.piece, moveResult.to);
  const wasRoughlyBalanced = Math.abs(evalBefore) < 300;

  let quality: MoveAnalysisResult['quality'];
  if (isBookMove) {
    quality = 'book';
  } else if (isBest && cpLoss === 0 && isComplexPosition && wasRoughlyBalanced && isSacrifice && evalSwing >= 250) {
    quality = 'brilliant';
  } else if (isBest && cpLoss === 0 && movesWithin30 <= 1 && !isOpening && moves.length > 2) {
    // "Great": the only move that holds the position -- everything else
    // in the position would have given up most of the advantage.
    quality = 'great';
  } else if (isBest && cpLoss === 0) {
    // The engine's literal top choice, but not sacrificial/forced enough
    // to be Brilliant or Great. This used to fall through to 'good' below,
    // which meant the single objectively-best move in a position could
    // get the same label as an ordinary solid move -- a real gap against
    // how every major site (chess.com, Lichess, etc.) labels this.
    quality = 'best';
  } else if (cpLoss <= 50) {
    quality = 'excellent';
  } else if (cpLoss <= 100) {
    quality = 'good';
  } else if (cpLoss <= 300) {
    quality = 'inaccuracy';
  } else if (cpLoss <= 500) {
    quality = 'mistake';
  } else {
    quality = 'blunder';
  }

  const pros: string[] = [];
  const cons: string[] = [];

  if (moveResult.captured) {
    const names: Record<string, string> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen' };
    pros.push(`Captures ${names[moveResult.captured] ?? 'piece'}`);
  }
  if (inCheck) pros.push('Delivers check');
  if (moveResult.san === 'O-O' || moveResult.san === 'O-O-O') pros.push('Improves king safety');
  if (['d4', 'd5', 'e4', 'e5'].includes(moveResult.to)) pros.push('Controls the center');
  if (['n', 'b'].includes(moveResult.piece)) {
    const r = parseInt(moveResult.from[1]);
    if ((turn === 'w' && r <= 2) || (turn === 'b' && r >= 7)) pros.push('Develops a piece');
  }
  if (moveResult.piece === 'p') {
    const r = parseInt(moveResult.to[1]);
    if ((turn === 'w' && r >= 5) || (turn === 'b' && r <= 4)) pros.push('Advances pawn');
  }

  if (quality === 'inaccuracy') { cons.push('Slightly inaccurate'); if (!isBest) cons.push(`${bestMove} was better`); }
  else if (quality === 'mistake') { cons.push('Misses a stronger continuation'); if (!isBest) cons.push(`${bestMove} was the right call`); }
  else if (quality === 'blunder') { cons.push('Serious error losing advantage'); if (!isBest) cons.push(`${bestMove} was critical`); }

  if (pros.length === 0) {
    if (quality === 'brilliant') pros.push('Only strong move in a sharp position');
    else if (quality === 'great') pros.push('The only move that holds the position');
    else if (quality === 'best') pros.push('The engine\'s top choice');
    else if (quality === 'excellent') pros.push('Strong continuation');
    else if (quality === 'good') pros.push('Solid move');
    else if (quality === 'book') pros.push('Standard opening move');
  }

  let summary = '';
  switch (quality) {
    case 'brilliant': summary = 'A difficult move to find — the best in a complex position!'; break;
    case 'great': summary = 'The only move that keeps your position together here.'; break;
    case 'best': summary = 'The engine\'s top choice in this position.'; break;
    case 'excellent': summary = 'A strong choice that keeps the advantage.'; break;
    case 'good': summary = 'A solid move. Close to the best option.'; break;
    case 'book': summary = 'A well-known opening move. Good theory.'; break;
    case 'inaccuracy': summary = `Small inaccuracy.${!isBest ? ` Consider ${bestMove}.` : ''}`; break;
    case 'mistake': summary = `This weakens your position.${!isBest ? ` ${bestMove} was better.` : ''}`; break;
    case 'blunder': summary = `A serious mistake.${!isBest ? ` ${bestMove} was essential.` : ''}`; break;
  }

  return { quality, evalBefore, evalAfter, cpLoss, bestMoveSan: isBest ? null : bestMove, pros, cons, summary };
}
