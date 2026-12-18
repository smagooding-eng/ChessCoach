import { pathEvent, saveBotGame, pathBotGame, clearPathBotGame, LEVELS } from '@/lib/learnPath';
import { recordActivity } from '@/lib/activity';
import { markValueMoment } from '@/lib/valueMoment';
import React, { useState, useCallback, useEffect, useRef, useMemo } from 'react';
import { useBoardSetupMoment } from '@/lib/setupMoment';
import { ShareButton, SHARE_BASE } from '@/components/ShareButton';
import { RatePlayCard } from '@/components/RatePlayCard';
import { PieceTile } from '@/components/DesignSystem';
import { useSettings } from '@/context/SettingsContext';
import { MaterialStrip } from '@/components/GameStatusStrip';
import { Chess } from 'chess.js';
import { ChessBoard, type MoveQuality } from '@/components/ChessBoard';
import { GameOverOverlay, OverlayButton } from '@/components/GameOverOverlay';
import { GameBadges } from '@/components/badges/GameBadges';
import { normalizeFen } from '@/lib/utils';
import { BOTS, getBotMove, BotConfig, analyzeMoveQuality, type MoveAnalysisResult } from '@/lib/chess-bot';
import { engineSupported, gradeMove } from '@/lib/deviceEngine';
import { useBotAvatar, useBotName, useBotDescription, useBotTag } from '@/lib/botAvatars';
import { OPENINGS, linesOf, type OpeningLine } from '@/lib/openings';
import { MiniBoard } from '@/components/MiniBoard';
import { AICoachCard, type AICoachTone } from '@/components/AICoachCard';
import { ArrowLeft, RotateCcw, Undo2, Flag, Clock, Trophy, Swords, Zap, ChevronRight, ChevronDown, ChevronUp, BookOpen, Check, X, Lightbulb } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { cn } from '@/lib/utils';
import { apiFetch } from '@/lib/api';
import { useBotStats, reportBotResult, type BotStats } from '@/hooks/use-bot-stats';
import { useUser } from '@/hooks/use-user';
import { useLocation } from 'wouter';
import { useDashboardRedesignFlag, usePhotoImagesFlag } from '@/hooks/use-app-config';
import { RD } from '@/lib/redesignTheme';
import { RedesignHeader } from '@/components/RedesignHeader';
import { openingThumbList, openingFamily } from '@/lib/openingThumb';
import { useSwipeTabs } from '@/lib/swipeNav';
import { usePhotoLook } from '@/context/SettingsContext';
import { useMoveBrowser, type BrowsePosition } from '@/hooks/use-move-browser';
import { MoveBrowserBar } from '@/components/MoveBrowserBar';

const QUALITY_TO_TONE: Record<string, AICoachTone> = {
  checkmate: 'gold',
  brilliant: 'info',
  great: 'info',
  best: 'positive',
  excellent: 'positive',
  good: 'positive',
  book: 'neutral',
  inaccuracy: 'warning',
  mistake: 'warning',
  blunder: 'danger',
};

type GameResult = 'playing' | 'win' | 'loss' | 'draw';
// pending: the quick estimate, held back until Stockfish grades the move (so the grade shown never flips)
type MoveRecord = { san: string; fen: string; fenBefore: string; color: 'w' | 'b'; analysis: MoveAnalysisResult | null; pending?: MoveAnalysisResult | null };

// ── Saved bot games ──────────────────────────────────────────────────────
// Each bot keeps its unfinished game on this device, so closing the app or
// opening another page doesn't lose it: picking the bot again carries on
// from the same position. Finished games and "New game" clear the save.
type SavedBotGame = { v: 1; startFen: string; playerColor: 'w' | 'b'; moves: MoveRecord[]; elapsedSec: number; gameKey: string; savedAt: number; takebackUsed?: boolean };
const savedGameKey = (botName: string) => `cs-botgame:${botName}`;
function loadBotGame(botName: string): SavedBotGame | null {
  try {
    const raw = localStorage.getItem(savedGameKey(botName));
    if (!raw) return null;
    const g = JSON.parse(raw) as SavedBotGame;
    if (g?.v !== 1 || !Array.isArray(g.moves) || g.moves.length === 0 || (g.playerColor !== 'w' && g.playerColor !== 'b')) return null;
    return g;
  } catch { return null; }
}
function storeBotGame(botName: string, g: SavedBotGame | null) {
  try {
    if (g) localStorage.setItem(savedGameKey(botName), JSON.stringify(g));
    else localStorage.removeItem(savedGameKey(botName));
  } catch { /* storage full or blocked: the game just isn't kept */ }
}
/** Rebuilds the board from a save; null if any move no longer replays. */
function replaySaved(g: SavedBotGame): Chess | null {
  try {
    const c = new Chess(g.startFen);
    for (const m of g.moves) { if (!c.move(m.san)) return null; }
    return c.isGameOver() ? null : c;
  } catch { return null; }
}

const TIER_COLORS: Record<string, string> = {
  Beginner: 'from-stone-700 to-stone-900 border-stone-600/50',
  Casual: 'from-emerald-900 to-emerald-950 border-emerald-600/40',
  Improving: 'from-teal-900 to-teal-950 border-teal-600/40',
  'Club Player': 'from-blue-900 to-blue-950 border-blue-600/40',
  Tournament: 'from-indigo-900 to-indigo-950 border-indigo-600/40',
  Advanced: 'from-purple-900 to-purple-950 border-purple-600/40',
  Expert: 'from-pink-900 to-pink-950 border-pink-600/40',
  Master: 'from-amber-900 to-amber-950 border-amber-600/40',
  'International Master': 'from-orange-900 to-orange-950 border-orange-600/40',
  Grandmaster: 'from-red-900 to-red-950 border-red-600/40',
};

const QUALITY_CFG: Record<string, { label: string; icon: string; bg: string; text: string; border: string; dot: string }> = {
  checkmate:  { label: 'Checkmate!', icon: '♚', bg: 'bg-amber-500/20', text: 'text-amber-300', border: 'border-amber-500/50', dot: 'bg-amber-400' },
  brilliant:  { label: 'Brilliant!!', icon: '✦', bg: 'bg-cyan-500/20', text: 'text-cyan-300', border: 'border-cyan-500/50', dot: 'bg-cyan-400' },
  great:      { label: 'Great!', icon: '!', bg: 'bg-sky-500/20', text: 'text-sky-300', border: 'border-sky-500/50', dot: 'bg-sky-400' },
  best:       { label: 'Best Move', icon: '!', bg: 'bg-emerald-500/20', text: 'text-emerald-300', border: 'border-emerald-500/50', dot: 'bg-emerald-400' },
  excellent:  { label: 'Excellent!', icon: '!', bg: 'bg-emerald-500/20', text: 'text-emerald-300', border: 'border-emerald-500/50', dot: 'bg-emerald-400' },
  good:       { label: 'Good', icon: '✓', bg: 'bg-green-500/20', text: 'text-green-300', border: 'border-green-500/50', dot: 'bg-green-400' },
  book:       { label: 'Book Move', icon: '📖', bg: 'bg-blue-500/20', text: 'text-blue-300', border: 'border-blue-500/50', dot: 'bg-blue-400' },
  inaccuracy: { label: 'Inaccuracy', icon: '?!', bg: 'bg-yellow-500/20', text: 'text-yellow-300', border: 'border-yellow-500/50', dot: 'bg-yellow-400' },
  mistake:    { label: 'Mistake', icon: '?', bg: 'bg-orange-500/20', text: 'text-orange-300', border: 'border-orange-500/50', dot: 'bg-orange-400' },
  blunder:    { label: 'Blunder', icon: '??', bg: 'bg-red-500/20', text: 'text-red-300', border: 'border-red-500/50', dot: 'bg-red-400' },
};

function EvalBar({ evalScore }: { evalScore: number }) {
  const clamped = Math.max(-1500, Math.min(1500, evalScore));
  const whitePercent = Math.max(4, Math.min(96, 50 + (clamped / 30)));
  const display = evalScore >= 0 ? `+${(evalScore / 100).toFixed(1)}` : (evalScore / 100).toFixed(1);

  return (
    <div className="flex items-center gap-2.5">
      <div className="flex-1 h-5 rounded-full overflow-hidden flex border border-white/10">
        <div
          className="h-full bg-[#e8e0d0] transition-all duration-500 ease-out"
          style={{ width: `${whitePercent}%` }}
        />
        <div className="flex-1 bg-[#3a3a3a]" />
      </div>
      <span className="text-[11px] font-mono font-bold tabular-nums text-muted-foreground w-11 text-right">{display}</span>
    </div>
  );
}

function MoveAnalysisPanel({ move, playerColor }: { move: MoveRecord; playerColor: 'w' | 'b' }) {
  if (!move.analysis) return null;
  const { quality, evalBefore, evalAfter, pros, cons, summary, bestMoveSan } = move.analysis;
  const cfg = QUALITY_CFG[quality] ?? QUALITY_CFG.good;
  const who = move.color === playerColor ? 'You' : 'Bot';
  const tone = QUALITY_TO_TONE[quality] ?? 'neutral';

  const titleNode = (
    <span className="flex items-center gap-1.5">
      <span className={`text-base font-black ${cfg.text} leading-none`}>{cfg.icon}</span>
      <span className="font-mono text-foreground/80">{move.san}</span>
      <span className="text-muted-foreground/50">·</span>
      <span className={`font-bold ${cfg.text}`}>{cfg.label}</span>
      <span className="text-muted-foreground/50 hidden sm:inline">·</span>
      <span className="text-[10px] text-muted-foreground hidden sm:inline">{who}</span>
    </span>
  );

  return (
    <AICoachCard tone={tone} name="Coach" badge="Coach" title={titleNode} compact>
      <p className="text-xs text-muted-foreground/80">
        Eval{' '}
        <span className="font-mono font-bold text-foreground/90 tabular-nums">
          {(evalBefore / 100).toFixed(1)} → {(evalAfter / 100).toFixed(1)}
        </span>
      </p>
      <p>{summary}</p>
      {(pros.length > 0 || cons.length > 0) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          {pros.length > 0 && (
            <div className="pl-3" style={{ borderLeft: '3px solid #95c45a' }}>
              <p className="text-[10px] font-bold text-emerald-400 uppercase tracking-wide mb-1">Pros</p>
              <ul className="space-y-1">
                {pros.map((p, i) => (
                  <li key={i} className="text-xs leading-snug flex items-start gap-1.5">
                    <span className="text-emerald-500 shrink-0 mt-0.5">•</span>
                    <span>{p}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {cons.length > 0 && (
            <div className="pl-3" style={{ borderLeft: '3px solid #ef4444' }}>
              <p className="text-[10px] font-bold text-red-400 uppercase tracking-wide mb-1">Cons</p>
              <ul className="space-y-1">
                {cons.map((c, i) => (
                  <li key={i} className="text-xs leading-snug flex items-start gap-1.5">
                    <span className="text-red-500 shrink-0 mt-0.5">•</span>
                    <span>{c}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
      {bestMoveSan && (
        <div className="flex items-center gap-2 text-xs pt-1.5 border-t border-white/5">
          <span className="text-primary">★</span>
          <span className="text-muted-foreground">Best was <strong className="text-foreground font-mono">{bestMoveSan}</strong></span>
        </div>
      )}
    </AICoachCard>
  );
}

// "You 3W · 1L" and "12 beat" for a bot card.
function botRecordText(stats: BotStats | null, bot: BotConfig): string | null {
  const r = stats?.mine[bot.name];
  if (!r || r.wins + r.losses + r.draws === 0) return null;
  return `You ${r.wins}W · ${r.losses}L${r.draws ? ` · ${r.draws}D` : ''}`;
}
// Beaten-by counts are only shown from 1,000 up; below that we just say
// whether the bot has been beaten.
const SHOW_COUNT_FROM = 1000;
function beatenText(n: number, long: boolean): string {
  if (n <= 0) return long ? ' · unbeaten so far' : ' · unbeaten';
  if (n >= SHOW_COUNT_FROM) return long ? ` · beaten by ${n.toLocaleString()} players` : ` · beaten by ${n.toLocaleString()}`;
  return ' · has been beaten';
}
function BeatenBadge({ count }: { count: number }) {
  if (count < SHOW_COUNT_FROM) return null;
  return (
    <span className="absolute -bottom-1.5 -right-1.5 flex items-center gap-0.5 rounded-full px-1.5 py-[2px] text-[10px] font-black leading-none"
      title={`${count} player${count === 1 ? ' has' : 's have'} beaten this bot`}
      style={{ background: '#E8B447', color: '#1A1205', boxShadow: '0 1px 4px rgba(0,0,0,.5)' }}>
      <Trophy className="h-2.5 w-2.5" /> {count}
    </span>
  );
}

function BotCard({ bot, onSelect }: { bot: BotConfig; onSelect: (b: BotConfig) => void }) {
  const stats = useBotStats();
  const record = botRecordText(stats, bot);
  const beaten = stats?.beatenBy[bot.name] ?? 0;
  const botAvatar = useBotAvatar();
  const botName = useBotName();
  const botBlurb = useBotDescription();
  const botTag = useBotTag();
  const gradient = TIER_COLORS[bot.personality] ?? 'from-slate-800 to-slate-900 border-white/10';
  return (
    <motion.button
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      whileHover={{ scale: 1.03 }}
      whileTap={{ scale: 0.98 }}
      onClick={() => onSelect(bot)}
      className={cn(
        'relative flex flex-col gap-3 p-5 rounded-xl border bg-gradient-to-br text-left transition-shadow hover:shadow-xl hover:shadow-black/30 group',
        gradient,
      )}
    >
      <div className="flex items-center justify-between">
        <span className="relative">
          <img src={botAvatar(bot)} alt={botName(bot)} className="w-10 h-10 rounded-full border-2 border-white/20 shadow-md object-cover" />
          {beaten > 0 && <BeatenBadge count={beaten} />}
        </span>
        <span className="text-xs font-bold px-2.5 py-1 rounded-xl bg-black/30 border border-white/10 text-white/80">
          {bot.rating} ELO
        </span>
      </div>
      <div>
        <h3 className="text-lg font-black text-white">{botName(bot)}</h3>
        <p className="text-[10px] font-black uppercase tracking-[0.18em] text-white/50 mt-0.5">{botTag(bot)}</p>
      </div>
      <p className="text-xs text-white/60 leading-relaxed">{botBlurb(bot)}</p>
      <p className="text-[11px] font-bold text-white/70">
        {record ?? 'Not played yet'}{beatenText(beaten, true)}
      </p>
      <div className="flex items-center gap-1.5 text-xs font-bold text-white/40 group-hover:text-white/70 transition-colors mt-auto pt-2">
        {loadBotGame(bot.name) ? 'Resume game' : 'Challenge'} <ChevronRight className="w-3.5 h-3.5" />
      </div>
    </motion.button>
  );
}

function GameView({ bot, onBack, startFen, startColor, isOnboarding }: { bot: BotConfig; onBack: () => void; startFen?: string; startColor?: 'w' | 'b'; isOnboarding?: boolean }) {
  const botAvatar = useBotAvatar();
  const botName = useBotName();
  const botBlurb = useBotDescription();
  const botTag = useBotTag();
  // Board fits on screen when a game opens: never taller than the viewport
  // minus the app header, bot banner and bottom nav, and the page is scrolled
  // so the whole board is in view (picking a bot from far down the list used
  // to open the game part-way down the page).
  const { boardMaxWidth, confirmMoves } = useSettings();
  const boardFitWidth = `max(260px, min(${boardMaxWidth}px, calc(100svh - 300px)))`;
  const boardWrapRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    window.scrollTo(0, 0);
    const id = requestAnimationFrame(() => {
      const el = boardWrapRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const header = 72;   // sticky app header
      const nav = 96;      // bottom tab bar + safe area
      // the reserved Cancel/Confirm space under the board needn't be on screen
      const boardBottom = r.bottom - (confirmMoves ? 68 : 0);
      const overflow = boardBottom - (window.innerHeight - nav);
      if (overflow > 0) window.scrollTo({ top: Math.max(0, Math.min(overflow, r.top - header)) });
    });
    return () => cancelAnimationFrame(id);
  }, []);
  // Viewing only: turns the board around without touching the game.
  const [boardTurned, setBoardTurned] = useState(false);
  // An unfinished game against this bot, if one was saved (normal games only;
  // "play from this position" and onboarding games aren't kept).
  const keepsSave = !startFen && !isOnboarding;
  const [restored] = useState(() => {
    if (!keepsSave) return null;
    const g = loadBotGame(bot.name);
    if (!g) return null;
    const c = replaySaved(g);
    if (!c) { storeBotGame(bot.name, null); return null; }
    return { game: g, chess: c };
  });
  const [playerColor, setPlayerColor] = useState<'w' | 'b'>(() => {
    if (restored) return restored.game.playerColor;
    if (startColor) return startColor;
    if (startFen) {
      const turn = startFen.split(' ')[1];
      return (turn === 'b' ? 'b' : 'w');
    }
    return 'w';
  });
  const [chess] = useState(() => restored ? restored.chess : startFen ? new Chess(startFen) : new Chess());
  const [fen, setFen] = useState(chess.fen());
  const [result, setResult] = useState<GameResult>('playing');
  const [moves, setMoves] = useState<MoveRecord[]>(() => restored?.game.moves ?? []);
  const [thinking, setThinking] = useState(false);
  // One takeback per game; a game won with it doesn't count toward "beaten by".
  const [takebackUsed, setTakebackUsed] = useState(() => !!restored?.game.takebackUsed);
  const { isAuthenticated: signedIn } = useUser();
  // One key per game, so a result is saved exactly once.
  const gameKeyRef = useRef(restored?.game.gameKey ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);
  const reportedRef = useRef<string | null>(null);
  // Save the result for the bot cards' records (games from the normal start
  // position only -- "play from this position" practice doesn't count).
  useEffect(() => {
    if (result === 'playing' || !signedIn || startFen) return;
    if (reportedRef.current === gameKeyRef.current) return;
    reportedRef.current = gameKeyRef.current;
    let pgn = '';
    try { pgn = chess.pgn(); } catch { /* result is still saved */ }
    recordActivity('play');
    if (pgn && pathBotGame(bot.name)) saveBotGame({ bot: bot.name, pgn, color: playerColor, result, at: Date.now() });
    if (result === 'win') pathEvent('bot', bot.name);
    reportBotResult(bot.name, result, moves.length, gameKeyRef.current, pgn ? { pgn, color: playerColor, botRating: bot.rating } : undefined, takebackUsed);
  }, [result, signedIn, startFen, bot.name, moves.length, chess, playerColor, bot.rating, takebackUsed]);
  const [, navigate] = useLocation();
  const [seededRating, setSeededRating] = useState<number | null>(null);
  const seedRequestedRef = useRef(false);
  const reanalyzedRef = useRef(false);

  // The live quality labels shown during play come from a fast but
  // necessarily shallow (depth-2) client-side search, needed for
  // instant per-move feedback with no network round-trip. Once the
  // game ends, re-run the whole move list through the real
  // Stockfish-based backend pipeline and replace the labels with
  // accurate ones -- the live estimate can call moves "brilliant" or
  // "book" that don't hold up under real analysis.
  useEffect(() => {
    if (result === 'playing' || reanalyzedRef.current || moves.length === 0) return;
    reanalyzedRef.current = true;
    // the device engine already graded every move with real Stockfish
    if (engineSupported()) return;

    const payload = {
      startFen: moves[0]?.fenBefore,
      moves: moves.map(m => ({ san: m.san, color: m.color === 'w' ? 'white' : 'black' })),
    };

    apiFetch('/api/analysis/analyze-moves', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
      .then(r => r.ok ? r.json() : null)
      .then((data: { results?: { moveIndex: number; classification: string; cpLoss?: number }[] } | null) => {
        if (!data?.results) return;
        setMoves(prev => prev.map((m, i) => {
          const updated = data.results!.find(r => r.moveIndex === i);
          if (!updated || !m.analysis) return m;
          return {
            ...m,
            analysis: {
              ...m.analysis,
              quality: updated.classification as MoveAnalysisResult['quality'],
              cpLoss: updated.cpLoss ?? m.analysis.cpLoss,
            },
          };
        }));
      })
      .catch(() => { /* live labels remain as the fallback if this fails */ });
  }, [result, moves]);

  useEffect(() => {
    if (!isOnboarding || result === 'playing' || seedRequestedRef.current) return;
    seedRequestedRef.current = true;
    const outcome = result === 'win' ? 'win' : result === 'loss' ? 'loss' : 'draw';
    apiFetch('/api/live/onboarding-seed', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ outcome }),
    })
      .then(r => r.ok ? r.json() : null)
      .then(data => { if (data?.rating) setSeededRating(data.rating); })
      .catch(() => {});
  }, [isOnboarding, result]);
  const [elapsedSec, setElapsedSec] = useState(() => restored?.game.elapsedSec ?? 0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const botTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const gameIdRef = useRef(0);
  const moveListRef = useRef<HTMLDivElement>(null);
  const [selectedMoveIdx, setSelectedMoveIdx] = useState<number | null>(null);
  const [analysisOpen, setAnalysisOpen] = useState(true);

  const isPlayerTurn = chess.turn() === playerColor;

  const clearBotTimeout = useCallback(() => {
    if (botTimeoutRef.current) { clearTimeout(botTimeoutRef.current); botTimeoutRef.current = null; }
  }, []);

  useEffect(() => {
    timerRef.current = setInterval(() => setElapsedSec(s => s + 1), 1000);
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      clearBotTimeout();
    };
  }, [clearBotTimeout]);

  const checkGameEnd = useCallback((c: Chess) => {
    if (!c.isGameOver()) return;
    if (timerRef.current) clearInterval(timerRef.current);
    if (c.isCheckmate()) {
      setResult(c.turn() === playerColor ? 'loss' : 'win');
    } else {
      setResult('draw');
    }
    // A finished practice game: the Pro offer can follow, once they've seen the result.
    window.setTimeout(() => markValueMoment('bot_game'), 2500);
  }, [playerColor]);

  const deferAnalysis = useCallback((fenBefore: string, san: string, idx: number) => {
    const run = () => {
      const analysis = analyzeMoveQuality(fenBefore, san);
      // Without the device engine the quick estimate is the grade. With it, the estimate waits
      // (hidden) for Stockfish, so the board never shows one grade and then another; it's
      // only shown if Stockfish fails or takes over 4 seconds.
      if (!engineSupported()) { setMoves(prev => prev.map((m, i) => i === idx ? { ...m, analysis } : m)); return; }
      setMoves(prev => prev.map((m, i) => i === idx ? { ...m, pending: analysis } : m));
      const reveal = () => setMoves(prev => prev.map((m, i) => (i === idx && m.san === san && !m.analysis && m.pending) ? { ...m, analysis: m.pending, pending: null } : m));
      const fallback = window.setTimeout(reveal, 4000);
      void gradeMove(fenBefore, san).then((g) => {
        window.clearTimeout(fallback);
        if (!g) { reveal(); return; }
        setMoves(prev => prev.map((m0, i) => {
          if (i !== idx || m0.san !== san) return m0;
          const m = m0.analysis ? m0 : { ...m0, analysis: m0.pending ?? null, pending: null };
          if (!m.analysis) return m0;
          const keepSpecial = (m.analysis.quality === 'brilliant' || m.analysis.quality === 'great' || m.analysis.quality === 'book')
            && (g.quality === 'best' || g.quality === 'excellent');
          const quality = keepSpecial ? m.analysis.quality : g.quality;
          if (quality === m.analysis.quality) return { ...m, analysis: { ...m.analysis, cpLoss: g.cpLoss, bestMoveSan: g.bestMoveSan ?? m.analysis.bestMoveSan } };
          // the grade changed: the quick estimate's notes no longer fit, so say what Stockfish found
          const better = g.bestMoveSan && !g.isTopMove ? ` Stockfish preferred ${g.bestMoveSan}.` : '';
          const summary = ({
            best: 'The best move.', excellent: 'An excellent move, nearly the best.', good: 'A good move.' + better,
            inaccuracy: 'An inaccuracy.' + better, mistake: 'A mistake.' + better, blunder: 'A blunder.' + better,
            missed_win: 'This let a winning position slip.' + better, checkmate: 'Checkmate!',
          } as Record<string, string>)[quality] ?? m.analysis.summary;
          return { ...m, analysis: { ...m.analysis, quality, cpLoss: g.cpLoss, bestMoveSan: g.bestMoveSan ?? m.analysis.bestMoveSan, summary, pros: [], cons: [] } };
        }));
      });
    };
    if ('requestIdleCallback' in window) {
      (window as any).requestIdleCallback(run, { timeout: 500 });
    } else {
      setTimeout(run, 16);
    }
  }, []);

  const makeBotMove = useCallback(() => {
    if (chess.isGameOver()) return;
    const currentGameId = gameIdRef.current;
    setThinking(true);
    clearBotTimeout();
    botTimeoutRef.current = setTimeout(async () => {
      if (gameIdRef.current !== currentGameId) return;
      const fenBefore = chess.fen();
      let move: string | null = null;
      try {
        move = await getBotMove(fenBefore, bot);
      } catch (err) {
        // A thrown error here previously propagated up through the
        // pending state update and crashed the whole page (visible as
        // "Something went wrong" / React error #310, since the
        // component would then re-render with a different hook count
        // during error recovery). Falling back to a random legal move
        // keeps the game playable instead of crashing.
        console.error('Bot move calculation failed, falling back to a random legal move', err);
        try {
          const legalMoves = chess.moves();
          move = legalMoves.length > 0 ? legalMoves[Math.floor(Math.random() * legalMoves.length)] : null;
        } catch {
          move = null;
        }
      }
      // The search yields internally, so re-check nothing changed underneath
      // it (e.g. the user reset the game or navigated away) before applying
      // the move.
      if (gameIdRef.current !== currentGameId) return;
      if (move) {
        const r = chess.move(move);
        if (r) {
          const newFen = chess.fen();
          const newMove: MoveRecord = { san: r.san, fen: newFen, fenBefore, color: r.color, analysis: null };
          setMoves(prev => {
            const next = [...prev, newMove];
            deferAnalysis(fenBefore, r.san, next.length - 1);
            return next;
          });
          requestAnimationFrame(() => {
            setFen(newFen);
            setThinking(false);
            checkGameEnd(chess);
          });
          return;
        }
      }
      setFen(chess.fen());
      setThinking(false);
      checkGameEnd(chess);
    }, 400 + Math.random() * 400);
  }, [chess, bot, checkGameEnd, clearBotTimeout, deferAnalysis]);

  useEffect(() => {
    if (moves.length === 0 && result === 'playing' && chess.turn() !== playerColor) {
      makeBotMove();
    }
  }, [playerColor, moves.length, result, makeBotMove, chess]);

  // A restored game where the app was closed while the bot was thinking:
  // the bot plays its move now.
  const resumedRef = useRef(false);
  useEffect(() => {
    if (resumedRef.current || !restored) return;
    resumedRef.current = true;
    if (result === 'playing' && chess.turn() !== playerColor) makeBotMove();
  }, [restored, result, chess, playerColor, makeBotMove]);

  // Keep the unfinished game saved for this bot after every move; clear it
  // when the game ends or a new one starts.
  const elapsedRef = useRef(elapsedSec);
  elapsedRef.current = elapsedSec;
  const saveNowRef = useRef<() => void>(() => {});
  saveNowRef.current = () => {
    if (!keepsSave) return;
    if (result !== 'playing' || moves.length === 0) { storeBotGame(bot.name, null); return; }
    storeBotGame(bot.name, {
      v: 1, startFen: moves[0].fenBefore, playerColor, moves,
      elapsedSec: elapsedRef.current, gameKey: gameKeyRef.current, savedAt: Date.now(), takebackUsed,
    });
  };
  useEffect(() => { saveNowRef.current(); }, [moves, result, playerColor, takebackUsed]);
  // ...and once more on the way out, so the clock is current.
  useEffect(() => {
    const flush = () => saveNowRef.current();
    const onVis = () => { if (document.visibilityState === 'hidden') flush(); };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVis);
    return () => { window.removeEventListener('pagehide', flush); document.removeEventListener('visibilitychange', onVis); flush(); };
  }, []);

  useEffect(() => {
    if (moveListRef.current) {
      moveListRef.current.scrollTop = moveListRef.current.scrollHeight;
    }
  }, [moves]);

  const handleMovePlayed = useCallback((san: string, _isCorrect: boolean) => {
    const fenBefore = chess.fen();
    const moveResult = chess.move(san);
    if (!moveResult) return;
    const newFen = chess.fen();
    const newMove: MoveRecord = { san: moveResult.san, fen: newFen, fenBefore, color: moveResult.color, analysis: null };
    setMoves(prev => {
      const next = [...prev, newMove];
      setSelectedMoveIdx(next.length - 1);
      deferAnalysis(fenBefore, moveResult.san, next.length - 1);
      return next;
    });
    setFen(newFen);
    checkGameEnd(chess);

    if (!chess.isGameOver()) {
      clearBotTimeout();
      botTimeoutRef.current = setTimeout(() => makeBotMove(), 250);
    }
  }, [chess, checkGameEnd, makeBotMove, clearBotTimeout, deferAnalysis]);

  // Take back your last move (and the bot's reply, if it already played).
  const myMovesPlayed = moves.some(m => m.color === playerColor);
  const handleTakeback = () => {
    if (result !== 'playing' || !myMovesPlayed || takebackUsed) return;
    setTakebackUsed(true);
    gameIdRef.current++;           // drop a bot move that's still being worked out
    clearBotTimeout();
    setThinking(false);
    const lastIsBot = moves.length > 0 && moves[moves.length - 1].color !== playerColor;
    const n = lastIsBot ? 2 : 1;
    for (let i = 0; i < n; i++) chess.undo();
    setMoves(prev => prev.slice(0, Math.max(0, prev.length - n)));
    setSelectedMoveIdx(null);
    setFen(chess.fen());
  };

  const handleResign = () => {
    if (!window.confirm('Resign this game? This counts as a loss.')) return;
    clearBotTimeout();
    setResult('loss');
    setThinking(false);
    if (timerRef.current) clearInterval(timerRef.current);
  };

  const handleNewGame = (color: 'w' | 'b') => {
    clearBotTimeout();
    setBoardTurned(false);
    gameIdRef.current++;
    gameKeyRef.current = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    if (startFen) {
      chess.load(startFen);
    } else {
      chess.reset();
    }
    setFen(chess.fen());
    setMoves([]);
    setResult('playing');
    setThinking(false);
    setTakebackUsed(false);
    setElapsedSec(0);
    setPlayerColor(color);
    setSelectedMoveIdx(null);
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = setInterval(() => setElapsedSec(s => s + 1), 1000);
  };

  const lastMove = useMemo(() => {
    if (moves.length === 0) return null;
    const last = moves[moves.length - 1];
    try {
      const prevFen = last.fenBefore;
      if (!prevFen) return null;
      const temp = new Chess(prevFen);
      const r = temp.move(last.san);
      return r ? { from: r.from, to: r.to } : null;
    } catch { return null; }
  }, [moves]);

  // Look back through the game's moves; one tap returns to the live position.
  const browsePositions = useMemo<BrowsePosition[]>(() => {
    const start = moves[0]?.fenBefore ?? fen;
    const list: BrowsePosition[] = [{ fen: start, lastMove: null }];
    for (const m of moves) {
      let lm: { from: string; to: string } | null = null;
      try { const r = new Chess(m.fenBefore).move(m.san); if (r) lm = { from: r.from, to: r.to }; } catch { /* ignore */ }
      list.push({ fen: m.fen, lastMove: lm });
    }
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moves]);
  const browser = useMoveBrowser(browsePositions, gameIdRef.current);

  const latestQuality: MoveQuality | null = moves.length > 0 ? (moves[moves.length - 1].analysis?.quality as MoveQuality ?? null) : null;

  const currentEval = useMemo(() => {
    if (moves.length === 0) return 0;
    return moves[moves.length - 1].analysis?.evalAfter ?? 0;
  }, [moves]);

  const movePairs = useMemo(() => {
    const pairs: { num: number; white?: string; black?: string; whiteIdx: number; blackIdx?: number; wq?: string; bq?: string }[] = [];
    for (let i = 0; i < moves.length; i += 2) {
      pairs.push({
        num: Math.floor(i / 2) + 1,
        white: moves[i]?.san,
        black: moves[i + 1]?.san,
        whiteIdx: i,
        blackIdx: i + 1 < moves.length ? i + 1 : undefined,
        wq: moves[i]?.analysis?.quality,
        bq: moves[i + 1]?.analysis?.quality,
      });
    }
    return pairs;
  }, [moves]);

  const formatTime = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toString().padStart(2, '0')}`;

  const analysisMove = selectedMoveIdx !== null && moves[selectedMoveIdx] ? moves[selectedMoveIdx] : null;

  return (
    // overflow-anchor: none -- stops the browser "keeping its place" by
    // scrolling the page when things below the board (confirm bar, captured
    // pieces, move analysis) change height, which made the board jump.
    <div className="space-y-3 pb-20 px-4 pt-4 md:px-0 md:pt-0" style={{ overflowAnchor: 'none' }}>
      {isOnboarding ? (
        <div className="rounded-xl p-3 flex items-center gap-2.5" style={{ background: '#0D1516', border: '1px solid rgba(255,255,255,.08)' }}>
          <div className="w-2 h-2 rounded-full shrink-0 animate-pulse" style={{ background: '#81b64c' }} />
          <p className="text-xs text-muted-foreground">
            We're pulling your last 20 games and running a full analysis in the background. Play this quick game against Mia while you wait — it sets your starting Scout ELO.
          </p>
        </div>
      ) : (
        <button onClick={pathBotGame(bot.name) ? () => navigate('/path') : onBack}
          className="inline-flex items-center gap-1.5 text-muted-foreground hover:text-foreground transition-colors text-sm">
          <ArrowLeft className="w-4 h-4" /> {pathBotGame(bot.name) ? 'Learn Path' : 'All Bots'}
        </button>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-[1fr_340px] gap-4">
        <div className="space-y-2.5">
          <div className="glass-card rounded-xl p-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <img src={botAvatar(bot)} alt={botName(bot)} className="w-8 h-8 rounded-full border border-white/20 shadow shrink-0 object-cover" />
                <div className="min-w-0">
                  <p className="font-bold text-sm truncate">{botName(bot)}</p>
                  <p className="text-[10px] text-muted-foreground truncate">{botTag(bot)} · {bot.rating} ELO</p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground shrink-0">
                <Clock className="w-3.5 h-3.5" />
                {formatTime(elapsedSec)}
              </div>
            </div>
            {/* Always-reserved height slot for the Thinking indicator --
                previously a third item crammed into the row above, which
                could wrap the row onto two lines when it appeared and
                push the board below it up/down as the bot calculated
                each move. Now it's a fixed-height line that's just
                visually hidden when not thinking, so the banner's height
                (and everything below it) never changes. */}
            <div className={cn('flex items-center gap-2 text-xs text-muted-foreground mt-1.5 h-4', !thinking && 'invisible')}>
              <div className="w-3 h-3 border-2 border-primary border-t-transparent rounded-full animate-spin shrink-0" />
              Thinking…
            </div>
          </div>

          <div ref={boardWrapRef}>
          <ChessBoard
            fen={browser.viewing && browser.fen ? browser.fen : fen}
            flipped={(playerColor === 'b') !== boardTurned}
            maxWidthOverride={boardFitWidth}
            practiceMode={result === 'playing' && isPlayerTurn && !thinking && !browser.viewing}
            expectedMoveSan={null}
            onMovePlayed={handleMovePlayed}
            lastMove={browser.viewing ? browser.lastMove : lastMove}
            moveQuality={browser.viewing ? null : latestQuality}
            reserveConfirmSpace
            boardOverlay={result !== 'playing' && !browser.viewing ? (
              <GameOverOverlay
                gameKey={String(gameIdRef.current)}
                outcome={result === 'win' ? 'win' : result === 'loss' ? 'loss' : 'draw'}
                yourColor={playerColor === 'w' ? 'white' : 'black'}
                subtitle={chess.isCheckmate() ? 'by checkmate' : chess.isStalemate() ? 'by stalemate'
                  : chess.isThreefoldRepetition() ? 'by repetition' : chess.isInsufficientMaterial() ? 'insufficient material'
                  : chess.isDraw() ? 'by the 50-move rule' : result === 'loss' ? 'You resigned' : undefined}
                checkmate={chess.isCheckmate()}
                delayMs={chess.isCheckmate() ? 1000 : 250}
                actions={isOnboarding ? undefined : <><GameBadges source={signedIn && !startFen ? `bot:${gameKeyRef.current}` : null} className="w-full" max={3} />{pathBotGame(bot.name) ? (() => {
                  // started from the Learn Path: the way forward is always on screen
                  const lv = LEVELS.find((l) => l.bot.name === bot.name);
                  return <>
                    {lv && <OverlayButton primary onClick={() => navigate(`/path/step/L${lv.n}-review`)}>Review this game</OverlayButton>}
                    {result !== 'win' && <OverlayButton onClick={() => handleNewGame(playerColor === 'w' ? 'b' : 'w')}><RotateCcw className="w-4 h-4" /> Try again</OverlayButton>}
                    <OverlayButton onClick={() => navigate('/path')}>Back to the path</OverlayButton>
                  </>;
                })() : <>
                  <OverlayButton primary onClick={() => handleNewGame(playerColor === 'w' ? 'b' : 'w')}>
                    <RotateCcw className="w-4 h-4" /> Rematch
                  </OverlayButton>
                  <OverlayButton onClick={() => handleNewGame(playerColor)}>Play again as {playerColor === 'w' ? 'White' : 'Black'}</OverlayButton>
                </>}</>}
              />
            ) : null}
            sidePanel={{
              // Desktop: Confirm / Cancel on the right of the board.
              status: result !== 'playing' ? 'Game over' : thinking ? `${botName(bot)} is thinking…` : isPlayerTurn ? 'Your move' : '',
            }}
          />
          </div>

          <MoveBrowserBar browser={browser} yourTurn={result === 'playing' && isPlayerTurn} />

          <div className="glass-card rounded-xl p-2.5 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-full bg-primary border-2 border-primary/30 flex items-center justify-center">
                <span className="text-[10px] font-black text-white">You</span>
              </div>
              <p className="font-bold text-sm">You ({playerColor === 'w' ? 'White' : 'Black'})</p>
            </div>
            <div className="flex items-center gap-2">
              {result === 'playing' && (
                <button onClick={() => setBoardTurned((t) => !t)}
                  title="Turn the board around (the game carries on)"
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/5 border border-white/10 text-muted-foreground text-xs font-bold hover:bg-white/10 transition-colors">
                  <RotateCcw className="w-3 h-3" /> Switch
                </button>
              )}
              {result === 'playing' && (
                <button onClick={handleTakeback} disabled={!myMovesPlayed || takebackUsed}
                  title={takebackUsed ? 'Takeback used (one per game)' : 'Take back your last move (one per game). A win after a takeback doesn\'t count toward "beaten by".'}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/5 border border-white/10 text-muted-foreground text-xs font-bold hover:bg-white/10 transition-colors disabled:opacity-40">
                  <Undo2 className="w-3 h-3" /> {takebackUsed ? 'Takeback used' : 'Take back'}
                </button>
              )}
              {result === 'playing' && (
                <button onClick={handleResign}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-black text-xs transition-transform active:scale-[0.97]"
                  style={{ background: 'linear-gradient(180deg, #e05a5a 0%, #c93535 100%)', color: '#fff', boxShadow: '0 2px 0 #7a1f1f, 0 4px 8px rgba(0,0,0,0.3)' }}>
                  <Flag className="w-3.5 h-3.5" /> Resign
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="space-y-3">
          <EvalBar evalScore={currentEval} />
          <div className="flex items-center justify-between px-1">
            <MaterialStrip fen={fen} color={playerColor === 'w' ? 'b' : 'w'} />
            <MaterialStrip fen={fen} color={playerColor} />
          </div>

          {analysisMove && (
            <div>
              <button
                onClick={() => setAnalysisOpen(o => !o)}
                className="w-full flex items-center justify-between text-xs font-bold text-muted-foreground mb-1.5 px-1"
              >
                <span>Move Analysis</span>
                {analysisOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
              <AnimatePresence>
                {analysisOpen && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    className="overflow-hidden"
                  >
                    <MoveAnalysisPanel move={analysisMove} playerColor={playerColor} />
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )}

          <div className="glass-card rounded-xl overflow-hidden">
            <div className="px-3 py-2.5 border-b border-white/5 text-sm font-bold">Moves</div>
            <div ref={moveListRef} className="max-h-[220px] overflow-y-auto px-2 py-1.5">
              {movePairs.length === 0 ? (
                <p className="text-xs text-muted-foreground text-center py-6">Make your first move…</p>
              ) : (
                <div className="grid grid-cols-[28px_1fr_1fr] gap-0.5 text-sm font-mono">
                  {movePairs.map(p => (
                    <React.Fragment key={p.num}>
                      <div className="text-[11px] text-muted-foreground/50 px-1 py-1 flex items-center">{p.num}.</div>
                      <button
                        onClick={() => setSelectedMoveIdx(p.whiteIdx)}
                        className={cn(
                          "text-[11px] px-1.5 py-1 rounded flex items-center gap-1 transition-colors text-left",
                          selectedMoveIdx === p.whiteIdx ? "bg-white/10" : "hover:bg-white/5"
                        )}
                      >
                        {p.wq && <span className={cn("w-1.5 h-1.5 rounded-full shrink-0", QUALITY_CFG[p.wq]?.dot)} />}
                        <span className="text-foreground/80">{p.white}</span>
                      </button>
                      {p.black ? (
                        <button
                          onClick={() => p.blackIdx !== undefined && setSelectedMoveIdx(p.blackIdx)}
                          className={cn(
                            "text-[11px] px-1.5 py-1 rounded flex items-center gap-1 transition-colors text-left",
                            selectedMoveIdx === p.blackIdx ? "bg-white/10" : "hover:bg-white/5"
                          )}
                        >
                          {p.bq && <span className={cn("w-1.5 h-1.5 rounded-full shrink-0", QUALITY_CFG[p.bq]?.dot)} />}
                          <span className="text-foreground/80">{p.black}</span>
                        </button>
                      ) : (
                        <div />
                      )}
                    </React.Fragment>
                  ))}
                </div>
              )}
            </div>
          </div>

          <AnimatePresence>
            {result !== 'playing' && (
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className={cn(
                  'glass-card rounded-xl p-5 text-center space-y-3 border',
                  result === 'win' ? 'border-emerald-500/30 bg-emerald-500/5' :
                  result === 'loss' ? 'border-red-500/30 bg-red-500/5' :
                  'border-slate-500/30 bg-slate-500/5',
                )}
              >
                <div className="text-4xl">
                  {result === 'win' ? '🏆' : result === 'loss' ? '😞' : '🤝'}
                </div>
                <h3 className={cn(
                  'text-xl font-black',
                  result === 'win' ? 'text-emerald-400' :
                  result === 'loss' ? 'text-red-400' : 'text-slate-400',
                )}>
                  {result === 'win' ? 'You Win!' : result === 'loss' ? 'You Lost' : 'Draw'}
                </h3>
                {result === 'win' && !isOnboarding && <RatePlayCard moment="You beat the bot!" />}
                {result === 'win' && !isOnboarding && (
                  <div className="flex justify-center">
                    <ShareButton spec={{ kicker: 'Bot beaten', headline: `I beat ${botName(bot)}!`, sub: `${bot.rating}-rated bot · ${Math.ceil(moves.length / 2)} moves`,
                      board: { fen, flipped: playerColor === 'b' }, cta: 'Think you can beat it? Play free' }}
                      url={`${SHARE_BASE}/practice?ref=bot`} text={`I beat the ${bot.rating}-rated bot on ChessScout.net 🤖♟️`} name="chessscout-bot-win" label="Share your win" />
                  </div>
                )}
                <p className="text-xs text-muted-foreground">
                  vs {botName(bot)} ({bot.rating}) · {Math.ceil(moves.length / 2)} moves · {formatTime(elapsedSec)}
                </p>
                {isOnboarding ? (
                  <div className="pt-2 space-y-3">
                    {seededRating ? (
                      <motion.div
                        initial={{ opacity: 0, scale: 0.9 }}
                        animate={{ opacity: 1, scale: 1 }}
                        className="rounded-xl p-4"
                        style={{ background: '#0D1516', border: '1px solid rgba(255,255,255,.08)' }}
                      >
                        <p className="text-xs font-semibold text-muted-foreground mb-1">Your starting Scout ELO</p>
                        <p className="text-3xl font-black" style={{ color: '#81b64c' }}>{seededRating}</p>
                      </motion.div>
                    ) : (
                      <div className="flex items-center justify-center gap-2 text-xs text-muted-foreground py-2">
                        <div className="w-3.5 h-3.5 border-2 border-current border-t-transparent rounded-full animate-spin" />
                        Calculating your starting ELO...
                      </div>
                    )}
                    <button
                      onClick={() => navigate('/analysis')}
                      disabled={!seededRating}
                      className="w-full flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-[#81b64c] text-white text-sm font-bold hover:opacity-90 transition-opacity disabled:opacity-50"
                    >
                      View My Game Analysis <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                <div className="flex gap-2 justify-center flex-wrap">
                  <button onClick={() => handleNewGame('w')}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#f0d9b5] text-[#2d2d2d] text-xs font-bold hover:opacity-90 transition-opacity">
                    <RotateCcw className="w-3 h-3" /> Play as White
                  </button>
                  <button onClick={() => handleNewGame('b')}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#2d2d2d] border border-white/20 text-[#f0d9b5] text-xs font-bold hover:opacity-90 transition-opacity">
                    <RotateCcw className="w-3 h-3" /> Play as Black
                  </button>
                </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}

// The position at the end of a line (for the list thumbnails), worked out once.
const endCache = new Map<string, { fen: string; last: { from: string; to: string } | null }>();
function endOf(moves: string[]) {
  const key = moves.join(' ');
  let v = endCache.get(key);
  if (!v) {
    const c = new Chess(); let last: { from: string; to: string } | null = null;
    for (const m of moves) { try { const r = c.move(m); last = { from: r.from, to: r.to }; } catch { break; } }
    v = { fen: c.fen(), last }; endCache.set(key, v);
  }
  return v;
}

/** Pick which line to train (main line or one of the others), then drill it. */
function OpeningTrainerView({ opening, onBack, startLine = 0 }: { opening: OpeningLine; onBack: () => void; startLine?: number }) {
  const lines = useMemo(() => linesOf(opening), [opening]);
  const [idx, setIdx] = useState(startLine);
  const line = lines[Math.min(idx, lines.length - 1)];
  const active = useMemo<OpeningLine>(() => ({ ...opening, moves: line.moves }), [opening, line]);
  return (
    <>
      {lines.length > 1 && (
        <div className="mx-auto w-full max-w-[1100px] px-3 pt-3 md:px-6">
          <p className="mb-1.5 text-[11px] font-black uppercase tracking-[0.16em] text-white/50">Line to train · {opening.name}</p>
          <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 [scrollbar-width:none]">
            {lines.map((l, i) => (
              <button key={l.name} onClick={() => setIdx(i)}
                className="shrink-0 rounded-full px-3 py-1.5 text-[12.5px] font-bold transition-colors"
                style={i === idx ? { background: '#81B64C', color: '#FFFFFF' } : { background: 'rgba(255,255,255,.07)', color: 'rgba(255,255,255,.8)' }}>
                {l.name}
              </button>
            ))}
          </div>
        </div>
      )}
      <OpeningTrainerCore key={line.name} opening={active} onBack={onBack} />
    </>
  );
}

function OpeningTrainerCore({ opening, onBack }: { opening: OpeningLine; onBack: () => void }) {
  const playerColor = opening.userColor;
  const [chess] = useState(() => new Chess());
  const [fen, setFen] = useState(chess.fen());
  const [stepIdx, setStepIdx] = useState(0);
  const [history, setHistory] = useState<{ san: string; expected: string; correct: boolean }[]>([]);
  const [phase, setPhase] = useState<'theory' | 'freeplay' | 'completed'>('theory');
  const [wrongFeedback, setWrongFeedback] = useState<{ played: string; expected: string } | null>(null);
  // Hint stays on (like puzzles): every move of yours is shown until you turn it off.
  const [hintOpen, setHintOpen] = useState(() => { try { return localStorage.getItem('cs_trainer_hint') === '1'; } catch { return false; } });
  useEffect(() => { try { localStorage.setItem('cs_trainer_hint', hintOpen ? '1' : '0'); } catch { /* ignore */ } }, [hintOpen]);
  const [streak, setStreak] = useState(0);
  const [score, setScore] = useState({ correct: 0, total: 0 });
  const botTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wrongTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const expectedNow = phase === 'theory' && stepIdx < opening.moves.length ? opening.moves[stepIdx] : null;
  const isPlayerTurn = chess.turn() === playerColor;
  const playerExpected = expectedNow && isPlayerTurn ? expectedNow : null;

  const clearBot = useCallback(() => {
    if (botTimeoutRef.current) { clearTimeout(botTimeoutRef.current); botTimeoutRef.current = null; }
  }, []);

  useEffect(() => () => {
    clearBot();
    if (wrongTimerRef.current) clearTimeout(wrongTimerRef.current);
  }, [clearBot]);

  const advanceBotMove = useCallback(() => {
    if (phase !== 'theory') return;
    if (stepIdx >= opening.moves.length) {
      setPhase('completed'); pathEvent('opening', opening.id);
      return;
    }
    if (chess.turn() === playerColor) return;
    const expected = opening.moves[stepIdx];
    clearBot();
    botTimeoutRef.current = setTimeout(() => {
      const r = chess.move(expected);
      if (!r) return;
      setFen(chess.fen());
      setStepIdx(i => i + 1);
    }, 550);
  }, [chess, opening.moves, phase, playerColor, stepIdx, clearBot]);

  useEffect(() => {
    if (phase === 'theory' && !isPlayerTurn && stepIdx < opening.moves.length) {
      advanceBotMove();
    }
    if (phase === 'theory' && stepIdx >= opening.moves.length) {
      setPhase('completed'); pathEvent('opening', opening.id);
    }
  }, [phase, isPlayerTurn, stepIdx, opening.moves.length, advanceBotMove]);

  const handleMovePlayed = useCallback((san: string, isCorrect: boolean) => {
    if (phase !== 'theory') return;
    const expected = opening.moves[stepIdx];
    // Apply the move to the parent chess instance (ChessBoard only computes SAN).
    const moveResult = chess.move(san);
    if (!moveResult) return;
    if (san === expected) {
      setHistory(h => [...h, { san, expected, correct: true }]);
      setStreak(s => s + 1);
      setScore(s => ({ correct: s.correct + 1, total: s.total + 1 }));
      setFen(chess.fen());
      setStepIdx(i => i + 1);
    } else {
      // Wrong move — undo so the user can retry.
      chess.undo();
      setFen(chess.fen());
      setStreak(0);
      setScore(s => ({ correct: s.correct, total: s.total + 1 }));
      setHistory(h => [...h, { san, expected, correct: false }]);
      setWrongFeedback({ played: san, expected });
      if (wrongTimerRef.current) clearTimeout(wrongTimerRef.current);
      wrongTimerRef.current = setTimeout(() => setWrongFeedback(null), 2200);
    }
    void isCorrect;
  }, [chess, opening.moves, phase, stepIdx]);

  const handleReset = () => {
    clearBot();
    chess.reset();
    setFen(chess.fen());
    setStepIdx(0);
    setHistory([]);
    setPhase('theory');
    setWrongFeedback(null);
    setStreak(0);
    setScore({ correct: 0, total: 0 });
  };

  const handleShowHint = () => setHintOpen((v) => !v);
  // In a Content Studio frame: when it comes on screen, play the line itself
  // (your moves, with the hint arrows), so the video shows the opening being drilled.
  const autoRef = useRef<{ expected: string | null; play: (san: string, ok: boolean) => void; reset: () => void }>({ expected: null, play: () => {}, reset: () => {} });
  autoRef.current = { expected: playerExpected, play: handleMovePlayed, reset: handleReset };
  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null;
    const on = (e: MessageEvent) => {
      if ((e.data as { type?: string } | null)?.type !== 'cs-studio-restart') return;
      if (timer) clearInterval(timer);
      autoRef.current.reset(); // from the start each time
      setHintOpen(true);
      let n = 0;
      timer = setInterval(() => {
        const exp = autoRef.current.expected;
        if (exp) { autoRef.current.play(exp, true); n++; }
        if (n >= 6 && timer) { clearInterval(timer); timer = null; }
      }, 1100);
    };
    window.addEventListener('message', on);
    return () => { window.removeEventListener('message', on); if (timer) clearInterval(timer); };
  }, []);
  // The hinted move as an arrow on the board.
  const hintArrow = useMemo(() => {
    if (!hintOpen || !playerExpected) return undefined;
    try { const m = new Chess(fen).move(playerExpected); return [{ from: m.from, to: m.to, color: 'rgba(129,182,76,0.85)' }]; } catch { return undefined; }
  }, [hintOpen, playerExpected, fen]);

  const lastMove = useMemo(() => {
    const hist = chess.history({ verbose: true });
    if (hist.length === 0) return null;
    const last = hist[hist.length - 1];
    return { from: last.from, to: last.to };
  }, [fen, chess]);

  const totalSteps = opening.moves.length;
  const progressPct = Math.min(100, Math.round((stepIdx / totalSteps) * 100));
  const accuracy = score.total === 0 ? 100 : Math.round((score.correct / score.total) * 100);

  return (
    <div className="space-y-3 pb-20 px-4 pt-4 md:px-0 md:pt-0" style={{ overflowAnchor: 'none' }}>
      <button onClick={onBack}
        className="inline-flex items-center gap-1.5 text-muted-foreground hover:text-foreground transition-colors text-sm">
        <ArrowLeft className="w-4 h-4" /> All Openings
      </button>

      <div className="grid grid-cols-1 xl:grid-cols-[1fr_340px] gap-4">
        <div className="space-y-2.5">
          <div className="glass-card rounded-xl p-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-primary border border-primary/30 flex items-center justify-center shrink-0">
                <BookOpen className="w-4 h-4 text-primary-foreground" />
              </div>
              <div className="min-w-0">
                <p className="font-bold text-sm truncate">{opening.name}</p>
                <p className="text-[10px] text-muted-foreground">
                  {opening.eco} · You play {playerColor === 'w' ? 'White' : 'Black'} · Move {Math.ceil(Math.min(stepIdx + 1, totalSteps) / 2)}/{Math.ceil(totalSteps / 2)}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <div className="text-right">
                <p className="text-[10px] text-muted-foreground">Accuracy</p>
                <p className="text-sm font-mono font-bold text-primary">{accuracy}%</p>
              </div>
              {streak >= 2 && (
                <div className="px-2 py-1 rounded-xl bg-amber-500/15 border bg-amber-500 text-white text-[10px] font-bold">
                  🔥 {streak}
                </div>
              )}
            </div>
          </div>

          <div className="h-1.5 rounded-full bg-white/5 overflow-hidden">
            <motion.div
              className="h-full bg-gradient-to-r from-primary/70 to-primary"
              initial={{ width: 0 }}
              animate={{ width: `${progressPct}%` }}
              transition={{ type: 'spring', stiffness: 120, damping: 20 }}
            />
          </div>

          <ChessBoard
            fen={fen}
            flipped={playerColor === 'b'}
            practiceMode={phase === 'theory' && isPlayerTurn}
            expectedMoveSan={playerExpected}
            onMovePlayed={handleMovePlayed}
            lastMove={lastMove}
            moveQuality={null}
            arrows={hintArrow}
            reserveConfirmSpace
          />

          <div className="glass-card rounded-xl p-2.5 flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-full bg-primary border-2 border-primary/30 flex items-center justify-center">
                <span className="text-[10px] font-black text-white">You</span>
              </div>
              <p className="font-bold text-sm">You ({playerColor === 'w' ? 'White' : 'Black'})</p>
              {phase === 'theory' && isPlayerTurn && (
                <span className="text-[10px] text-muted-foreground">— your move</span>
              )}
              {phase === 'theory' && !isPlayerTurn && stepIdx < totalSteps && (
                <span className="text-[10px] text-muted-foreground">— opening line replies…</span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button onClick={handleShowHint} aria-pressed={hintOpen}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold transition-colors ${hintOpen ? 'bg-amber-500 border-amber-400 text-white' : 'bg-white/5 border-white/10 text-amber-300 hover:bg-white/10'}`}>
                <Lightbulb className="w-3 h-3" /> {hintOpen ? (playerExpected ? `Hint on: ${playerExpected}` : 'Hint on') : 'Hint'}
              </button>
              <button onClick={handleReset}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/5 border border-white/10 text-muted-foreground text-xs font-bold hover:bg-white/10 transition-colors">
                <RotateCcw className="w-3 h-3" /> Restart
              </button>
            </div>
          </div>
        </div>

        <div className="space-y-3">
          <AnimatePresence>
            {wrongFeedback && (
              <motion.div
                initial={{ opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
              >
                <AICoachCard tone="warning" name="Coach" badge="OUT OF BOOK" compact>
                  <p>
                    You played <strong className="font-mono text-red-400">{wrongFeedback.played}</strong>. The main line continues with{' '}
                    <strong className="font-mono text-emerald-400">{wrongFeedback.expected}</strong>.
                  </p>
                  <p className="text-[11px] text-muted-foreground">Your move was undone — give it another try.</p>
                </AICoachCard>
              </motion.div>
            )}
          </AnimatePresence>

          <div className="glass-card rounded-xl p-3 space-y-2">
            <div className="flex items-center gap-2">
              <Lightbulb className="w-4 h-4 text-amber-400" />
              <h3 className="font-bold text-sm">Key Ideas</h3>
            </div>
            <p className="text-[11px] text-muted-foreground leading-relaxed">{opening.description}</p>
            <ul className="space-y-1.5 pt-1">
              {opening.ideas.map((idea, i) => (
                <li key={i} className="flex items-start gap-2 text-[11px]">
                  <span className="text-primary shrink-0 mt-0.5">•</span>
                  <span className="text-foreground/80">{idea}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="glass-card rounded-xl overflow-hidden">
            <div className="px-3 py-2.5 border-b border-white/5 text-sm font-bold flex items-center justify-between">
              <span>Move History</span>
              <span className="text-[10px] text-muted-foreground font-normal">{score.correct}/{score.total} correct</span>
            </div>
            <div className="max-h-[180px] overflow-y-auto px-2 py-1.5">
              {history.length === 0 ? (
                <p className="text-xs text-muted-foreground text-center py-6">
                  {isPlayerTurn ? 'Make your first move…' : 'Bot is preparing…'}
                </p>
              ) : (
                <div className="space-y-1">
                  {history.map((h, i) => (
                    <div key={i} className="flex items-center gap-2 text-[11px] px-1.5 py-1 rounded">
                      {h.correct ? (
                        <Check className="w-3 h-3 text-emerald-400 shrink-0" />
                      ) : (
                        <X className="w-3 h-3 text-red-400 shrink-0" />
                      )}
                      <span className={cn('font-mono', h.correct ? 'text-foreground/80' : 'text-red-400 line-through')}>
                        {h.san}
                      </span>
                      {!h.correct && (
                        <span className="font-mono text-emerald-400 text-[10px]">→ {h.expected}</span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <AnimatePresence>
            {phase === 'completed' && (
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className="glass-card rounded-xl p-5 text-center space-y-3 border border-emerald-500/30 bg-emerald-500/5"
              >
                <div className="text-4xl">🎓</div>
                <h3 className="text-xl font-black text-emerald-400">Line Complete!</h3>
                <p className="text-xs text-muted-foreground">
                  {opening.name} · {accuracy}% accuracy · {score.correct}/{score.total} moves
                </p>
                <div className="flex gap-2 justify-center flex-wrap">
                  <button onClick={handleReset}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#f0d9b5] text-[#2d2d2d] text-xs font-bold hover:opacity-90 transition-opacity">
                    <RotateCcw className="w-3 h-3" /> Practice Again
                  </button>
                  <button onClick={onBack}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#2d2d2d] border border-white/20 text-[#f0d9b5] text-xs font-bold hover:opacity-90 transition-opacity">
                    Pick Another Opening
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}

function OpeningCard({ opening, onSelect }: { opening: OpeningLine; onSelect: (o: OpeningLine) => void }) {
  return (
    <motion.button
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      whileHover={{ scale: 1.03 }}
      whileTap={{ scale: 0.98 }}
      onClick={() => onSelect(opening)}
      className="relative flex flex-col gap-3 p-5 rounded-xl border border-white/10 bg-gradient-to-br from-[#2d2c29] to-[#1f1e1c] text-left transition-shadow hover:shadow-xl hover:shadow-black/30 group"
    >
      <div className="flex items-center justify-between">
        <MiniBoard fen={endOf(opening.moves).fen} lastMove={endOf(opening.moves).last} size={72} flipped={opening.userColor === 'b'} />
        <span className="text-xs font-bold px-2.5 py-1 rounded-xl bg-black/30 border border-white/10 text-white/80">
          {opening.eco}
        </span>
      </div>
      <div>
        <h3 className="text-base font-black text-white leading-tight">{opening.name}</h3>
        <p className="text-[10px] font-black uppercase tracking-[0.18em] text-white/50 mt-1">
          Play as {opening.userColor === 'w' ? 'White' : 'Black'} · {Math.ceil(opening.moves.length / 2)} moves deep{linesOf(opening).length > 1 ? ` · ${linesOf(opening).length} lines` : ''}
        </p>
      </div>
      <p className="text-xs text-white/60 leading-relaxed line-clamp-2">{opening.description}</p>
      <div className="flex items-center gap-1.5 text-xs font-bold text-white/40 group-hover:text-primary transition-colors mt-auto pt-2">
        Train Line <ChevronRight className="w-3.5 h-3.5" />
      </div>
    </motion.button>
  );
}

// ── Enhanced UI tiles ──────────────────────────────────────────────────────
// Same data and click behaviour as BotCard / OpeningCard above; only the look
// changes to the enhanced theme (near-black cards, neon-green accent). Classic
// keeps the original gradient tiles.
const TIER_ACCENT: Record<string, string> = {
  Beginner: '#A8A29E', Casual: '#95C45A', Improving: '#2DD4BF', 'Club Player': '#60A5FA',
  Tournament: '#818CF8', Advanced: '#C084FC', Expert: '#F472B6', Master: '#E8B447', 'International Master': '#FB923C', Grandmaster: '#F87171',
};

function BotTileRD({ bot, onSelect }: { bot: BotConfig; onSelect: (b: BotConfig) => void }) {
  const stats = useBotStats();
  const record = botRecordText(stats, bot);
  const beaten = stats?.beatenBy[bot.name] ?? 0;
  const botAvatar = useBotAvatar();
  const botName = useBotName();
  const botBlurb = useBotDescription();
  const botTag = useBotTag();
  const accent = TIER_ACCENT[bot.personality] ?? RD.green;
  return (
    <button
      onClick={() => onSelect(bot)}
      className="group flex w-full items-center gap-3.5 rounded-[18px] px-3.5 py-3 text-left transition-transform active:scale-[.99]"
      style={{ background: RD.card, border: `1px solid ${RD.border}` }}
    >
      <span className="relative shrink-0">
        <img src={botAvatar(bot)} alt="" className="h-14 w-14 rounded-[14px] object-cover" style={{ boxShadow: `0 0 0 2px ${accent}55` }} />
        {beaten > 0 && <BeatenBadge count={beaten} />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <b className="truncate text-[16px] font-extrabold" style={{ color: RD.text }}>{botName(bot)}</b>
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-md px-1.5 py-0.5 text-[10.5px] font-extrabold uppercase tracking-wide" style={{ background: 'rgba(255,255,255,.07)', color: RD.text, border: '1px solid rgba(255,255,255,.10)' }}><span className="h-1.5 w-1.5 rounded-full" style={{ background: accent }} />{botTag(bot)}</span>
        </span>
        <span className="mt-0.5 block text-[12.5px] leading-snug line-clamp-2" style={{ color: RD.muted }}>{botBlurb(bot)}</span>
        <span className="mt-1 block text-[11.5px] font-bold" style={{ color: record ? RD.text : RD.muted }}>
          {record ?? 'Not played yet'}
          <span className="font-semibold" style={{ color: RD.muted }}>{beatenText(beaten, false)}</span>
        </span>
      </span>
      <span className="flex shrink-0 flex-col items-end gap-1">
        <b className="text-[15px] font-extrabold" style={{ color: RD.text }}>{bot.rating}</b>
        <span className="flex items-center text-[11px] font-bold" style={{ color: RD.green }}>{loadBotGame(bot.name) ? 'Resume' : 'Play'} <ChevronRight className="h-3.5 w-3.5" /></span>
      </span>
    </button>
  );
}

// Trainer list is fixed, so its thumbnails are worked out once, with no picture
// repeated in neighbouring rows.
const TRAINER_THUMBS_AI = openingThumbList(OPENINGS.map((o) => openingFamily(o.name)), false);
const TRAINER_THUMBS_PHOTO = openingThumbList(OPENINGS.map((o) => openingFamily(o.name)), true);

function OpeningTileRD({ opening, index, onSelect }: { opening: OpeningLine; index: number; onSelect: (o: OpeningLine) => void }) {
  const photoImgs = usePhotoImagesFlag();
  const photoLook = usePhotoLook();
  const thumb = (photoImgs ? TRAINER_THUMBS_PHOTO : TRAINER_THUMBS_AI)[index];
  return (
    <button
      onClick={() => onSelect(opening)}
      className="flex w-full items-stretch overflow-hidden rounded-[18px] text-left transition-transform active:scale-[.99]"
      style={{ background: RD.card, border: `1px solid ${RD.border}` }}
    >
      {/* The position the main line ends on. */}
      <span className="grid shrink-0 place-items-center pl-3">
        <MiniBoard fen={endOf(opening.moves).fen} lastMove={endOf(opening.moves).last} size={88} flipped={opening.userColor === 'b'} />
      </span>
      <span className="min-w-0 flex-1 px-4 py-3.5">
        <span className="flex items-center gap-2">
          <b className="truncate text-[16px] font-extrabold" style={{ color: RD.text }}>{opening.name}</b>
        </span>
        <span className="block truncate text-[13px]" style={{ color: RD.muted }}>
          {opening.eco} · Play as {opening.userColor === 'w' ? 'White' : 'Black'} · {Math.ceil(opening.moves.length / 2)} moves deep{linesOf(opening).length > 1 ? ` · ${linesOf(opening).length} lines` : ''}
        </span>
        <span className="mt-1.5 block text-[12.5px] leading-snug line-clamp-2" style={{ color: RD.muted }}>{opening.description}</span>
      </span>
      <span className="flex items-center pr-3" style={{ color: RD.green }}><ChevronRight className="h-5 w-5" /></span>
    </button>
  );
}

function HowItWorksRD({ title, steps }: { title: string; steps: string[] }) {
  return (
    <div className="rounded-[18px] p-4" style={{ background: RD.card, border: `1px solid ${RD.border}` }}>
      <p className="mb-3 text-[14px] font-extrabold" style={{ color: RD.text }}>{title}</p>
      <div className="space-y-2.5">
        {steps.map((s, i) => (
          <div key={i} className="flex gap-3 text-[13px] leading-snug" style={{ color: RD.muted }}>
            <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-[12px] font-extrabold" style={{ background: '#81B64C', color: '#FFFFFF' }}>{i + 1}</span>
            <p>{s}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

function findBotAboveRating(rating: number): BotConfig {
  const sorted = [...BOTS].sort((a, b) => a.rating - b.rating);
  for (const bot of sorted) {
    if (bot.rating > rating) return bot;
  }
  return sorted[sorted.length - 1];
}

function readJumpInParams(): { fen: string; rating: number; color?: 'w' | 'b' } | null {
  const params = new URLSearchParams(window.location.search);
  const fen = params.get('fen');
  if (!fen) return null;
  const rating = params.get('rating');
  const color = params.get('color');
  return { fen, rating: rating ? parseInt(rating, 10) : 1200, color: color === 'w' || color === 'b' ? color : undefined };
}

function readInitialTabParam(): 'bots' | 'openings' {
  return new URLSearchParams(window.location.search).get('tab') === 'openings' ? 'openings' : 'bots';
}

/** /practice?bot=<rating>: open straight into a game with that bot (e.g. from "Meet the bots"). */
function readBotParam(): BotConfig | null {
  try {
    const v = new URLSearchParams(window.location.search).get('bot');
    if (!v) return null;
    return BOTS.find(b => String(b.rating) === v || b.name === v) ?? null;
  } catch { return null; }
}

/** From an opening page: the trainer opening (and line) closest to the moves you play,
 *  falling back to the same ECO code, then the nearest code in the same family. */
function readInitialOpeningPick(): { opening: OpeningLine; line: number } | null {
  const p = new URLSearchParams(window.location.search);
  const byId = p.get('opening') ? OPENINGS.find((o) => o.id === p.get('opening')) : null;
  if (byId) return { opening: byId, line: 0 };
  const eco = p.get('eco');
  const played = (p.get('moves') ?? '').split(' ').filter(Boolean);
  if (!eco && !played.length) return null;
  let best = null as { opening: OpeningLine; line: number; score: number } | null;
  if (played.length) {
    for (const o of OPENINGS) {
      const ls = linesOf(o);
      for (let i = 0; i < ls.length; i++) {
        const l = ls[i];
        let n = 0; while (n < played.length && n < l.moves.length && played[n] === l.moves[n]) n++;
        const score = n * 10 + (o.eco === eco ? 5 : 0) - i; // longer shared start wins; same code, then main line breaks ties
        if (n >= 2 && (!best || score > best.score)) best = { opening: o, line: i, score };
      }
    }
  }
  if (best) return { opening: best.opening, line: best.line };
  if (!eco) return null;
  const exact = OPENINGS.find((o) => o.eco === eco);
  if (exact) return { opening: exact, line: 0 };
  const num = (e: string) => Number(e.slice(1));
  const near = OPENINGS.filter((o) => o.eco[0] === eco[0]).sort((a, b) => Math.abs(num(a.eco) - num(eco)) - Math.abs(num(b.eco) - num(eco)))[0];
  return near ? { opening: near, line: 0 } : null;
}

function readInitialOpeningParam(): OpeningLine | null {
  const pick = readInitialOpeningPick();
  if (pick) return pick.opening;
  const eco = new URLSearchParams(window.location.search).get('eco');
  if (!eco) return null;
  // Only some openings are curated for the trainer (37 now), so a user's actual game
  // history (which can reference any ECO code) often won't have an exact
  // match here -- that's fine, readInitialTabParam still lands them on
  // the Opening Trainer tab to browse what is available rather than a
  // dead end.
  return OPENINGS.find(o => o.eco === eco) ?? null;
}

function readOnboardingParam(): boolean {
  return new URLSearchParams(window.location.search).get('onboarding') === 'true';
}

export function PracticeBots() {
  const [jumpIn] = useState(readJumpInParams);
  const [isOnboarding] = useState(readOnboardingParam);
  const [selectedBot, setSelectedBot] = useState<BotConfig | null>(() =>
    isOnboarding ? (BOTS.find(b => b.rating === 1200) ?? null) : jumpIn ? findBotAboveRating(jumpIn.rating) : readBotParam()
  );
  const [selectedOpening, setSelectedOpening] = useState<OpeningLine | null>(readInitialOpeningParam);
  const [urlPick] = useState(readInitialOpeningPick);
  const [tab, setTab] = useState<'bots' | 'openings'>(() => readInitialOpeningParam() ? 'openings' : readInitialTabParam());
  const { enabled: redesign } = useDashboardRedesignFlag();
  useBoardSetupMoment(!selectedBot);

  // Strip the ?fen=&rating=&color=&onboarding= params from the URL exactly
  // once, after mount — not as a side effect inside the useState
  // initializer above.
  // React.lazy + Suspense (used for route-level code splitting) doesn't
  // guarantee a component's initial render only happens once while its
  // chunk is loading; if the initializer both reads AND mutates the URL,
  // a second invocation would find the URL already stripped by the first
  // and silently return null, breaking "jump in" every time.
  const strippedUrlRef = useRef(false);
  useEffect(() => {
    if (strippedUrlRef.current) return;
    strippedUrlRef.current = true;
    if (jumpIn || isOnboarding) window.history.replaceState({}, '', window.location.pathname);
  }, [jumpIn, isOnboarding]);

  // Opened without ?bot= (the bot list, not the Learn Path): games here don't count for the path.
  useEffect(() => { if (!new URLSearchParams(window.location.search).get('bot')) clearPathBotGame(); }, []);

  // Swipe between the Bots / Openings tabs (not while a game is open).
  useSwipeTabs(['bots', 'openings'] as const, tab, setTab, !selectedBot && !selectedOpening);

  if (selectedBot) {
    return <GameView bot={selectedBot} onBack={() => setSelectedBot(null)} startFen={jumpIn?.fen} startColor={jumpIn?.color} isOnboarding={isOnboarding} />;
  }

  if (selectedOpening) {
    return <OpeningTrainerView opening={selectedOpening} startLine={urlPick && urlPick.opening.id === selectedOpening.id ? urlPick.line : 0} onBack={() => setSelectedOpening(null)} />;
  }

  if (redesign) {
    return (
      <div className="min-h-screen px-3 md:px-6 md:pt-6 md:pb-12 pb-[calc(7.5rem+env(safe-area-inset-bottom))]" style={{ background: RD.bg, color: RD.text }}>
        <div className="mx-auto w-full max-w-[640px] lg:max-w-[1200px]">
          <RedesignHeader title="Practice" icon={<Swords size={24} />} />
          <div data-swipe-tabs className="grid grid-cols-2 gap-1 rounded-[16px] p-1 lg:max-w-[420px]" style={{ background: RD.cardSolid, border: `1px solid ${RD.border}` }}>
            {([['bots', 'Bots'], ['openings', 'Opening Trainer']] as const).map(([id, label]) => {
              const active = tab === id;
              return (
                <button key={id} onClick={() => setTab(id)} className="rounded-[12px] py-2.5 text-[13.5px] font-bold transition-colors"
                  style={active ? { background: 'rgba(255,255,255,.08)', color: RD.text, boxShadow: `inset 0 0 0 1.5px ${RD.green}` } : { background: 'transparent', color: RD.muted }}>
                  {label}
                </button>
              );
            })}
          </div>
          <div className="mt-3 grid gap-2.5 lg:grid-cols-2 lg:gap-3">
            {tab === 'bots'
              ? BOTS.map((bot) => <BotTileRD key={bot.name} bot={bot} onSelect={setSelectedBot} />)
              : OPENINGS.map((o, i) => <OpeningTileRD key={o.id} opening={o} index={i} onSelect={setSelectedOpening} />)}
          </div>
          <div className="mt-3">
            {tab === 'bots' ? (
              <HowItWorksRD title="How it works" steps={[
                'Pick a bot that matches your current rating or slightly above for a good challenge.',
                'Play a full game. The bot thinks using real chess evaluation — no random moves (except at lower levels).',
                'Win consistently? Move up to the next bot and keep climbing!',
              ]} />
            ) : (
              <HowItWorksRD title="How opening drills work" steps={[
                'Pick an opening, then the line to train: the main line or one of the other replies. The bot plays the other side by the book.',
                "Play the expected book move. If you deviate, you'll get instant feedback and a chance to retry.",
                'Stuck? Tap the Hint button to reveal the next move and lock in the pattern.',
              ]} />
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-20 px-4 pt-4 md:px-0 md:pt-0">
      <div className="glass-card p-5 sm:p-6 rounded-xl sm:rounded-xl border-primary/20 relative overflow-hidden">
        <div className="absolute right-0 top-0 w-64 h-64 bg-primary blur-3xl rounded-full pointer-events-none" />
        <div className="relative z-10 flex items-center gap-3">
          <PieceTile piece="♞" size={56} />
          <div>
            <h1 className="text-2xl md:text-3xl font-black" style={{ letterSpacing: '-0.02em' }}>Practice</h1>
            <p className="text-muted-foreground mt-2 max-w-lg text-sm">
              Battle bot opponents or drill specific openings move-by-move with instant feedback.
            </p>
          </div>
        </div>
      </div>

      <div data-swipe-tabs className="inline-flex p-1 rounded-xl bg-card/60 border border-white/10 gap-1">
        <button
          onClick={() => setTab('bots')}
          className={cn(
            'flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold transition-all',
            tab === 'bots' ? 'bg-primary text-primary-foreground shadow' : 'text-muted-foreground hover:text-foreground'
          )}
        >
          <Swords className="w-4 h-4" /> Bots
        </button>
        <button
          onClick={() => setTab('openings')}
          className={cn(
            'flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold transition-all',
            tab === 'openings' ? 'bg-primary text-primary-foreground shadow' : 'text-muted-foreground hover:text-foreground'
          )}
        >
          <BookOpen className="w-4 h-4" /> Opening Trainer
        </button>
      </div>

      {tab === 'bots' ? (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-4">
            {BOTS.map((bot) => (
              <BotCard key={bot.name} bot={bot} onSelect={setSelectedBot} />
            ))}
          </div>

          <div className="glass-card rounded-xl p-4 sm:p-6 border border-white/8">
            <div className="flex items-center gap-2 mb-3 sm:mb-4">
              <Zap className="w-5 h-5 text-amber-400" />
              <h3 className="font-bold">How it works</h3>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4 text-sm text-muted-foreground">
              <div className="flex gap-3">
                <span className="text-lg font-black text-primary shrink-0">1</span>
                <p>Pick a bot that matches your current rating or slightly above for a good challenge.</p>
              </div>
              <div className="flex gap-3">
                <span className="text-lg font-black text-primary shrink-0">2</span>
                <p>Play a full game. The bot thinks using real chess evaluation — no random moves (except at lower levels).</p>
              </div>
              <div className="flex gap-3">
                <span className="text-lg font-black text-primary shrink-0">3</span>
                <p>Win consistently? Move up to the next bot and keep climbing!</p>
              </div>
            </div>
          </div>
        </>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-4">
            {OPENINGS.map((opening) => (
              <OpeningCard key={opening.id} opening={opening} onSelect={setSelectedOpening} />
            ))}
          </div>

          <div className="glass-card rounded-xl p-4 sm:p-6 border border-white/8">
            <div className="flex items-center gap-2 mb-3 sm:mb-4">
              <BookOpen className="w-5 h-5 text-primary" />
              <h3 className="font-bold">How opening drills work</h3>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4 text-sm text-muted-foreground">
              <div className="flex gap-3">
                <span className="text-lg font-black text-primary shrink-0">1</span>
                <p>Pick an opening, then the line to train: the main line or one of the other replies. The bot plays the other side by the book.</p>
              </div>
              <div className="flex gap-3">
                <span className="text-lg font-black text-primary shrink-0">2</span>
                <p>Play the expected book move. If you deviate, you'll get instant feedback and a chance to retry.</p>
              </div>
              <div className="flex gap-3">
                <span className="text-lg font-black text-primary shrink-0">3</span>
                <p>Stuck? Tap the Hint button to reveal the next move and lock in the pattern.</p>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
