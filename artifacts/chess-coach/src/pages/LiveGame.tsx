import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CountryFlag } from '@/components/CountryFlag';
import { rememberPlayedGame } from '@/lib/lastLichessGame';
import { ShareButton, SHARE_BASE } from '@/components/ShareButton';
import { RatePlayCard } from '@/components/RatePlayCard';
import { ChessBoard } from '@/components/ChessBoard';
import { EvalBar, MaterialStrip } from '@/components/GameStatusStrip';
import { Chess } from 'chess.js';
import { usePremoves, applyPremoves } from '@/lib/premove';
import { PremoveBar } from '@/components/PremoveBar';
import type { useLivePlay } from '@/hooks/use-live-play';
import { Flag, Undo2, ArrowLeft, Trophy, Clock, Handshake, X, WifiOff, BookOpen, RotateCcw, UserPlus, Check } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useMoveBrowser, positionsFromSan } from '@/hooks/use-move-browser';
import { MoveBrowserBar } from '@/components/MoveBrowserBar';
import { GameBadges } from '@/components/badges/GameBadges';
import { GameOverOverlay, OverlayButton, describeEnding } from '@/components/GameOverOverlay';
import { useLocation } from 'wouter';

import { PT } from '@/lib/playTheme';
import { NotifyPrompt } from '@/components/play/NotifyPrompt';
import { ChatBubble, ChatTray, useChatMuted } from '@/components/play/LiveChat';
const CHESSCOM_GREEN = PT.green;
const TEXT_LIGHT = PT.text;
const TEXT_MUTED = PT.muted;

function fmtClock(ms: number): string {
  if (ms <= 0) return '0:00';
  const total = Math.floor(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  if (m >= 1 || ms < 10_000) return `${m}:${s.toString().padStart(2, '0')}`;
  return `${m}:${s.toString().padStart(2, '0')}.${Math.floor((ms % 1000) / 100)}`;
}


function awayText(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `Away · 0:${String(s).padStart(2, '0')}`;
}

function PlayerStrip({ p, ms, active, isYou, awayMs }: { p: { username: string; rating: number; country?: string; title?: string | null; avatar?: string; isBot?: boolean }; ms: number; active: boolean; isYou: boolean; awayMs?: number | null }) {
  return (
    <div className="flex items-center justify-between p-2.5 rounded-xl"
      style={{ background: active ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.04)', border: active ? '1px solid rgba(255,255,255,0.22)' : '1px solid rgba(255,255,255,0.06)' }}>
      <div className="flex items-center gap-2 min-w-0">
        <span className="relative shrink-0">
          {p.avatar
            ? <img src={p.avatar} alt={p.username} className="w-9 h-9 rounded-full object-cover bg-white/10" style={{ border: '1px solid rgba(255,255,255,0.15)' }} />
            : <div className="w-9 h-9 rounded-full flex items-center justify-center font-black text-sm" style={{ background: '#81B64C', color: '#FFFFFF' }}>{p.username[0]?.toUpperCase()}</div>}
        </span>
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            {p.title && <span className="text-[10px] font-black px-1 py-0.5 rounded text-black" style={{ background: 'linear-gradient(135deg,#f5c460,#e5a631)' }}>{p.title}</span>}
            {/* Bots show a small bot where the flag goes; tap or hover any flag to see what it is */}
            <CountryFlag country={p.country} bot={p.isBot} size={14} />
            {p.country && !p.isBot && <span className="text-[10px] uppercase tracking-wider" style={{ color: TEXT_MUTED }}>{p.country}</span>}
            {isYou && <span className="text-[9px] font-black uppercase tracking-[0.14em]" style={{ color: CHESSCOM_GREEN }}>You</span>}
          </div>
          <p className="text-sm font-bold truncate" style={{ color: TEXT_LIGHT }}>{p.username}</p>
          <p className="text-[10px]" style={{ color: TEXT_MUTED }}>{Math.round(p.rating)} ELO</p>
        </div>
      </div>
      {typeof awayMs === 'number' && (
        <span className="mr-2 shrink-0 animate-pulse rounded-full px-2.5 py-1 text-[11px] font-black uppercase tracking-wider lg:hidden"
          style={{ background: '#E5484D', color: '#fff' }}>
          {awayText(awayMs)}
        </span>
      )}
      <div className="flex lg:hidden items-center gap-1.5 px-3 py-2 rounded-lg font-mono font-black tabular-nums text-lg"
        // Whose turn it is shows on the clock: a light clock is the one running.
        style={active ? { background: ms < 10_000 ? '#E5484D' : '#F5F7F6', color: ms < 10_000 ? '#FFFFFF' : '#0B1213' } : { background: 'rgba(0,0,0,0.25)', color: 'rgba(245,247,246,0.75)' }}>
        <Clock className="w-3.5 h-3.5" /> {fmtClock(ms)}
      </div>
    </div>
  );
}

export function LiveGame({ live, onLeave }: { live: ReturnType<typeof useLivePlay>; onLeave: () => void }) {
  const { game, color, move, resign, offerDraw, acceptDraw, declineDraw, serverOffset, notice, offerRematch, declineRematch, connected } = live;
  const [, navigate] = useLocation();
  const [tick, setTick] = useState(0);
  const [confirmEl, setConfirmEl] = useState<HTMLDivElement | null>(null);
  const [chatMuted, setChatMuted] = useChatMuted();
  // "Add as a friend" after a game against a person
  const [friendState, setFriendState] = useState<'idle' | 'sending' | 'sent'>('idle');
  useEffect(() => { setFriendState('idle'); }, [game?.id]);
  const addFriend = async (userId: string) => {
    setFriendState('sending');
    try {
      const r = await apiFetch('/api/friends/request', {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId }),
      });
      setFriendState(r.ok ? 'sent' : 'idle');
    } catch { setFriendState('idle'); }
  };
  const reviewId = game?.dbGameIds && color
    ? (color === 'w' ? game.dbGameIds.white : game.dbGameIds.black)
    : undefined;
  // so "review my last game" (e.g. in the streaming studio) opens this one, bot games included
  useEffect(() => { if (reviewId) rememberPlayedGame(reviewId); }, [reviewId]);

  useEffect(() => {
    const id = setInterval(() => setTick(t => t + 1), 100);
    return () => clearInterval(id);
  }, []);

  const snapshotRef = useRef<{ at: number; whiteTimeMs: number; blackTimeMs: number; turn: 'w' | 'b'; status: string }>({ at: Date.now(), whiteTimeMs: 0, blackTimeMs: 0, turn: 'w', status: 'active' });
  useEffect(() => {
    if (game) snapshotRef.current = { at: Date.now(), whiteTimeMs: game.whiteTimeMs, blackTimeMs: game.blackTimeMs, turn: game.turn, status: game.status };
  }, [game?.whiteTimeMs, game?.blackTimeMs, game?.turn, game?.status, game?.id]);

  const liveClocks = useMemo(() => {
    const snap = snapshotRef.current;
    if (!game) return { white: 0, black: 0 };
    if (snap.status !== 'active') return { white: snap.whiteTimeMs, black: snap.blackTimeMs };
    const elapsed = Date.now() - snap.at;
    if (snap.turn === 'w') return { white: Math.max(0, snap.whiteTimeMs - elapsed), black: snap.blackTimeMs };
    return { white: snap.whiteTimeMs, black: Math.max(0, snap.blackTimeMs - elapsed) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick, game?.id, game?.fen, game?.status]);

  // Your move shows on the board the moment you play it and stays there while the server
  // confirms it. Without this the board went back to the old position on the next re-draw
  // (the clock ticks every fraction of a second) and then played the move again when the
  // server's answer came: the piece moved, jumped back, and moved again.
  const [sentMove, setSentMove] = useState<{ fromFen: string; fen: string; from: string; to: string } | null>(null);
  useEffect(() => { if (sentMove && game && game.fen !== sentMove.fromFen) setSentMove(null); }, [game?.fen]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!sentMove) return;
    const t = setTimeout(() => setSentMove(null), 5000); // not confirmed (refused or lost): show the real position
    return () => clearTimeout(t);
  }, [sentMove]);
  const lastMoveSquares = useMemo(() => {
    if (!game || game.sanMoves.length === 0) return null;
    try {
      const c = new Chess();
      for (let i = 0; i < game.sanMoves.length - 1; i++) c.move(game.sanMoves[i]);
      const m = c.move(game.sanMoves[game.sanMoves.length - 1]);
      return m ? { from: m.from, to: m.to } : null;
    } catch { return null; }
  }, [game?.sanMoves]);

  // Look back through the moves mid-game; one tap returns to the live board.
  const browsePositions = useMemo(() => positionsFromSan(game?.sanMoves ?? []), [game?.sanMoves]);
  const browser = useMoveBrowser(browsePositions, game?.id);

  // Pre-moves (lib/premove): a queue played one per turn as soon as it's ours; the board
  // shows them made. A pre-move is sent like any move (shown at once, the server decides).
  const preSent = !!sentMove && !!game && game.fen === sentMove.fromFen;
  const playPremove = useCallback(({ from, to, san, fen }: { from: string; to: string; san: string; fen: string }) => {
    try { const c = new Chess(fen); if (c.move(san)) setSentMove({ fromFen: fen, fen: c.fen(), from, to }); } catch { /* the server decides */ }
    move(san);
  }, [move]);
  const pre = usePremoves({
    fen: game?.fen, planFen: preSent ? sentMove!.fen : game?.fen, color, gameKey: game?.id,
    myTurn: !!game && game.status === 'active' && game.turn === color && connected && !preSent,
    active: !!game && game.status === 'active', play: playPremove,
  });

  // The ending (checkmate banner, result card, notices) only once the final move has been
  // drawn and has landed on the board: shortly after the finished position arrives.
  const [endShown, setEndShown] = useState(false);
  const endKey = game?.status === 'finished' ? `${game.id}:${game.fen}` : null;
  useEffect(() => {
    if (!endKey) { setEndShown(false); return; }
    setEndShown(false);
    const t = setTimeout(() => setEndShown(true), 900);
    return () => clearTimeout(t);
  }, [endKey]);
  if (!game || !color) {
    return <div className="p-8 text-center" style={{ color: TEXT_MUTED }}>Loading…</div>;
  }

  // While reconnecting, moves would go nowhere: hold the board until we're back.
  const isPlayerTurn = game.status === 'active' && game.turn === color && connected;
  const youAreWhite = color === 'w';
  const top = youAreWhite ? game.black : game.white;
  const bottom = youAreWhite ? game.white : game.black;
  const topMs = youAreWhite ? liveClocks.black : liveClocks.white;
  const bottomMs = youAreWhite ? liveClocks.white : liveClocks.black;
  const topActive = game.status === 'active' && game.turn !== color;
  const bottomActive = game.status === 'active' && game.turn === color;

  const onMovePlayed = (san: string) => {
    try {
      const c = new Chess(game.fen);
      const m = c.move(san);
      if (m) setSentMove({ fromFen: game.fen, fen: c.fen(), from: m.from, to: m.to });
    } catch { /* the server decides */ }
    move(san);
  };
  const pending = !!sentMove && game.fen === sentMove.fromFen;
  const shownFen = pending ? sentMove!.fen : game.fen;
  const shownLast = pending ? { from: sentMove!.from, to: sentMove!.to } : lastMoveSquares;

  // Abandonment countdowns (ms left before that side loses), synced to the server clock.
  const oppColor: 'w' | 'b' = youAreWhite ? 'b' : 'w';
  const awayLeft = (side: 'w' | 'b'): number | null => {
    const a = game.status === 'active' ? game.away?.[side] : undefined;
    return a ? Math.max(0, a.deadline - (Date.now() + serverOffset)) : null;
  };
  const oppAwayMs = awayLeft(oppColor);
  const myAwayMs = awayLeft(color);
  const oppAwayReason = game.away?.[oppColor]?.reason;

  const opponentOfferedDraw = game.drawOfferFrom && game.drawOfferFrom !== color;
  const youOfferedDraw = game.drawOfferFrom && game.drawOfferFrom === color;

  const finished = game.status === 'finished' && endShown;
  const youWonGame = (game.result === 'white' && youAreWhite) || (game.result === 'black' && !youAreWhite);
  const outcome: 'win' | 'loss' | 'draw' = game.result === 'draw' ? 'draw' : youWonGame ? 'win' : 'loss';
  const myRatingDelta = (youAreWhite ? game.ratingDelta?.white : game.ratingDelta?.black) || null;
  const opponentIsBot = (youAreWhite ? game.black : game.white).isBot;
  const rematchAskedByOpp = finished && !!game.rematchFrom && game.rematchFrom !== color;
  const rematchAskedByMe = finished && game.rematchFrom === color;
  const inTournament = !!game.tournamentId;
  const opp = youAreWhite ? game.black : game.white;
  const nextLabel = inTournament ? 'Next pairing' : 'New opponent';
  const addFriendButton = finished && !opponentIsBot && opp.userId ? (
    <OverlayButton onClick={() => { void addFriend(opp.userId!); }} disabled={friendState !== 'idle'}>
      {friendState === 'sent' ? <><Check className="w-4 h-4" /> Friend request sent</> : <><UserPlus className="w-4 h-4" /> Add {opp.username} as a friend</>}
    </OverlayButton>
  ) : null;
  const rematchButtons = inTournament ? null : rematchAskedByOpp ? (
    <>
      <OverlayButton primary onClick={offerRematch}><RotateCcw className="w-4 h-4" /> Accept rematch</OverlayButton>
      <OverlayButton onClick={declineRematch}>Decline</OverlayButton>
    </>
  ) : (
    <OverlayButton primary onClick={offerRematch} disabled={rematchAskedByMe}>
      <RotateCcw className="w-4 h-4" /> {rematchAskedByMe ? 'Rematch sent — waiting…' : 'Rematch'}
    </OverlayButton>
  );

  const resultBanner = (() => {
    if (!finished) return null;
    const youWon = (game.result === 'white' && youAreWhite) || (game.result === 'black' && !youAreWhite);
    const draw = game.result === 'draw';
    const title = draw ? 'Draw' : youWon ? 'You Won!' : 'You Lost';
    const accent = draw ? '#9e9b98' : youWon ? CHESSCOM_GREEN : '#ec6b6b';
    const myDelta = youAreWhite ? game.ratingDelta?.white : game.ratingDelta?.black;
    return (
      <div className="rounded-2xl p-5 text-center space-y-3"
        style={{ background: PT.card, border: `1px solid ${accent}55` }}>
        <Trophy className="w-8 h-8 mx-auto" style={{ color: accent }} />
        <div>
          <p className="text-xl font-black" style={{ color: TEXT_LIGHT }}>{title}</p>
          <p className="text-xs mt-1 first-letter:uppercase" style={{ color: TEXT_MUTED }}>{describeEnding(game.termination, draw ? 'draw' : youWon ? 'win' : 'loss')}</p>
        </div>
        {typeof myDelta === 'number' && myDelta !== 0 ? (
          <p className="text-sm font-bold" style={{ color: myDelta > 0 ? CHESSCOM_GREEN : '#ec6b6b' }}>
            {myDelta > 0 ? '+' : ''}{myDelta} Scout rating
          </p>
        ) : (
          <p className="text-xs" style={{ color: TEXT_MUTED }}>{game.mode === 'casual' && opponentIsBot ? 'Casual game vs a bot: no rating change' : ''}</p>
        )}
        {rematchAskedByOpp && (
          <p className="text-sm font-bold" style={{ color: TEXT_LIGHT }}>{opponentIsBot ? 'The bot' : 'Your opponent'} wants a rematch!</p>
        )}
        {notice && <p className="text-xs font-bold" style={{ color: '#ec6b6b' }}>{notice}</p>}
        <GameBadges source={`live:${game.id}`} className="mx-auto max-w-[360px]" />
        <div className="mx-auto flex max-w-[320px] flex-col gap-2">{rematchButtons}{addFriendButton}</div>
        {youWon && !opponentIsBot && <RatePlayCard moment="Great win!" />}
        {(youWon || draw) && (
          <div className="flex justify-center">
            <ShareButton
              spec={{ kicker: youWon ? 'Victory' : 'Draw', headline: youWon ? 'I won!' : 'Hard-fought draw',
                sub: `${game.white.username} vs ${game.black.username}${game.timeControl?.label ? ` · ${game.timeControl.label}` : ''}`,
                board: { fen: game.fen, lastMove: lastMoveSquares as { from: string; to: string } | null, flipped: !youAreWhite },
                stats: [{ value: String(game.sanMoves.length ? Math.ceil(game.sanMoves.length / 2) : 0), label: 'Moves' }, ...(game.mode === 'ranked' && typeof myDelta === 'number' && myDelta !== 0 ? [{ value: `${myDelta > 0 ? '+' : ''}${myDelta}`, label: 'Rating', color: myDelta > 0 ? '#81B64C' : '#E5484D' }] : [])],
                cta: 'Play free, then get a free review' }}
              url={`${SHARE_BASE}/play?ref=win`} text={youWon ? 'Just won a game on ChessScout.net ♟️' : 'A tough draw on ChessScout.net ♟️'} name="chessscout-win"
              label={youWon ? 'Share your win' : 'Share'} />
          </div>
        )}
        <div className="flex justify-center gap-2 pt-2 flex-wrap">
          <button onClick={onLeave}
            className="px-4 py-2 rounded-lg font-black text-xs"
            style={{ background: CHESSCOM_GREEN, color: PT.onGreen }}>
            {inTournament ? 'Next pairing' : 'New Opponent'}
          </button>
          <button onClick={() => navigate(reviewId ? `/games/${reviewId}` : '/games')}
            disabled={!reviewId}
            className="px-4 py-2 rounded-lg font-black text-xs inline-flex items-center gap-1.5 disabled:opacity-50"
            style={{ background: '#81B64C', color: '#FFFFFF' }}>
            <BookOpen className="w-3.5 h-3.5" /> Review Game
          </button>
          <button onClick={() => navigate('/games')}
            className="px-4 py-2 rounded-lg font-black text-xs"
            style={{ background: 'rgba(255,255,255,0.08)', color: TEXT_LIGHT, border: '1px solid rgba(255,255,255,0.1)' }}>
            All My Games
          </button>
        </div>
      </div>
    );
  })();

  // Game messages + actions. On desktop they sit in the panel left of the
  // board (they were getting pushed off-screen below it); on phones they stay
  // under the board as before.
  const messages = (
    <>
      {!connected && game.status === 'active' && (
        <div className="rounded-lg px-3 py-2 text-xs flex items-center gap-2"
          style={{ background: 'rgba(234,151,51,0.3)', color: '#ffffff', border: '1px solid rgba(234,151,51,0.6)' }}>
          <WifiOff className="w-3.5 h-3.5 shrink-0" /> Reconnecting… your game is safe. Moves resume in a moment.
        </div>
      )}
      {oppAwayMs !== null && (
        <div className="rounded-lg px-3 py-2 text-xs flex items-center gap-2"
          style={{ background: 'rgba(229,72,77,0.3)', color: '#ffffff', border: '1px solid rgba(229,72,77,0.6)' }}>
          <WifiOff className="w-3.5 h-3.5 shrink-0" />
          <span>{oppAwayReason === 'offline' ? 'Opponent lost connection.' : 'Opponent left the game.'} They lose by abandonment in <b>{Math.ceil(oppAwayMs / 1000)}s</b> unless they come back.</span>
        </div>
      )}
      {myAwayMs !== null && (
        <div className="rounded-lg px-3 py-2 text-xs font-bold"
          style={{ background: 'rgba(229,72,77,0.3)', color: '#ffffff', border: '1px solid rgba(229,72,77,0.6)' }}>
          Stay on this screen — leaving a timed game for 30 seconds loses it ({Math.ceil(myAwayMs / 1000)}s left).
        </div>
      )}
      {finished && notice && (
        <div className="rounded-lg px-3 py-2 text-xs font-bold" style={{ background: 'rgba(255,255,255,0.06)', color: TEXT_LIGHT }}>{notice}</div>
      )}
      <PremoveBar queue={pre.queue} notice={pre.notice} onCancel={pre.clear} />
      {opponentOfferedDraw && (
        <div className="rounded-lg p-3 space-y-2"
          style={{ background: PT.greenSoft, border: `1px solid ${PT.greenLine}` }}>
          <span className="block text-sm font-bold" style={{ color: TEXT_LIGHT }}>Opponent offered a draw.</span>
          <div className="flex gap-2">
            <button onClick={acceptDraw} className="flex-1 px-3 py-1.5 rounded-lg text-xs font-black" style={{ background: CHESSCOM_GREEN, color: PT.onGreen }}>Accept</button>
            <button onClick={declineDraw} className="flex-1 px-3 py-1.5 rounded-lg text-xs font-black" style={{ background: 'rgba(255,255,255,0.08)', color: TEXT_LIGHT, border: '1px solid rgba(255,255,255,0.1)' }}>Decline</button>
          </div>
        </div>
      )}
      {youOfferedDraw && (
        <div className="rounded-lg p-2 text-xs text-center" style={{ background: 'rgba(255,255,255,0.04)', color: TEXT_MUTED }}>
          Draw offer sent — waiting for opponent's reply.
        </div>
      )}
      {game.status === 'active' && (
        <div className="flex gap-2 flex-wrap">
          {opponentIsBot && (
            <button onClick={live.takeback} disabled={!!game.takebackUsed || game.sanMoves.length < (color === 'w' ? 1 : 2)}
              title={game.takebackUsed ? 'Takeback used (one per game)' : 'Take back your last move (one per game)'}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold disabled:opacity-50"
              style={{ background: 'rgba(255,255,255,0.08)', color: '#FFFFFF', border: '1px solid rgba(255,255,255,0.12)' }}>
              <Undo2 className="w-3.5 h-3.5" /> {game.takebackUsed ? 'Takeback used' : 'Take back'}
            </button>
          )}
          <button onClick={offerDraw} disabled={!!youOfferedDraw || !!opponentOfferedDraw || game.turn !== color}
            title={game.turn !== color ? 'You can only offer a draw on your own turn' : 'Offer your opponent a draw'}
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold disabled:opacity-50"
            style={{ background: '#81B64C', color: '#FFFFFF' }}>
            <Handshake className="w-3.5 h-3.5" /> Offer Draw
          </button>
          <button onClick={() => { if (confirm('Resign this game?')) resign(); }}
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold"
            style={{ background: 'rgba(220,67,67,0.35)', color: '#ffffff', border: '1px solid rgba(220,67,67,0.6)' }}>
            <Flag className="w-3.5 h-3.5" /> Resign
          </button>
        </div>
      )}
    </>
  );

  return (
    <div className="p-4 md:p-0 space-y-3 max-w-2xl lg:max-w-[1120px] mx-auto">
      <button onClick={onLeave} className="inline-flex items-center gap-1.5 text-sm" style={{ color: TEXT_MUTED }}>
        <ArrowLeft className="w-4 h-4" /> {game.tournamentId ? 'Tournament' : 'Lobby'}
      </button>

      <div className="relative">
        <PlayerStrip p={top} ms={topMs} active={topActive} isYou={false} awayMs={oppAwayMs} />
        <ChatBubble chat={live.chat} side={oppColor} muted={chatMuted} />
      </div>
      <MaterialStrip fen={game.fen} color={youAreWhite ? 'b' : 'w'} className="px-1" />

      <ChessBoard
        fen={browser.viewing && browser.fen ? browser.fen : pre.queue.length ? applyPremoves(shownFen, pre.queue) : shownFen}
        flipped={!youAreWhite}
        practiceMode={isPlayerTurn && !pending && !browser.viewing}
        expectedMoveSan={null}
        onMovePlayed={onMovePlayed}
        lastMove={browser.viewing ? browser.lastMove : shownLast}
        moveQuality={null}
        premoveMode={(!isPlayerTurn || pending) && game.status === 'active' && connected && !browser.viewing}
        premoveColor={color}
        premoves={pre.queue}
        onPremoveSet={(p) => { if (p) pre.add(p); else pre.clear(); }}
        onPremoveCancel={pre.clear}
        confirmTarget={confirmEl}
        boardOverlay={finished && !browser.viewing ? (
          <GameOverOverlay
            gameKey={game.id}
            outcome={outcome}
            yourColor={youAreWhite ? 'white' : 'black'}
            subtitle={describeEnding(game.termination, outcome)}
            ratingDelta={myRatingDelta}
            checkmate={game.termination === 'checkmate'}
            delayMs={game.termination === 'checkmate' ? 1000 : 0}
            actions={<>
              <GameBadges source={`live:${game.id}`} className="w-full" max={3} />
              {rematchAskedByOpp && <p className="text-[13px] font-bold" style={{ color: '#EDEDED' }}>{opponentIsBot ? 'The bot' : 'Your opponent'} wants a rematch!</p>}
              {notice && <p className="text-[12px] font-bold" style={{ color: '#ec6b6b' }}>{notice}</p>}
              {rematchButtons}
              {inTournament && <OverlayButton primary onClick={onLeave}>Next pairing</OverlayButton>}
              {reviewId && <OverlayButton onClick={() => navigate(`/games/${reviewId}`)}><BookOpen className="w-4 h-4" /> Review game</OverlayButton>}
              {addFriendButton}
              {!inTournament && <OverlayButton onClick={onLeave}>{nextLabel}</OverlayButton>}
            </>}
          />
        ) : null}
        sidePanel={{
          left: <div className="space-y-3">{messages}</div>,
          clocks: {
            top: { name: top.username, text: fmtClock(topMs), active: topActive, low: topMs < 10_000, alert: oppAwayMs !== null ? awayText(oppAwayMs) : undefined, moves: youAreWhite ? Math.floor(game.sanMoves.length / 2) : Math.ceil(game.sanMoves.length / 2) },
            bottom: { name: 'You', text: fmtClock(bottomMs), active: bottomActive, low: bottomMs < 10_000, alert: myAwayMs !== null ? awayText(myAwayMs) : undefined, moves: youAreWhite ? Math.ceil(game.sanMoves.length / 2) : Math.floor(game.sanMoves.length / 2) },
          },
          status: game.status !== 'active' ? 'Game over' : isPlayerTurn ? 'Your move' : 'Opponent to move',
        }}
      />

      {/* Confirm / Cancel floats here, right under the board and well away from the bottom menu. */}
      <div ref={setConfirmEl} className="relative" />
      <MaterialStrip fen={game.fen} color={youAreWhite ? 'w' : 'b'} className="px-1" />
      <div className="relative">
        <PlayerStrip p={bottom} ms={bottomMs} active={bottomActive} isYou={true} awayMs={myAwayMs} />
        <ChatBubble chat={live.chat} side={color} />
      </div>
      <MoveBrowserBar browser={browser} yourTurn={isPlayerTurn} />
      {!opponentIsBot && (
        <ChatTray onSend={live.sendChat} disabled={!connected} muted={chatMuted} setMuted={setChatMuted} />
      )}
      {/* Engine evaluation only after the game (during a game against a real
          person it would be an engine aid). Below the board, so it never moves it. */}
      {game.status === 'finished' && <EvalBar fen={game.fen} />}

      <div className="space-y-3 lg:hidden">{messages}</div>

      {resultBanner}
      {finished && <NotifyPrompt id="aftergame" reason="Tomorrow's 3 puzzles come from the mistakes in today's games. Turn on notifications and we'll remind you once a day, at the time you usually play." />}
    </div>
  );
}
