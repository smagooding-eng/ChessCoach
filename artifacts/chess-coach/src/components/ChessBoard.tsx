import React, { useState, useCallback, useMemo, useRef, useEffect, Component, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ClockPanel, ConfirmPad, CLOCK, type ClockFaceData } from '@/components/ClockPad';
import { premoveTargets } from '@/lib/premove';
import { Chessboard, defaultPieces } from 'react-chessboard';
import { Chess } from 'chess.js';
import { normalizeFen, getPieceColorScheme } from '@/lib/utils';
import { buildTintedPieceSet } from './RecoloredPieces';
import { PieceGradientDefs } from './PieceGradientDefs';
import { useSettings, playMoveSound, moveFeedback, boardSkin } from '@/context/SettingsContext';
import { eventForMove, detectSingleMove } from '@/lib/sounds';
import { SquareBadge } from './SquareBadge';
import { CheckmateOverlay } from './CheckmateOverlay';
import { useBoardStyleTip } from './BoardStyleTip';
import { planMoveFx, MoveFxLayer, type MoveFxPlan } from './MoveFx';

class BoardErrorBoundary extends Component<
  { children: ReactNode; position: string; renderKey: number },
  { hasError: boolean; retryCount: number; lastError: string | null }
> {
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private static MAX_RETRIES = 8;

  constructor(props: { children: ReactNode; position: string; renderKey: number }) {
    super(props);
    this.state = { hasError: false, retryCount: 0, lastError: null };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, lastError: error?.message ?? '' };
  }

  componentDidCatch(error: Error) {
    const isKnown = error.message?.includes('Square width') ||
                    error.message?.includes('Cannot read properties of undefined');
    if (!isKnown) {
      console.error('[ChessBoard] Unexpected error:', error.message);
    }
    if (this.state.retryCount < BoardErrorBoundary.MAX_RETRIES) {
      const delay = 100 + this.state.retryCount * 50;
      this.retryTimer = setTimeout(() => {
        this.setState(s => ({ hasError: false, retryCount: s.retryCount + 1 }));
      }, delay);
    }
  }

  componentDidUpdate(prevProps: { position: string; renderKey: number }) {
    if (this.state.hasError && prevProps.position !== this.props.position) {
      if (this.retryTimer) clearTimeout(this.retryTimer);
      this.setState({ hasError: false, retryCount: 0, lastError: null });
    }
  }

  componentWillUnmount() {
    if (this.retryTimer) clearTimeout(this.retryTimer);
  }

  render() {
    if (this.state.hasError) {
      return <div style={{ aspectRatio: '1', width: '100%', background: 'transparent' }} />;
    }
    return this.props.children;
  }
}

const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

export type MoveQuality = 'checkmate' | 'brilliant' | 'great' | 'best' | 'excellent' | 'good' | 'book' | 'inaccuracy' | 'mistake' | 'blunder' | 'missed_win';

const QUALITY_COLOR: Record<MoveQuality, string> = {
  checkmate:   'rgba(255, 215, 0, 0.70)',
  brilliant:   'rgba(0, 220, 240, 0.60)',
  great:       'rgba(56, 189, 248, 0.60)',
  best:        'rgba(50, 210, 110, 0.60)',
  excellent:   'rgba(45, 212, 191, 0.55)',
  good:        'rgba(100, 200, 80, 0.50)',
  book:        'rgba(90, 140, 255, 0.55)',
  inaccuracy:  'rgba(255, 215, 40, 0.60)',
  mistake:     'rgba(255, 130, 20, 0.65)',
  blunder:     'rgba(220, 50, 50, 0.70)',
  missed_win:  'rgba(239, 68, 68, 0.65)',
};

const QUALITY_LABEL: Record<MoveQuality, { text: string; icon: string }> = {
  checkmate:   { text: 'Checkmate!',    icon: '♚' },
  brilliant:   { text: 'Brilliant!!',   icon: '✦' },
  great:       { text: 'Great Move!',   icon: '!' },
  best:        { text: 'Best Move!',    icon: '!' },
  excellent:   { text: 'Excellent!',    icon: '!' },
  good:        { text: 'Good Move',     icon: '!' },
  book:        { text: 'Book Move',     icon: '📖' },
  inaccuracy:  { text: 'Inaccuracy',    icon: '?!' },
  mistake:     { text: 'Mistake',       icon: '?' },
  blunder:     { text: 'Blunder??',     icon: '??' },
  missed_win:  { text: 'Missed Win',    icon: '✗' },
};

// Solid badge colours + short glyphs for the corner marker on the destination square.
const QUALITY_BADGE: Record<MoveQuality, string> = {
  checkmate: '#C9971C', brilliant: '#1BACA6', great: '#4A8BD6', best: '#5FA83A', excellent: '#7DB94A',
  good: '#8AA86E', book: '#A88865', inaccuracy: '#E3AE2A', mistake: '#E5822A', blunder: '#CA3431', missed_win: '#B8343E',
};
const QUALITY_GLYPH: Record<MoveQuality, string> = {
  checkmate: '#', brilliant: '!!', great: '!', best: '★', excellent: '!', good: '✓', book: '📖',
  inaccuracy: '?!', mistake: '?', blunder: '??', missed_win: '✗',
};

interface ChessBoardProps {
  fen?: string | null;
  flipped?: boolean;
  practiceMode?: boolean;
  expectedMoveSan?: string | null;
  onMovePlayed?: (san: string, isCorrect: boolean) => void;
  lastMove?: { from: string; to: string } | null;
  moveQuality?: MoveQuality | null;
  // Premove: allow user to set a planned move while it's not their turn.
  premoveMode?: boolean;
  premoveColor?: 'w' | 'b';
  premove?: { from: string; to: string } | null;
  /** All queued pre-moves (highlighted in order); takes over from `premove` when given. */
  premoves?: { from: string; to: string }[];
  onPremoveSet?: (premove: { from: string; to: string } | null) => void;
  /** Cancel every pre-move: right-click on the board, or a tap on an empty square / opponent's piece. */
  onPremoveCancel?: () => void;
  // Board arrows — e.g. the move actually played vs. the engine's
  // preferred move, shown simultaneously in different colors.
  arrows?: Array<{ from: string; to: string; color?: string }>;
  // Overrides the user's normal Settings board-size preference for
  // special contexts (e.g. a dedicated fullscreen game view) where the
  // board should genuinely dominate the screen regardless of their
  // general in-app size choice. Accepts any valid CSS max-width value.
  maxWidthOverride?: string | number;
  // Suppresses ChessBoard's own generic confirm-move staging even if the
  // user has that setting on globally -- for contexts that have their
  // own dedicated confirmation mechanic (e.g. Local Play's tap-your-clock
  // flow), where showing both at once would be redundant/conflicting.
  suppressConfirmMoves?: boolean;
  /** Keep the confirm-bar's space under the board even when no move is
   *  staged, so the page doesn't shift every time it appears/disappears. */
  reserveConfirmSpace?: boolean;
  /** Show the Confirm/Cancel pad in this element (e.g. under the move buttons) instead of under the board. It floats over what's below, so nothing moves. Undefined = under the board as before. */
  confirmTarget?: HTMLElement | null;
  /** Desktop (lg+) layout: a chess-clock column on the right of the board
   *  holding both clocks and the Confirm / Cancel paddles, and a panel on the
   *  left for game messages (draw offers etc.). Phones keep the normal layout. */
  /** Shown on top of the board (e.g. the game-over card). */
  boardOverlay?: React.ReactNode;
  /** Piece slide time in ms (default 150). */
  animationMs?: number;
  /** Animated pieces (Content Studio): a one-move change plays as a hop with a capture spin, over this many ms. */
  moveFx?: number;
  /** Told whenever a piece is picked up or put down (null) -- e.g. the explorer shows that piece's moves. */
  onSelectSquare?: (square: string | null) => void;
  /** Labels drawn on squares (the explorer's evaluation swing per move), with a tint. */
  squareMarks?: Record<string, { text: string; color: string; tint?: string; strong?: boolean }>;
  sidePanel?: {
    left?: React.ReactNode;
    clocks?: { top: ClockFace; bottom: ClockFace };
    /** Shown in the middle of the clock when no move is waiting to be confirmed. */
    status?: string;
  };
}

export type ClockFace = ClockFaceData;

export function ChessBoard({
  fen,
  flipped = false,
  practiceMode = false,
  expectedMoveSan,
  onMovePlayed,
  lastMove,
  moveQuality,
  premoveMode = false,
  premoveColor,
  premove,
  premoves,
  onPremoveSet,
  onPremoveCancel,
  arrows,
  maxWidthOverride,
  suppressConfirmMoves = false,
  reserveConfirmSpace = false,
  confirmTarget,
  boardOverlay,
  animationMs,
  moveFx,
  sidePanel,
  onSelectSquare,
  squareMarks,
}: ChessBoardProps) {
  const { confirmMoves, boardColors, boardTextureCss, showCoordinates, showLegalMoves, pieceColors, pieceShape, pieceStyle, soundEnabled, promotionChoice, boardMaxWidth: settingsMaxWidth } = useSettings();
  const boardMaxWidth = maxWidthOverride ?? settingsMaxWidth;
  useBoardStyleTip();
  const confirmMovesRef = useRef(confirmMoves);
  confirmMovesRef.current = confirmMoves;
  const suppressConfirmMovesRef = useRef(suppressConfirmMoves);
  suppressConfirmMovesRef.current = suppressConfirmMoves;
  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;
  const promotionChoiceRef = useRef(promotionChoice);
  promotionChoiceRef.current = promotionChoice;
  const position = normalizeFen(fen || START_FEN);

  // Checkmate indicator, computed directly from the current position --
  // works automatically in every context ChessBoard is used (Local Play,
  // Practice Bots, Game Review, Live Game) with zero extra wiring needed
  // from callers, since it only depends on the fen prop already passed
  // everywhere. Finds both kings' squares so a badge can render directly
  // on the board itself instead of a separate result banner elsewhere.
  const checkmateInfo = useMemo(() => {
    try {
      const c = new Chess(position);
      if (!c.isCheckmate()) return null;
      const losingColor = c.turn(); // side to move when checkmated = the losing side
      const winningColor = losingColor === 'w' ? 'b' : 'w';
      const board = c.board();
      let losingKingSquare: string | null = null;
      let winningKingSquare: string | null = null;
      for (let r = 0; r < 8; r++) {
        for (let f = 0; f < 8; f++) {
          const sq = board[r][f];
          if (sq?.type === 'k') {
            const square = `${'abcdefgh'[f]}${8 - r}`;
            if (sq.color === losingColor) losingKingSquare = square;
            else winningKingSquare = square;
          }
        }
      }
      if (!losingKingSquare || !winningKingSquare) return null;
      return { losingKingSquare, winningKingSquare };
    } catch {
      return null;
    }
  }, [position]);

  // Converts a square like "e1" into a percentage-based position within
  // the board container, accounting for board orientation -- percentage
  // based so it scales correctly at any board size without needing to
  // know pixel dimensions.
  function squareToPercent(square: string): { left: string; top: string } {
    const file = square.charCodeAt(0) - 97; // 'a' -> 0
    const rank = parseInt(square[1], 10) - 1; // '1' -> 0
    const col = flipped ? 7 - file : file;
    const row = flipped ? rank : 7 - rank;
    return { left: `${col * 12.5}%`, top: `${row * 12.5}%` };
  }

  const [selectedSquare, setSelectedSquare] = useState<string | null>(null);
  const onSelectSquareRef = useRef(onSelectSquare);
  onSelectSquareRef.current = onSelectSquare;
  useEffect(() => { onSelectSquareRef.current?.(selectedSquare); }, [selectedSquare]);
  const [feedback, setFeedback] = useState<'correct' | 'wrong' | null>(null);
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onMovePlayedRef = useRef(onMovePlayed);
  onMovePlayedRef.current = onMovePlayed;
  const positionRef = useRef(position);
  positionRef.current = position;

  // Voice moves that arrive from outside (bot/opponent replies, stepping forward
  // through a game, auto-played drill replies). Only a change that is exactly one
  // legal move sounds -- jumps, resets and stepping backwards stay silent -- and the
  // user's own move (already voiced in finishMove) is skipped.
  const userMoveFenRef = useRef<string | null>(null);
  const soundPrevRef = useRef(position);
  useEffect(() => {
    const prev = soundPrevRef.current;
    soundPrevRef.current = position;
    if (prev === position) return;
    const placed = position.split(' ')[0];
    if (userMoveFenRef.current === placed) { userMoveFenRef.current = null; return; }
    const hit = detectSingleMove(prev, position);
    if (hit) moveFeedback(eventForMove(hit.move, hit.after));
  }, [position]);
  const expectedMoveSanRef = useRef(expectedMoveSan);
  expectedMoveSanRef.current = expectedMoveSan;
  // When "Confirm Moves" is on, a legal move is staged here (shown on the
  // board immediately for feedback) but not actually committed via
  // onMovePlayed until the player taps Confirm.
  const [pendingMove, setPendingMove] = useState<{ from: string; to: string; san: string; isCorrect: boolean; tempFen: string } | null>(null);
  const [promotionPending, setPromotionPending] = useState<{ from: string; to: string; color: 'w' | 'b' } | null>(null);

  // Computed once, referenced both by the recolored piece set below and
  // by the gradient <defs> in the render output further down. baseLight/
  // baseDark are always a real hex (unlike pieceColors.light/dark, which
  // is a url(#...) gradient reference for the four 3D-look presets), so
  // this works the same way for every style, not just custom colors.
  const pieceSchemes = useMemo(
    () => ({ light: getPieceColorScheme(pieceColors.baseLight), dark: getPieceColorScheme(pieceColors.baseDark) }),
    [pieceColors.baseLight, pieceColors.baseDark],
  );

  // Now built by the one shared function every board calls -- see
  // buildTintedPieceSet in RecoloredPieces.tsx for why (Puzzles.tsx used
  // to have its own hand-copied version of this loop, and kept showing
  // pieces with no fill in production for a cause never pinned down
  // despite the two copies looking identical -- removing the duplication
  // outright means there's no second copy left to diverge).
  const tintedPieces = useMemo(
    () => buildTintedPieceSet({ pieceColors, pieceShape, pieceStyle, useGradientForCustom: true }) as unknown as typeof defaultPieces,
    [pieceColors, pieceShape, pieceStyle],
  );
  const skin = boardSkin(boardColors, boardTextureCss);


  useEffect(() => {
    return () => { if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current); };
  }, []);

  // Animated pieces: planned in render, so the moving piece is never drawn on its new square first.
  const [fxState, setFxState] = useState<{ pos: string; plan: MoveFxPlan | null }>({ pos: position, plan: null });
  if (fxState.pos !== position) setFxState({ pos: position, plan: moveFx ? planMoveFx(fxState.pos, position) : null });
  const fxPlan = fxState.pos === position ? fxState.plan : null;
  const [fxDone, setFxDone] = useState(0);
  useEffect(() => {
    if (!fxPlan) return;
    const t = setTimeout(() => setFxDone(fxPlan.id), (moveFx ?? 0) + 30);
    return () => clearTimeout(t);
  }, [fxPlan, moveFx]);
  const fxLive = fxPlan && fxDone !== fxPlan.id ? fxPlan : null;

  // Checkmate badge waits until the mating piece has finished sliding in, so it never shows
  // before the move does. Opening straight onto a mated position shows it at once.
  const slideMs = moveFx ? moveFx + 30 : (animationMs ?? 150);
  const mountPos = useRef(position);
  const [mateReady, setMateReady] = useState<string | null>(() => position);
  useEffect(() => {
    if (!checkmateInfo || position === mountPos.current || slideMs <= 0) { setMateReady(position); return undefined; }
    setMateReady(null);
    const t = setTimeout(() => setMateReady(position), slideMs + 40);
    return () => clearTimeout(t);
  }, [position, checkmateInfo, slideMs]);
  const showMate = !!checkmateInfo && mateReady === position;

  const [prevPosition, setPrevPosition] = useState(position);
  if (position !== prevPosition) {
    setPrevPosition(position);
    setSelectedSquare(null);
    setFeedback(null);
    setPendingMove(null);
    setPromotionPending(null);
  }

  // Tracks whether a confirm is currently being processed, purely for
  // immediate visual feedback -- separate from pendingMove itself so the
  // button can visibly react the instant it's tapped, before the
  // pendingMove state clears and the whole overlay unmounts. Real user
  // analytics showed this exact button getting rage-clicked up to 37
  // times in a single session; the most likely explanation is the first
  // tap was actually working, but with no visible confirmation it had
  // registered, users kept tapping out of uncertainty.
  const [confirming, setConfirming] = useState(false);

  const confirmPendingMove = useCallback(() => {
    if (!pendingMove || confirming) return;
    setConfirming(true);
    onMovePlayedRef.current?.(pendingMove.san, pendingMove.isCorrect);
    setPendingMove(null);
  }, [pendingMove, confirming]);

  const cancelPendingMove = useCallback(() => {
    setPendingMove(null);
  }, []);

  const legalMoveInfo = useMemo(() => {
    if (!selectedSquare || !practiceMode) return { targets: [] as string[], captures: new Set<string>() };
    try {
      const chess = new Chess(position);
      const moves = chess.moves({ square: selectedSquare as Parameters<typeof chess.moves>[0]['square'], verbose: true });
      const targets = moves.map((m) => m.to as string);
      const captures = new Set(moves.filter(m => m.captured).map(m => m.to as string));
      return { targets, captures };
    } catch {
      return { targets: [] as string[], captures: new Set<string>() };
    }
  }, [selectedSquare, position, practiceMode]);

  const legalTargets = legalMoveInfo.targets;

  const finishMove = useCallback((from: string, to: string, promotion: string) => {
    try {
      const chess = new Chess(positionRef.current);
      const move = chess.move({ from, to, promotion });
      if (!move) return false;
      moveFeedback(eventForMove(move, chess));
      userMoveFenRef.current = chess.fen().split(' ')[0];
      const san = move.san;
      const expected = expectedMoveSanRef.current;
      const isCorrect = !expected || san === expected;
      if (expected) {
        setFeedback(isCorrect ? 'correct' : 'wrong');
        if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
        feedbackTimerRef.current = setTimeout(() => setFeedback(null), 900);
      }
      if (confirmMovesRef.current && !suppressConfirmMovesRef.current && !expected) {
        setConfirming(false);
        setPendingMove({ from, to, san, isCorrect, tempFen: chess.fen() });
        return true;
      }
      if (import.meta.env.DEV || (typeof window !== 'undefined' && window.location.search.includes('debugConfirm'))) {
        console.log('[ChessBoard] confirm-move check', {
          confirmMoves: confirmMovesRef.current,
          suppressConfirmMoves: suppressConfirmMovesRef.current,
          expected,
          wouldConfirm: confirmMovesRef.current && !suppressConfirmMovesRef.current && !expected,
        });
      }
      onMovePlayedRef.current?.(san, isCorrect);
      return true;
    } catch {
      return false;
    }
  }, []);

  const tryMove = useCallback((from: string, to: string): boolean => {
    try {
      // Detect promotion up front so we can ask which piece, if that
      // setting is on, before actually committing the move.
      const probe = new Chess(positionRef.current);
      const piece = probe.get(from as any);
      const isPromotion = piece?.type === 'p' && (to[1] === '8' || to[1] === '1');
      if (isPromotion && promotionChoiceRef.current === 'ask') {
        const legal = probe.moves({ square: from as any, verbose: true }).some((m: any) => m.to === to);
        if (!legal) return false;
        setPromotionPending({ from, to, color: piece.color });
        return true;
      }
      return finishMove(from, to, 'q');
    } catch {
      return false;
    }
  }, [finishMove]);

  const choosePromotion = useCallback((piece: 'q' | 'r' | 'b' | 'n') => {
    if (!promotionPending) return;
    finishMove(promotionPending.from, promotionPending.to, piece);
    setPromotionPending(null);
  }, [promotionPending, finishMove]);

  const handlePieceDrop = useCallback(({ sourceSquare, targetSquare, piece }: { piece: { pieceType: string } | null; sourceSquare: string; targetSquare: string | null }) => {
    if (!targetSquare) return false;
    if (premoveMode && !practiceMode && piece) {
      const pc = piece.pieceType[0].toLowerCase();
      if (premoveColor && pc !== premoveColor) return false;
      if (sourceSquare === targetSquare) { setSelectedSquare((prev) => (prev === sourceSquare ? null : sourceSquare)); return false; }
      setSelectedSquare(null);
      if (!premoveTargets(positionRef.current, sourceSquare, premoveColor ?? (pc as 'w' | 'b')).includes(targetSquare)) return false;
      onPremoveSet?.({ from: sourceSquare, to: targetSquare });
      return true;
    }
    if (!practiceMode) return false;
    if (sourceSquare === targetSquare) {
      setSelectedSquare(prev => prev === sourceSquare ? null : sourceSquare);
      return false;
    }
    setSelectedSquare(null);
    return tryMove(sourceSquare, targetSquare);
  }, [practiceMode, premoveMode, premoveColor, onPremoveSet, tryMove]);
  // dots for where the picked piece can pre-move
  const premoveDots = useMemo(() => (premoveMode && !practiceMode && selectedSquare ? premoveTargets(position, selectedSquare, premoveColor ?? 'w') : []),
    [premoveMode, practiceMode, selectedSquare, position, premoveColor]);

  const canDragPiece = useCallback(({ piece }: { piece: { pieceType: string } | null }) => {
    if (!piece) return false;
    if (pendingMove || promotionPending) return false;
    if (practiceMode) {
      try {
        const chess = new Chess(positionRef.current);
        const turn = chess.turn();
        const pieceColor = piece.pieceType[0].toLowerCase();
        return pieceColor === turn;
      } catch { return false; }
    }
    if (premoveMode) {
      const pc = piece.pieceType[0].toLowerCase();
      return premoveColor ? pc === premoveColor : true;
    }
    return false;
  }, [practiceMode, premoveMode, premoveColor, pendingMove, promotionPending]);

  const selectedSquareRef = useRef(selectedSquare);
  selectedSquareRef.current = selectedSquare;
  const legalTargetsRef = useRef(legalTargets);
  legalTargetsRef.current = legalTargets;

  const handleSquareClick = useCallback(({ square, piece }: { square: string; piece: { pieceType: string } | null }) => {
    if (pendingMove || promotionPending) return;
    if (premoveMode && !practiceMode) {
      const sel = selectedSquareRef.current;
      const own = !!piece && (!premoveColor || piece.pieceType[0].toLowerCase() === premoveColor);
      if (sel) {
        if (square === sel) { setSelectedSquare(null); return; }
        // a pre-move the piece can't make: pick the tapped piece instead (or let go)
        if (!premoveTargets(positionRef.current, sel, (premoveColor ?? 'w')).includes(square)) {
          setSelectedSquare(own ? square : null);
          return;
        }
        onPremoveSet?.({ from: sel, to: square });
        setSelectedSquare(null);
        return;
      }
      if (own) { setSelectedSquare(square); return; }
      // an empty square or an opponent's piece: cancel the pre-moves
      onPremoveCancel?.();
      return;
    }
    if (!practiceMode) return;
    const sel = selectedSquareRef.current;

    if (sel) {
      if (square === sel) {
        setSelectedSquare(null);
        return;
      }
      if (legalTargetsRef.current.includes(square)) {
        const moved = tryMove(sel, square);
        setSelectedSquare(null);
        if (!moved) {
          if (piece) setSelectedSquare(square);
        }
        return;
      }
      if (piece) {
        setSelectedSquare(square);
      } else {
        setSelectedSquare(null);
      }
      return;
    }

    if (piece) {
      try {
        const chess = new Chess(positionRef.current);
        const turn = chess.turn();
        const pieceColor = piece.pieceType[0].toLowerCase();
        if (pieceColor === turn) {
          setSelectedSquare(square);
        }
      } catch {
        setSelectedSquare(square);
      }
    }
  }, [practiceMode, tryMove, pendingMove, promotionPending]);

  // Build square styles
  const squareStyles = useMemo(() => {
    const styles: Record<string, React.CSSProperties> = {};

    // Last move highlight — use quality color if available, else yellow
    if (lastMove) {
      styles[lastMove.from] = { background: 'rgba(255, 240, 80, 0.30)' };
      styles[lastMove.to] = moveQuality
        ? { background: QUALITY_COLOR[moveQuality] }
        : { background: 'rgba(255, 240, 80, 0.55)' };
    }

    // Selected square
    if (selectedSquare) {
      styles[selectedSquare] = { background: 'rgba(100, 180, 255, 0.55)', borderRadius: '4px' };
    }

    // Pre-move highlights (each queued one)
    for (const pm of premoves ?? (premove ? [premove] : [])) {
      styles[pm.from] = { ...(styles[pm.from] || {}), background: 'rgba(255, 140, 90, 0.40)', boxShadow: 'inset 0 0 0 2px rgba(255,140,90,0.85)' };
      styles[pm.to] = { ...(styles[pm.to] || {}), background: 'rgba(255, 140, 90, 0.55)', boxShadow: 'inset 0 0 0 2px rgba(255,140,90,0.9)' };
    }
    for (const sq of premoveDots) {
      const b = styles[sq]?.background;
      styles[sq] = { ...(styles[sq] || {}), background: `radial-gradient(circle, rgba(255,140,90,0.6) 24%, transparent 26%)${b ? `, ${b}` : ''}` };
    }

    if (showLegalMoves) {
      // The dot (or capture ring) goes on top of whatever the square already shows,
      // e.g. the last move's highlight, so a legal move is never hidden.
      const under = (sq: string) => { const b = styles[sq]?.background; return b ? `, ${b}` : ''; };
      for (const sq of legalTargets) {
        if (legalMoveInfo.captures.has(sq)) {
          styles[sq] = { ...(styles[sq] || {}), background: `radial-gradient(circle, transparent 55%, rgba(100,180,255,0.55) 56%)${under(sq)}` };
        } else {
          styles[sq] = { ...(styles[sq] || {}), background: `radial-gradient(circle, rgba(100,180,255,0.55) 28%, transparent 30%)${under(sq)}` };
        }
      }
    }

    // Explorer: tint each marked square (its label is drawn on top, below).
    if (squareMarks) {
      for (const [sq, m] of Object.entries(squareMarks)) {
        if (m.tint) styles[sq] = { ...(styles[sq] || {}), background: m.tint, boxShadow: m.strong ? `inset 0 0 0 3px ${m.color}` : undefined };
      }
    }

    // Practice feedback overrides
    if (feedback === 'correct' && lastMove) {
      styles[lastMove.to] = { background: 'rgba(80, 220, 100, 0.65)' };
    } else if (feedback === 'wrong' && lastMove) {
      styles[lastMove.to] = { background: 'rgba(220, 80, 80, 0.65)' };
    }

    return styles;
  }, [lastMove, selectedSquare, legalTargets, legalMoveInfo, feedback, moveQuality, showLegalMoves, squareMarks, premove, premoves, premoveDots]);

  const boardKeyRef = useRef(0);

  const boardEl = (
    <div data-no-swipe data-fen={position} data-flipped={flipped ? '1' : '0'} data-last={lastMove ? `${lastMove.from}${lastMove.to}` : ''} className={`cs-board-fit relative w-full mx-auto ${sidePanel ? 'cs-board-side lg:mx-0 lg:min-w-0 lg:flex-1' : ''}`}
      style={{ maxWidth: boardMaxWidth, ['--board-max' as string]: typeof boardMaxWidth === 'number' ? `${boardMaxWidth}px` : boardMaxWidth }}>
      {/* Static gradient presets (Shaded/3D Wood/3D Marble/Chrome/Gold/
          Copper/Obsidian/Ivory) now live in the shared PieceGradientDefs
          component so every board can use them, not just this one -- see
          that file for why. Only the dynamic Custom-color gradient below
          stays here, since it needs this component's own computed values. */}
      <PieceGradientDefs />
      <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
        <defs>
          {/* Dynamic gradient for custom piece colors, computed from
              whatever hex the user picked (see getPieceColorScheme in
              lib/utils.ts) -- gives custom colors the same subtle 3D
              shading the preset styles above already have, instead of a
              flat, single-tone fill. Only rendered when custom colors are
              actually active. */}
          {pieceStyle === 'custom' && (
            <>
              <linearGradient id="cc-grad-custom-light" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor={pieceSchemes.light.gradientLight} />
                <stop offset="55%" stopColor={pieceColors.light} />
                <stop offset="100%" stopColor={pieceSchemes.light.gradientDark} />
              </linearGradient>
              <linearGradient id="cc-grad-custom-dark" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor={pieceSchemes.dark.gradientLight} />
                <stop offset="55%" stopColor={pieceColors.dark} />
                <stop offset="100%" stopColor={pieceSchemes.dark.gradientDark} />
              </linearGradient>
            </>
          )}
        </defs>
      </svg>
      {/* right-click on the board cancels the pre-moves (like other chess sites) */}
      <div onContextMenu={premoveMode && (premoves?.length || premove) ? (e) => { e.preventDefault(); setSelectedSquare(null); onPremoveCancel?.(); } : undefined}>
      <BoardErrorBoundary position={position} renderKey={boardKeyRef.current}>
        <Chessboard
          options={{
            position: pendingMove ? pendingMove.tempFen : fxLive ? fxLive.hiddenFen : position,
            boardOrientation: flipped ? 'black' : 'white',
            allowDragging: (practiceMode || premoveMode) && !pendingMove && !promotionPending,
            dragActivationDistance: 8,
            canDragPiece,
            // picking a piece up shows its legal moves (if that setting is on),
            // same as tapping it
            onPieceDrag: ({ square }) => { if (practiceMode && square) setSelectedSquare(square); },
            onPieceDrop: handlePieceDrop,
            squareStyles,
            onSquareClick: handleSquareClick,
            showNotation: showCoordinates,
            arrows: arrows?.map(a => ({
              startSquare: a.from,
              endSquare: a.to,
              color: a.color ?? 'rgba(255,170,0,0.8)',
            })),
            boardStyle: {
              ...skin.boardStyle,
              borderRadius: '10px',
              boxShadow: '0 30px 60px rgba(0,0,0,0.6)',
              cursor: (practiceMode || premoveMode) && !pendingMove ? 'pointer' : 'default',
            },
            lightSquareStyle: skin.lightSquareStyle,
            darkSquareStyle: skin.darkSquareStyle,
            pieces: tintedPieces,
            animationDurationInMs: moveFx ? 0 : animationMs ?? 150,
          }}
        />
      </BoardErrorBoundary>
      </div>
      {fxLive && moveFx && <MoveFxLayer plan={fxLive} pieces={tintedPieces as unknown as Parameters<typeof MoveFxLayer>[0]['pieces']} flipped={flipped} ms={moveFx} />}

      {/* Checkmate indicator directly on the board -- gold crown on the winning
          king, crimson mark on the mated king, and a brief ribbon. */}
      {/* Overlays live in a square box matching the board itself, so they stay
          aligned even when the promotion picker / confirm bar below adds height. */}
      {/* Not shown when a game-over card is on the board: the card tells the
          story (the losing king topples), so the board stays clean. */}
      {checkmateInfo && showMate && !boardOverlay && (
        <div className="absolute inset-x-0 top-0 aspect-square pointer-events-none">
        <CheckmateOverlay
          winningKingSquare={checkmateInfo.winningKingSquare}
          losingKingSquare={checkmateInfo.losingKingSquare}
          flipped={flipped}
          positionKey={position}
        />
        </div>
      )}

      {boardOverlay && (
        <div className="absolute inset-x-0 top-0 z-20 aspect-square">{boardOverlay}</div>
      )}

      {squareMarks && Object.keys(squareMarks).length > 0 && (
        <div className="pointer-events-none absolute inset-x-0 top-0 z-10 aspect-square" style={{ containerType: 'inline-size' }}>
          {Object.entries(squareMarks).filter(([, m]) => m.text).map(([sq, m]) => {
            const p = squareToPercent(sq);
            return (
              <div key={sq} className="absolute grid place-items-end justify-center" style={{ left: p.left, top: p.top, width: '12.5%', height: '12.5%', paddingBottom: '0.6cqw' }}>
                <span className="rounded-[0.8cqw] font-black leading-none tabular-nums text-white"
                  style={{ background: m.color, fontSize: 'max(9px, 2.55cqw)', padding: '0.45cqw 0.7cqw', boxShadow: '0 1px 3px rgba(0,0,0,.55)', outline: m.strong ? '1.5px solid #fff' : undefined }}>
                  {m.text}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {/* Confirm-move bar -- in normal document flow (not absolutely
          positioned) so it pushes content below the board down instead of
          covering it. Styled as an aerial-view chess clock top: a wide
          rectangular block split by a center seam into two paddle halves,
          like the reference clocks. */}
      {/* Promotion picker -- only when "Ask on Promotion" is on and a pawn just reached the
          last rank. Drawn on the board itself, on the promotion square: a column of your own
          pieces (queen nearest the edge), the rest of the board dimmed; tap outside or ✕ to
          take the move back. */}
      {promotionPending && (() => {
        const at = squareToPercent(promotionPending.to);
        const fromTop = at.top === '0%';
        const order = (['q', 'n', 'r', 'b'] as const);
        const names = { q: 'Queen', r: 'Rook', b: 'Bishop', n: 'Knight' } as const;
        const cell = (i: number) => (fromTop ? { top: `${(i * 100) / 4.5}%` } : { bottom: `${(i * 100) / 4.5}%` });
        return (
          <div className="absolute inset-x-0 top-0 z-30 aspect-square" role="dialog" aria-label="Promote your pawn">
            <button type="button" aria-label="Cancel promotion" onClick={() => setPromotionPending(null)}
              className="absolute inset-0 rounded-[10px]" style={{ background: 'rgba(0,0,0,.55)' }} />
            <div className="absolute overflow-hidden rounded-[8px]" style={{ left: at.left, width: '12.5%', height: '56.25%', ...(fromTop ? { top: 0 } : { bottom: 0 }), boxShadow: '0 10px 30px rgba(0,0,0,.6)' }}>
              <div className="relative h-full w-full">
                {order.map((p, i) => {
                  const code = `${promotionPending.color}${p.toUpperCase()}` as keyof typeof tintedPieces;
                  const render = (tintedPieces as Record<string, (() => React.ReactNode) | undefined>)[code as string];
                  return (
                    <button key={p} type="button" onClick={() => choosePromotion(p)} aria-label={`Promote to ${names[p]}`} title={names[p]}
                      className="absolute left-0 grid w-full place-items-center transition-transform active:scale-95"
                      style={{ ...cell(i), height: `${100 / 4.5}%`, background: i === 0 ? '#F5F7F6' : '#E4E8E6', borderBottom: '1px solid rgba(0,0,0,.08)' }}>
                      <span className="block h-[88%] w-[88%]">{render ? render() : <span className="text-3xl">{{ q: '♛', r: '♜', b: '♝', n: '♞' }[p]}</span>}</span>
                    </button>
                  );
                })}
                <button type="button" onClick={() => setPromotionPending(null)} aria-label="Cancel"
                  className="absolute left-0 grid w-full place-items-center text-[13px] font-black"
                  style={{ ...(fromTop ? { bottom: 0 } : { top: 0 }), height: `${50 / 4.5}%`, background: '#2A3133', color: '#C9D1CE' }}>✕</button>
              </div>
            </div>
          </div>
        );
      })()}

      {(() => {
        // With Confirm Moves on, the clock lever stays put under the board: dimmed and
        // pressed down until a move is waiting, then it lifts. Nothing appears or vanishes.
        const keep = confirmMoves && !suppressConfirmMoves && !expectedMoveSan && !boardOverlay; // not once the game is over
        if (!pendingMove && !keep) {
          return confirmTarget === undefined && !promotionPending && reserveConfirmSpace && confirmMoves && !suppressConfirmMoves
            ? <div aria-hidden className={`mt-3 h-[68px] ${sidePanel ? 'lg:hidden' : ''}`} /> : null;
        }
        const pad = (cls: string) => (
          <ConfirmPad
            className={`${cls} ${sidePanel ? 'lg:hidden' : ''}`}
            onConfirm={confirmPendingMove}
            onCancel={cancelPendingMove}
            busy={confirming}
            idle={!pendingMove}
            time={sidePanel?.clocks?.bottom.text}
            san={pendingMove?.san}
          />
        );
        if (confirmTarget === undefined) return pad('mt-3');
        if (!confirmTarget) return null;
        // Live games: always there → its own spot under the board; otherwise it floats over the strip below as before.
        return createPortal(pad(keep ? 'mb-2' : 'absolute inset-x-0 top-0 z-30'), confirmTarget);
      })()}
      {/* Practice feedback overlay */}
      {feedback && (
        <div className={`absolute inset-0 rounded-[10px] pointer-events-none flex items-center justify-center
          ${feedback === 'correct' ? 'bg-emerald-500/20' : 'bg-red-500/20'}`}>
          <span className={`text-5xl font-black drop-shadow-lg ${feedback === 'correct' ? 'text-emerald-400' : 'text-red-400'}`}>
            {feedback === 'correct' ? '✓' : '✗'}
          </span>
        </div>
      )}

      {/* Move quality marker -- a small badge in the corner of the square the move
          landed on, instead of a large label over the board's top-right squares.
          Checkmate has its own overlay above, so it isn't badged twice. */}
      {moveQuality && moveQuality !== 'checkmate' && !practiceMode && !feedback && lastMove?.to && (
        <div className="absolute inset-x-0 top-0 aspect-square pointer-events-none">
        <SquareBadge
          square={lastMove.to}
          flipped={flipped}
          color={QUALITY_BADGE[moveQuality]}
          glyph={QUALITY_GLYPH[moveQuality]}
          label={QUALITY_LABEL[moveQuality].text}
        />
        </div>
      )}
    </div>
  );

  if (!sidePanel) return boardEl;

  const clocks = sidePanel.clocks;

  return (
    <div className="lg:flex lg:items-stretch lg:justify-center lg:gap-4">
      {/* Left: game messages (desktop) */}
      {sidePanel.left && (
        <aside className="hidden lg:flex w-[230px] shrink-0 flex-col justify-center gap-3">
          {sidePanel.left}
        </aside>
      )}

      {boardEl}

      {/* Right: chess clock (desktop). Opponent on top, you at the bottom;
          the side to move is green. With a move waiting, tap your clock (or
          the check) to play it, or the X to take it back. */}
      <aside className="hidden lg:flex w-[170px] shrink-0 flex-col gap-2 overflow-hidden rounded-2xl p-2" style={{ background: CLOCK.strip }}>
        {clocks
          ? <ClockPanel face={clocks.top} className="flex-1" />
          : <div className="flex-1 rounded-2xl" style={{ background: CLOCK.off, opacity: 0.35 }} />}
        <div className="flex min-h-[64px] items-center justify-center gap-3 px-1">
          {pendingMove ? (
            <>
              <button type="button" onClick={cancelPendingMove} disabled={confirming} aria-label="Cancel move"
                className="grid h-12 w-12 place-items-center rounded-full transition-transform active:scale-95"
                style={{ background: 'rgba(255,255,255,.08)', color: CLOCK.stripIcon }}>
                <span className="text-[22px] font-black leading-none">✕</span>
              </button>
              <button type="button" onClick={confirmPendingMove} disabled={confirming} aria-label="Confirm move"
                className="grid h-12 w-12 place-items-center rounded-full transition-transform active:scale-95"
                style={{ background: CLOCK.on, color: CLOCK.onText }}>
                <span className="text-[22px] font-black leading-none">✓</span>
              </button>
            </>
          ) : (
            <p className="text-center text-[12px] font-bold leading-snug" style={{ color: CLOCK.stripIcon }}>
              {sidePanel.status ?? (confirmMoves && !suppressConfirmMoves ? 'Make a move, then confirm it' : '')}
            </p>
          )}
        </div>
        {clocks ? (
          <ClockPanel
            face={pendingMove ? { ...clocks.bottom, active: true } : clocks.bottom}
            className="flex-1"
            onTap={pendingMove ? confirmPendingMove : undefined}
            hint={pendingMove ? 'Tap to confirm' : undefined}
          />
        ) : pendingMove ? (
          <button type="button" onClick={confirmPendingMove} disabled={confirming}
            className="flex flex-1 flex-col items-center justify-center rounded-2xl transition-transform active:scale-[0.98]"
            style={{ background: CLOCK.on, color: CLOCK.onText }}>
            <span className="text-[26px] font-black">CONFIRM</span>
            <span className="mt-1 text-[11px] font-extrabold uppercase tracking-wider" style={{ color: CLOCK.onSub }}>Tap to play your move</span>
          </button>
        ) : (
          <div className="flex-1 rounded-2xl" style={{ background: CLOCK.off, opacity: 0.35 }} />
        )}
      </aside>
    </div>
  );
}
