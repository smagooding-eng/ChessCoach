// Pre-moves for live games (ChessScout.net and Lichess): a queue of planned moves made while
// it's the opponent's turn, played one per turn as soon as it's yours.
//  - A pre-move only has to fit how the piece moves (blockers may be gone by then), and it may
//    land on your own piece's square: the usual "recapture" pre-move.
//  - The board shows the pre-moves already made (pieces moved), so you can plan several.
//  - When it's your turn the first one is played if it's legal then; if not, the whole
//    queue is cancelled (and you're told).
//  - Cancel all: right-click the board, press Esc, tap an empty square or an opponent's piece,
//    or the Cancel button.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';

export type Premove = { from: string; to: string; promotion?: string };
type Grid = (string | null)[][]; // [rank 8..1][file a..h], 'wP', 'bK', ...

export const MAX_PREMOVES = 6;

function parse(fen: string): Grid {
  const rows = (fen.split(' ')[0] || '').split('/');
  return Array.from({ length: 8 }, (_, r) => {
    const out: (string | null)[] = [];
    for (const ch of rows[r] || '8') {
      if (/\d/.test(ch)) for (let i = 0; i < Number(ch); i++) out.push(null);
      else out.push((ch === ch.toUpperCase() ? 'w' : 'b') + ch.toUpperCase());
    }
    while (out.length < 8) out.push(null);
    return out.slice(0, 8);
  });
}
function place(g: Grid, rest: string[]): string {
  const rows = g.map((row) => {
    let s = '', e = 0;
    for (const p of row) {
      if (!p) { e++; continue; }
      if (e) { s += e; e = 0; }
      s += p[0] === 'w' ? p[1] : p[1].toLowerCase();
    }
    return s + (e ? e : '');
  });
  return [rows.join('/'), ...rest].join(' ');
}
const at = (sq: string) => ({ r: 8 - Number(sq[1]), f: sq.charCodeAt(0) - 97 });
const valid = (sq: string) => /^[a-h][1-8]$/.test(sq);

/** Does this fit how the piece on `from` moves (ignoring pieces in between and whose turn)? */
export function premoveFits(fen: string, pm: Premove, color: 'w' | 'b'): boolean {
  if (!valid(pm.from) || !valid(pm.to) || pm.from === pm.to) return false;
  const g = parse(fen);
  const a = at(pm.from), b = at(pm.to);
  const p = g[a.r][a.f];
  if (!p || p[0] !== color) return false;
  const dr = b.r - a.r, df = b.f - a.f, ar = Math.abs(dr), af = Math.abs(df);
  switch (p[1]) {
    case 'N': return (ar === 1 && af === 2) || (ar === 2 && af === 1);
    case 'B': return ar === af;
    case 'R': return ar === 0 || af === 0;
    case 'Q': return ar === af || ar === 0 || af === 0;
    case 'K': {
      if (ar <= 1 && af <= 1) return true;
      const home = color === 'w' ? 7 : 0; // castling: two squares along the home rank from e
      return a.r === home && b.r === home && a.f === 4 && (b.f === 6 || b.f === 2);
    }
    case 'P': {
      const fwd = color === 'w' ? -1 : 1, start = color === 'w' ? 6 : 1;
      if (df === 0) return dr === fwd || (a.r === start && dr === 2 * fwd);
      return af === 1 && dr === fwd; // a capture: something may be there by then
    }
  }
  return false;
}

/** The board as it will look once the queued pre-moves are made (for drawing and planning). */
export function applyPremoves(fen: string, list: Premove[]): string {
  if (!list.length) return fen;
  const g = parse(fen);
  for (const pm of list) {
    const a = at(pm.from), b = at(pm.to);
    const p = g[a.r][a.f];
    if (!p) continue;
    g[a.r][a.f] = null;
    let put = p;
    if (p[1] === 'P' && (b.r === 0 || b.r === 7)) put = p[0] + (pm.promotion ?? 'q').toUpperCase();
    g[b.r][b.f] = put;
    if (p[1] === 'K' && Math.abs(b.f - a.f) === 2) { // castle: bring the rook across
      const rf = b.f === 6 ? 7 : 0, nf = b.f === 6 ? 5 : 3;
      if (g[a.r][rf]?.[1] === 'R') { g[a.r][nf] = g[a.r][rf]; g[a.r][rf] = null; }
    }
  }
  return place(g, fen.split(' ').slice(1));
}

/** Squares a pre-move from `from` could go to (for the dots when a piece is picked). */
export function premoveTargets(fen: string, from: string, color: 'w' | 'b'): string[] {
  const out: string[] = [];
  for (let f = 0; f < 8; f++) for (let r = 1; r <= 8; r++) {
    const sq = String.fromCharCode(97 + f) + r;
    if (premoveFits(fen, { from, to: sq }, color)) out.push(sq);
  }
  return out;
}

/**
 * The pre-move queue for one live game.
 *  fen: the real position. myTurn: it's my move now (and nothing is waiting to be sent).
 *  play(from, to, promotion) sends a move; it's only called with a move that's legal now.
 */
export function usePremoves(opts: { fen: string | null | undefined; planFen?: string | null; color: 'w' | 'b' | null | undefined; myTurn: boolean; active: boolean; gameKey: string | number | null | undefined; play: (m: { from: string; to: string; promotion?: string; san: string; fen: string }) => void }) {
  const { fen, color, myTurn, active, gameKey, play } = opts;
  const plan = opts.planFen || fen;
  const [queue, setQueue] = useState<Premove[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const noticeTimer = useRef<number | null>(null);
  const say = useCallback((t: string) => {
    setNotice(t);
    if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(null), 2200);
  }, []);
  const clear = useCallback(() => setQueue([]), []);

  // a new game, or the game is over: nothing queued
  useEffect(() => { setQueue([]); }, [gameKey]);
  useEffect(() => { if (!active) setQueue([]); }, [active]);

  const shown = useMemo(() => (plan ? applyPremoves(plan, queue) : null), [plan, queue]);

  /** Add a pre-move (from the board as currently shown, pre-moves included). */
  const add = useCallback((pm: Premove) => {
    if (!plan || !color) return;
    if (pm.from === pm.to) return;
    const board = applyPremoves(plan, queue);
    if (!premoveFits(board, pm, color)) return;
    setQueue((q) => (q.length >= MAX_PREMOVES ? q : [...q, pm]));
  }, [plan, color, queue]);

  // our turn: play the first pre-move if it's legal now; otherwise drop them all
  const lastFen = useRef<string | null>(null);
  useEffect(() => {
    if (!active || !myTurn || !fen || !queue.length) return;
    if (lastFen.current === fen) return;
    lastFen.current = fen;
    const [first, ...rest] = queue;
    let m: { san: string; promotion?: string } | null = null;
    try { m = new Chess(fen).move({ from: first.from, to: first.to, promotion: first.promotion ?? 'q' }); } catch { m = null; }
    if (!m) { setQueue([]); say(queue.length > 1 ? 'Pre-moves cancelled: the first one isn\'t legal now' : 'Pre-move cancelled: it isn\'t legal now'); return; }
    setQueue(rest);
    play({ from: first.from, to: first.to, promotion: m.promotion, san: m.san, fen });
  }, [active, myTurn, fen, queue, play, say]);

  // Esc cancels
  useEffect(() => {
    if (!queue.length) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setQueue([]); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [queue.length]);

  return { queue, add, clear, shownFen: shown, notice };
}
