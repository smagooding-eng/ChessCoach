// Admin > Engagement: are the newer features used? Who opens them, who comes back to them,
// how far people get on the Learn Path, badges earned, and in-feature actions.
import { useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api';

type Data = {
  days: number; activeMembers: number;
  pages: { name: string; path: string; users: number; views: number; repeatUsers: number; pctOfActive: number }[];
  learnPath: { totals: { users: number; steps: number; new_users: number } | null; steps: { kind: string; users: number }[]; levels: { level: number; started: number; finished: number }[] };
  dailyScout: { players: number; solved: number } | null; todaysThree: { started: number; finished: number; users: number } | null;
  sprint: { players: number; best: number } | null; live: { member: number; bot: number; players: number } | null;
  badges: { kinds: { kind: string; earned: number; users: number }[]; top: { name: string; kind: string; users: number }[] };
  events: { feature: string; action: string; users: number; times: number }[];
};
const C = { card: '#121B1D', line: 'rgba(255,255,255,.07)', text: '#F5F7F6', muted: '#9AA5A3', green: '#81B64C' };
const STEP_NAMES: Record<string, string> = { lesson: 'Lesson', tactic: 'Tactic practice', puzzles: 'Puzzles', white: 'Opening (White)', black: 'Opening (Black)', trap: 'Trap', bot: 'Beat the bot', review: 'Review that game', recent: 'Review a recent game' };

function Box({ title, children }: { title: string; children: React.ReactNode }) {
  return <div className="rounded-2xl p-4" style={{ background: C.card, border: `1px solid ${C.line}`, color: C.text }}><b className="mb-2.5 block text-[15px]">{title}</b>{children}</div>;
}
function Stat({ v, l }: { v: number | string; l: string }) {
  return <div className="rounded-xl px-3 py-2" style={{ background: '#182123' }}><b className="block text-[20px] font-black">{v}</b><span className="text-[11.5px]" style={{ color: C.muted }}>{l}</span></div>;
}

export function FeatureUsagePanel() {
  const [days, setDays] = useState(7);
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    setD(null); setErr(false);
    apiFetch(`/api/admin/feature-usage?days=${days}`, { credentials: 'include' }).then((r) => (r.ok ? r.json() : Promise.reject())).then(setD).catch(() => setErr(true));
  }, [days]);
  const maxUsers = Math.max(1, ...(d?.pages.map((p) => p.users) ?? [1]));
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-[18px] font-black" style={{ color: C.text }}>Feature usage</h2>
        <div className="flex gap-1">{[1, 7, 30].map((n) => (
          <button key={n} onClick={() => setDays(n)} className="rounded-lg px-2.5 py-1 text-[12.5px] font-bold" style={days === n ? { background: C.green, color: '#06110A' } : { background: C.card, color: C.muted }}>{n === 1 ? '24h' : `${n}d`}</button>
        ))}</div>
      </div>
      {err && <p className="text-[13px]" style={{ color: '#ec6b6b' }}>Couldn't load feature usage.</p>}
      {!d && !err && <p className="text-[13px]" style={{ color: C.muted }}>Loading…</p>}
      {d && <>
        <Box title={`Who opens each feature · ${d.activeMembers} members active in ${d.days === 1 ? '24 hours' : `${d.days} days`}`}>
          <div className="space-y-1.5">
            {d.pages.map((p) => (
              <div key={p.path} className="grid grid-cols-[150px_1fr_auto] items-center gap-2 text-[12.5px]">
                <span className="truncate">{p.name}</span>
                <span className="h-2.5 rounded-full" style={{ background: '#182123' }}><span className="block h-full rounded-full" style={{ width: `${(p.users / maxUsers) * 100}%`, background: C.green }} /></span>
                <span className="tabular-nums" style={{ color: C.muted }}><b style={{ color: C.text }}>{p.users}</b> members ({p.pctOfActive}%) · {p.repeatUsers} came back · {p.views} views</span>
              </div>
            ))}
          </div>
        </Box>
        <div className="grid gap-3 md:grid-cols-2">
          <Box title="Learn Path">
            <div className="mb-3 grid grid-cols-3 gap-2">
              <Stat v={d.learnPath.totals?.users ?? 0} l="members ever started" />
              <Stat v={d.learnPath.totals?.new_users ?? 0} l={`did a step (${d.days}d)`} />
              <Stat v={d.learnPath.totals?.steps ?? 0} l="steps done, all time" />
            </div>
            <p className="mb-1 text-[11.5px] font-bold uppercase tracking-wider" style={{ color: C.muted }}>Members per step ({d.days}d)</p>
            {d.learnPath.steps.map((s) => <div key={s.kind} className="flex justify-between text-[12.5px]"><span>{STEP_NAMES[s.kind] ?? s.kind}</span><b>{s.users}</b></div>)}
            <p className="mb-1 mt-2.5 text-[11.5px] font-bold uppercase tracking-wider" style={{ color: C.muted }}>Levels (all time): started → finished</p>
            {d.learnPath.levels.map((l) => <div key={l.level} className="flex justify-between text-[12.5px]"><span>Level {l.level}</span><span><b>{l.started}</b> → <b style={{ color: C.green }}>{l.finished}</b></span></div>)}
          </Box>
          <Box title="Daily habits & play">
            <div className="grid grid-cols-2 gap-2">
              <Stat v={d.dailyScout?.players ?? 0} l={`Daily Scout players (${d.dailyScout?.solved ?? 0} solves)`} />
              <Stat v={d.todaysThree?.users ?? 0} l={`Today's 3 members (${d.todaysThree?.finished ?? 0}/${d.todaysThree?.started ?? 0} finished)`} />
              <Stat v={d.sprint?.players ?? 0} l={`Scout Sprint players (best ${d.sprint?.best ?? 0})`} />
              <Stat v={d.live?.players ?? 0} l={`Live players · ${d.live?.member ?? 0} member games, ${d.live?.bot ?? 0} bot games`} />
            </div>
          </Box>
          <Box title="Badges earned">
            <div className="mb-2 grid grid-cols-3 gap-2">{d.badges.kinds.map((k) => <Stat key={k.kind} v={k.earned} l={`${k.kind} · ${k.users} members`} />)}</div>
            {d.badges.top.map((b) => <div key={b.name + b.kind} className="flex justify-between text-[12.5px]"><span>{b.name} <span style={{ color: C.muted }}>({b.kind})</span></span><b>{b.users}</b></div>)}
          </Box>
          <Box title="In-feature actions">
            {!d.events.length && <p className="text-[12.5px]" style={{ color: C.muted }}>Nothing recorded yet.</p>}
            {d.events.map((e) => <div key={e.feature + e.action} className="flex justify-between text-[12.5px]"><span>{e.feature} · {e.action.replace(/_/g, ' ')}</span><span><b>{e.users}</b> <span style={{ color: C.muted }}>people, {e.times}×</span></span></div>)}
          </Box>
        </div>
      </>}
    </div>
  );
}
