import { reviewClosed } from '@/components/ProPreview';
import { recordActivity } from '@/lib/activity';
import { analyse, engineSupported } from '@/lib/deviceEngine';
import { RedesignHeader } from '@/components/RedesignHeader';
import { BackLink, canGoBack } from '@/lib/navBack';
import { useMyNames, mySide as sideOf } from '@/lib/gameSide';
import { StayInTouchCard } from '@/components/review/StayInTouchCard';
import { ShareButton, SHARE_BASE } from '@/components/ShareButton';
import { landingSquare, type ShareSpec } from '@/lib/shareImage';
import { TablebaseBadge } from '@/components/TablebaseBadge';
import { MoveTimeline } from '@/components/MoveTimeline';
import { Search as SearchIcon, Check } from 'lucide-react';
import { useDashboardRedesignFlag } from '@/hooks/use-app-config';
import { RD } from '@/lib/redesignTheme';
import { useBoardTheme } from '@/components/MiniBoard';
import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useParams, Link, useLocation } from 'wouter';
import { useGameViewer } from '@/hooks/use-games';
import { EvalBar, MaterialStrip } from '@/components/GameStatusStrip';
import { ChessBoard } from '@/components/ChessBoard';
import { MoveNavigationBar } from '@/components/MoveNavigationBar';
import { Chess } from 'chess.js';
import { normalizeFen } from '@/lib/utils';
import {
  ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight,
  Play, Pause, ArrowLeft, BrainCircuit, FlipVertical2,
  Swords, Clock, Zap, BookOpen, Cpu, Lightbulb, Sparkles, Trophy, Target, RotateCcw, Bot
} from 'lucide-react';
import { BOTS, getBotMove, type BotConfig } from '@/lib/chess-bot';
import { useBotName, useBotTag } from '@/lib/botAvatars';
import { useUser } from '@/hooks/use-user';
import { useChessPlayer } from '@/hooks/use-chess-player';
import { apiFetch } from '@/lib/api';
import { startTrial } from '@/lib/startTrial';
import { WaitTipCarousel } from '@/components/WaitTipCarousel';
import { AICoachCard, type AICoachTone } from '@/components/AICoachCard';
import { ProUpsell } from '@/components/ProUpsell';
import { MistakeFixView } from '@/components/MistakeFixView';
import { GuidedReview } from '@/components/review/GuidedReview';
import { PathReviewBar } from '@/components/PathReviewBar';
import { pathReviewFor } from '@/lib/learnPath';
import { ProAnalysis, proReportSaved } from '@/components/review/ProAnalysis';
import { AnimatePresence, motion } from 'framer-motion';
import { NEUTRAL_CHIP } from '@/lib/redesignTheme';

type Classification = 'checkmate' | 'brilliant' | 'great' | 'best' | 'excellent' | 'good' | 'book' | 'inaccuracy' | 'mistake' | 'blunder' | 'missed_win';

function classificationToTone(c?: Classification | null): AICoachTone {
  switch (c) {
    case 'brilliant': return 'info';
    case 'great':
    case 'best':
    case 'excellent':
      return 'positive';
    case 'good':
    case 'book':
      return 'neutral';
    case 'inaccuracy': return 'warning';
    case 'mistake':
    case 'missed_win':
      return 'warning';
    case 'blunder': return 'danger';
    case 'checkmate': return 'gold';
    default: return 'neutral';
  }
}

type ReviewMove = {
  moveIndex: number;
  san: string;
  color: 'white' | 'black';
  classification: Classification;
  explanation: string;
  betterMove: string | null;
  pros: string[];
  cons: string[];
  cpLoss?: number;
  engineAvailable?: boolean;
  /** Stockfish eval after this move (White's side, centipawns). */
  evalAfterCp?: number;
  coachStatus?: 'engine-aligned' | 'fallback';
  /** SAN sequence of the engine's recommended continuation. Up to 6 plies. */
  bestLineSan?: string[];
};

const MOMENT_STYLE: Record<string, { bg: string; fg: string; label: string }> = {
  blunder: { bg: 'rgba(255,80,88,.16)', fg: '#FF7A80', label: 'BLUNDER' },
  missed_win: { bg: 'rgba(255,80,88,.16)', fg: '#FF7A80', label: 'MISSED WIN' },
  mistake: { bg: 'rgba(255,138,61,.16)', fg: '#FFB07A', label: 'MISTAKE' },
  inaccuracy: { bg: 'rgba(232,180,71,.16)', fg: '#E8B447', label: 'INACCURACY' },
  brilliant: { bg: 'rgba(53,198,244,.16)', fg: '#5FD3F7', label: 'BRILLIANT' },
  great: { bg: 'rgba(129,182,76,.16)', fg: '#81B64C', label: 'GREAT' },
};

type KeyMistake = {
  moveIndex: number;
  move: string;
  whatWentWrong: string;
  whatYouShouldHaveDone: string;
  tip: string;
};

type GameSummary = {
  overview: string;
  keyMistakes: KeyMistake[];
  strengths: string[];
  improvementAreas: string[];
};

const CLASS_CFG: Record<Classification, { badge: string; color: string; full: string }> = {
  checkmate:   { badge: '♚#', color: 'text-black bg-gradient-to-br from-yellow-300 to-amber-500 border-yellow-200 shadow-[0_0_12px_rgba(250,204,21,0.5)]', full: 'Checkmate — Game Won' },
  brilliant:   { badge: '!!', color: 'text-white bg-cyan-500 border-cyan-300',       full: 'Brilliant Move' },
  great:       { badge: '!',  color: 'text-white bg-sky-500 border-sky-300',        full: 'Great Move' },
  best:        { badge: '!',  color: 'text-white bg-emerald-500 border-emerald-300', full: 'Best Move' },
  excellent:   { badge: '!',  color: 'text-white bg-teal-500 border-teal-300',      full: 'Excellent Move' },
  good:        { badge: '!',  color: 'text-white bg-green-500 border-green-300',    full: 'Good Move' },
  book:        { badge: '📖', color: 'text-white bg-blue-500 border-blue-300',      full: 'Book Move' },
  inaccuracy:  { badge: '?!', color: 'text-black bg-yellow-400 border-yellow-200',  full: 'Inaccuracy' },
  mistake:     { badge: '?',  color: 'text-white bg-orange-500 border-orange-300',  full: 'Mistake' },
  blunder:     { badge: '??', color: 'text-white bg-rose-500 border-rose-300',      full: 'Blunder' },
  missed_win:  { badge: '✗',  color: 'text-white bg-red-500 border-red-300',        full: 'Missed Win' },
};

function GameRatingPanel({
  reviewMoves,
  game,
  whiteAvatar,
  blackAvatar,
  serverAccuracy,
}: {
  reviewMoves: ReviewMove[];
  game: { whiteUsername: string; blackUsername: string; whiteRating?: number; blackRating?: number };
  whiteAvatar?: string;
  blackAvatar?: string;
  /** Backend-computed accuracy (reviewFullGame), using the single shared
   *  formula — preferred over the local calculation below when available.
   *  Falls back to local computation only for reviews cached before this
   *  field existed. */
  serverAccuracy?: { white: number; black: number } | null;
}) {
  // Fallback path only — used for reviews cached before the backend started
  // computing accuracy itself (see serverAccuracy prop). Kept in sync with
  // the backend's single source of truth: CLASSIFICATION_FALLBACK_LOSS in
  // artifacts/api-server/src/lib/engineAnalysis.ts.
  const WIN_PCT_LOSS_BY_CLASS: Record<Classification, number> = {
    checkmate: 0, brilliant: 0, great: 0, best: 0, excellent: 0.5, book: 0.7, good: 2,
    inaccuracy: 8, mistake: 16, blunder: 33, missed_win: 25,
  };

  const byColor = (c: 'white' | 'black') => reviewMoves.filter(m => m.color === c);

  const calcAccuracy = (moves: ReviewMove[]) => {
    if (moves.length === 0) return 0;
    const totalWinPctLoss = moves.reduce((s, m) => {
      if (m.cpLoss != null && m.engineAvailable) return s + m.cpLoss;
      const base = WIN_PCT_LOSS_BY_CLASS[m.classification];
      const unverifiedFloor = 3;
      return s + Math.max(base, ['good', 'book', 'excellent', 'best', 'great'].includes(m.classification) && !m.engineAvailable ? unverifiedFloor : base);
    }, 0);
    const avgWinPctLoss = totalWinPctLoss / moves.length;
    // Chess.com-aligned curve (-0.075). Gives ~54.5% / ~48.3% on the
    // reference game where the previous -0.065 exponent reported 60.7 / 51.4.
    return Math.min(100, Math.max(0, 103.1668 * Math.exp(-0.075 * avgWinPctLoss) - 3.1668));
  };

  const toGameRating = (acc: number) => {
    if (acc <= 10) return 0;
    if (acc >= 99.5) return 3200;
    const anchors = [[20,0],[40,100],[50,250],[55,350],[60,500],[65,700],[70,950],[75,1200],[80,1500],[85,1850],[90,2200],[95,2700],[99,3150]];
    for (let i = 1; i < anchors.length; i++) {
      if (acc <= anchors[i][0]) {
        const [x0,y0] = anchors[i-1];
        const [x1,y1] = anchors[i];
        return Math.round(y0 + (y1 - y0) * (acc - x0) / (x1 - x0));
      }
    }
    return 3200;
  };

  const counts = (moves: ReviewMove[]) => ({
    brilliant: moves.filter(m => m.classification === 'brilliant').length,
    great: moves.filter(m => m.classification === 'great').length,
    best: moves.filter(m => m.classification === 'best').length,
    excellent: moves.filter(m => m.classification === 'excellent').length,
    good: moves.filter(m => m.classification === 'good' || m.classification === 'book').length,
    inaccuracy: moves.filter(m => m.classification === 'inaccuracy').length,
    mistake: moves.filter(m => m.classification === 'mistake').length,
    blunder: moves.filter(m => m.classification === 'blunder').length,
    missed_win: moves.filter(m => m.classification === 'missed_win').length,
  });

  const phaseGrade = (moves: ReviewMove[], from: number, to: number) => {
    const ph = moves.filter(m => m.moveIndex >= from && m.moveIndex < to);
    if (ph.length === 0) return null;
    if (ph.some(m => m.classification === 'blunder'))    return 'blunder';
    if (ph.some(m => m.classification === 'missed_win')) return 'missed_win';
    if (ph.some(m => m.classification === 'mistake'))    return 'mistake';
    if (ph.some(m => m.classification === 'inaccuracy')) return 'inaccuracy';
    if (ph.some(m => m.classification === 'brilliant'))  return 'brilliant';
    if (ph.some(m => m.classification === 'great'))      return 'great';
    return 'good';
  };

  const PhaseIcon = ({ grade }: { grade: string | null }) => {
    if (!grade) return <span className="text-muted-foreground">—</span>;
    const map: Record<string, { bg: string; label: string }> = {
      brilliant:   { bg: 'bg-cyan-500',    label: '!!' },
      great:       { bg: 'bg-sky-500',     label: '!'  },
      good:        { bg: 'bg-emerald-500', label: '✓'  },
      inaccuracy:  { bg: 'bg-yellow-500',  label: '?!' },
      mistake:     { bg: 'bg-orange-500',  label: '?'  },
      blunder:     { bg: 'bg-rose-500',    label: '??' },
      missed_win:  { bg: 'bg-red-500',     label: '✗'  },
    };
    const cfg = map[grade];
    return (
      <span className={`inline-flex items-center justify-center w-6 h-6 rounded-full ${cfg.bg} text-white text-[10px] font-black`}>
        {cfg.label}
      </span>
    );
  };

  const wArr = byColor('white');
  const bArr = byColor('black');
  const wAcc = serverAccuracy?.white ?? calcAccuracy(wArr);
  const bAcc = serverAccuracy?.black ?? calcAccuracy(bArr);
  const wc   = counts(wArr);
  const bc   = counts(bArr);

  const moveRows: { label: string; key: keyof ReturnType<typeof counts>; iconBg: string; icon: string; textColor: string }[] = [
    { label: 'Brilliant',   key: 'brilliant',   iconBg: 'bg-cyan-500',    icon: '!!', textColor: 'text-cyan-400'    },
    { label: 'Great',       key: 'great',       iconBg: 'bg-sky-500',     icon: '!',  textColor: 'text-sky-400'     },
    { label: 'Best',        key: 'best',        iconBg: 'bg-emerald-500', icon: '!',  textColor: 'text-emerald-400' },
    { label: 'Excellent',   key: 'excellent',   iconBg: 'bg-teal-500',    icon: '!',  textColor: 'text-teal-400'    },
    { label: 'Good',        key: 'good',        iconBg: 'bg-green-600',   icon: '!',  textColor: 'text-green-400'   },
    { label: 'Inaccuracy',  key: 'inaccuracy',  iconBg: 'bg-yellow-500',  icon: '?!', textColor: 'text-yellow-400'  },
    { label: 'Mistake',     key: 'mistake',     iconBg: 'bg-orange-500',  icon: '?',  textColor: 'text-orange-400'  },
    { label: 'Blunder',     key: 'blunder',     iconBg: 'bg-rose-500',    icon: '??', textColor: 'text-rose-400'    },
    { label: 'Missed Win',  key: 'missed_win',  iconBg: 'bg-red-500',     icon: '✗',  textColor: 'text-red-400'     },
  ];

  const phases = [
    { label: 'Opening',    from: 0,   to: 20       },
    { label: 'Middlegame', from: 20,  to: 60       },
    { label: 'Endgame',    from: 60,  to: Infinity },
  ];

  const PlayerAvatar = ({ username, dark, avatar }: { username: string; dark: boolean; avatar?: string }) => {
    if (avatar) {
      return <img src={avatar} alt={username} className="w-12 h-12 rounded-xl object-cover border-2 border-white/20" />;
    }
    return (
      <div className={`w-12 h-12 rounded-xl border-2 border-white/20 flex items-center justify-center font-black text-sm
        ${dark ? 'bg-[#2d2d2d] text-[#f0d9b5]' : 'bg-[#f0d9b5] text-[#2d2d2d]'}`}>
        {username[0]?.toUpperCase()}
      </div>
    );
  };

  return (
    <div className="glass-card rounded-xl overflow-hidden border border-white/8">
      {/* Header */}
      <div className="px-4 py-3 border-b border-white/5 flex items-center gap-2 bg-white/3">
        <Trophy className="w-4 h-4 text-primary" />
        <span className="font-bold text-sm">Game Rating</span>
      </div>

      {/* Player row */}
      <div className="grid grid-cols-[1fr_40px_1fr] items-center border-b border-white/5">
        <div className="flex flex-col items-center gap-1.5 py-4 px-2">
          <PlayerAvatar username={game.whiteUsername} dark={false} avatar={whiteAvatar} />
          <span className="font-black text-xs text-center max-w-[90px] truncate">{game.whiteUsername}</span>
          {game.whiteRating && <span className="text-[10px] text-primary font-bold">{game.whiteRating}</span>}
        </div>
        <div className="text-center text-xs text-muted-foreground font-black">vs</div>
        <div className="flex flex-col items-center gap-1.5 py-4 px-2">
          <PlayerAvatar username={game.blackUsername} dark={true} avatar={blackAvatar} />
          <span className="font-black text-xs text-center max-w-[90px] truncate">{game.blackUsername}</span>
          {game.blackRating && <span className="text-[10px] text-primary font-bold">{game.blackRating}</span>}
        </div>
      </div>

      {/* Accuracy */}
      <div className="grid grid-cols-[1fr_60px_1fr] items-center py-4 border-b border-white/5">
        <div className="text-center">
          <div className="text-2xl font-black">{wAcc.toFixed(1)}</div>
          <div className="text-[10px] text-muted-foreground uppercase tracking-wider mt-0.5">%</div>
        </div>
        <div className="text-center text-[10px] text-muted-foreground uppercase tracking-wide leading-tight font-bold">
          Accu-<br />racy
        </div>
        <div className="text-center">
          <div className="text-2xl font-black">{bAcc.toFixed(1)}</div>
          <div className="text-[10px] text-muted-foreground uppercase tracking-wider mt-0.5">%</div>
        </div>
      </div>

      {/* Move quality rows */}
      {moveRows.map(row => (
        <div key={row.label} className="grid grid-cols-[1fr_60px_1fr] items-center py-2.5 border-b border-white/5 last:border-0">
          <div className={`text-center text-xl font-black ${row.textColor}`}>{wc[row.key]}</div>
          <div className="flex flex-col items-center gap-0.5">
            <div className={`w-7 h-7 rounded-full ${row.iconBg} flex items-center justify-center`}>
              <span className="text-white font-black text-[9px]">{row.icon}</span>
            </div>
            <span className="text-[9px] text-muted-foreground leading-tight text-center">{row.label}</span>
          </div>
          <div className={`text-center text-xl font-black ${row.textColor}`}>{bc[row.key]}</div>
        </div>
      ))}

      {/* Game Rating */}
      <div className="grid grid-cols-[1fr_60px_1fr] items-center py-4 bg-white/3 border-t border-white/8">
        <div className="flex justify-center">
          <div className="px-4 py-2 rounded-xl bg-background border border-white/15 min-w-[60px] text-center">
            <span className="text-xl font-black">{toGameRating(wAcc)}</span>
          </div>
        </div>
        <div className="text-center text-[10px] text-muted-foreground uppercase tracking-wide leading-tight font-bold">
          Game<br />Rating
        </div>
        <div className="flex justify-center">
          <div className="px-4 py-2 rounded-xl bg-background border border-white/15 min-w-[60px] text-center">
            <span className="text-xl font-black">{toGameRating(bAcc)}</span>
          </div>
        </div>
      </div>

      {/* Phase grades */}
      {phases.map(ph => (
        <div key={ph.label} className="grid grid-cols-[1fr_60px_1fr] items-center py-2.5 border-t border-white/5">
          <div className="flex justify-center">
            <PhaseIcon grade={phaseGrade(wArr, ph.from, ph.to)} />
          </div>
          <div className="text-center text-[11px] text-muted-foreground font-medium">{ph.label}</div>
          <div className="flex justify-center">
            <PhaseIcon grade={phaseGrade(bArr, ph.from, ph.to)} />
          </div>
        </div>
      ))}
      {/* Train each phase. */}
      <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-t border-white/5 px-3 py-2.5 text-[12px] font-bold">
        <span className="text-muted-foreground">Train:</span>
        <Link href="/openings" className="text-primary underline">Openings</Link>
        <Link href={(wc.blunder + wc.missed_win + bc.blunder + bc.missed_win) > 0 ? '/tactics/missed' : '/tactics'} className="text-primary underline">Tactics{(wc.blunder + wc.missed_win + bc.blunder + bc.missed_win) > 0 ? ' you missed' : ''}</Link>
        <Link href="/endgames" className="text-primary underline">Endgames</Link>
      </div>
    </div>
  );
}

function formatClock(s: number | null | undefined): string {
  if (s == null) return '';
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${sec.toString().padStart(2, '0')}`;
}

function pickBot(playerRating: number): BotConfig {
  const target = playerRating + 100;
  const sorted = [...BOTS].sort((a, b) => Math.abs(a.rating - target) - Math.abs(b.rating - target));
  return sorted[0];
}

type SandboxResult = 'playing' | 'win' | 'loss' | 'draw';

function fenToBoard(fen: string): (string | null)[][] {
  const board: (string | null)[][] = Array.from({ length: 8 }, () => Array(8).fill(null));
  const placement = fen.split(' ')[0];
  const rows = placement.split('/');
  for (let r = 0; r < 8; r++) {
    let f = 0;
    for (const ch of rows[r]) {
      if (/[1-8]/.test(ch)) {
        f += parseInt(ch);
      } else {
        if (f < 8) board[r][f] = ch;
        f++;
      }
    }
  }
  return board;
}

function MiniBoard({
  fen,
  flipped,
  active,
  playerColor,
  legalTargets,
  selectedSquare,
  lastMove,
  onSquareClick,
}: {
  fen: string;
  flipped: boolean;
  active: boolean;
  playerColor: 'w' | 'b';
  legalTargets: string[];
  selectedSquare: string | null;
  lastMove: { from: string; to: string } | null;
  onSquareClick: (square: string) => void;
}) {
  const board = fenToBoard(fen);
  // Files left-to-right; if flipped, reverse
  const ranks = flipped ? [1, 2, 3, 4, 5, 6, 7, 8] : [8, 7, 6, 5, 4, 3, 2, 1];
  const files = flipped ? ['h','g','f','e','d','c','b','a'] : ['a','b','c','d','e','f','g','h'];
  const targetSet = new Set(legalTargets);
  const theme = useBoardTheme();
  return (
    <div
      className="relative grid grid-cols-8 w-full select-none rounded-[10px] overflow-hidden shadow-[0_30px_60px_rgba(0,0,0,0.6)]"
      style={{ aspectRatio: '1', touchAction: 'manipulation', ...theme.skin.boardStyle }}
    >
      {theme.defs}
      {ranks.map((rank) =>
        files.map((file) => {
          const square = `${file}${rank}`;
          // map back to board[row][col] (row 0 = rank 8, col 0 = file a)
          const rowIdx = 8 - rank;
          const colIdx = file.charCodeAt(0) - 97;
          const piece = board[rowIdx][colIdx];
          const isLight = (rowIdx + colIdx) % 2 === 0;
          const isSelected = selectedSquare === square;
          const isTarget = targetSet.has(square);
          const isLastMove = lastMove && (lastMove.from === square || lastMove.to === square);
          const isWhitePiece = piece && piece === piece.toUpperCase();
          const canInteract = active && piece && ((isWhitePiece && playerColor === 'w') || (!isWhitePiece && playerColor === 'b'));
          return (
            <button
              key={square}
              type="button"
              onClick={() => active && onSquareClick(square)}
              disabled={!active}
              className="relative flex items-center justify-center text-[clamp(20px,5vw,32px)] leading-none p-0 m-0 border-0"
              style={{
                ...(isLight ? theme.skin.lightSquareStyle : theme.skin.darkSquareStyle),
                cursor: active ? (canInteract || isTarget || isSelected ? 'pointer' : 'default') : 'default',
                aspectRatio: '1',
              }}
              aria-label={`${square}${piece ? ` ${piece}` : ''}`}
            >
              {(isLastMove || isSelected) && <span className="pointer-events-none absolute inset-0" style={{ background: isSelected ? 'rgba(80,150,255,0.55)' : 'rgba(255,240,80,0.45)' }} />}
              {piece ? theme.renderPiece(piece) : null}
              {isTarget && !piece && (
                <span
                  className="absolute pointer-events-none"
                  style={{ width: '30%', height: '30%', borderRadius: '50%', background: 'rgba(100,180,255,0.6)' }}
                />
              )}
              {isTarget && piece && (
                <span
                  className="absolute inset-0 pointer-events-none"
                  style={{ borderRadius: '4px', boxShadow: 'inset 0 0 0 4px rgba(100,180,255,0.65)' }}
                />
              )}
            </button>
          );
        })
      )}
    </div>
  );
}

const SandboxBoard = React.memo(function SandboxBoard({ playerRating }: { playerRating: number }) {
  const botName = useBotName();
  const botTag = useBotTag();
  const [bot] = useState(() => pickBot(playerRating));
  const [playerColor] = useState<'w' | 'b'>(() => Math.random() < 0.5 ? 'w' : 'b');
  const [chess] = useState(() => new Chess());
  const [fen, setFen] = useState(chess.fen());
  const [moveHistory, setMoveHistory] = useState<string[]>([]);
  const [result, setResult] = useState<SandboxResult>('playing');
  const [thinking, setThinking] = useState(false);
  const [selectedSquare, setSelectedSquare] = useState<string | null>(null);
  const [lastMove, setLastMove] = useState<{ from: string; to: string } | null>(null);
  const gameKeyRef = useRef(0);
  const botTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isPlayerTurn = chess.turn() === playerColor;

  const legalTargets = useMemo(() => {
    if (!selectedSquare || result !== 'playing' || chess.turn() !== playerColor) return [] as string[];
    try {
      const moves = chess.moves({ square: selectedSquare as Parameters<typeof chess.moves>[0]['square'], verbose: true });
      return moves.map(m => m.to as string);
    } catch { return []; }
  }, [chess, selectedSquare, fen, result, playerColor]); // eslint-disable-line react-hooks/exhaustive-deps

  const checkGameOver = useCallback((g: Chess): SandboxResult => {
    if (!g.isGameOver()) return 'playing';
    if (g.isCheckmate()) return g.turn() === playerColor ? 'loss' : 'win';
    return 'draw';
  }, [playerColor]);

  const doBotMove = useCallback((gameVersion: number) => {
    if (chess.isGameOver() || chess.turn() === playerColor) return;
    setThinking(true);
    if (botTimerRef.current) clearTimeout(botTimerRef.current);
    const delay = 300 + Math.random() * 500;
    botTimerRef.current = setTimeout(async () => {
      if (gameKeyRef.current !== gameVersion || chess.isGameOver() || chess.turn() === playerColor) {
        setThinking(false);
        return;
      }
      const san = await getBotMove(chess.fen(), bot);
      if (gameKeyRef.current !== gameVersion) { setThinking(false); return; }
      if (san) {
        try {
          chess.move(san);
          setFen(chess.fen());
          setMoveHistory(prev => [...prev, san]);
          const status = checkGameOver(chess);
          if (status !== 'playing') setResult(status);
        } catch {}
      }
      setThinking(false);
    }, delay);
  }, [chess, bot, playerColor, checkGameOver]);

  useEffect(() => {
    if (playerColor === 'b' && moveHistory.length === 0 && result === 'playing') {
      doBotMove(gameKeyRef.current);
    }
  }, [playerColor, moveHistory.length, result, doBotMove]);

  useEffect(() => {
    return () => { if (botTimerRef.current) clearTimeout(botTimerRef.current); };
  }, []);

  const handleSquareClick = useCallback((square: string) => {
    if (result !== 'playing' || thinking || chess.turn() !== playerColor) return;
    const piece = chess.get(square as Parameters<typeof chess.get>[0]);
    // If a square is already selected, try to move there
    if (selectedSquare) {
      if (square === selectedSquare) { setSelectedSquare(null); return; }
      try {
        const m = chess.move({ from: selectedSquare, to: square, promotion: 'q' });
        if (m) {
          setFen(chess.fen());
          setMoveHistory(prev => [...prev, m.san]);
          setLastMove({ from: m.from, to: m.to });
          setSelectedSquare(null);
          const status = checkGameOver(chess);
          if (status !== 'playing') { setResult(status); return; }
          doBotMove(gameKeyRef.current);
          return;
        }
      } catch {}
      // Invalid move — if clicked square has own piece, select it instead
      if (piece && piece.color === playerColor) { setSelectedSquare(square); return; }
      setSelectedSquare(null);
      return;
    }
    // Nothing selected — select this square if it has the player's piece
    if (piece && piece.color === playerColor) {
      setSelectedSquare(square);
    }
  }, [chess, playerColor, selectedSquare, result, thinking, checkGameOver, doBotMove]);

  const resetGame = useCallback(() => {
    if (botTimerRef.current) clearTimeout(botTimerRef.current);
    chess.reset();
    setFen(chess.fen());
    setMoveHistory([]);
    setResult('playing');
    setThinking(false);
    setSelectedSquare(null);
    setLastMove(null);
    gameKeyRef.current += 1;
  }, [chess]);

  // Track last bot move for highlight
  useEffect(() => {
    if (moveHistory.length === 0) return;
    // After bot moves, try to extract from chess history
    try {
      const hist = chess.history({ verbose: true });
      const lastEntry = hist[hist.length - 1];
      if (lastEntry) setLastMove({ from: lastEntry.from, to: lastEntry.to });
    } catch {}
  }, [moveHistory.length, chess]);

  const resultLabel = result === 'win' ? 'You win!' : result === 'loss' ? `${botName(bot)} wins` : result === 'draw' ? 'Draw' : null;

  return (
    <div>
      <div className="flex items-center justify-between mb-2 px-1">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-6 h-6 rounded-full bg-primary flex items-center justify-center shrink-0">
            <Bot className="w-3.5 h-3.5 text-white" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-bold text-white/80 truncate">{botName(bot)} <span className="text-white/30">({bot.rating})</span></p>
            <p className="text-[9px] text-white/30">{botTag(bot)}</p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {thinking && <div className="w-3 h-3 border-2 border-primary border-t-transparent rounded-full animate-spin" />}
          <span className="text-[10px] text-white/30">
            {result !== 'playing' ? '' : isPlayerTurn ? 'Your turn' : 'Thinking…'}
          </span>
        </div>
      </div>

      <div className="relative max-w-[300px] mx-auto">
        <MiniBoard
          fen={fen}
          flipped={playerColor === 'b'}
          active={result === 'playing'}
          playerColor={playerColor}
          legalTargets={legalTargets}
          selectedSquare={selectedSquare}
          lastMove={lastMove}
          onSquareClick={handleSquareClick}
        />
        {result !== 'playing' && (
          <div className="absolute inset-0 rounded-[10px] bg-black/60 flex flex-col items-center justify-center gap-2 z-10">
            <p className={`text-lg font-black ${result === 'win' ? 'text-emerald-400' : result === 'loss' ? 'text-rose-400' : 'text-white/70'}`}>
              {result === 'win' ? '🎉' : result === 'loss' ? '💀' : '🤝'} {resultLabel}
            </p>
            <button
              onClick={resetGame}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-primary hover:bg-primary/30 text-white text-xs font-bold transition-colors"
            >
              <RotateCcw className="w-3 h-3" /> Play Again
            </button>
          </div>
        )}
      </div>

      {moveHistory.length > 0 && (
        <div className="flex items-center justify-between mt-2 px-1">
          <p className="text-[10px] text-white/30 truncate flex-1">
            {moveHistory.slice(-8).join(' ')}
            {moveHistory.length > 8 && '…'}
          </p>
          <span className="text-[9px] text-white/20 ml-2 shrink-0">{Math.ceil(moveHistory.length / 2)} moves</span>
        </div>
      )}
    </div>
  );
});

export function GameReplay() {
  const { id } = useParams();
  const { username, authUser, isPremium, isSubscriptionLoaded } = useUser();
  // Leaving a review (finished or closed early) after a few seconds on it: members without
  // Pro see what a full Pro review looks like (components/ProPreview, at most once a day).
  useEffect(() => {
    const opened = Date.now();
    return () => { if (Date.now() - opened > 5000) reviewClosed(); };
  }, []);
  const [, navigate] = useLocation();
  const { data: game, isLoading, error } = useGameViewer(parseInt(id || '0'));
  useEffect(() => { if (game && authUser) recordActivity('review'); }, [game, authUser]);
  const { player: whitePlayer } = useChessPlayer(game?.whiteUsername);
  const { player: blackPlayer } = useChessPlayer(game?.blackUsername);

  const [currentMove, setCurrentMove] = useState(0);
  const maxMovesRef = useRef(0);
  // Redesign only: Analysis / Key Moments / Report. Classic shows everything
  // in one stack exactly as before (the wrappers below are display:contents).
  const { enabled: redesign } = useDashboardRedesignFlag();
  // ?view=report (the trial's "Your Pro Report is ready" notice) opens straight on the report.
  const viewReport = () => typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('view') === 'report';
  const [gtab, setGtab] = useState<'analysis' | 'moments' | 'report'>(() => (typeof window !== 'undefined' && (proReportSaved(window.location.pathname) || viewReport()) ? 'report' : 'analysis'));
  // Lifted from MistakeFixView so the existing move-navigation buttons
  // below can drive stepping through the engine's suggested
  // continuation while that tab is active, instead of a separate
  // bespoke stepper widget living inside MistakeFixView itself.
  const [mistakeSlide, setMistakeSlide] = useState<0 | 1>(0);
  const [engineStep, setEngineStep] = useState(0);
  // Reset the mistake-view slide and engine-line step whenever the
  // selected move changes -- always start back on "what you played".
  // This must run unconditionally on every render, before any early
  // return below (loading/error states) -- putting it after those
  // returns caused a different number of hooks to run depending on
  // whether the game had loaded yet, which is a hard React error
  // (#310), not just a logic bug.
  useEffect(() => {
    setMistakeSlide(0);
    setEngineStep(0);
  }, [currentMove]);
  const [isPlaying, setIsPlaying]     = useState(false);
  const [flipped, setFlipped]         = useState(false);
  const [practiceMode, setPracticeMode] = useState(false);
  // Step-by-step review (coach above the board, Next to go on) or the full
  // analysis view.
  // Every game opens in the step-by-step review (Pro included); Full analysis
  // is only for this visit, when chosen.
  // Coming back from a link in the Pro report: open the report again (it restores its place).
  const backToReport = () => proReportSaved(typeof window !== 'undefined' ? window.location.pathname : '') !== null || viewReport();
  const [guided, setGuided] = useState(() => !backToReport());
  useEffect(() => { const back = backToReport(); setGuided(!back); if (back) setGtab('report'); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  // Phones: the coach card under the move buttons stretches down to the bottom
  // bar, using the space that used to hold the opening name and a back link.
  const gridRef = useRef<HTMLDivElement | null>(null);
  const coachSlotRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const fit = () => {
      const grid = gridRef.current, slot = coachSlotRef.current;
      if (!grid || !slot) return;
      if (window.innerWidth >= 1280 || slot.offsetParent === null) { slot.style.height = ''; return; }
      const room = grid.getBoundingClientRect().bottom - slot.getBoundingClientRect().top + grid.scrollTop - 6;
      slot.style.height = `${Math.max(116, Math.floor(room))}px`;
    };
    fit();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(fit) : null;
    if (ro && gridRef.current) ro.observe(gridRef.current);
    if (ro && boardAnchorRef.current) ro.observe(boardAnchorRef.current);
    window.addEventListener('resize', fit);
    return () => { ro?.disconnect(); window.removeEventListener('resize', fit); };
  });

  // Review Game state
  const [reviewing, setReviewing]       = useState(false);
  const [reviewMoves, setReviewMoves]   = useState<ReviewMove[]>([]);
  const [reviewError, setReviewError]   = useState<string | null>(null);
  const [gameSummary, setGameSummary]   = useState<GameSummary | null>(null);
  // false = Stockfish-only review (free plan); the AI coach is Pro.
  const [reviewAi, setReviewAi]         = useState<boolean | null>(null);
  const [loadingSavedReview, setLoadingSavedReview] = useState(true);
  // Pro: the engine review is shown while the AI coach is still writing its notes.
  const [coachPending, setCoachPending] = useState(false);
  const [coachProgress, setCoachProgress] = useState<{ done: number; total: number } | null>(null);
  // The engine's evaluations so far while it reviews (moves the eval bar as the board steps through).
  const [liveEvals, setLiveEvals] = useState<number[] | null>(null);
  const [reviewProgress, setReviewProgress] = useState<{ done: number; total: number } | null>(null);
  // Computed once, authoritatively, by the backend (reviewFullGame) using
  // the single shared accuracy formula. Older cached reviews created before
  // this field existed will have this as null — GameRatingPanel falls back
  // to its own calculation only in that case, for backward compatibility.
  const [gameAccuracy, setGameAccuracy] = useState<{ white: number; black: number } | null>(null);

  useEffect(() => {
    if (!game) { setLoadingSavedReview(false); return; }
    apiFetch(`/api/games/${game.id}/review`)
      .then(r => r.ok ? r.json() : null)
      .then((d: { status?: string; jobId?: string; reviewData?: ReviewMove[] | { moves: ReviewMove[]; gameSummary?: GameSummary; whiteAccuracy?: number | null; blackAccuracy?: number | null } } | null) => {
        if (!d) return;
        if (d.status === 'pending' && d.jobId) {
          setReviewing(true);
          reviewJobIdRef.current = d.jobId;
          pollReviewStatus(d.jobId);
          return;
        }
        if (!d.reviewData) return;
        if (Array.isArray(d.reviewData)) {
          if (d.reviewData.length > 0) setReviewMoves(d.reviewData);
        } else if (d.reviewData.moves && Array.isArray(d.reviewData.moves)) {
          setReviewMoves(d.reviewData.moves);
          setReviewAi((d.reviewData as { aiCoach?: boolean }).aiCoach !== false);
          if (d.reviewData.gameSummary) setGameSummary(d.reviewData.gameSummary);
          if (d.reviewData.whiteAccuracy != null && d.reviewData.blackAccuracy != null) {
            setGameAccuracy({ white: d.reviewData.whiteAccuracy, black: d.reviewData.blackAccuracy });
          }
        }
      })
      .catch(() => {})
      .finally(() => setLoadingSavedReview(false));
  }, [game?.id]);

  // A saved AI review with moves the coach left without notes: fill those in (once).
  const coachGapsFor = useRef<number | null>(null);
  useEffect(() => {
    if (!game || reviewAi !== true || reviewing || loadingSavedReview || reviewMoves.length === 0) return;
    if (coachGapsFor.current === game.id) return;
    const gaps = reviewMoves.some((m) => !(m as { pros?: string[] }).pros?.length && !(m as { cons?: string[] }).cons?.length);
    if (!gaps) return;
    coachGapsFor.current = game.id;
    const forGame = game.id;
    apiFetch(`/api/games/${forGame}/coach-gaps`, { method: 'POST', credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { filled?: number; reviewData?: { moves?: ReviewMove[] } } | null) => {
        if (d?.filled && d.reviewData?.moves?.length && coachGapsFor.current === forGame) setReviewMoves(d.reviewData.moves);
      })
      .catch(() => {});
  }, [game, reviewAi, reviewing, loadingSavedReview, reviewMoves]);

  // Practice mode — Lichess best move
  const [bestMoveSan, setBestMoveSan]   = useState<string | null>(null);
  const [fetchingBest, setFetchingBest] = useState(false);

  const playRef      = useRef<NodeJS.Timeout | null>(null);
  const moveListRef  = useRef<HTMLDivElement>(null);
  const activeRowRef = useRef<HTMLButtonElement>(null);

  const moves    = game?.moves || [];
  const maxMoves = moves.length;
  maxMovesRef.current = maxMoves;

  // Auto-flip for the player's colour: the game's own owner name first, then any of
  // their linked Chess.com / Lichess names (the app's current username can be a
  // different account from the one this game was imported under).
  // Which side is yours: the server's answer (your own accounts, then the name the game was
  // saved under), else your linked names in order, and the name last looked up only when
  // nothing else matches. (Checking a mixed list, White first, made whoever you'd looked
  // up "You" when they had White.)
  const myNames = useMyNames();
  // Came back from a quick-review message: note it once (Admin › Quick reviews › Opened)
  useEffect(() => {
    if (!id || new URLSearchParams(window.location.search).get('from') !== 'quick') return;
    void apiFetch(`/api/games/${id}/quick-opened`, { method: 'POST', credentials: 'include' }).catch(() => {});
  }, [id]);
  const mySide = useMemo((): 'w' | 'b' | null => {
    if (!game) return null;
    const s = sideOf(game as Parameters<typeof sideOf>[0], myNames);
    return s === 'white' ? 'w' : s === 'black' ? 'b' : null;
  }, [game, myNames]);
  const flippedFor = useRef<number | null>(null);
  useEffect(() => {
    if (!game || flippedFor.current === game.id) return;
    const side = mySide;
    if (!side) return;
    setFlipped(side === 'b'); flippedFor.current = game.id;
  }, [game, mySide]);

  // Auto-play timer
  useEffect(() => {
    if (isPlaying) {
      playRef.current = setInterval(() => {
        setCurrentMove(prev => {
          if (prev >= maxMoves) { setIsPlaying(false); return prev; }
          return prev + 1;
        });
      }, 900);
    } else if (playRef.current) clearInterval(playRef.current);
    return () => { if (playRef.current) clearInterval(playRef.current); };
  }, [isPlaying, maxMoves]);

  // Keyboard ← →
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') setCurrentMove(p => Math.min(maxMoves, p + 1));
      if (e.key === 'ArrowLeft')  setCurrentMove(p => Math.max(0, p - 1));
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [maxMoves]);

  // Scroll active move into view — scroll only the move-list container, never the page
  useEffect(() => {
    const container = moveListRef.current;
    const btn = activeRowRef.current;
    if (!container || !btn) return;

    const containerTop = container.scrollTop;
    const containerBottom = containerTop + container.clientHeight;
    const btnTop = btn.offsetTop;
    const btnBottom = btnTop + btn.offsetHeight;

    if (btnTop < containerTop) {
      container.scrollTop = btnTop - 8;
    } else if (btnBottom > containerBottom) {
      container.scrollTop = btnBottom - container.clientHeight + 8;
    }
  }, [currentMove]);

  const reviewJobIdRef = useRef<string | null>(null);
  const reviewPollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopPolling = useCallback(() => {
    if (reviewPollRef.current) {
      clearInterval(reviewPollRef.current);
      reviewPollRef.current = null;
    }
  }, []);

  const interimShownRef = useRef(false);
  const interimCoachedRef = useRef(0);
  const pollReviewStatus = useCallback((jobId: string) => {
    stopPolling();
    interimShownRef.current = false;
    interimCoachedRef.current = 0;
    reviewPollRef.current = setInterval(async () => {
      try {
        const res = await apiFetch(`/api/games/review-status/${jobId}`);
        if (!res.ok) return;
        const data = await res.json() as { status: string; reviewData?: { moves: ReviewMove[]; gameSummary?: GameSummary; whiteAccuracy?: number | null; blackAccuracy?: number | null }; error?: string; progress?: number | null; total?: number | null;
          interim?: { moves: ReviewMove[]; whiteAccuracy?: number | null; blackAccuracy?: number | null; coached?: number; total?: number } | null; evals?: number[] | null };
        if (Array.isArray(data.evals) && data.evals.length) setLiveEvals(data.evals);

        // Stockfish is done: show its review now; the coach's notes go in as each part is
        // written, and the finished review replaces it at the end.
        const coached = data.interim?.coached ?? 0;
        if (data.status === 'pending' && data.interim?.moves?.length && (!interimShownRef.current || coached > interimCoachedRef.current)) {
          if (!interimShownRef.current && data.interim.whiteAccuracy != null && data.interim.blackAccuracy != null) setGameAccuracy({ white: data.interim.whiteAccuracy, black: data.interim.blackAccuracy });
          interimShownRef.current = true;
          interimCoachedRef.current = coached;
          setReviewMoves(data.interim.moves);
          setReviewAi(false);
          setCoachPending(true);
          setCoachProgress({ done: coached, total: data.interim.total ?? data.interim.moves.length });
          setReviewProgress(null);
        }
        if (data.status === 'done' && data.reviewData) {
          const moves = data.reviewData.moves ?? [];
          if (moves.length > 0) setReviewMoves(moves);
          else setReviewError('Review returned no data. Please try again.');
          setReviewAi((data.reviewData as { aiCoach?: boolean }).aiCoach !== false);
          if (data.reviewData.gameSummary) setGameSummary(data.reviewData.gameSummary);
          if (data.reviewData.whiteAccuracy != null && data.reviewData.blackAccuracy != null) {
            setGameAccuracy({ white: data.reviewData.whiteAccuracy, black: data.reviewData.blackAccuracy });
          }
          setReviewing(false);
          setReviewProgress(null);
          setCoachPending(false);
          reviewJobIdRef.current = null;
          stopPolling();
        } else if (data.status === 'error') {
          // The engine review is already up: keep it rather than show an error.
          if (!interimShownRef.current) setReviewError(data.error ?? 'Review failed. Please try again.');
          setCoachPending(false);
          setReviewing(false);
          setReviewProgress(null);
          reviewJobIdRef.current = null;
          stopPolling();
        } else if (data.progress != null && data.total != null && !interimShownRef.current) {
          setReviewProgress({ done: data.progress as number, total: data.total as number });
        }
      } catch { /* retry on next poll */ }
    }, 1000);
  }, [stopPolling]);

  useEffect(() => () => stopPolling(), [stopPolling]);

  // While a review runs, the board steps through the moves as Stockfish checks them (so
  // nobody stares at the starting position), then goes back to the start when it's ready.
  // Taking the moves yourself stops it following.
  const followReview = useRef(false);
  const progressTarget = reviewProgress ? Math.min(maxMovesRef.current, Math.max(0, reviewProgress.done - 1)) : 0;
  const followingNow = reviewing && !coachPending && reviewMoves.length === 0;
  useEffect(() => { if (followingNow) followReview.current = true; }, [followingNow]);
  useEffect(() => {
    if (!followingNow || !followReview.current) return;
    const t = setInterval(() => {
      setCurrentMove((c) => (followReview.current && c < progressTarget ? c + 1 : c));
    }, 300);
    return () => clearInterval(t);
  }, [followingNow, progressTarget]);
  useEffect(() => {
    if (!followingNow && followReview.current) { followReview.current = false; setCurrentMove(0); }
  }, [followingNow]);

  // keepVisible: re-run in the background and swap the new review in when it's
  // done, instead of clearing the board (used to add the AI coach for Pro).
  const handleReview = useCallback(async (force = false, keepVisible = false) => {
    if (!game || reviewing) return;
    if (!force && reviewMoves.length > 0) return;
    setReviewing(true);
    setReviewError(null);
    if (force && !keepVisible) {
      setReviewMoves([]);
      setGameSummary(null);
      setGameAccuracy(null);
    }

    try {
      // Learn Path reviews are the engine review only (never the Pro coach)
      const engineOnly = pathReviewFor(game.id) ? 'engine=1' : '';
      const q = [force ? 'force=true' : '', engineOnly].filter(Boolean).join('&');
      const url = `/api/games/${game.id}/review${q ? `?${q}` : ''}`;
      const res = await apiFetch(url, { method: 'POST' });
      if (!res.ok) throw new Error('Failed to start review');
      const data = await res.json() as { status: string; jobId?: string; reviewData?: { moves: ReviewMove[]; gameSummary?: GameSummary; whiteAccuracy?: number | null; blackAccuracy?: number | null } };

      if (data.status === 'done' && data.reviewData) {
        const moves = data.reviewData.moves ?? [];
        if (moves.length > 0) setReviewMoves(moves);
        else setReviewError('Review returned no data. Please try again.');
        setReviewAi((data.reviewData as { aiCoach?: boolean }).aiCoach !== false);
        if (data.reviewData.gameSummary) setGameSummary(data.reviewData.gameSummary);
        if (data.reviewData.whiteAccuracy != null && data.reviewData.blackAccuracy != null) {
          setGameAccuracy({ white: data.reviewData.whiteAccuracy, black: data.reviewData.blackAccuracy });
        }
        setReviewing(false);
      } else if (data.status === 'pending' && data.jobId) {
        reviewJobIdRef.current = data.jobId;
        pollReviewStatus(data.jobId);
      } else {
        setReviewError('Failed to start review.');
        setReviewing(false);
      }
    } catch {
      setReviewError('Review failed. Please try again.');
      setReviewing(false);
    }
  }, [game, reviewing, reviewMoves.length, pollReviewStatus]);

  // Step-by-step review is the main review for everyone; the full in-depth
  // analysis view is for Pro members (who can switch between the two).
  const canFullAnalysis = !!isPremium;
  // Free members: the game report from their engine review (the coach's parts stay Pro).
  const [freeReport, setFreeReport] = useState(() => viewReport());
  const showFreeReport = !canFullAnalysis && freeReport && reviewMoves.length > 0;
  const showGuided = canFullAnalysis ? guided : !showFreeReport;
  const freeReportCounted = useRef<number | null>(null);
  useEffect(() => {
    if (!showFreeReport || !game || freeReportCounted.current === game.id) return;
    freeReportCounted.current = game.id;
    void apiFetch('/api/trial/track', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ event: 'report_shown' }) }).catch(() => {});
  }, [showFreeReport, game]);
  // The last step of the step-by-step review: "Continue to Pro report".
  const openReport = useCallback(() => { setGtab('report'); setGuided(false); }, []);
  // Full analysis always comes with the AI coach: a Pro member opening it on a
  // game that only has the engine review (e.g. reviewed before they went Pro)
  // gets the AI review run for it.
  const aiUpgradeFor = useRef<number | null>(null);
  useEffect(() => {
    // In both views: Pro reviews always come with the AI coach. The engine-only
    // review stays on screen while the AI version is made.
    if (!game || !canFullAnalysis || reviewing || loadingSavedReview || reviewAi !== false) return;
    if (pathReviewFor(game.id)) return; // Learn Path reviews stay engine-only
    if (aiUpgradeFor.current === game.id) return;
    aiUpgradeFor.current = game.id;
    void handleReview(true, true);
  }, [game, canFullAnalysis, reviewing, loadingSavedReview, reviewAi, handleReview]);

  // Open a game that hasn't been reviewed yet: start the review straight away.
  const autoReviewFor = useRef<number | null>(null);
  useEffect(() => {
    if (!game || !showGuided || loadingSavedReview || reviewing || reviewError || reviewMoves.length > 0) return;
    if (autoReviewFor.current === game.id) return;
    autoReviewFor.current = game.id;
    void handleReview(false);
  }, [game, showGuided, loadingSavedReview, reviewing, reviewError, reviewMoves.length, handleReview]);

  const DEFAULT_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const gameStartFen = game?.startFen || DEFAULT_FEN;

  const currentFen = currentMove === 0 ? gameStartFen : (moves[currentMove - 1]?.fen ?? gameStartFen);

  // Opened from a puzzle (?at=<board>): show the same position the puzzle started from. Waits until
  // the review has loaded, so the "follow the review" step can't send the board back to the start.
  const atDone = useRef<string | null>(null);
  useEffect(() => {
    const at = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('at') : null;
    if (!at || !moves.length || followingNow || atDone.current === `${id}:${at}`) return;
    const board = (f?: string | null) => (f ?? '').split(' ')[0];
    let ply = board(gameStartFen) === at ? 0 : -1;
    if (ply < 0) for (let i = 0; i < moves.length; i++) if (board(moves[i]?.fen) === at) { ply = i + 1; break; }
    atDone.current = `${id}:${at}`;
    if (ply >= 0) { followReview.current = false; setIsPlaying(false); setPracticeMode(false); setCurrentMove(Math.min(moves.length, ply)); }
  }, [id, moves, gameStartFen, followingNow]); // eslint-disable-line react-hooks/exhaustive-deps

  const lastMove = useMemo(() => {
    if (currentMove === 0) return null;
    const move = moves[currentMove - 1];
    if (!move?.san) return null;
    if (move.from && move.to) return { from: move.from, to: move.to };
    const prevFen = move.fenBefore || (currentMove === 1 ? gameStartFen : (moves[currentMove - 2]?.fen ?? gameStartFen));
    try {
      const chess = new Chess(normalizeFen(prevFen));
      const result = chess.move(move.san);
      return result ? { from: result.from, to: result.to } : null;
    } catch { return null; }
  }, [currentMove, moves, gameStartFen]);

  // Current move's review data
  // Turning points: every bad move plus the standout good ones, in game order
  const keyMoments = reviewMoves
    .filter(m => ['blunder', 'mistake', 'missed_win', 'inaccuracy', 'brilliant', 'great'].includes(m.classification))
    .sort((a, b) => a.moveIndex - b.moveIndex);
  // Jump the board to a key moment: stop autoplay/practice, show the analysis tab
  // (redesign), and bring the board into view -- on mobile the moments list sits
  // below the board, so without the scroll the position changed off-screen and the
  // tap looked like it did nothing.
  const boardAnchorRef = useRef<HTMLDivElement>(null);
  const jumpToPly = (ply: number) => {
    setIsPlaying(false);
    setPracticeMode(false);
    setCurrentMove(Math.max(0, Math.min(maxMoves, ply)));
    if (redesign) setGtab('analysis');
    requestAnimationFrame(() => {
      const el = boardAnchorRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      if (r.top < 0 || r.bottom > window.innerHeight) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };
  // The AI summary's moveIndex is the 0-based ply OF the mistake (and the model
  // occasionally gets it slightly wrong), so the old setCurrentMove(km.moveIndex)
  // landed one move early. Match the SAN against the engine review nearest that
  // index, then show the position after the mistake (ply = index + 1).
  const keyMistakePly = (km: KeyMistake) => {
    const san = (km.move || '').replace(/^\d+\.(\.\.)?\s*/, '').trim();
    const hits = reviewMoves.filter(r => r.san === san);
    if (hits.length) {
      const best = hits.reduce((a, b) => Math.abs(b.moveIndex - km.moveIndex) < Math.abs(a.moveIndex - km.moveIndex) ? b : a);
      return best.moveIndex + 1;
    }
    const byMoves = moves.findIndex((m, i) => m.san === san && Math.abs(i - km.moveIndex) <= 2);
    return byMoves >= 0 ? byMoves + 1 : km.moveIndex + 1;
  };
  // Stockfish's eval (White's side) after `ply` moves, from the review.
  // Start position: a fixed small White edge. Unknown: null (the bar then
  // falls back to a quick local estimate).
  const evalAfter = (ply: number): number | null => {
    if (ply <= 0) return reviewMoves.length > 0 ? 20 : null;
    const r = reviewMoves.find(m => m.moveIndex === ply - 1);
    return typeof r?.evalAfterCp === 'number' ? r.evalAfterCp : null;
  };
  const currentReview: ReviewMove | null = currentMove > 0
    ? (reviewMoves.find(r => r.moveIndex === currentMove - 1) ?? null)
    : null;

  // True when this game has a cached review with bad moves but no engine
  // continuation lines — i.e. the review predates the bestLineSan feature
  // and would benefit from a re-analyze.
  const needsContinuationBackfill = useMemo(() => {
    if (reviewMoves.length === 0) return false;
    const hasBadMoves = reviewMoves.some(m =>
      ['inaccuracy', 'mistake', 'blunder', 'missed_win'].includes(m.classification)
    );
    if (!hasBadMoves) return false;
    const hasAnyContinuation = reviewMoves.some(m =>
      Array.isArray(m.bestLineSan) && m.bestLineSan.length > 0
    );
    return !hasAnyContinuation;
  }, [reviewMoves]);

  // Fetch best move from Lichess in practice mode
  useEffect(() => {
    if (!practiceMode || currentMove >= maxMoves) { setBestMoveSan(null); return; }
    const fen = currentFen;
    if (!fen) { setBestMoveSan(null); return; }

    let cancelled = false;
    setFetchingBest(true);
    setBestMoveSan(null);

    // Stockfish on the device; Lichess's cloud evaluation where the device can't run it
    const lookup: Promise<string | undefined> = engineSupported()
      ? analyse(normalizeFen(fen), { depth: 16 }).then((r) => r.bestmove ?? r.lines[0]?.pv[0])
      : fetch(`https://lichess.org/api/cloud-eval?fen=${encodeURIComponent(fen)}&multiPv=1`)
        .then(r => r.ok ? r.json() : null).then((data) => data?.pvs?.[0]?.moves?.split(' ')?.[0]);
    lookup
      .then((uci) => {
        if (cancelled) return;
        if (!uci || uci.length < 4) { setBestMoveSan(null); return; }
        try {
          const chess = new Chess(normalizeFen(fen));
          const mv = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || undefined });
          setBestMoveSan(mv?.san ?? null);
        } catch { setBestMoveSan(null); }
      })
      .catch(() => { if (!cancelled) setBestMoveSan(null); })
      .finally(() => { if (!cancelled) setFetchingBest(false); });

    return () => { cancelled = true; };
  }, [practiceMode, currentFen, currentMove, maxMoves]);

  const handleMovePlayed = useCallback((san: string, correct: boolean) => {
    if (correct) setTimeout(() => setCurrentMove(p => Math.min(maxMoves, p + 1)), 450);
  }, [maxMoves]);

  useEffect(() => {
    if (!practiceMode || currentMove >= maxMoves) return;
    const nextMoveIsWhite = currentMove % 2 === 0;
    const userPlaysWhite = !flipped;
    if (nextMoveIsWhite === userPlaysWhite) return;

    const timer = setTimeout(() => {
      setCurrentMove(prev => Math.min(maxMoves, prev + 1));
    }, currentMove === 0 ? 800 : 600);
    return () => clearTimeout(timer);
  }, [practiceMode, currentMove, maxMoves, flipped]);

  if (isLoading) return (
    <div className="flex flex-col items-center justify-center py-24 gap-3">
      <div className="w-10 h-10 border-4 border-primary border-t-transparent rounded-full animate-spin" />
      <p className="text-muted-foreground text-sm">Loading game…</p>
    </div>
  );
  if (error || !game) return (
    <div className="flex flex-col items-center justify-center py-24 gap-3 text-center">
      <p className="text-destructive text-lg font-bold">Failed to load game.</p>
      <BackLink fallback="/games" className="text-primary text-sm hover:underline">← Back to Games</BackLink>
    </div>
  );

  const cfg = currentReview ? CLASS_CFG[currentReview.classification] : null;
  const isBad = currentReview && ['inaccuracy', 'mistake', 'blunder', 'missed_win'].includes(currentReview.classification);

  // Share the review as a picture (accuracy, best moves, your best moment on the board).
  const shareSpec = (): ShareSpec | null => {
    if (!game || reviewMoves.length === 0) return null;
    const me: 'w' | 'b' = mySide ?? 'w';
    const mine = reviewMoves.filter((m) => m.color === (me === 'w' ? 'white' : 'black'));
    const count = (...c: string[]) => mine.filter((m) => c.includes(m.classification)).length;
    const acc = gameAccuracy ? Math.round(me === 'w' ? gameAccuracy.white : gameAccuracy.black) : null;
    const star = mine.find((m) => m.classification === 'brilliant') ?? mine.find((m) => m.classification === 'great') ?? null;
    const fenAt = (ply: number) => (ply <= 0 ? gameStartFen : (moves[ply - 1]?.fen ?? gameStartFen));
    let board: ShareSpec['board'];
    if (star) {
      const lm = landingSquare(fenAt(star.moveIndex), star.san);
      board = { fen: fenAt(star.moveIndex + 1), lastMove: lm, flipped: me === 'b',
        badge: lm ? { square: lm.to, text: star.classification === 'brilliant' ? '!!' : '!', color: star.classification === 'brilliant' ? '#1BACA6' : '#5C8BB0' } : null };
    } else if (moves.length) {
      const lm = landingSquare(fenAt(moves.length - 1), moves[moves.length - 1].san);
      board = { fen: fenAt(moves.length), lastMove: lm, flipped: me === 'b' };
    }
    const won = game.result === 'win', drew = game.result === 'draw';
    return {
      kicker: 'Game review',
      headline: acc != null ? (won ? `Won with ${acc}% accuracy` : `${acc}% accuracy`) : won ? 'I won this one' : drew ? 'A hard-fought draw' : 'My game, reviewed',
      sub: `${game.whiteUsername} vs ${game.blackUsername}${star ? ` · ${star.classification === 'brilliant' ? 'Brilliant' : 'Great'} move ${star.san}` : ''}`,
      board,
      stats: [
        ...(acc != null ? [{ value: `${acc}%`, label: 'Accuracy', color: '#81B64C' }] : []),
        { value: String(count('brilliant', 'great')), label: 'Brilliant & great', color: '#1BACA6' },
        { value: String(count('best', 'excellent')), label: 'Best moves' },
      ],
      cta: 'Review your games free',
    };
  };
  const shareFab = reviewMoves.length > 0 && game ? (
    <div className="fixed right-3 z-40" style={{ bottom: 'calc(env(safe-area-inset-bottom, 0px) + 86px)' }}>
      <ShareButton spec={shareSpec} url={`${SHARE_BASE}/?ref=review`} text="I reviewed my chess game on ChessScout:" name="chessscout-review"
        label="Share" className="inline-flex items-center gap-1.5 rounded-full px-4 py-2.5 text-[13px] font-black shadow-lg"
        style={{ background: '#81B64C', color: '#fff', boxShadow: '0 6px 18px rgba(0,0,0,.45)' }} ariaLabel="Share this review" />
    </div>
  ) : null;

  if (showGuided) {
    return (<>{shareFab}
      <GuidedReview
        gameId={game?.id}
        coachPending={coachPending}
        coachProgress={coachProgress}
        liveEvals={reviewMoves.length ? null : liveEvals}
        status={reviewMoves.length > 0 && (!reviewing || coachPending) ? 'ready' : reviewError ? 'error' : loadingSavedReview && !reviewing ? 'loading' : 'preparing'}
        progress={reviewProgress}
        errorText={reviewError}
        onRetryReview={() => { setReviewError(null); void handleReview(true); }}
        canFullAnalysis={canFullAnalysis}
        onUpgrade={() => navigate('/subscription?from=full-analysis')}
        onFreeReport={!canFullAnalysis ? () => { setFreeReport(true); window.scrollTo(0, 0); } : undefined}
        canRemix={!!authUser?.isAdmin}
        moves={moves as any}
        startFen={gameStartFen}
        reviewMoves={reviewMoves}
        ply={currentMove}
        setPly={(n) => { followReview.current = false; setIsPlaying(false); setPracticeMode(false); setCurrentMove(n); }}
        flipped={flipped}
        onFlip={() => setFlipped((f) => !f)}
        whiteName={game.whiteUsername}
        blackName={game.blackUsername}
        accuracy={gameAccuracy}
        result={game.result ?? null}
        onExit={() => { setGtab('analysis'); setGuided(false); }}
        onReport={openReport}
        firstReview={typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('first') === '1'}
        mySide={mySide}
        onBack={() => { if (canGoBack()) window.history.back(); else navigate('/games'); }}
        endExtra={authUser && reviewMoves.length > 0 && [authUser.chesscomUsername, authUser.lichessUsername].filter(Boolean).map((n) => String(n).toLowerCase()).some((n) => n === (game.whiteUsername ?? '').toLowerCase() || n === (game.blackUsername ?? '').toLowerCase()) ? <StayInTouchCard /> : null}
      /></>
    );
  }

  if (showFreeReport) {
    return (<>{shareFab}
      <ProAnalysis
        game={game}
        moves={moves as any}
        startFen={gameStartFen}
        reviewMoves={reviewMoves}
        summary={null}
        accuracy={gameAccuracy}
        reviewing={reviewing}
        progress={reviewProgress}
        reviewError={reviewError}
        meColor={mySide}
        whiteAvatar={whitePlayer?.avatar}
        blackAvatar={blackPlayer?.avatar}
        ply={currentMove}
        setPly={(n) => setCurrentMove(Math.max(0, Math.min(maxMoves, n)))}
        flipped={flipped}
        onFlip={() => setFlipped((f) => !f)}
        onReview={() => {}}
        onStepByStep={() => setFreeReport(false)}
        onJumpIn={() => {}}
        reportOnly={{
          onTry: () => {
            void apiFetch('/api/trial/track', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ event: 'report_start' }) }).catch(() => {});
            void startTrial('report');
          },
          onJump: (p) => { followReview.current = false; setIsPlaying(false); setPracticeMode(false); setCurrentMove(p); setFreeReport(false); window.scrollTo(0, 0); },
        }}
      /></>
    );
  }

  // Pro: the redesigned full analysis (Report + Board). ?classic=1 shows the
  // previous layout.
  const classic = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('classic') === '1';
  if (canFullAnalysis && !classic) {
    const meColor: 'w' | 'b' | null = mySide;
    return (<>{shareFab}
      <ProAnalysis
        game={game}
        moves={moves as any}
        startFen={gameStartFen}
        reviewMoves={reviewMoves}
        summary={gameSummary}
        accuracy={gameAccuracy}
        reviewing={reviewing}
        progress={reviewProgress}
        reviewError={reviewError}
        meColor={meColor}
        whiteAvatar={whitePlayer?.avatar}
        blackAvatar={blackPlayer?.avatar}
        ply={currentMove}
        setPly={(n) => { setIsPlaying(false); setPracticeMode(false); setCurrentMove(Math.max(0, Math.min(maxMoves, n))); }}
        flipped={flipped}
        onFlip={() => setFlipped((f) => !f)}
        onReview={(force) => { setReviewError(null); void handleReview(force); }}
        onStepByStep={() => setGuided(true)}
        onJumpIn={(fenBefore) => {
          const isBlack = meColor === 'b';
          const oppRating = (isBlack ? game.whiteRating : game.blackRating) || 1200;
          navigate(`/practice?fen=${encodeURIComponent(fenBefore)}&rating=${oppRating}&color=${isBlack ? 'b' : 'w'}`);
        }}
        initialTab={gtab === 'report' ? 'report' : 'board'}
      /></>
    );
  }

  return (
    <div className={`gap-2 md:gap-3 px-3 ${redesign ? 'pt-0' : 'pt-3'} md:px-0 md:pt-0 pb-2 md:pb-0 ${redesign ? 'h-[calc(100dvh-5.75rem)]' : 'h-[calc(100dvh-8rem)]'} md:h-[calc(100vh-3.5rem)] xl:h-[calc(100vh-3rem)] flex flex-col overflow-hidden`}>
      {shareFab}
      {game && <PathReviewBar gameId={game.id} ready={reviewMoves.length > 0} />}
      {redesign && (
        <div className="shrink-0">
          <RedesignHeader
            dense
            title="Game Analysis"
            backHref="/games"
            right={<Link href="/lookup" aria-label="Look up a game" className="grid h-9 w-9 place-items-center rounded-full"><SearchIcon size={21} /></Link>}
          />
        </div>
      )}
      {/* The redesign has its back arrow in the header, and the opening lives in
          the Report tab, so the bottom of the screen goes to the board and coach. */}
      {!redesign && (
      <BackLink fallback="/games" className="inline-flex items-center gap-1.5 text-muted-foreground hover:text-foreground transition-colors text-sm shrink-0 order-3 xl:order-none">
        <ArrowLeft className="w-4 h-4" /> Back to Games
      </BackLink>
      )}

      {game.opening && !redesign && (
        <div className="flex glass-card rounded-xl px-4 py-2 md:px-5 md:py-2.5 items-center gap-2 md:gap-3 border border-primary/20 bg-primary shrink-0 order-2 xl:order-none">
          <BookOpen className="w-4 h-4 text-primary-foreground shrink-0" />
          <span className="text-xs font-bold text-primary-foreground/70">{game.eco}</span>
          <span className="font-bold text-xs md:text-sm truncate text-primary-foreground">{game.opening}</span>
        </div>
      )}

      <div ref={gridRef} className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_340px] gap-4 xl:gap-6 flex-1 min-h-0 overflow-y-auto overscroll-contain xl:overflow-hidden hide-scrollbar order-1 xl:order-none">

        {/* ── Left col: board + controls ── */}
        <div className="flex flex-col gap-2 md:gap-4 xl:min-h-0 xl:overflow-y-auto xl:pr-2 hide-scrollbar">

          {reviewMoves.length > 0 && !reviewing && (
            <button onClick={() => setGuided(true)}
              className="flex w-full items-center justify-center gap-2 rounded-[12px] py-2.5 text-[14px] font-extrabold text-white transition-transform active:scale-[0.99]"
              style={{ background: 'linear-gradient(180deg, #8FC25A, #81B64C)' }}>
              <Play className="h-4 w-4" fill="currentColor" /> Step-by-step review
            </button>
          )}

          {redesign && (() => {
            const youWhite = mySide !== 'b';
            const me = youWhite ? { name: game.whiteUsername, rating: game.whiteRating, avatar: whitePlayer?.avatar } : { name: game.blackUsername, rating: game.blackRating, avatar: blackPlayer?.avatar };
            const opp = youWhite ? { name: game.blackUsername, rating: game.blackRating, avatar: blackPlayer?.avatar } : { name: game.whiteUsername, rating: game.whiteRating, avatar: whitePlayer?.avatar };
            const badge = game.result === 'win' ? { t: 'Win', bg: 'rgba(46,125,50,.45)', fg: '#95C45A' } : game.result === 'loss' ? { t: 'Loss', bg: 'rgba(150,35,45,.55)', fg: '#FF6B73' } : { t: 'Draw', bg: 'rgba(255,255,255,.12)', fg: '#C9D2CF' };
            const av = (a: string | undefined, n: string, ring: string) => a
              ? <img src={a} alt={n} className="h-[34px] w-[34px] shrink-0 rounded-full object-cover" style={{ border: `2px solid ${ring}` }} />
              : <span className="grid h-[34px] w-[34px] shrink-0 place-items-center rounded-full text-[14px] font-extrabold" style={{ background: 'rgba(255,255,255,.1)', border: `2px solid ${ring}` }}>{n?.[0]?.toUpperCase()}</span>;
            return (
              <div className="order-[-5] xl:order-none flex items-center gap-2 rounded-[16px] px-3 py-2" style={{ background: RD.card, border: `1px solid ${RD.border}` }}>
                {av(me.avatar, me.name, 'rgba(255,255,255,.7)')}
                <div className="min-w-0 flex-1 leading-tight">
                  <p className="text-[10.5px]" style={{ color: RD.muted }}>You ({youWhite ? 'White' : 'Black'})</p>
                  <b className="text-[15px] font-extrabold">{me.rating}</b>
                </div>
                <span className="rounded-[7px] px-2 py-1 text-[11px] font-extrabold" style={NEUTRAL_CHIP}><span className="mr-1.5 inline-block h-1.5 w-1.5 shrink-0 rounded-full align-middle" style={{ background: badge.fg }} />{badge.t}</span>
                <div className="min-w-0 flex-1 text-right leading-tight">
                  <p className="truncate text-[10.5px]" style={{ color: RD.muted }}>{opp.name}</p>
                  <b className="text-[15px] font-extrabold">{opp.rating?.toLocaleString()}</b>
                </div>
                {av(opp.avatar, opp.name, 'rgba(255,138,100,.8)')}
              </div>
            );
          })()}

          {redesign && (
            <div className="order-[-4] xl:order-none flex items-center gap-1 rounded-[16px] p-1" style={{ background: RD.cardSolid, border: `1px solid ${RD.border}` }}>
              <div className="grid min-w-0 flex-1 grid-cols-3 gap-1">
                {([
                  ['analysis', 'Analysis'],
                  ['moments', `Moments${keyMoments.length ? ` (${keyMoments.length})` : ''}`],
                  ['report', 'Report'],
                ] as const).map(([id, label]) => {
                  const active = gtab === id;
                  return (
                    <button key={id} onClick={() => setGtab(id)} className="truncate rounded-[12px] px-1 py-2 text-[13px] font-bold transition-colors"
                      style={active ? { background: 'rgba(255,255,255,.08)', color: RD.text, boxShadow: `inset 0 0 0 1.5px ${RD.green}` } : { background: 'transparent', color: RD.muted }}>
                      {label}
                    </button>
                  );
                })}
              </div>
              {/* Flip board and Review / Re-analyze live up here, freeing a row under the board. */}
              <button onClick={() => setFlipped(f => !f)} title="Flip board" aria-label="Flip board"
                className="grid h-9 w-9 shrink-0 place-items-center rounded-[11px] transition-transform active:scale-90" style={{ background: 'rgba(255,255,255,.06)', color: RD.text }}>
                <FlipVertical2 className="h-[18px] w-[18px]" />
              </button>
              <button
                onClick={() => handleReview(reviewMoves.length > 0)}
                disabled={reviewing}
                title={reviewing ? 'Reviewing…' : reviewMoves.length > 0 ? (needsContinuationBackfill ? 'Re-analyze to add engine continuation lines' : 'Re-analyze with the latest engine') : 'Review game'}
                aria-label={reviewMoves.length > 0 ? 'Re-analyze' : 'Review game'}
                className={`grid h-9 w-9 shrink-0 place-items-center rounded-[11px] transition-transform active:scale-90 disabled:opacity-60 ${needsContinuationBackfill && !reviewing ? 'animate-pulse' : ''}`}
                style={reviewMoves.length > 0 || reviewing ? { background: 'rgba(255,255,255,.06)', color: RD.text } : { background: RD.green, color: '#FFFFFF' }}>
                {reviewing
                  ? <div className="h-4 w-4 animate-spin rounded-full border-2 border-t-transparent" style={{ borderColor: RD.green, borderTopColor: 'transparent' }} />
                  : reviewMoves.length > 0 ? <RotateCcw className="h-[17px] w-[17px]" /> : <BrainCircuit className="h-[18px] w-[18px]" />}
              </button>
            </div>
          )}

          {/* Players banner — compact on mobile, pushed below board on mobile */}
          <div className={`glass-card rounded-xl overflow-hidden order-last xl:order-none ${redesign ? 'hidden' : ''}`}>
            <div className="flex items-stretch">
              <div className="flex-1 flex items-center gap-2 px-3 py-2 md:py-3">
                {whitePlayer?.avatar
                  ? <img src={whitePlayer.avatar} alt={game.whiteUsername} className="w-7 h-7 md:w-9 md:h-9 rounded-xl md:rounded-xl object-cover border border-white/20 shrink-0" />
                  : <div className="w-7 h-7 md:w-9 md:h-9 rounded-xl md:rounded-xl bg-[#eeeed2] flex items-center justify-center shrink-0"><span className="text-[#2d2d2d] font-black text-xs md:text-sm">{game.whiteUsername[0]?.toUpperCase()}</span></div>
                }
                <div className="min-w-0">
                  <p className="font-black text-xs md:text-sm truncate leading-tight">{game.whiteUsername}</p>
                  <p className="text-primary text-[10px] md:text-xs font-bold">{game.whiteRating}</p>
                </div>
              </div>
              <div className="flex flex-col items-center justify-center px-2 md:px-3 border-x border-white/5 shrink-0">
                <span className={`px-2 py-0.5 md:px-2.5 md:py-1 rounded-xl text-[10px] md:text-[10px] font-black uppercase tracking-[0.18em] border
                  ${game.result === 'win'  ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30' :
                    game.result === 'loss' ? 'bg-rose-500/15 text-rose-400 border-rose-500/30' :
                                             'bg-slate-500/15 text-slate-400 border-slate-500/30'}`}>
                  {game.result === 'win' ? 'Win' : game.result === 'loss' ? 'Loss' : 'Draw'}
                </span>
              </div>
              <div className="flex-1 flex items-center gap-2 px-3 py-2 md:py-3 justify-end">
                <div className="min-w-0 text-right">
                  <p className="font-black text-xs md:text-sm truncate leading-tight">{game.blackUsername}</p>
                  <p className="text-primary text-[10px] md:text-xs font-bold">{game.blackRating}</p>
                </div>
                {blackPlayer?.avatar
                  ? <img src={blackPlayer.avatar} alt={game.blackUsername} className="w-7 h-7 md:w-9 md:h-9 rounded-xl md:rounded-xl object-cover border border-white/20 shrink-0" />
                  : <div className="w-7 h-7 md:w-9 md:h-9 rounded-xl md:rounded-xl bg-[#2d2d2d] border border-white/20 flex items-center justify-center shrink-0"><span className="text-[#eeeed2] font-black text-xs md:text-sm">{game.blackUsername[0]?.toUpperCase()}</span></div>
                }
              </div>
            </div>
          </div>

          {/* Chess board — capped on mobile so the AI coach card fits below.
              Size stays the same regardless of move quality so the board doesn't jump as you click through moves.
              We always reserve a fixed-height slot above the board for the
              MistakeFixView tab toggle ("Played | Engine line") so the board
              doesn't shift up/down when navigating between bad and good moves. */}
          <div
            ref={boardAnchorRef}
            className={`scroll-mt-16 mx-auto w-full ${redesign ? '[--bw:100vw] md:[--bw:calc(100dvh-290px)]' : 'max-w-[min(100%,52dvh)] md:max-w-[min(100%,55dvh)] xl:max-w-none'} order-[-3] xl:order-none`}
            // Phones reserve room under the board for the coach card; on
            // desktop the move list and coach sit beside it, so the board only
            // gives up room for the header and the controls row (was the phone
            // formula everywhere, which shrank it to ~220px on laptop screens).
            style={redesign ? { maxWidth: 'min(100%, max(260px, var(--bw)))' } : undefined}
          >
            {(() => {
              // Every move goes through MistakeFixView so the board is the same
              // component instance throughout (switching between two different
              // layouts rebuilt it, which flashed an empty board). Mistakes get
              // the "your move / engine line" tabs; other moves are "plain".
              const bad = isBad && currentReview && currentMove > 0 && !practiceMode;
              const prevFen = currentMove <= 1 ? gameStartFen : (moves[currentMove - 2]?.fen ?? gameStartFen);
              const playedSan = moves[currentMove - 1]?.san ?? null;
              const playedMove = playedSan && lastMove
                ? { san: playedSan, from: lastMove.from, to: lastMove.to }
                : null;
              return (
                <MistakeFixView
                  playedEvalCp={evalAfter(currentMove)}
                  engineEvalCp={evalAfter(currentMove - 1)}
                  stripClassName={redesign ? 'hidden md:block' : ''}
                  prevFen={bad ? prevFen : currentFen}
                  playedMove={bad ? playedMove : null}
                  betterMoveText={bad ? currentReview!.betterMove : null}
                  bestLineSan={bad ? (currentReview!.bestLineSan ?? []) : []}
                  classification={currentReview?.classification ?? 'best'}
                  flipped={flipped}
                  slide={bad ? mistakeSlide : 0}
                  onSlideChange={setMistakeSlide}
                  engineStep={bad ? engineStep : 0}
                  plain={bad ? null : {
                    fen: currentFen,
                    lastMove,
                    quality: currentReview?.classification ?? null,
                    label: currentMove === 0 ? 'Start position' : currentReview ? currentReview.classification.replace('_', ' ') : 'Your move',
                    san: currentMove > 0 ? (moves[currentMove - 1]?.san ?? null) : null,
                    evalCp: practiceMode ? null : evalAfter(currentMove),
                    practiceMode,
                    expectedMoveSan: practiceMode ? bestMoveSan : null,
                    onMovePlayed: handleMovePlayed,
                  }}
                />
              );
            })()}
          </div>

          {/* Playback controls */}
          <div
            className={redesign ? 'order-[-2] xl:order-none relative z-20 flex w-full flex-col-reverse gap-2 pt-0.5' : 'glass-card rounded-xl px-1.5 py-1.5 md:p-3 flex items-center justify-between order-[-2] xl:order-none'}
            style={undefined}
          >
            <MoveNavigationBar
              variant={redesign ? 'redesign' : undefined}
              isPlaying={isPlaying}
              onFirst={() => { setCurrentMove(0); setIsPlaying(false); }}
              onPrev={() => {
                if (isBad && mistakeSlide === 1 && (currentReview?.bestLineSan?.length ?? 0) > 1 && engineStep > 0) {
                  setEngineStep(s => Math.max(0, s - 1));
                } else {
                  setCurrentMove(p => Math.max(0, p - 1));
                }
              }}
              onPlayPause={() => setIsPlaying(p => !p)}
              onNext={() => {
                const lineLen = currentReview?.bestLineSan?.length ?? 0;
                if (isBad && mistakeSlide === 1 && lineLen > 1 && engineStep < lineLen - 1) {
                  setEngineStep(s => Math.min(lineLen - 1, s + 1));
                } else {
                  setCurrentMove(p => Math.min(maxMoves, p + 1));
                }
              }}
              onLast={() => { setCurrentMove(maxMoves); setIsPlaying(false); }}
              canGoBack={(isBad && mistakeSlide === 1 && (currentReview?.bestLineSan?.length ?? 0) > 1) ? engineStep > 0 : currentMove > 0}
              canGoForward={(() => {
                const lineLen = currentReview?.bestLineSan?.length ?? 0;
                return (isBad && mistakeSlide === 1 && lineLen > 1) ? engineStep < lineLen - 1 : currentMove < maxMoves;
              })()}
            />

            <div className={`flex items-center gap-0.5 md:gap-2 ${redesign ? 'hidden' : ''}`}>
              <span className={redesign ? 'mr-auto text-[13px] font-semibold' : 'text-[10px] md:text-xs text-muted-foreground font-mono'} style={redesign ? { color: RD.muted } : undefined}>{redesign ? `Move ${Math.ceil(currentMove / 2)} / ${Math.ceil(maxMoves / 2)}` : `${Math.ceil(currentMove / 2)}/${Math.ceil(maxMoves / 2)}`}</span>

              <button onClick={() => setFlipped(f => !f)} title="Flip board"
                className="p-2.5 md:p-2.5 rounded-xl bg-secondary hover:bg-primary/20 hover:text-primary transition-colors active:scale-90">
                <FlipVertical2 className="w-5 h-5 md:w-4 md:h-4" />
              </button>


              <button
                onClick={() => handleReview(false)}
                disabled={reviewing || reviewMoves.length > 0}
                className={`p-2.5 md:px-3 md:py-2 rounded-xl text-xs font-bold transition-colors border flex items-center gap-1 md:gap-1.5 active:scale-90
                  ${reviewMoves.length > 0
                    ? 'bg-primary/30 text-primary-foreground border-primary/60'
                    : 'bg-secondary border-border hover:border-primary/40 hover:text-primary disabled:opacity-50'}`}>
                {reviewing
                  ? <div className="w-5 h-5 md:w-3.5 md:h-3.5 border-2 border-primary border-t-transparent rounded-full animate-spin" />
                  : reviewMoves.length > 0
                  ? <Sparkles className="w-5 h-5 md:w-3.5 md:h-3.5" />
                  : <BrainCircuit className="w-5 h-5 md:w-3.5 md:h-3.5" />}
                <span className="hidden md:inline">
                  {reviewing ? 'Reviewing…' : reviewMoves.length > 0 ? 'Reviewed' : 'Review Game'}
                </span>
              </button>
              {reviewMoves.length > 0 && !reviewing && (
                <button
                  onClick={() => handleReview(true)}
                  className={`p-2.5 md:px-3 md:py-2 rounded-xl text-xs font-bold transition-colors border flex items-center gap-1 md:gap-1.5 active:scale-90
                    ${needsContinuationBackfill
                      ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40 hover:bg-emerald-500/25 animate-pulse'
                      : 'bg-secondary border-border hover:border-primary/40 hover:text-primary'}`}
                  title={needsContinuationBackfill
                    ? 'This review is missing engine continuation lines. Click to re-analyze.'
                    : 'Re-analyze this game with the latest engine'}>
                  <RotateCcw className="w-5 h-5 md:w-3.5 md:h-3.5" />
                  <span className="hidden md:inline">Re-analyze</span>
                </button>
              )}
            </div>
          </div>

          {needsContinuationBackfill && !reviewing && (
            <div className="mt-2 rounded-xl border border-emerald-500/30 bg-emerald-500/[0.07] px-3 py-2 flex items-start gap-2">
              <Sparkles className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <div className="flex-1 text-xs text-emerald-100/90 leading-snug">
                <span className="font-semibold text-emerald-300">New: Engine continuations.</span>{' '}
                This review predates engine continuation lines. Re-analyze to see the next several best moves after each mistake.
              </div>
              <button
                onClick={() => handleReview(true)}
                className="shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 border border-emerald-500/40 active:scale-95">
                Re-analyze
              </button>
            </div>
          )}

          {redesign && reviewMoves.length > 0 && (
            <div className="order-1 xl:order-none">
              <MoveTimeline moves={reviewMoves} current={currentMove} onSelect={(ply) => setCurrentMove(ply)} />
            </div>
          )}

          <div
            ref={coachSlotRef}
            className={redesign ? (gtab !== 'analysis' ? 'hidden' : 'order-[-2] xl:order-none min-h-[116px] shrink-0 overflow-y-auto rounded-[16px] xl:h-auto xl:overflow-visible') : 'contents'}
          >
            {redesign && currentMove === 0 && reviewMoves.length > 0 && (
              <p className="px-1 pt-1 text-[13px] leading-snug" style={{ color: RD.muted }}>Step through the game with the buttons below. The coach explains each move here.</p>
            )}
            {/* Reviewing: the progress sits here too, above the move buttons, so the
                sticky controls never cover it. */}
            {redesign && reviewing && (() => {
              const pct = reviewProgress && reviewProgress.total > 0 ? Math.round((reviewProgress.done / reviewProgress.total) * 100) : 0;
              return (
                <div className="flex h-full flex-col justify-center gap-2.5 rounded-[16px] px-4 py-3" style={{ background: RD.card, border: `1px solid ${RD.border}` }}>
                  <div className="flex items-center gap-3">
                    <div className="h-5 w-5 shrink-0 animate-spin rounded-full border-2 border-t-transparent" style={{ borderColor: RD.green, borderTopColor: 'transparent' }} />
                    <div className="min-w-0 flex-1">
                      <p className="text-[14px] font-extrabold leading-tight" style={{ color: RD.text }}>Reviewing game…</p>
                      <p className="mt-0.5 truncate text-[12px]" style={{ color: RD.muted }}>
                        {reviewProgress ? `Analyzing move ${Math.ceil(reviewProgress.done / 2)} of ${Math.ceil(reviewProgress.total / 2)}` : 'Starting engine analysis…'}
                      </p>
                    </div>
                    {reviewProgress && <span className="shrink-0 text-[12px] font-bold tabular-nums" style={{ color: RD.text }}>{pct}%</span>}
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full" style={{ background: 'rgba(255,255,255,.08)' }}>
                    <div className="h-full rounded-full transition-all duration-500" style={{ width: reviewProgress && reviewProgress.total > 0 ? `${pct}%` : '5%', background: RD.green }} />
                  </div>
                </div>
              );
            })()}
            {/* Not reviewed yet: the call to action sits here, between the board and
                the move buttons, instead of under the buttons (where they covered it). */}
            {redesign && reviewMoves.length === 0 && !reviewing && (
              <div className="flex h-full items-center gap-3 rounded-[16px] px-4 py-3" style={{ background: RD.card, border: `1px solid ${RD.border}` }}>
                <BrainCircuit className="h-6 w-6 shrink-0" style={{ color: RD.green }} />
                <div className="min-w-0 flex-1">
                  <p className="text-[14px] font-extrabold leading-tight" style={{ color: RD.text }}>Review this game with the coach</p>
                  <p className="mt-0.5 text-[12px] leading-snug" style={{ color: RD.muted }}>Every move graded and explained, with better alternatives.</p>
                </div>
                <button onClick={() => handleReview(false)} className="flex shrink-0 items-center gap-1.5 rounded-[12px] px-3.5 py-2.5 text-[13px] font-extrabold" style={{ background: RD.green, color: '#FFFFFF' }}>
                  <Sparkles className="h-4 w-4" /> Review
                </button>
              </div>
            )}
          {/* Per-move analysis panel — positioned right below controls for easy follow-along */}
          {currentMove > 0 && reviewMoves.length > 0 && (() => {
            const move = moves[currentMove - 1];
            const titleNode = (
              <span className="flex items-center gap-1.5">
                {cfg && <span className={`font-bold ${cfg.color.split(' ')[0]}`}>{cfg.full}</span>}
                {cfg && <span className="text-muted-foreground/50">·</span>}
                <span className="font-mono text-foreground/80">{move?.san}</span>
                {cfg && (
                  <span className={`ml-1 text-[10px] font-bold px-1.5 py-0.5 rounded border ${cfg.color}`}>
                    {cfg.badge}
                  </span>
                )}
              </span>
            );
            return (
              // Same neutral frame on every move (the move quality is in the title), so
              // nothing around the board changes colour as you step through the game.
              <AICoachCard tone="neutral" name="Coach" badge="Coach" title={titleNode} className="order-[-1] xl:order-none">
                {currentReview ? (
                  <>
                    <div className="flex items-start justify-between gap-2">
                      <p className="flex-1">{currentReview.explanation}</p>
                    </div>

                      {/* Pros & Cons — clean inline list, no boxed containers */}
                      {(currentReview.pros?.length > 0 || currentReview.cons?.length > 0) && (
                        <ul className="pt-1 space-y-1">
                          {currentReview.pros?.map((p, i) => (
                            <li key={`pro-${i}`} className="text-xs text-foreground/85 leading-snug flex items-start gap-2">
                              <span className="text-emerald-400 shrink-0 mt-0.5 font-bold">+</span>
                              <span>{p}</span>
                            </li>
                          ))}
                          {currentReview.cons?.map((c, i) => (
                            <li key={`con-${i}`} className="text-xs text-foreground/85 leading-snug flex items-start gap-2">
                              <span className="text-rose-400 shrink-0 mt-0.5 font-bold">−</span>
                              <span>{c}</span>
                            </li>
                          ))}
                        </ul>
                      )}

                      {/* Better move suggestion */}
                      {isBad && currentReview.betterMove && (
                        <div className="flex items-start gap-2.5 rounded-xl bg-amber-500/20 border border-amber-500/45 px-3 py-2.5">
                          <Lightbulb className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                          <div className="text-xs">
                            <span className="text-amber-400 font-bold text-[11px] uppercase tracking-wide block mb-0.5">Better move</span>
                            <span className="text-foreground/80 leading-relaxed">{currentReview.betterMove}</span>
                          </div>
                        </div>
                      )}
                  </>
                ) : (
                  <p className="text-sm text-muted-foreground italic py-1">This move wasn't included in the review.</p>
                )}

                <TablebaseBadge fen={currentFen} className="mb-1.5" />
                {currentFen && (
                  <button
                    onClick={() => {
                      const isBlack = mySide === 'b';
                      const opponentRating = game
                        ? (isBlack ? game.whiteRating : game.blackRating) || 1200
                        : 1200;
                      const playerColor = isBlack ? 'b' : 'w';
                      const prevFen = currentMove <= 1 ? gameStartFen : (moves[currentMove - 2]?.fen ?? currentFen);
                      navigate(`/practice?fen=${encodeURIComponent(prevFen)}&rating=${opponentRating}&color=${playerColor}`);
                    }}
                    className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-black transition-all active:scale-95 mt-1"
                    style={{ background: 'linear-gradient(180deg, #a8d876 0%, #81b64c 55%, #5f8f36 100%)', color: '#fff', boxShadow: '0 3px 0 #4a7028, 0 6px 12px rgba(0,0,0,0.3)' }}
                  >
                    <Swords className="w-4 h-4" />
                    Jump in from here
                  </button>
                )}
              </AICoachCard>
            );
          })()}

          {/* Stockfish-only review (free plan): one slim line under the coach,
              not a popup. Pro members whose review predates their upgrade can
              add the AI coach in place. */}
          {isSubscriptionLoaded && reviewMoves.length > 0 && reviewAi === false && !reviewing && (
            <div className={redesign ? (gtab !== 'analysis' ? 'hidden' : 'order-[-1] xl:order-none') : ''}>
              {isPremium ? (
                <button onClick={() => handleReview(true)}
                  className="flex w-full items-center gap-3 rounded-[14px] px-3.5 py-3 text-left"
                  style={{ background: 'rgba(255,255,255,.06)', border: '1px solid rgba(255,255,255,.10)' }}>
                  <Sparkles className="h-4 w-4 shrink-0" style={{ color: '#81B64C' }} />
                  <span className="flex-1 text-[13px] font-bold">This game was reviewed before you went Pro. Add the AI coach's explanations.</span>
                  <span className="text-[12.5px] font-extrabold" style={{ color: '#81B64C' }}>Add</span>
                </button>
              ) : (
                <ProUpsell compact title="Stockfish review" text="Get your coach's plain-English explanation for every move and a summary of the game." />
              )}
            </div>
          )}

          {/* Review loading — enhanced engagement */}
          {reviewing && (() => {
            const totalMoves = moves.length;
            const progressPct = reviewProgress && reviewProgress.total > 0 ? Math.round((reviewProgress.done / reviewProgress.total) * 100) : 0;
            const currentAnalysisMove = reviewProgress ? Math.min(reviewProgress.done, totalMoves - 1) : 0;
            const currentSan = moves[currentAnalysisMove]?.san ?? '';
            const getPhase = (idx: number) => {
              if (totalMoves === 0) return 'Opening';
              const pct = idx / totalMoves;
              if (pct < 0.25) return 'Opening';
              if (pct < 0.7) return 'Middlegame';
              return 'Endgame';
            };
            const phase = reviewProgress ? getPhase(reviewProgress.done) : 'Opening';
            const narrativeMsg = !reviewProgress
              ? 'Starting engine analysis…'
              : reviewProgress.total > 0 && reviewProgress.done >= reviewProgress.total
                ? 'Stockfish is done. Your coach is writing the notes…'
              : phase === 'Opening' && game.opening
                ? `Analyzing ${game.opening}… move ${currentSan}`
                : `${phase} · analyzing move ${Math.ceil(reviewProgress.done / 2)} of ${Math.ceil(reviewProgress.total / 2)}${currentSan ? ` (${currentSan})` : ''}`;

            const playerRating = mySide === 'b' ? game.blackRating : game.whiteRating;

            return (
              <div className="space-y-3">
                {!redesign && <div className="glass-card rounded-xl px-4 py-4 border border-primary/30 bg-primary flex flex-col gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-5 h-5 border-2 border-primary border-t-transparent rounded-full animate-spin shrink-0" />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-bold text-primary">Reviewing game…</p>
                      <AnimatePresence mode="wait">
                        <motion.p
                          key={narrativeMsg}
                          initial={{ opacity: 0 }}
                          animate={{ opacity: 1 }}
                          exit={{ opacity: 0 }}
                          transition={{ duration: 0.3 }}
                          className="text-xs text-muted-foreground mt-0.5 truncate"
                        >
                          {narrativeMsg}
                        </motion.p>
                      </AnimatePresence>
                    </div>
                    {reviewProgress && (
                      <span className="ml-auto text-xs font-mono text-primary/80 shrink-0">
                        {progressPct}%
                      </span>
                    )}
                  </div>
                  <div className="h-1.5 rounded-full bg-white/5 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-primary/60 transition-all duration-500"
                      style={{ width: reviewProgress && reviewProgress.total > 0 ? `${progressPct}%` : '5%' }}
                    />
                  </div>
                </div>}

                {/* Pre-analysis teaser stats */}
                {(() => {
                  const fullMoves = Math.ceil(totalMoves / 2);
                  const estMinutes = Math.round(totalMoves * 0.5);
                  const estDuration = estMinutes < 60 ? `~${estMinutes} min` : `~${Math.floor(estMinutes / 60)}h ${estMinutes % 60}m`;

                  const extractTimeControl = () => {
                    if (!game.pgn) return null;
                    const tcMatch = game.pgn.match(/\[TimeControl\s+"([^"]+)"\]/);
                    if (!tcMatch) return null;
                    const raw = tcMatch[1];
                    if (raw.includes('+')) {
                      const [base, inc] = raw.split('+');
                      const mins = Math.floor(parseInt(base) / 60);
                      return `${mins}+${inc}`;
                    }
                    const secs = parseInt(raw);
                    if (!isNaN(secs)) return `${Math.floor(secs / 60)} min`;
                    return raw;
                  };

                  const getMaterialBalance = () => {
                    const lastFen = totalMoves > 0 ? (moves[totalMoves - 1]?.fen || '') : (game.startFen || '');
                    if (!lastFen) return null;
                    const pieces = lastFen.split(' ')[0] || '';
                    const vals: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9 };
                    let white = 0, black = 0;
                    for (const ch of pieces) {
                      const lower = ch.toLowerCase();
                      if (vals[lower]) {
                        if (ch === ch.toUpperCase()) white += vals[lower];
                        else black += vals[lower];
                      }
                    }
                    const diff = white - black;
                    if (diff === 0) return 'Even';
                    return diff > 0 ? `White +${diff}` : `Black +${Math.abs(diff)}`;
                  };

                  const tc = extractTimeControl();
                  const material = getMaterialBalance();

                  return (
                    <div className="glass-card rounded-xl px-4 py-3 border border-white/10">
                      <p className="text-[11px] font-bold text-white/30 uppercase tracking-wider mb-2">Game at a glance</p>
                      <div className="grid grid-cols-3 sm:grid-cols-4 gap-x-4 gap-y-2">
                        <div>
                          <p className="text-[10px] text-white/30">Moves</p>
                          <p className="text-sm font-bold text-white">{fullMoves}</p>
                        </div>
                        {tc && (
                          <div>
                            <p className="text-[10px] text-white/30">Time Control</p>
                            <p className="text-sm font-bold text-white">{tc}</p>
                          </div>
                        )}
                        <div>
                          <p className="text-[10px] text-white/30">Est. Duration</p>
                          <p className="text-sm font-bold text-white">{estDuration}</p>
                        </div>
                        <div>
                          <p className="text-[10px] text-white/30">Result</p>
                          <p className={`text-sm font-bold ${game.result === 'win' ? 'text-emerald-400' : game.result === 'loss' ? 'text-rose-400' : 'text-white/60'}`}>
                            {game.result === 'win' ? 'Win' : game.result === 'loss' ? 'Loss' : 'Draw'}
                          </p>
                        </div>
                        {game.opening && (
                          <div className="col-span-2">
                            <p className="text-[10px] text-white/30">Opening</p>
                            <p className="text-sm font-bold text-white truncate">{game.eco ? `${game.eco} ` : ''}{game.opening}</p>
                          </div>
                        )}
                        <div>
                          <p className="text-[10px] text-white/30">Ratings</p>
                          <p className="text-sm font-bold text-white">
                            {game.whiteRating || '?'} vs {game.blackRating || '?'}
                          </p>
                        </div>
                        {material && (
                          <div>
                            <p className="text-[10px] text-white/30">Final Material</p>
                            <p className="text-sm font-bold text-white">{material}</p>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })()}

                <WaitTipCarousel rating={playerRating} />

                {/* AI Mini-Game */}
                <div className="glass-card rounded-xl p-3 border border-white/10">
                  <div className="flex items-center gap-2 mb-2">
                    <Swords className="w-3.5 h-3.5 text-primary/60" />
                    <span className="text-[11px] font-bold text-white/30 uppercase tracking-wider">
                      Play while you wait
                    </span>
                  </div>
                  <SandboxBoard playerRating={playerRating ?? 800} />
                </div>
              </div>
            );
          })()}

          {/* Review error */}
          {reviewError && (
            <div className="glass-card rounded-xl px-4 py-3 border border-rose-500/50 bg-rose-500/20 text-sm text-rose-300 font-medium flex items-center justify-between gap-3">
              <span>{reviewError}</span>
              <button onClick={() => { setReviewError(null); handleReview(true); }}
                className="text-xs font-bold underline underline-offset-2 hover:no-underline">Retry</button>
            </div>
          )}

          {/* Practice mode hint */}
          {practiceMode && (
            <div className="glass-card rounded-xl px-4 py-3 border border-emerald-500/30 bg-emerald-500/5 text-sm text-emerald-300 flex items-center gap-2">
              {fetchingBest
                ? <><div className="w-3.5 h-3.5 border-2 border-emerald-400 border-t-transparent rounded-full animate-spin shrink-0" />
                    <span>Finding engine's best move…</span></>
                : bestMoveSan
                ? <><Cpu className="w-4 h-4 shrink-0" />
                    <span><strong>Practice Mode</strong> — Engine target: <span className="font-mono font-bold text-white">{bestMoveSan}</span></span></>
                : <><Zap className="w-4 h-4 shrink-0" />
                    <span><strong>Practice Mode</strong> — Drag or click a piece to try any legal move.</span></>}
            </div>
          )}

          {/* Start position prompt / Review Game CTA */}
          {!redesign && currentMove === 0 && reviewMoves.length === 0 && !reviewing && (
            <div className="glass-card rounded-xl px-4 py-4 border border-primary/20 bg-primary flex flex-col sm:flex-row items-start sm:items-center gap-3 justify-between">
              <div className="flex items-start gap-3">
                <BrainCircuit className="w-5 h-5 text-primary-foreground shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-bold text-primary-foreground">Review this game with the coach</p>
                  <p className="text-xs text-primary-foreground/70 mt-0.5">Get instant analysis for every move — classifications, explanations, and better alternatives.</p>
                </div>
              </div>
              <button
                onClick={() => handleReview(false)}
                className="shrink-0 flex items-center gap-2 px-4 py-2 rounded-xl bg-secondary text-foreground text-sm font-bold hover:bg-secondary/80 transition-colors shadow-lg">
                <Sparkles className="w-4 h-4" />
                Review Game
              </button>
            </div>
          )}

          {/* Coach notes */}
          {game.analysisNotes && currentMove === 0 && (
            <AICoachCard tone="neutral" name="Coach" badge="NOTES" title="Game overview">
              <p>{game.analysisNotes}</p>
            </AICoachCard>
          )}

          </div>

          {redesign && gtab === 'moments' && (
            <div className="order-[-1] xl:order-none rounded-[18px] overflow-hidden" style={{ background: RD.card, border: `1px solid ${RD.border}` }}>
              {reviewMoves.length === 0 ? (
                <div className="px-5 py-8 text-center">
                  <p className="text-[14px] font-bold" style={{ color: RD.text }}>No review yet</p>
                  <p className="mt-1 text-[12.5px]" style={{ color: RD.muted }}>Review this game to see your turning points.</p>
                  <button onClick={() => handleReview(false)} disabled={reviewing} className="mt-3 rounded-[11px] px-4 py-2.5 text-[13px] font-extrabold disabled:opacity-60" style={{ background: RD.green, color: '#FFFFFF' }}>
                    {reviewing ? 'Reviewing…' : 'Review this game'}
                  </button>
                </div>
              ) : keyMoments.length === 0 ? (
                <p className="px-5 py-8 text-center text-[13px]" style={{ color: RD.muted }}>No standout moments in this game.</p>
              ) : (
                keyMoments.map((m, i) => {
                  const tone = MOMENT_STYLE[m.classification] ?? MOMENT_STYLE.inaccuracy;
                  const num = Math.floor(m.moveIndex / 2) + 1;
                  return (
                    <button
                      key={m.moveIndex}
                      onClick={() => jumpToPly(m.moveIndex + 1)}
                      className="flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-white/[0.03]"
                      style={{ borderTop: i ? `1px solid ${RD.border}` : undefined }}
                    >
                      <span className="mt-0.5 w-[74px] shrink-0 rounded-md px-1.5 py-1 text-center text-[10.5px] font-extrabold" style={NEUTRAL_CHIP}><span className="mr-1.5 inline-block h-1.5 w-1.5 shrink-0 rounded-full align-middle" style={{ background: tone.fg }} />{tone.label}</span>
                      <span className="min-w-0 flex-1">
                        <b className="block text-[14px] font-bold">{num}{m.color === 'white' ? '.' : '...'} {m.san}</b>
                        {m.betterMove && ['blunder', 'mistake', 'missed_win', 'inaccuracy'].includes(m.classification) && (
                          <span className="block text-[12px]" style={{ color: RD.green }}>Better: {m.betterMove}</span>
                        )}
                        {m.explanation && <span className="mt-0.5 line-clamp-2 block text-[12px]" style={{ color: RD.muted }}>{m.explanation}</span>}
                      </span>
                      <ChevronRight className="mt-1 h-4 w-4 shrink-0" style={{ color: RD.muted }} />
                    </button>
                  );
                })
              )}
            </div>
          )}

          {redesign && gtab === 'report' && reviewMoves.length === 0 && (
            <div className="order-[-1] xl:order-none rounded-[18px] px-5 py-8 text-center" style={{ background: RD.card, border: `1px solid ${RD.border}` }}>
              <p className="text-[14px] font-bold" style={{ color: RD.text }}>No report yet</p>
              <p className="mt-1 text-[12.5px]" style={{ color: RD.muted }}>Review this game to get your accuracy, rating and summary.</p>
              <button onClick={() => handleReview(false)} disabled={reviewing} className="mt-3 rounded-[11px] px-4 py-2.5 text-[13px] font-extrabold disabled:opacity-60" style={{ background: RD.green, color: '#FFFFFF' }}>
                {reviewing ? 'Reviewing…' : 'Review this game'}
              </button>
            </div>
          )}

          <div className={redesign && gtab !== 'report' ? 'hidden' : 'contents'}>
          {redesign && game.opening && (
            <div className="order-[-1] xl:order-none flex items-center gap-2.5 rounded-[14px] px-4 py-2.5" style={{ background: RD.card, border: `1px solid ${RD.border}` }}>
              <BookOpen className="h-4 w-4 shrink-0" style={{ color: RD.green }} />
              {game.eco && <span className="text-[12px] font-bold" style={{ color: RD.muted }}>{game.eco}</span>}
              <span className="truncate text-[13.5px] font-bold" style={{ color: RD.text }}>{game.opening}</span>
            </div>
          )}
          {/* Game Rating Panel — shown after review completes */}
          {reviewMoves.length > 0 && (
            <GameRatingPanel
              reviewMoves={reviewMoves}
              game={game}
              whiteAvatar={whitePlayer?.avatar}
              blackAvatar={blackPlayer?.avatar}
              serverAccuracy={gameAccuracy}
            />
          )}

          {isSubscriptionLoaded && !isPremium && reviewMoves.length > 0 && reviewAi === false && (
            <ProUpsell
              title="See why the game was won or lost"
              text="This report is from Stockfish. Pro adds your coach on every game you review."
              perks={['A plain-English explanation for every move', 'A game summary: key mistakes, strengths and what to work on', 'Courses built from these mistakes']}
            />
          )}

          {/* AI Game Summary — shown after review completes */}
          {gameSummary && reviewMoves.length > 0 && (
            <div className="overflow-hidden rounded-[16px]" style={{ background: RD.card, border: `1px solid ${RD.border}` }}>
              <div className="flex items-center gap-2.5 px-4 pt-4">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[10px]" style={{ background: 'rgba(129,182,76,.16)' }}>
                  <BrainCircuit className="h-4 w-4" style={{ color: RD.green }} />
                </span>
                <span className="text-[15px] font-extrabold" style={{ color: RD.text }}>Coach's summary</span>
              </div>
              <div className="space-y-5 p-4">
                <p className="text-[14px] leading-relaxed" style={{ color: 'rgba(245,247,246,.86)' }}>{gameSummary.overview}</p>

                {gameSummary.keyMistakes.length > 0 && (
                  <div className="space-y-2.5">
                    <h4 className="flex items-center gap-2 text-[11px] font-black uppercase tracking-[0.14em]" style={{ color: RD.muted }}>
                      <span className="h-1.5 w-1.5 rounded-full" style={{ background: RD.red }} /> Key mistakes
                    </h4>
                    {gameSummary.keyMistakes.map((km, i) => (
                      <button key={i} onClick={() => jumpToPly(keyMistakePly(km))}
                        className="block w-full rounded-[14px] p-3 text-left transition-transform active:scale-[0.99]"
                        style={{ background: RD.cardLight, border: `1px solid ${RD.border}` }}>
                        <div className="flex items-start gap-2.5">
                          <span className="shrink-0 rounded-[8px] px-2 py-1 text-[12.5px] font-extrabold" style={{ background: 'rgba(255,80,88,.14)', color: '#FF7A80' }}>{km.move}</span>
                          <p className="pt-0.5 text-[13px] font-semibold leading-snug" style={{ color: RD.text }}>{km.whatWentWrong}</p>
                        </div>
                        <div className="mt-2.5 space-y-2 pl-0.5">
                          <div className="flex items-start gap-2">
                            <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" style={{ color: RD.green }} strokeWidth={3} />
                            <p className="text-[13px] leading-snug" style={{ color: 'rgba(245,247,246,.82)' }}>{km.whatYouShouldHaveDone}</p>
                          </div>
                          <div className="flex items-start gap-2">
                            <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0" style={{ color: RD.gold }} />
                            <p className="text-[12.5px] leading-snug" style={{ color: RD.muted }}>{km.tip}</p>
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}

                {gameSummary.strengths.length > 0 && (
                  <div className="space-y-2">
                    <h4 className="flex items-center gap-2 text-[11px] font-black uppercase tracking-[0.14em]" style={{ color: RD.muted }}>
                      <span className="h-1.5 w-1.5 rounded-full" style={{ background: RD.green }} /> What you did well
                    </h4>
                    <ul className="space-y-1.5">
                      {gameSummary.strengths.map((s, i) => (
                        <li key={i} className="flex items-start gap-2.5 rounded-[12px] px-3 py-2.5 text-[13px] leading-snug" style={{ background: 'rgba(129,182,76,.08)', color: RD.text }}>
                          <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" style={{ color: RD.green }} strokeWidth={3} />
                          {s}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {gameSummary.improvementAreas.length > 0 && (
                  <div className="space-y-2">
                    <h4 className="flex items-center gap-2 text-[11px] font-black uppercase tracking-[0.14em]" style={{ color: RD.muted }}>
                      <span className="h-1.5 w-1.5 rounded-full" style={{ background: RD.gold }} /> Areas to improve
                    </h4>
                    <ul className="space-y-1.5">
                      {gameSummary.improvementAreas.map((a, i) => (
                        <li key={i} className="flex items-start gap-2.5 rounded-[12px] px-3 py-2.5 text-[13px] leading-snug" style={{ background: 'rgba(232,180,71,.08)', color: RD.text }}>
                          <Target className="mt-0.5 h-3.5 w-3.5 shrink-0" style={{ color: RD.gold }} />
                          {a}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>
          )}
          </div>
        </div>

        {/* ── Right col: move list ── */}
        <div className="glass-card rounded-xl flex flex-col xl:h-full xl:min-h-0">
          <div className="p-4 border-b border-white/5 flex items-center justify-between shrink-0">
            <h3 className="font-bold text-sm">Move List</h3>
            <div className="flex items-center gap-2">
              {reviewMoves.length > 0 && (
                <span className="text-[10px] text-primary-foreground font-bold px-2 py-0.5 bg-primary rounded-full">
                  {reviewMoves.filter(m => ['blunder', 'mistake', 'inaccuracy', 'missed_win'].includes(m.classification)).length} errors
                </span>
              )}
              <Clock className="w-3.5 h-3.5 text-muted-foreground" />
            </div>
          </div>

          <div ref={moveListRef} className="flex-1 xl:overflow-y-auto xl:overscroll-contain p-2 hide-scrollbar">
            {/* Starting position */}
            <div
              onClick={() => { setCurrentMove(0); setPracticeMode(false); }}
              className={`px-3 py-1.5 rounded-xl text-xs cursor-pointer transition-colors mb-1
                ${currentMove === 0 ? 'bg-primary/20 text-primary-foreground font-bold' : 'hover:bg-white/5 text-muted-foreground'}`}
            >
              Start
            </div>

            {Array.from({ length: Math.ceil(maxMoves / 2) }).map((_, i) => {
              const wi = i * 2;
              const bi = i * 2 + 1;
              const wm = moves[wi];
              const bm = moves[bi];
              const wClass = reviewMoves.find(r => r.moveIndex === wi)?.classification ?? null;
              const bClass = reviewMoves.find(r => r.moveIndex === bi)?.classification ?? null;

              const MoveBtn = ({
                moveIndex,
                move,
                cls,
              }: {
                moveIndex: number;
                move: typeof wm;
                cls: Classification | null;
              }) => {
                if (!move) return <div className="flex-1" />;
                const isActive = currentMove === moveIndex + 1;
                return (
                  <button
                    ref={isActive ? activeRowRef : null}
                    onClick={() => { setCurrentMove(moveIndex + 1); setPracticeMode(false); }}
                    className={`flex-1 flex items-center gap-1 py-1.5 px-2 rounded-xl font-mono text-xs text-left transition-colors
                      ${isActive ? 'bg-primary text-primary-foreground font-bold' : 'hover:bg-white/5'}`}
                  >
                    <span className="truncate">{move.san}</span>
                    {cls ? (
                      <span className={`text-[9px] font-bold shrink-0 px-1 py-0.5 rounded border ${CLASS_CFG[cls].color}`}>
                        {CLASS_CFG[cls].badge}
                      </span>
                    ) : move.clockSeconds != null ? (
                      <span className="text-[9px] text-muted-foreground/50 shrink-0 ml-auto">
                        {formatClock(move.clockSeconds)}
                      </span>
                    ) : null}
                  </button>
                );
              };

              return (
                <div key={i} className={`flex items-center gap-0.5 text-sm rounded-xl ${i % 2 === 0 ? '' : 'bg-white/[0.02]'}`}>
                  <span className="w-7 text-muted-foreground font-mono text-xs shrink-0 text-right pr-1">{i + 1}.</span>
                  <MoveBtn moveIndex={wi} move={wm} cls={wClass} />
                  <MoveBtn moveIndex={bi} move={bm} cls={bClass} />
                </div>
              );
            })}
          </div>

          {/* Review summary — per-player accuracy */}
          {reviewMoves.length > 0 && (() => {
            // Chess.com-aligned bucket midpoints + curve (-0.075). Must stay
            // in sync with GameRatingPanel.WIN_PCT_LOSS_BY_CLASS / calcAccuracy
            // and with backend openaiAnalysis.toAccuracy.
            const WIN_PCT_MAP: Record<Classification, number> = {
              checkmate: 0, brilliant: 0, great: 0, best: 0, excellent: 1, book: 1, good: 3,
              inaccuracy: 9, mistake: 18, blunder: 35, missed_win: 25,
            };

            function calcAccuracy(moves: ReviewMove[]) {
              if (moves.length === 0) return null;
              const totalWinPctLoss = moves.reduce((s, m) => {
                if (m.cpLoss != null && m.engineAvailable) return s + m.cpLoss;
                const base = WIN_PCT_MAP[m.classification];
                const unverifiedFloor = 3;
                return s + Math.max(base, ['good', 'book', 'excellent', 'best', 'great'].includes(m.classification) && !m.engineAvailable ? unverifiedFloor : base);
              }, 0);
              const avgWinPctLoss = totalWinPctLoss / moves.length;
              return Math.round(Math.min(100, Math.max(0, 103.1668 * Math.exp(-0.075 * avgWinPctLoss) - 3.1668)));
            }

            function countFor(moves: ReviewMove[]) {
              const c: Record<Classification, number> = {
                checkmate: 0, brilliant: 0, great: 0, best: 0, excellent: 0, good: 0, book: 0,
                inaccuracy: 0, mistake: 0, blunder: 0, missed_win: 0,
              };
              moves.forEach(m => c[m.classification]++);
              return c;
            }

            const whiteMoves = reviewMoves.filter(m => m.color === 'white');
            const blackMoves = reviewMoves.filter(m => m.color === 'black');
            const whiteAcc = calcAccuracy(whiteMoves);
            const blackAcc = calcAccuracy(blackMoves);
            const wc = countFor(whiteMoves);
            const bc = countFor(blackMoves);

            const accColor = (acc: number) =>
              acc >= 85 ? 'text-emerald-400' :
              acc >= 70 ? 'text-green-400' :
              acc >= 55 ? 'text-amber-400' :
              acc >= 40 ? 'text-orange-400' : 'text-rose-400';

            const MiniBar = ({ c }: { c: Record<Classification, number> }) => {
              const good = c.brilliant + c.great + c.best + c.excellent + c.good + c.book;
              const inac = c.inaccuracy;
              const bad  = c.mistake + c.blunder + c.missed_win;
              const tot  = good + inac + bad;
              if (tot === 0) return null;
              return (
                <div className="flex h-1 rounded-full overflow-hidden gap-px mt-1.5 w-full">
                  <div className="bg-emerald-500 rounded-l-full" style={{ width: `${(good/tot)*100}%` }} />
                  <div className="bg-yellow-500" style={{ width: `${(inac/tot)*100}%` }} />
                  <div className="bg-rose-500 rounded-r-full" style={{ width: `${(bad/tot)*100}%` }} />
                </div>
              );
            };

            const PlayerRow = ({
              label, bg, acc, counts,
            }: { label: string; bg: string; acc: number | null; counts: Record<Classification, number> }) => (
              <div className="flex items-center gap-2.5">
                <div className={`w-3 h-3 rounded-full shrink-0 ${bg}`} />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[10px] text-muted-foreground truncate max-w-[80px]">{label}</span>
                    <div className="flex gap-1.5 text-[9px] text-muted-foreground shrink-0">
                      {(counts.brilliant + counts.great + counts.best + counts.excellent) > 0 && <span className="text-cyan-400">+{counts.brilliant + counts.great + counts.best + counts.excellent}</span>}
                      {counts.good > 0 && <span className="text-green-400">{counts.good}✓</span>}
                      {(counts.inaccuracy) > 0 && <span className="text-yellow-400">{counts.inaccuracy}?!</span>}
                      {(counts.mistake + counts.blunder + counts.missed_win) > 0 && <span className="text-rose-400">{counts.mistake + counts.blunder + counts.missed_win}✗</span>}
                    </div>
                  </div>
                  <MiniBar c={counts} />
                </div>
                {acc !== null && (
                  <span className={`font-bold text-sm shrink-0 tabular-nums ${accColor(acc)}`}>{acc}%</span>
                )}
              </div>
            );

            return (
              <div className="border-t border-white/5 p-3 space-y-2.5">
                <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-bold">Accuracy</p>
                <PlayerRow
                  label={game?.whiteUsername ?? 'White'}
                  bg="bg-[#f0d9b5] border border-black/20"
                  acc={whiteAcc}
                  counts={wc}
                />
                <PlayerRow
                  label={game?.blackUsername ?? 'Black'}
                  bg="bg-[#2d2d2d] border border-white/20"
                  acc={blackAcc}
                  counts={bc}
                />
              </div>
            );
          })()}
        </div>
      </div>
    </div>
  );
}
