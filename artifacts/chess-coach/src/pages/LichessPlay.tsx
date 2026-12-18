// Play on Lichess: a real Lichess game on ChessScout's board. Live Play sends
// people here when nobody's on ChessScout (/lichess?seek=10+0&rated=0), or they
// can open it themselves. Finished games are saved into their ChessScout games
// for review. See lib/lichessBoard.ts for how it talks to Lichess.
import { useGoToNextMove } from '@/lib/nextMyMove';
import { useGameBusy } from '@/lib/gameBusy';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { Chess } from 'chess.js';
import { Loader2, X, Flag, Handshake, RotateCcw, Sparkles, ExternalLink, Zap, WifiOff } from 'lucide-react';
import { ChessBoard } from '@/components/ChessBoard';
import { GameOverOverlay, OverlayButton } from '@/components/GameOverOverlay';
import { PT, cardStyle, greenBtn, ghostBtn } from '@/lib/playTheme';
import { apiFetch } from '@/lib/api';
import { rememberLichessGame } from '@/lib/lastLichessGame';
import { useUser } from '@/hooks/use-user';
import { playMoveSound } from '@/context/SettingsContext';
import { MaterialStrip, EvalBar } from '@/components/GameStatusStrip';
import { MoveBrowserBar } from '@/components/MoveBrowserBar';
import { useMoveBrowser, positionsFromSan } from '@/hooks/use-move-browser';
import { ChatBubble, ChatTray, useChatMuted } from '@/components/play/LiveChat';
import { NotifyPrompt } from '@/components/play/NotifyPrompt';
import type { LiveChat } from '@/hooks/use-live-play';
import {
  lichessAuth, connectLichess, disconnectLichess, myLichessRating, syncLichessAuth, seek as lichessSeek, streamEvents, streamGame, playMove, resign, abort, draw, claimVictory,
  nowPlaying, isDaily, exportPgn, lichessChallengeLink, sendChat, chatHistory, isOver, LICHESS_STATUS_TEXT, type LichessGameFull, type LichessState, type LichessPlayer,
} from '@/lib/lichessBoard';

// ChessScout's team on Lichess.
export const LICHESS_TEAM_URL = 'https://lichess.org/team/chessscoutnet';
// Opt-in: one friendly line in the game chat at the start, so opponents know where
// you're playing from. No link (Lichess's chat filter treats outside links as spam),
// once per game, and only when the player has switched it on.
const HELLO_KEY = 'cs_lichess_hello';
const HELLO_SENT = 'cs_lichess_hello_sent';
const HELLO_TEXT = 'Hi! Playing from ChessScout ♞ Good luck, have fun!';
const helloOn = () => { try { return localStorage.getItem(HELLO_KEY) === '1'; } catch { return false; } };
function sayHelloOnce(id: string) {
  if (!helloOn()) return;
  try {
    const sent: string[] = JSON.parse(localStorage.getItem(HELLO_SENT) || '[]');
    if (sent.includes(id)) return;
    localStorage.setItem(HELLO_SENT, JSON.stringify([...sent, id].slice(-50)));
  } catch { return; }
  void sendChat(id, HELLO_TEXT).catch(() => {});
}

function HelloCard() {
  const [on, setOn] = useState(helloOn);
  const flip = () => { const v = !on; setOn(v); try { localStorage.setItem(HELLO_KEY, v ? '1' : '0'); } catch { /* ignore */ } };
  return (
    <button onClick={flip} className="flex w-full items-center gap-3 p-4 text-left" style={cardStyle}>
      <span className="min-w-0 flex-1">
        <span className="block text-[14.5px] font-extrabold" style={{ color: PT.text }}>Say hi from ChessScout</span>
        <span className="block text-[12.5px]" style={{ color: PT.muted }}>Sends one line in the game chat when a Lichess game starts: “{HELLO_TEXT}”</span>
      </span>
      <span className="relative h-6 w-11 shrink-0 rounded-full transition-colors" style={{ background: on ? PT.green : 'rgba(255,255,255,.15)' }}>
        <span className="absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all" style={{ left: on ? 22 : 2 }} />
      </span>
    </button>
  );
}

// A ready-made line for their Lichess profile: profiles are what opponents look at.
const PROFILE_LINE = 'I train and review my games with ChessScout (chessscout.net) ♞';
function ProfileCard() {
  const [copied, setCopied] = useState(false);
  const copy = async () => { try { await navigator.clipboard.writeText(PROFILE_LINE); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { /* ignore */ } };
  return (
    <div className="p-4" style={cardStyle}>
      <p className="text-[14.5px] font-extrabold" style={{ color: PT.text }}>Put ChessScout on your Lichess profile</p>
      <p className="mt-0.5 text-[12.5px]" style={{ color: PT.muted }}>Opponents check your profile. Copy this into your bio, and add chessscout.net under Links:</p>
      <p className="mt-2 rounded-lg px-3 py-2 text-[12.5px]" style={{ background: 'rgba(255,255,255,.05)', color: PT.text }}>{PROFILE_LINE}</p>
      <div className="mt-2.5 flex gap-2">
        <button onClick={() => void copy()} className="flex-1 rounded-lg px-3 py-2 text-[12.5px] font-bold" style={greenBtn}>{copied ? 'Copied' : 'Copy'}</button>
        <a href="https://lichess.org/account/profile" target="_blank" rel="noreferrer" className="flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-[12.5px] font-bold" style={ghostBtn}>Edit profile <ExternalLink size={13} /></a>
      </div>
    </div>
  );
}

// How Lichess players and bots can challenge you: a link that opens Lichess's challenge box.
function ChallengeMeCard({ username }: { username: string }) {
  const [copied, setCopied] = useState(false);
  const link = lichessChallengeLink(username);
  const copy = async () => {
    try {
      if (navigator.share) { await navigator.share({ title: 'Challenge me on Lichess', url: link }); return; }
      await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 1800);
    } catch { /* closed the share sheet */ }
  };
  return (
    <div className="p-4" style={cardStyle}>
      <p className="text-[14.5px] font-extrabold" style={{ color: PT.text }}>Get challenged on Lichess</p>
      <p className="mt-0.5 text-[12.5px]" style={{ color: PT.muted }}>Anyone on Lichess, people or bots, can challenge <b style={{ color: PT.text }}>{username}</b>. While ChessScout is open you'll get a pop-up to accept or decline, and you play it right here (bullet and blitz open on lichess.org). Share this link so friends can challenge you:</p>
      <div className="mt-2.5 flex gap-2">
        <span className="min-w-0 flex-1 truncate rounded-lg px-3 py-2 text-[12px]" style={{ background: 'rgba(255,255,255,.05)', color: PT.muted }}>{link.replace('https://', '')}</span>
        <button onClick={() => void copy()} className="rounded-lg px-3 py-2 text-[12.5px] font-bold" style={greenBtn}>{copied ? 'Copied' : 'Share'}</button>
      </div>
    </div>
  );
}

function TeamCard() {
  return (
    <a href={LICHESS_TEAM_URL} target="_blank" rel="noreferrer" className="flex items-center gap-3 p-4" style={cardStyle}>
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-[20px]" style={{ background: '#81B64C', color: '#fff' }}>♞</span>
      <span className="min-w-0 flex-1">
        <span className="block text-[14.5px] font-extrabold" style={{ color: PT.text }}>Join the ChessScout team on Lichess</span>
        <span className="block text-[12.5px]" style={{ color: PT.muted }}>Team tournaments and team battles with other ChessScout players.</span>
      </span>
      <ExternalLink size={16} style={{ color: PT.muted }} />
    </a>
  );
}

const CLOCKS = [
  { m: 10, i: 0, label: '10 min' }, { m: 10, i: 5, label: '10 | 5' }, { m: 15, i: 10, label: '15 | 10' }, { m: 30, i: 0, label: '30 min' },
];
const fmt = (ms: number) => { const s = Math.max(0, Math.ceil(ms / 1000)); const m = Math.floor(s / 60); return s < 20 ? `${m}:${String(s % 60).padStart(2, '0')}` : `${m}:${String(s % 60).padStart(2, '0')}`; };
const nameOf = (p?: LichessPlayer) => (p?.aiLevel ? `Stockfish level ${p.aiLevel}` : p?.name ?? 'Opponent');

function fromUci(initialFen: string, moves: string) {
  const c = initialFen && initialFen !== 'startpos' ? new Chess(initialFen) : new Chess();
  let last: { from: string; to: string } | null = null;
  for (const u of moves.split(' ').filter(Boolean)) {
    try { const mv = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); last = { from: mv.from, to: mv.to }; } catch { break; }
  }
  return { chess: c, last };
}

export function LichessPlay() {
  const [, navigate] = useLocation();
  const { authUser, refreshAuth } = useUser();
  const [auth, setAuth] = useState(lichessAuth);
  const params = useMemo(() => new URLSearchParams(window.location.search), []);
  const fromLive = params.get('from') === 'live';
  const [rated, setRated] = useState(params.get('rated') === '1');
  const [clock, setClock] = useState(() => { const s = params.get('seek'); const m = s?.match(/^(\d+)\+(\d+)$/); return m ? { m: +m[1], i: +m[2] } : { m: 10, i: 0 }; });
  // Sent from Live Play (or any link with ?seek=): straight into the search, no clock picker first.
  // ?game=ID: open that game (a daily game from the Daily tab or a "your move" alert).
  const gameParam = params.get('game');
  const [phase, setPhase] = useState<'idle' | 'seeking' | 'playing' | 'over'>(() => (gameParam ? 'playing' : params.get('seek') && lichessAuth() ? 'seeking' : 'idle'));
  // Not connected on this device yet: check the account's saved connection before offering Connect.
  const [checking, setChecking] = useState(() => !lichessAuth());
  const [error, setError] = useState<string | null>(null);
  const [confirmEl, setConfirmEl] = useState<HTMLDivElement | null>(null);
  const [gameId, setGameId] = useState<string | null>(() => (gameParam && /^[A-Za-z0-9]{8}$/.test(gameParam) ? gameParam : null));
  const [full, setFull] = useState<LichessGameFull | null>(null);
  const [st, setSt] = useState<LichessState | null>(null);
  const [stAt, setStAt] = useState(0);
  const [gone, setGone] = useState<{ gone: boolean; claimWinInSeconds?: number; at?: number } | null>(null);
  // Opponent left: count down to "Claim win" on their clock, once a second.
  const [, setGoneTick] = useState(0);
  useEffect(() => {
    if (!gone?.gone) return;
    const t = setInterval(() => setGoneTick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [gone?.gone]);
  const [now, setNow] = useState(Date.now());
  const [saving, setSaving] = useState<'idle' | 'saving' | 'saved' | 'failed' | 'notyours'>('idle');
  const [savedId, setSavedId] = useState<number | null>(null);
  const [savedFor, setSavedFor] = useState<string | null>(null); // the Lichess game the saved id belongs to
  // A new game (a rematch or an accepted challenge arrives as gameStart) starts unsaved:
  // otherwise it was never saved and "Review this game" opened the previous game.
  const saveRun = useRef<{ id: string; p: Promise<number | null> } | null>(null);
  useEffect(() => { setSaving('idle'); setSavedId(null); setSavedFor(null); saveRun.current = null; }, [gameId]);
  const seekAbort = useRef<AbortController | null>(null);
  const autoStarted = useRef(false);
  const connectNote = params.get('lichess');

  // Coming back to the app: the connection is kept on their account, wherever the
  // trip back from Lichess finished.
  useEffect(() => {
    const check = () => {
      void syncLichessAuth().then((a) => { if (a) setAuth((cur) => (cur?.token === a.token ? cur : a)); }).finally(() => setChecking(false));
    };
    check();
    const onVis = () => { if (document.visibilityState === 'visible') check(); };
    const onStorage = (e: StorageEvent) => { if (e.key === null || e.key === 'cs_lichess_token') check(); };
    window.addEventListener('focus', check); document.addEventListener('visibilitychange', onVis); window.addEventListener('storage', onStorage);
    return () => { window.removeEventListener('focus', check); document.removeEventListener('visibilitychange', onVis); window.removeEventListener('storage', onStorage); };
  }, []);

  // The account's events: a game starting (from a seek or a challenge) or finishing.
  useEffect(() => {
    if (!auth) return;
    const ac = new AbortController();
    void streamEvents((e) => {
      // A daily game starting (someone took a daily seek) doesn't take over this screen.
      if (e.type === 'gameStart' && isDaily(e.game) && e.game.gameId !== gameParam) return;
      if (e.type === 'gameStart') { seekAbort.current?.abort(); seekAbort.current = null; setGameId(e.game.gameId); setPhase('playing'); setError(null); }
    }, ac.signal).catch(() => {});
    // A game already going (came back to the page): pick it up.
    if (!gameParam) void nowPlaying().then((all) => { const g = all.filter((x) => !isDaily(x)); if (g[0]) { seekAbort.current?.abort(); seekAbort.current = null; setGameId(g[0].gameId); setPhase('playing'); } });
    return () => ac.abort();
  }, [auth]);

  const startSeek = useCallback(async (c = clock, r = rated) => {
    if (!lichessAuth()) { setAuth(null); return; }
    setError(null); setPhase('seeking'); setFull(null); setSt(null); setGameId(null); setSaving('idle'); setSavedId(null);
    const ac = new AbortController(); seekAbort.current = ac;
    try {
      const code = await lichessSeek({ minutes: c.m, increment: c.i, rated: r }, ac.signal);
      if (ac.signal.aborted) return;
      if (code === 429) setError('Lichess asked us to slow down. Try again in a minute.');
      else if (code === 401) { setAuth(null); setError('Your Lichess connection expired. Connect again.'); }
      else if (code >= 400) setError("Lichess couldn't start that search. Try another clock.");
      // On success the gameStart event moves us on; if it never comes, go back to the picker.
      setTimeout(() => setPhase((p) => (p === 'seeking' ? 'idle' : p)), 4000);
    } catch { if (!ac.signal.aborted) { setError("Couldn't reach Lichess. Check your connection."); setPhase('idle'); } }
  }, [clock, rated]);
  const cancelSeek = () => { seekAbort.current?.abort(); seekAbort.current = null; setPhase('idle'); };

  // Sent from Live Play: start looking straight away.
  useEffect(() => {
    if (!auth || autoStarted.current || !params.get('seek')) return;
    autoStarted.current = true;
    // A game already going is picked up by the event stream, so the search starts right away.
    void startSeek();
    return undefined;
  }, [auth]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { seekAbort.current?.abort(); }, []);

  // Chat: what the players say (Lichess's own notices, like "Takeback sent", are left out).
  const [chat, setChat] = useState<LiveChat[]>([]);
  const [chatMuted, setChatMuted] = useChatMuted();
  const promoSent = useRef<string | null>(null);
  const chatId = useRef(0);
  const meRef = useRef('');
  const colorRef = useRef<'w' | 'b'>('w');
  const addChat = (user: string, text: string, at = Date.now()) => {
    if (!user || user.toLowerCase() === 'lichess' || !text.trim()) return;
    const mine = user.toLowerCase() === meRef.current;
    const from: 'w' | 'b' = mine ? colorRef.current : colorRef.current === 'w' ? 'b' : 'w';
    const t = text.slice(0, 140);
    // the same line can arrive twice (sent live and in the earlier-chat load): keep one
    setChat((c) => (c.some((m) => m.from === from && m.text === t && (at === 0 || m.at === 0 || Math.abs(m.at - at) < 5000)) ? c
      : [...c.slice(-30), { id: ++chatId.current, from, text: t, at }]));
  };
  useEffect(() => { setChat([]); }, [gameId]);
  // Played from ChessScout: it goes under the ChessScout tab as well as Lichess, however it gets saved.
  useEffect(() => {
    if (!gameId || phase !== 'playing') return;
    // Opened from a games list: already recorded if it started here (and not, if it started on lichess.org).
    const from = gameId === gameParam ? params.get('from') : null;
    if (from === 'list') return;
    void apiFetch('/api/lichess/board/played', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ gameId, source: from === 'live' ? 'handoff' : 'lichess' }) }).catch(() => {});
  }, [gameId, phase]);

  // The game itself.
  useEffect(() => {
    if (!gameId) return;
    const ac = new AbortController();
    let historyLoaded = false;
    void streamGame(gameId, (x) => {
      if (x.type === 'gameFull') {
        // Who's who, for the chat; and what was said before this page opened.
        colorRef.current = x.black.id === meRef.current ? 'b' : 'w';
        if (!historyLoaded) { historyLoaded = true; void chatHistory(x.id).then((h) => h.forEach((m) => addChat(m.user, m.text, 0))); }
        setFull(x); setSt(x.state); setStAt(Date.now()); if (isOver(x.state.status)) setPhase('over');
        else if (x.state.moves.split(' ').filter(Boolean).length < 2) sayHelloOnce(x.id); }
      else if (x.type === 'gameState') {
        // Move sounds come from the board itself (your sound settings, as in ChessScout games).
        setSt(x); setStAt(Date.now());
        if (isOver(x.status)) { setPhase('over'); playMoveSound('gameEnd'); }
      } else if (x.type === 'opponentGone') setGone(x.gone ? { ...x, at: Date.now() } : null);
      else if (x.type === 'chatLine' && x.room === 'player') addChat(x.username, x.text);
    }, ac.signal).catch(() => {});
    return () => ac.abort();
  }, [gameId]);

  const me = auth?.username.toLowerCase() ?? '';
  meRef.current = me;
  const myColor: 'w' | 'b' = full && full.black.id === me ? 'b' : 'w';
  const pos = useMemo(() => (full && st ? fromUci(full.initialFen, st.moves) : null), [full, st]);
  const plies = st ? st.moves.split(' ').filter(Boolean).length : 0;
  useGameBusy(phase === 'playing');
  const myTurn = !!pos && phase === 'playing' && pos.chess.turn() === myColor && st?.status === 'started';
  const [pending, setPending] = useState<{ fen: string; last: { from: string; to: string } } | null>(null);
  useEffect(() => { setPending(null); }, [st?.moves]);
  // Step back through the moves (as in ChessScout games), and premoves.
  const sans = useMemo(() => pos?.chess.history() ?? [], [pos]);
  const startFen = full && full.initialFen !== 'startpos' ? full.initialFen : undefined;
  const browser = useMoveBrowser(useMemo(() => positionsFromSan(sans, startFen), [sans, startFen]), gameId ?? undefined);
  const [premove, setPremove] = useState<{ from: string; to: string } | null>(null);
  useEffect(() => { if (phase !== 'playing') setPremove(null); }, [phase]);

  // Clocks tick locally between updates (from the second move on, as on Lichess).
  useEffect(() => { if (phase !== 'playing') return; const t = setInterval(() => setNow(Date.now()), 250); return () => clearInterval(t); }, [phase]);
  const running = phase === 'playing' && plies >= 2 && st?.status === 'started';
  const turn = pos?.chess.turn();
  const timeOf = (c: 'w' | 'b') => { if (!st) return 0; const base = c === 'w' ? st.wtime : st.btime; return running && turn === c ? base - (now - stAt) : base; };

  const nextMove = useGoToNextMove(authUser?.id);
  const onMove = async (san: string) => {
    if (!myTurn || !pos || !gameId) return;
    const c = new Chess(pos.chess.fen());
    let mv; try { mv = c.move(san); } catch { return; }
    const uci = `${mv.from}${mv.to}${mv.promotion ?? ''}`;
    setPending({ fen: c.fen(), last: { from: mv.from, to: mv.to } });
    const r = await playMove(gameId, uci);
    if (!r.ok) { setPending(null); setError(r.error || "Lichess didn't accept that move."); return; }
    // A daily game, moved: on to the next daily game waiting on you (if the move didn't end it)
    if (full?.speed === 'correspondence' && !c.isGameOver()) void nextMove.goNext({ lichess: gameId });
  };

  // A premove plays as soon as it's our turn (if it's still legal).
  useEffect(() => {
    if (!premove || !myTurn || !pos || pending) return;
    const pm = premove; setPremove(null);
    try { const c = new Chess(pos.chess.fen()); const mv = c.move({ from: pm.from, to: pm.to, promotion: 'q' }); if (mv) void onMove(mv.san); } catch { /* no longer legal */ }
  }, [myTurn, st?.moves]); // eslint-disable-line react-hooks/exhaustive-deps

  // New game: back to Play, searching ChessScout and Lichess together at the same clock
  // (the game opens straight on the board, whichever finds someone first).
  const newGame = () => {
    const mins = full?.clock ? Math.round(full.clock.initial / 60000) : 10;
    const inc = full?.clock ? Math.round(full.clock.increment / 1000) : 0;
    const same: Record<string, string> = { '10+0': 'rapid_10_0', '10+5': 'rapid_10_5', '15+0': 'rapid_15_0', '15+10': 'rapid_15_10', '30+0': 'classical_30_0', '30+20': 'classical_30_20' };
    const tc = same[`${mins}+${inc}`] ?? (mins >= 15 ? 'rapid_15_0' : 'rapid_10_0');
    navigate(`/live?play=${tc}&mode=${full?.rated ? 'ranked' : 'casual'}`);
  };

  const oppOffersDraw = st && (myColor === 'w' ? st.bdraw : st.wdraw);
  const iOfferDraw = st && (myColor === 'w' ? st.wdraw : st.bdraw);
  const won = st?.winner ? (st.winner === 'white') === (myColor === 'w') : null;
  const outcome: 'win' | 'loss' | 'draw' = st?.winner ? (won ? 'win' : 'loss') : 'draw';

  // The finished game as PGN, built from what this screen already has (every move, both
  // players, the result), for when Lichess is slow to hand out the finished game.
  const boardPgn = useCallback((id: string): string | null => {
    if (!full || !st || full.id !== id || !isOver(st.status) || ['aborted', 'noStart'].includes(st.status)) return null;
    const result = st.winner === 'white' ? '1-0' : st.winner === 'black' ? '0-1' : '1/2-1/2';
    const c = full.initialFen && full.initialFen !== 'startpos' ? new Chess(full.initialFen) : new Chess();
    try { for (const u of st.moves.split(' ').filter(Boolean)) c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || undefined }); } catch { return null; }
    if (c.history().length === 0) return null;
    const d = new Date(), pad = (n: number) => String(n).padStart(2, '0');
    const day = `${d.getUTCFullYear()}.${pad(d.getUTCMonth() + 1)}.${pad(d.getUTCDate())}`;
    const h: [string, string][] = [
      ['Event', `${full.rated ? 'Rated' : 'Casual'} ${full.speed} game`], ['Site', `https://lichess.org/${id}`], ['Date', day],
      ['White', full.white.name ?? nameOf(full.white)], ['Black', full.black.name ?? nameOf(full.black)], ['Result', result],
      ['UTCDate', day], ['UTCTime', `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`],
      ...(full.white.rating ? [['WhiteElo', String(full.white.rating)] as [string, string]] : []),
      ...(full.black.rating ? [['BlackElo', String(full.black.rating)] as [string, string]] : []),
      ...(full.clock ? [['TimeControl', `${Math.round(full.clock.initial / 1000)}+${Math.round(full.clock.increment / 1000)}`] as [string, string]] : []),
      ...(full.initialFen && full.initialFen !== 'startpos' ? [['SetUp', '1'], ['FEN', full.initialFen]] as [string, string][] : []),
    ];
    for (const [k, v] of h) c.setHeader(k, v);
    return c.pgn();
  }, [full, st]);

  // Finished: save it into their ChessScout games for review. Returns the saved game's id.
  const saveGame = useCallback((): Promise<number | null> => {
    if (!gameId || !auth) return Promise.resolve(null);
    const id = gameId; // the game that ended, even if another starts meanwhile
    if (saveRun.current?.id === id) return saveRun.current.p; // already saving this one
    setSaving('saving');
    const p = (async (): Promise<number | null> => {
      try {
        // Their Lichess name is how the import knows which side is theirs.
        if (!authUser?.lichessUsername) {
          await apiFetch('/api/auth/update-profile', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lichessUsername: auth.username }) }).catch(() => {});
          await refreshAuth();
        }
        // Lichess's copy (it has the clock times) if it's ready within a few seconds;
        // otherwise the game as this screen has it.
        let pgn: string | null = null;
        for (let k = 0; k < 3; k++) {
          const x = await exportPgn(id);
          if (x && !/\[Result\s+"\*"\]/.test(x)) { pgn = x; break; }
          await new Promise((r) => setTimeout(r, 1500));
        }
        pgn ??= boardPgn(id);
        if (!pgn) throw new Error('no pgn');
        const r = await apiFetch('/api/games/import-pgn', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pgn, viaChessScout: true, side: myColor === 'b' ? 'black' : 'white' }) });
        const d = await r.json().catch(() => null) as { ids?: number[]; notYours?: number } | null;
        if (!r.ok) throw new Error('import');
        if (d?.notYours) { setSaving('notyours'); return null; }
        const saved = d?.ids?.[0];
        if (typeof saved !== 'number') throw new Error('not saved'); // never point "Review" at some other game
        setSavedId(saved); setSavedFor(id); setSaving('saved');
        rememberLichessGame({ id, side: myColor === 'b' ? 'black' : 'white', at: Date.now(), savedId: saved });
        return saved;
      } catch { setSaving('failed'); saveRun.current = null; return null; }
    })();
    saveRun.current = { id, p };
    return p;
  }, [gameId, auth, authUser?.lichessUsername, refreshAuth, myColor, boardPgn]);
  // "Review this game" works straight away: it finishes the save first if needed.
  const [opening, setOpening] = useState(false);
  const reviewThis = async () => {
    if (saving === 'saved' && savedId && savedFor === gameId) { navigate(`/games/${savedId}`); return; }
    setOpening(true);
    const saved = await saveGame();
    setOpening(false);
    if (saved) navigate(`/games/${saved}`);
  };
  const canReview = phase === 'over' && plies >= 4 && !!st && !['aborted', 'noStart'].includes(st.status) && saving !== 'notyours';
  useEffect(() => {
    if (phase !== 'over' || plies < 4 || st?.status === 'aborted') return;
    // remembered straight away, so "review my last game" finds it even before the save finishes
    if (gameId) rememberLichessGame({ id: gameId, side: myColor === 'b' ? 'black' : 'white', at: Date.now() });
    if (saving === 'idle') void saveGame();
  }, [phase]); // eslint-disable-line react-hooks/exhaustive-deps

  // Rated game over: how did the ratings move? The game itself only carries the ratings
  // from the start. Your account rating updates the moment the game ends, so read that;
  // Lichess's game export (which also has the opponent's change) can lag up to a minute.
  const [diffs, setDiffs] = useState<{ w?: number; b?: number } | null>(null);
  useEffect(() => {
    setDiffs(null);
    if (phase !== 'over' || !gameId || !full?.rated) return;
    const mine = myColor === 'w' ? 'w' : 'b';
    const start = (mine === 'w' ? full.white : full.black)?.rating;
    const speed = full.speed ?? 'rapid';
    let gone = false;
    void (async () => {
      let got: { w?: number; b?: number } = {};
      for (let k = 0; k < 40 && !gone; k++) {
        if (k) await new Promise((r) => setTimeout(r, k < 10 ? 600 : 2500));
        if (got[mine] === undefined && start) {
          const now = await myLichessRating(speed).catch(() => null);
          if (now && now.rating !== start) { got = { ...got, [mine]: now.rating - start }; if (!gone) setDiffs({ ...got }); }
        }
        try {
          const r = await fetch(`https://lichess.org/game/export/${encodeURIComponent(gameId)}?moves=false&clocks=false&evals=false&opening=false`, { headers: { Accept: 'application/json' } });
          if (r.ok) {
            const d = (await r.json()) as { players?: { white?: { ratingDiff?: number }; black?: { ratingDiff?: number } } };
            const w = d.players?.white?.ratingDiff, b = d.players?.black?.ratingDiff;
            if (typeof w === 'number' || typeof b === 'number') { if (!gone) setDiffs({ w, b }); return; }
          }
        } catch { /* try again */ }
      }
    })();
    return () => { gone = true; };
  }, [phase, gameId, full?.rated]); // eslint-disable-line react-hooks/exhaustive-deps
  // The result card waits (up to 3s) for the rating change, so both show together.
  const [ratingWaitOver, setRatingWaitOver] = useState(false);
  useEffect(() => {
    setRatingWaitOver(false);
    if (phase !== 'over') return;
    const t = window.setTimeout(() => setRatingWaitOver(true), 3000);
    return () => window.clearTimeout(t);
  }, [phase, gameId]);
  const myDiff = diffs ? (myColor === 'w' ? diffs.w : diffs.b) : undefined;
  const myStart = (myColor === 'w' ? full?.white : full?.black)?.rating;
  const ratingLine = phase !== 'over' || !full ? null
    : !full.rated ? 'Casual game: ratings don’t change. Pick Rated before you search to play for rating.'
    : typeof myDiff === 'number' && myStart ? `Lichess rating ${myStart} → ${myStart + myDiff} (${myDiff >= 0 ? '+' : ''}${myDiff})`
    : null;

  const top = myColor === 'w' ? 'b' : 'w';
  const player = (c: 'w' | 'b') => (c === 'w' ? full?.white : full?.black);
  const clockChip = (c: 'w' | 'b') => { const on = running && turn === c, low = timeOf(c) < 10_000; return (
    <span className="rounded-lg px-2.5 py-1 font-black tabular-nums lg:hidden" style={{ background: on ? (low ? '#E5484D' : '#F2F2F2') : 'rgba(255,255,255,.08)', color: on ? (low ? '#fff' : '#141414') : low ? '#ec6b6b' : PT.text, fontSize: 'clamp(15px,4vw,19px)' }}>{fmt(timeOf(c))}</span>
  ); };
  const row = (c: 'w' | 'b') => { const p = player(c); return (
    <div className="flex items-center justify-between gap-2 px-1">
      <p className="truncate text-[14px] font-bold" style={{ color: PT.text }}>{p?.title && <span className="mr-1 rounded bg-[#CA3431] px-1 text-[11px] text-white">{p.title}</span>}{nameOf(p)}{p?.rating ? <span className="ml-1.5 font-semibold" style={{ color: PT.muted }}>{p.rating}{p.provisional ? '?' : ''}</span> : null}{(() => { const d = diffs ? (c === 'w' ? diffs.w : diffs.b) : undefined; return typeof d === 'number' && p?.rating ? <span className="ml-1 font-bold" style={{ color: d >= 0 ? PT.green : '#E5484D' }}>→ {p.rating + d} ({d >= 0 ? '+' : ''}{d})</span> : null; })()}{c === myColor && <span className="ml-1.5 text-[9px] font-black uppercase tracking-[0.14em]" style={{ color: PT.green }}>You</span>}</p>
      <span className="flex shrink-0 items-center gap-1.5">
        {c !== myColor && gone?.gone && phase === 'playing' && (() => {
          // On the opponent's clock: they've disconnected, and the count to claiming the win.
          const left = Math.max(0, Math.ceil((gone.claimWinInSeconds ?? 0) - (Date.now() - (gone.at ?? Date.now())) / 1000));
          return left > 0 ? (
            <span className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[12.5px] font-black tabular-nums" style={{ background: '#2A1A1B', color: '#FF7A80', border: '1px solid rgba(255,122,128,.4)' }} title="Your opponent disconnected">
              <WifiOff size={13} /> {left}s
            </span>
          ) : (
            <button onClick={() => void claimVictory(full!.id)} className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[12.5px] font-extrabold" style={greenBtn} title="Your opponent disconnected">
              <WifiOff size={13} /> Claim win
            </button>
          );
        })()}
        {full?.clock && clockChip(c)}
      </span>
    </div>
  ); };

  if (!auth && checking) return <div className="grid min-h-[50vh] place-items-center"><Loader2 className="h-8 w-8 animate-spin" style={{ color: PT.green }} /></div>;
  // ── Not connected ──
  if (!auth) {
    return (
      <div className="mx-auto max-w-[560px] space-y-4 p-4 pb-24">
        <div className="space-y-3 p-6 text-center" style={cardStyle}>
          <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl" style={{ background: '#81B64C', color: '#fff' }}><Zap size={26} /></span>
          <p className="text-[20px] font-black" style={{ color: PT.text }}>{fromLive ? 'Nobody free on ChessScout right now' : 'Play on Lichess'}</p>
          {connectNote && connectNote !== 'connected' && <p className="rounded-xl px-3 py-2 text-[13px] font-semibold" style={{ background: '#121B1D', border: '1px solid rgba(255,255,255,.08)', color: PT.text }}>{connectNote === 'declined' ? 'You chose not to connect Lichess.' : connectNote === 'expired' ? 'That connection took too long. Tap Connect Lichess again.' : "Lichess didn't finish connecting. Tap Connect Lichess to try again."}</p>}
          <p className="text-[12px]" style={{ color: PT.muted }}>Tip: if Lichess asks you to log in and then shows its home page, come back here and tap Connect Lichess once more. You'll go straight to Authorize.</p>
          <p className="text-[13.5px]" style={{ color: PT.muted }}>Connect your Lichess account and we'll find you a real opponent from Lichess's players in seconds, right here on ChessScout. Games count on your Lichess rating and get reviewed here afterwards.</p>
          <button onClick={() => void connectLichess(`/lichess${window.location.search}`)} className="w-full rounded-xl py-3.5 text-[15px] font-extrabold" style={greenBtn}>Connect Lichess</button>
          <p className="text-[11.5px]" style={{ color: PT.muted }}>You'll sign in on lichess.org and come straight back. ChessScout can only play games for you; it can't change your account. Free Lichess account? <a href="https://lichess.org/signup" target="_blank" rel="noreferrer" className="font-bold underline" style={{ color: PT.green }}>Make one</a>.</p>
        </div>
        <div className="flex justify-center gap-2">
          <Link href="/live" className="rounded-xl px-4 py-2.5 text-[13px] font-bold" style={ghostBtn}>Back to Live Play</Link>
          <Link href="/practice" className="rounded-xl px-4 py-2.5 text-[13px] font-bold" style={ghostBtn}>Play a bot</Link>
        </div>
      </div>
    );
  }

  // ── In a game (or just finished) ──
  if ((phase === 'playing' || phase === 'over') && full && st && pos) {
    const resultText = st.winner ? `${won ? 'You won' : 'You lost'} ${LICHESS_STATUS_TEXT[st.status] ?? ''}` : LICHESS_STATUS_TEXT[st.status] ?? 'Draw';
    return (
      <div className="mx-auto max-w-[620px] space-y-2.5 p-3 pb-24">
        {nextMove.banner}
        <div className="flex items-center justify-between text-[12px] font-bold" style={{ color: PT.muted }}>
          <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#81B64C]" />Lichess · {full.clock ? `${full.clock.initial / 60000}+${full.clock.increment / 1000}` : full.daysPerTurn ? `Daily · ${full.daysPerTurn} day${full.daysPerTurn > 1 ? 's' : ''} a move` : full.speed} · {full.rated ? 'Rated' : 'Casual'}</span>
          <a href={`https://lichess.org/${full.id}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline">On lichess.org <ExternalLink size={12} /></a>
        </div>
        {full.speed === 'correspondence' && <Link href="/daily" className="inline-block text-[12.5px] font-bold" style={{ color: PT.muted }}>← Daily games</Link>}
        <div className="relative">{row(top)}<ChatBubble chat={chat} side={top} muted={chatMuted} /></div>
        <MaterialStrip fen={pending?.fen ?? pos.chess.fen()} color={top} className="px-1" />
        <ChessBoard fen={browser.viewing && browser.fen ? browser.fen : pending?.fen ?? pos.chess.fen()} flipped={myColor === 'b'} lastMove={browser.viewing ? browser.lastMove : pending?.last ?? pos.last}
          practiceMode={myTurn && !pending && !browser.viewing} expectedMoveSan={null} onMovePlayed={(san) => void onMove(san)} confirmTarget={confirmEl}
          premoveMode={!myTurn && phase === 'playing' && !browser.viewing} premoveColor={myColor} premove={premove} onPremoveSet={(p) => setPremove(p)}
          sidePanel={full.clock ? {
            clocks: {
              top: { name: nameOf(player(top)), text: fmt(timeOf(top)), active: running && turn === top, low: timeOf(top) < 10_000, moves: Math.floor((plies + (top === 'w' ? 1 : 0)) / 2) },
              bottom: { name: 'You', text: fmt(timeOf(myColor)), active: running && turn === myColor, low: timeOf(myColor) < 10_000, moves: Math.floor((plies + (myColor === 'w' ? 1 : 0)) / 2) },
            },
            status: phase !== 'playing' ? 'Game over' : myTurn ? 'Your move' : 'Opponent to move',
          } : undefined}
          boardOverlay={phase === 'over' && (!full.rated || typeof myDiff === 'number' || ratingWaitOver) ? (
            <GameOverOverlay gameKey={full.id} checkmate={st.status === 'mate'} delayMs={st.status === 'mate' ? 1000 : 0} outcome={outcome} yourColor={myColor === 'w' ? 'white' : 'black'} ratingDelta={myDiff ?? null} subtitle={ratingLine ? `${LICHESS_STATUS_TEXT[st.status] ?? ''}${LICHESS_STATUS_TEXT[st.status] ? ' · ' : ''}${ratingLine}` : LICHESS_STATUS_TEXT[st.status]}
              actions={<>
                {canReview && <OverlayButton primary onClick={() => void reviewThis()}>{opening ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />} Review this game</OverlayButton>}
                {full.speed === 'correspondence'
                  ? <OverlayButton onClick={() => navigate('/daily')}>Daily games</OverlayButton>
                  : <OverlayButton onClick={newGame}><RotateCcw size={15} /> New game</OverlayButton>}
              </>} />
          ) : undefined} />
        {/* Confirm / Cancel floats here, right under the board and well away from the bottom menu. */}
        <div ref={setConfirmEl} className="relative" />
        <MaterialStrip fen={pending?.fen ?? pos.chess.fen()} color={myColor} className="-mt-1 px-1" />
        <div className="relative">{row(myColor)}<ChatBubble chat={chat} side={myColor} /></div>
        <MoveBrowserBar browser={browser} yourTurn={myTurn} />
        {!full.white.aiLevel && !full.black.aiLevel && (
          <div className="space-y-1.5">
            <ChatTray onSend={(t) => {
              // The ChessScout line goes once a game at most (Lichess doesn't like repeated advertising).
              if (/chessscout\.net/i.test(t)) { if (promoSent.current === full.id) return; promoSent.current = full.id; }
              void sendChat(full.id, t);
            }} disabled={phase !== 'playing' && phase !== 'over'} muted={chatMuted} setMuted={setChatMuted} allowText />
            {chat.length > 0 && (
              <div className="max-h-28 space-y-0.5 overflow-y-auto rounded-lg px-2.5 py-1.5 text-[12.5px]" style={{ background: 'rgba(255,255,255,0.04)' }}>
                {chat.filter((m) => !chatMuted || m.from === myColor).slice(-6).map((m) => (
                  <p key={m.id} style={{ color: PT.text }}><span className="font-bold" style={{ color: m.from === myColor ? PT.green : PT.muted }}>{m.from === myColor ? 'You' : nameOf(player(top))}:</span> {m.text}</p>
                ))}
              </div>
            )}
          </div>
        )}
        {premove && !myTurn && phase === 'playing' && (
          <div className="flex items-center justify-between rounded-lg px-3 py-2 text-xs" style={{ background: 'rgba(255,140,90,0.35)', color: '#fff', border: '1px solid rgba(255,140,90,0.35)' }}>
            <span>Premove: {premove.from} → {premove.to}</span>
            <button onClick={() => setPremove(null)} className="inline-flex items-center gap-1 font-bold"><X className="h-3 w-3" /> Cancel</button>
          </div>
        )}
        {oppOffersDraw && phase === 'playing' && (
          <div className="flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-[13px] font-bold" style={{ ...cardStyle, color: PT.text }}>
            <span>{nameOf(player(top))} offers a draw</span>
            <span className="flex gap-2"><button onClick={() => void draw(full.id, true)} className="rounded-lg px-3 py-1.5" style={greenBtn}>Accept</button><button onClick={() => void draw(full.id, false)} className="rounded-lg px-3 py-1.5" style={ghostBtn}>Decline</button></span>
          </div>
        )}
        {phase === 'playing' ? (
          <div className="flex justify-center gap-2">
            {plies < 2 ? (
              <button onClick={() => void abort(full.id)} className="flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-[13px] font-bold" style={ghostBtn}><X size={15} /> Abort</button>
            ) : (<>
              <button onClick={() => void draw(full.id, true)} disabled={!!iOfferDraw} className="flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-[13px] font-bold disabled:opacity-50" style={ghostBtn}><Handshake size={15} /> {iOfferDraw ? 'Draw offered' : 'Offer draw'}</button>
              <button onClick={() => { if (confirm('Resign this game?')) void resign(full.id); }} className="flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-[13px] font-bold" style={ghostBtn}><Flag size={15} /> Resign</button>
            </>)}
          </div>
        ) : (
          <div className="space-y-2 p-4 text-center" style={cardStyle}>
            <p className="text-[15px] font-black" style={{ color: PT.text }}>{resultText}</p>
            {/* The engine's view only once the game is over (never during a game). */}
            <EvalBar fen={pos.chess.fen()} />
            {saving === 'saving' && <p className="text-[12.5px]" style={{ color: PT.muted }}><Loader2 className="mr-1 inline h-3.5 w-3.5 animate-spin" />Saving it to your games…</p>}
            {canReview && <button onClick={() => void reviewThis()} disabled={opening} className="w-full rounded-xl py-3 text-[14px] font-extrabold" style={greenBtn}>{opening ? <><Loader2 className="mr-1 inline h-4 w-4 animate-spin" />Saving, then opening…</> : 'Review this game'}</button>}
            {saving === 'notyours' && <p className="text-[12.5px]" style={{ color: PT.muted }}>This Lichess account ({auth.username}) isn't the one linked to your ChessScout account, so the game wasn't added. Change your Lichess username in Settings to save these games.</p>}
            {saving === 'failed' && <button onClick={() => void saveGame()} className="w-full rounded-xl py-2.5 text-[13px] font-bold" style={ghostBtn}>Couldn't save it to your games. Try again</button>}
            {full.speed === 'correspondence'
              ? <Link href="/daily" className="block w-full rounded-xl py-3 text-[14px] font-extrabold" style={saving === 'saved' ? ghostBtn : greenBtn}>Daily games</Link>
              : <button onClick={newGame} className="w-full rounded-xl py-3 text-[14px] font-extrabold" style={saving === 'saved' ? ghostBtn : greenBtn}>New game</button>}
            <a href={LICHESS_TEAM_URL} target="_blank" rel="noreferrer" className="block pt-1 text-[12.5px] font-bold underline" style={{ color: PT.green }}>♞ Join the ChessScout team on Lichess</a>
            <NotifyPrompt id="aftergame" reason="Tomorrow's 3 puzzles come from the mistakes in today's games. Turn on notifications and we'll remind you once a day, at the time you usually play." />
          </div>
        )}
        {error && <p className="text-center text-[13px]" style={{ color: PT.red }}>{error}</p>}
      </div>
    );
  }

  // ── Picking a clock / looking for an opponent ──
  return (
    <div className="mx-auto max-w-[560px] space-y-4 p-4 pb-24">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black" style={{ color: PT.text }}>Play on Lichess</h1>
          <p className="text-[13px]" style={{ color: PT.muted }}>Connected as <span className="font-bold" style={{ color: PT.text }}>{auth.username}</span></p>
        </div>
        <button onClick={() => { void disconnectLichess(); setAuth(null); }} className="rounded-xl px-3 py-2 text-[12px] font-bold" style={ghostBtn}>Disconnect</button>
      </div>
      {phase === 'seeking' ? (
        <div className="space-y-4 p-6 text-center" style={cardStyle}>
          <Loader2 className="mx-auto h-10 w-10 animate-spin" style={{ color: PT.green }} />
          <div>
            <p className="text-lg font-black" style={{ color: PT.text }}>{fromLive ? 'Nobody on ChessScout, so finding you a Lichess opponent…' : 'Finding you an opponent on Lichess…'}</p>
            <p className="mt-1 text-sm" style={{ color: PT.muted }}>{clock.m} min{clock.i ? ` | ${clock.i}` : ''} · {rated ? 'Rated' : 'Casual'}</p>
          </div>
          <button onClick={cancelSeek} className="inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold" style={ghostBtn}><X className="h-4 w-4" /> Cancel</button>
        </div>
      ) : (
        <div className="space-y-3 p-5" style={cardStyle}>
          <div className="grid grid-cols-2 gap-2">
            {CLOCKS.map((c) => (
              <button key={c.label} onClick={() => { setClock(c); void startSeek(c, rated); }} className="rounded-xl py-3 text-[15px] font-extrabold" style={clock.m === c.m && clock.i === c.i ? greenBtn : ghostBtn}>{c.label}</button>
            ))}
          </div>
          <div className="flex justify-center gap-2">
            {([[false, 'Casual'], [true, 'Rated']] as const).map(([v, t]) => (
              <button key={t} onClick={() => setRated(v)} className="rounded-full px-3.5 py-1.5 text-[12.5px] font-bold" style={rated === v ? greenBtn : ghostBtn}>{t}</button>
            ))}
          </div>
          <p className="text-center text-[11.5px]" style={{ color: PT.muted }}>Lichess only lets apps play 10 minutes and longer. Rated games count on your Lichess rating.</p>
        </div>
      )}
      {error && <p className="text-center text-[13px]" style={{ color: PT.red }}>{error}</p>}
      {auth && phase === 'idle' && <><HelloCard /><ChallengeMeCard username={auth.username} /><ProfileCard /></>}
      <TeamCard />
      <div className="flex justify-center"><Link href="/live" className="rounded-xl px-4 py-2.5 text-[13px] font-bold" style={ghostBtn}>Back to Live Play</Link></div>
    </div>
  );
}

export function LichessCallback() {
  const [, navigate] = useLocation();
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    void import('@/lib/lichessBoard').then(({ finishLichessConnect }) => finishLichessConnect(window.location.search)).then((r) => {
      if (r.ok) navigate(r.returnTo, { replace: true } as never); else setErr(r.error);
    });
  }, [navigate]);
  return (
    <div className="mx-auto max-w-[480px] p-6 text-center">
      {err ? (<>
        <p className="text-[16px] font-black" style={{ color: PT.text }}>{err}</p>
        <button onClick={() => void connectLichess()} className="mt-4 rounded-xl px-5 py-3 text-[14px] font-extrabold" style={greenBtn}>Connect Lichess</button>
      </>) : <Loader2 className="mx-auto h-8 w-8 animate-spin" style={{ color: PT.green }} />}
    </div>
  );
}

export default LichessPlay;
