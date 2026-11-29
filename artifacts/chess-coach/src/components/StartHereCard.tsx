// "Start here" (Home and Games, a member's first week): the move that decided their
// latest reviewed game, today's 3 puzzles from their games, and (for free members
// who can still take it) the Pro trial. One card, not a popup; it goes away after
// their first week. Outside the first week, `fallback` shows instead (e.g. Today's 3).
import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'wouter';
import { Check, ChevronRight } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { startTrial } from '@/lib/startTrial';
import { trackFunnelEvent } from '@/lib/funnelTracking';

type StartHere = {
  show: boolean;
  game?: { id: number; opponent: string; result: string | null; move: string | null; better: string | null; mine: boolean; from: number | null; to: number | null } | null;
  daily?: { doneToday: boolean; streak: number };
  trial?: boolean;
};
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const trialTrack = (event: 'card_shown' | 'card_start') => {
  void apiFetch('/api/trial/track', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ event }) }).catch(() => {});
};
let cached: StartHere | null = null; // Home and Games share one answer per visit

export function StartHereCard({ className = '', card, border, muted, fallback = null, hideWhenShown = false }: { className?: string; card: string; border: string; muted: string; fallback?: ReactNode; /** render nothing in the first week (the card is shown elsewhere on the page) */ hideWhenShown?: boolean }) {
  const [s, setS] = useState<StartHere | null>(cached);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => {
    let off = false;
    void apiFetch(`/api/start-here?day=${today()}`, { credentials: 'include' }).then((r) => (r.ok ? r.json() : { show: false })).then((d: StartHere) => {
      if (off) return;
      cached = d; setS(d);
    }).catch(() => { if (!off) setS({ show: false }); });
    return () => { off = true; };
  }, []);
  const trialOn = !!(s?.show && s.trial);
  useEffect(() => { if (trialOn && !hideWhenShown) { trialTrack('card_shown'); trackFunnelEvent('trial_card_shown'); } }, [trialOn]);

  if (!s) return null;
  if (!s.show) return <>{fallback}</>;
  if (hideWhenShown) return null;
  const g = s.game;
  const row = 'flex items-center gap-3 rounded-[14px] px-3.5 py-3';
  const tryPro = async () => {
    trialTrack('card_start'); trackFunnelEvent('trial_card_clicked');
    setBusy(true); setErr('');
    const e = await startTrial('coach');
    if (e) { setErr(e); setBusy(false); }
  };
  return (
    <section className={`rounded-[20px] p-4 ${className}`} style={{ background: card, border: `1px solid ${border}` }}>
      <p className="text-[11.5px] font-black uppercase tracking-[.12em]" style={{ color: muted }}>Start here</p>
      <div className="mt-2.5 space-y-2">
        {g ? (
          <Link href={`/games/${g.id}?review=1&first=1`} className={row} style={{ background: '#1A2426', border: '1px solid rgba(129,182,76,.45)' }}>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-extrabold leading-tight text-white">
                {g.move ? (g.mine ? 'The move that decided your last game' : 'Where your last game turned') : `Your game vs ${g.opponent} is reviewed`}
              </span>
              <span className="mt-0.5 block text-[12.5px] leading-snug" style={{ color: '#AEB6B3' }}>
                {g.move
                  ? <>vs {g.opponent}: <b className="text-white">{g.move}</b>{g.from != null && g.to != null ? <>, your winning chances {g.from}% → {g.to}%</> : null}.{g.better && g.mine ? <> Find the better move.</> : null}</>
                  : 'See every move graded, and the one that mattered most.'}
              </span>
            </span>
            <ChevronRight size={18} className="shrink-0" style={{ color: '#81B64C' }} />
          </Link>
        ) : (
          <div className={row} style={{ background: '#1A2426' }}>
            <span className="h-4 w-4 shrink-0 animate-spin rounded-full border-2" style={{ borderColor: '#81B64C transparent #81B64C #81B64C' }} />
            <span className="text-[13px] leading-snug" style={{ color: '#AEB6B3' }}>Your games are being reviewed. Your last game's deciding move shows up here in a few minutes.</span>
          </div>
        )}
        <Link href="/daily-three" className={row} style={{ background: '#1A2426' }}>
          <span className="min-w-0 flex-1">
            <span className="block text-[14.5px] font-extrabold leading-tight text-white">{s.daily?.doneToday ? 'Today’s 3: done' : 'Today’s 3 puzzles'}</span>
            <span className="mt-0.5 block text-[12.5px] leading-snug" style={{ color: '#AEB6B3' }}>
              {s.daily?.doneToday ? 'Three new ones tomorrow.' : 'Positions from your own games where the better move was there. About 2 minutes.'}
            </span>
          </span>
          {s.daily && s.daily.streak > 0 && <span className="shrink-0 rounded-full px-2.5 py-1 text-[12px] font-black tabular-nums" style={{ background: 'rgba(255,255,255,.06)', color: '#E8B447' }}>{s.daily.streak} day{s.daily.streak === 1 ? '' : 's'}</span>}
          {s.daily?.doneToday ? <Check size={18} className="shrink-0" style={{ color: '#81B64C' }} /> : <ChevronRight size={18} className="shrink-0" style={{ color: muted }} />}
        </Link>
        {s.trial && (
          <div className="rounded-[14px] px-3.5 py-3" style={{ background: '#1A2426', border: '1px solid rgba(232,180,71,.35)' }}>
            <div className="flex items-center gap-2">
              <span className="shrink-0 rounded-md px-1.5 py-0.5 text-[10.5px] font-black uppercase tracking-wide" style={{ background: '#E8B447', color: '#1C1C1C' }}>Pro</span>
              <span className="text-[14.5px] font-extrabold text-white">Your coach on every move</span>
            </div>
            <p className="mt-1 text-[12.5px] leading-snug" style={{ color: '#AEB6B3' }}>What you did well and what you missed, in plain English, on every game; your weak spots across all your games; courses from your own mistakes.</p>
            <button onClick={() => void tryPro()} disabled={busy} className="mt-2.5 w-full rounded-xl py-2.5 text-[13.5px] font-extrabold disabled:opacity-60" style={{ background: '#81B64C', color: '#06110A' }}>
              {busy ? 'Opening…' : 'Try Pro free for 3 days'}
            </button>
            <p className="mt-1.5 text-center text-[11px]" style={{ color: muted }}>Cancel any time before it ends and you pay nothing.</p>
            {err && <p className="mt-1 text-[11.5px] font-bold text-[#FF7A80]">{err}</p>}
          </div>
        )}
      </div>
    </section>
  );
}
