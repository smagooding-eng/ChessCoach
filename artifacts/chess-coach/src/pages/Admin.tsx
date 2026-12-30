import { FeatureUsagePanel } from '@/components/admin/FeatureUsagePanel';
import { BacklinkGapPanel } from '@/components/admin/BacklinkGapPanel';
import { FreeAiPanel } from '@/components/admin/FreeAiPanel';
import { useEffect, useState, useCallback, useRef, useMemo } from 'react';
import './admin.css';
import { useLocation } from 'wouter';
import { useUser } from '@/hooks/use-user';
import { apiFetch } from '@/lib/api';
import { useDashboardRedesignFlag, setDashboardRedesignEnabled, usePhotoImagesFlag, setPhotoImagesEnabled, useDefaultLook, saveDefaultLook, type DefaultLook } from '@/hooks/use-app-config';
import { PIECE_SHAPES, PIECE_STYLES, BOARD_THEMES, BOARD_TEXTURES, BG_PHOTOS, CARD_GLASS, isPhotoBoard, type BoardTexture } from '@/context/SettingsContext';
import { PIECE_THEME_TYPES } from '@/lib/pieceThemes';
import { BOARD_GROUPS } from '@/lib/boardGroups';
import { cn } from '@/lib/utils';
import { Link } from 'wouter';
import { TournamentsAdminPanel } from '@/components/admin/TournamentsAdminPanel';
import { motion, AnimatePresence } from 'framer-motion';
import { ClubOutreachPanel } from '@/components/admin/ClubOutreachPanel';
import { TrafficExportPanel } from '@/components/admin/TrafficExportPanel';
import { ShareKitPanel } from '@/components/admin/ShareKitPanel';
import { DirectoryKitPanel } from '@/components/admin/DirectoryKitPanel';
import { OnlineNowPanel, ChallengeUserButton } from '@/components/admin/OnlineNowPanel';
import { EmailTrackingPanel } from '@/components/admin/EmailTrackingPanel';
import { BotVisitsPanel } from '@/components/admin/BotVisitsPanel';
import {
  Activity, AlertCircle, Bold, Brain, Camera, Check, CheckCircle2, ChevronDown, ChevronRight,
  Copy, CreditCard, Crown, DollarSign, Edit3, Eye, FileText, Gamepad2, Gift, GraduationCap, Heading1, Heading2,
  History, Image, Italic, Link as LinkIcon, List, ListOrdered, Loader2, LogOut, Mail, Megaphone,
  Bell, Minus, Palette, Play, Redo2, RefreshCw, Search, Send, Settings, Shield, Sparkles, Swords, Target, Trash2,
  Trophy, Type, Undo2, User, UserCheck, UserPlus, Users, Wrench, X, Zap, TrendingUp, Plus, ShoppingBag,
  Bot as BotIcon,
} from 'lucide-react';

interface VisitorBreakdown { new: number; returning: number; bounced: number }

interface AdminStats {
  pageViews: { total: number; today: number };
  devices?: { window: string; device: string; visitors: number; members: number; views: number; androidApp: number; installed: number }[];
  todayWho?: { anonViews: number; memberViews: number; adminViews: number; anonVisitors: number; activeMembers: number };
  bots?: { total: number; today: number; todayKinds: { kind: string; views: number }[]; weekKinds: { kind: string; views: number }[] };
  uniqueVisitors: { total: number; today: number; totalByIp: number; todayByIp: number };
  visitorBreakdown: VisitorBreakdown;
  funnel: { landingPageUniqueIps: number; signups: number; paying: number };
  users: { total: number; today: number };
  subscriptions: { active: number; trialing: number; canceled: number; pastDue: number; total: number };
  games: { total: number; today: number; analyzed: number };
  activity: { opponentsScoutedTotal: number; uniqueOpponentsScouted: number; positionScans: number };
  topPages: { path: string; views: number; uniqueVisitors: number; uniqueByIp: number }[];
}

const PATH_LABELS: Record<string, string> = {
  '/': 'Home / Dashboard',
  '/import': 'Import Games',
  '/games': 'Games List',
  '/analysis': 'Analysis',
  '/courses': 'Courses',
  '/endgames': 'Endgames',
  '/openings': 'Openings',
  '/opponents': 'Opponent Scout',
  '/practice': 'Practice Bots',
  '/play': 'Play Local',
  '/lookup': 'Game Lookup',
  '/puzzles': 'Puzzles',
  '/scan': 'Scan Position',
  '/subscription': 'Subscription',
  '/profile': 'Profile',
  '/setup': 'Login / Signup',
  '/admin': 'Admin Dashboard',
};

type AdminTab = 'overview' | 'funnel' | 'engagement' | 'users' | 'marketing' | 'ai' | 'tournaments' | 'settings' | 'tools';
const ADMIN_TABS: { key: AdminTab; label: string; icon: React.ComponentType<{ className?: string }>; blurb: string }[] = [
  { key: 'overview', label: 'Overview', icon: Activity, blurb: 'The headline numbers, and who’s on right now.' },
  { key: 'funnel', label: 'Sign-ups & Pro', icon: TrendingUp, blurb: 'Visitors → sign-ups → Pro: where people come from and where they drop off.' },
  { key: 'engagement', label: 'Play & reviews', icon: Gamepad2, blurb: 'Games played, quick reviews, and what members actually do.' },
  { key: 'users', label: 'Members', icon: Users, blurb: 'Find a member, grant Pro, see subscribers.' },
  { key: 'marketing', label: 'Marketing', icon: Megaphone, blurb: 'Referrals, affiliates, outreach, SEO and social.' },
  { key: 'ai', label: 'AI cost', icon: Brain, blurb: 'What the AI is used for and what it costs.' },
  { key: 'tournaments', label: 'Tournaments', icon: Trophy, blurb: 'Create and run tournaments.' },
  { key: 'settings', label: 'Site settings', icon: Settings, blurb: 'Look, notifications and the shop.' },
  { key: 'tools', label: 'Tools', icon: Wrench, blurb: 'Caches, fixes, and features still in development.' },
];

/** A small section label inside a tab. */
function AdminHeading({ title }: { title: string }) {
  return <h2 className="pt-2 text-[11px] font-black uppercase tracking-[0.16em]" style={{ color: TEXT_MUTED }}>{title}</h2>;
}

function labelForPath(path: string): string {
  if (PATH_LABELS[path]) return PATH_LABELS[path];
  if (path.startsWith('/games/')) return 'Game Replay';
  if (path.startsWith('/analysis/')) return 'Weakness Detail';
  if (path.startsWith('/courses/')) return 'Course Detail';
  if (path.startsWith('/openings/')) return 'Opening Detail';
  return path;
}

const CHESSCOM_GREEN = '#81b64c';
const BG_CARD = '#0D1516'; // the app's solid dark card
const TEXT_LIGHT = '#F5F7F6';
const TEXT_MUTED = '#87918E';

function fmt(n: number | undefined): string {
  if (n == null) return '—';
  return n.toLocaleString();
}

// Shared date-range picker used by every admin panel with a "last N
// days"-style filter (AI Usage, Landing Funnel, User Activity) -- one
// component instead of three separately hand-built dropdowns, so adding
// Today/Yesterday/Custom happens once and stays consistent everywhere,
// and any future panel gets the same options for free.
type DateRangePreset = 'today' | 'yesterday' | '7d' | '30d' | '90d' | 'custom';

interface DateRange {
  startDate: string; // YYYY-MM-DD, inclusive
  endDate: string;   // YYYY-MM-DD, inclusive
}

const DATE_RANGE_LABELS: Record<DateRangePreset, string> = {
  today: 'Today',
  yesterday: 'Yesterday',
  '7d': 'Last 7 days',
  '30d': 'Last 30 days',
  '90d': 'Last 90 days',
  custom: 'Custom range...',
};

// Local calendar date (not UTC): "Today" means today where the admin is, not
// the UTC day, which in the evening US time has already rolled over.
function fmtDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
// Minutes between local time and UTC, so the server can turn these local
// dates into the right instants.
const TZ_Q = `&tz=${new Date().getTimezoneOffset()}`;

function computeDateRange(preset: DateRangePreset, customStart: string, customEnd: string): DateRange {
  const today = new Date();
  const todayStr = fmtDate(today);
  switch (preset) {
    case 'today':
      return { startDate: todayStr, endDate: todayStr };
    case 'yesterday': {
      const y = new Date(today);
      y.setDate(y.getDate() - 1);
      const yStr = fmtDate(y);
      return { startDate: yStr, endDate: yStr };
    }
    case '7d': {
      const s = new Date(today);
      s.setDate(s.getDate() - 6); // 6 days back + today = 7 days inclusive
      return { startDate: fmtDate(s), endDate: todayStr };
    }
    case '30d': {
      const s = new Date(today);
      s.setDate(s.getDate() - 29);
      return { startDate: fmtDate(s), endDate: todayStr };
    }
    case '90d': {
      const s = new Date(today);
      s.setDate(s.getDate() - 89);
      return { startDate: fmtDate(s), endDate: todayStr };
    }
    case 'custom':
      return { startDate: customStart || todayStr, endDate: customEnd || todayStr };
  }
}

function DateRangeFilter({
  onChange,
  presets = ['today', 'yesterday', '7d', '30d', '90d', 'custom'],
  defaultPreset = '7d',
}: {
  onChange: (range: DateRange) => void;
  presets?: DateRangePreset[];
  defaultPreset?: DateRangePreset;
}) {
  const [preset, setPreset] = useState<DateRangePreset>(defaultPreset);
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');

  useEffect(() => {
    // Wait for both custom dates before firing -- an incomplete range
    // would just re-query with today's date as a placeholder, which is
    // wasted work and a flash of wrong data.
    if (preset === 'custom' && (!customStart || !customEnd)) return;
    onChange(computeDateRange(preset, customStart, customEnd));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preset, customStart, customEnd]);

  return (
    <div className="flex items-center gap-2 flex-wrap justify-end">
      <select
        value={preset}
        onChange={(e) => setPreset(e.target.value as DateRangePreset)}
        className="text-xs bg-background border border-border/40 rounded-lg px-2 py-1"
      >
        {presets.map((p) => <option key={p} value={p}>{DATE_RANGE_LABELS[p]}</option>)}
      </select>
      {preset === 'custom' && (
        <>
          <input
            type="date"
            value={customStart}
            max={customEnd || undefined}
            onChange={(e) => setCustomStart(e.target.value)}
            className="text-xs bg-background border border-border/40 rounded-lg px-2 py-1"
          />
          <span className="text-xs text-muted-foreground">to</span>
          <input
            type="date"
            value={customEnd}
            min={customStart || undefined}
            max={fmtDate(new Date())}
            onChange={(e) => setCustomEnd(e.target.value)}
            className="text-xs bg-background border border-border/40 rounded-lg px-2 py-1"
          />
        </>
      )}
    </div>
  );
}

// The ChessScout bot on Lichess: games against it, results, and visits from its link.
interface BotStats {
  configured: boolean; running: boolean; username: string | null; playingNow: number;
  profile: { count: Record<string, number> | null; perfs: Record<string, { rating?: number; games?: number }>; url: string } | null;
  ours: Record<string, string | number | null> | null;
  recent: { game_id: string; opponent: string | null; opponent_rating: number | null; opponent_title: string | null; speed: string | null; rated: boolean; result: string | null; status: string | null; started_at: string }[];
  traffic: Record<string, string | number | null> | null;
}
function LichessBotCard() {
  const [d, setD] = useState<BotStats | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => { apiFetch('/api/admin/lichess-bot', { credentials: 'include' }).then((r) => (r.ok ? r.json() : Promise.reject())).then(setD).catch(() => setErr(true)); }, []);
  const n = (v: unknown) => Number(v ?? 0);
  const tile = (label: string, value: React.ReactNode, sub?: string) => (
    <div className="rounded-lg p-2.5" style={{ background: 'rgba(255,255,255,0.04)' }}>
      <p className="text-[10px] font-black uppercase tracking-wide" style={{ color: TEXT_MUTED }}>{label}</p>
      <p className="text-xl font-black leading-tight" style={{ color: TEXT_LIGHT }}>{value}</p>
      {sub && <p className="text-[11px]" style={{ color: TEXT_MUTED }}>{sub}</p>}
    </div>
  );
  return (
    <div className="rounded-xl p-4 flex flex-col gap-3 sm:col-span-2 lg:col-span-3" style={{ background: BG_CARD, border: '1px solid rgba(255,255,255,0.05)' }}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-[10px] font-black uppercase tracking-[0.18em]" style={{ color: TEXT_MUTED }}>♞ Lichess bot</p>
        {d && <span className="text-[12px] font-bold" style={{ color: d.running ? CHESSCOM_GREEN : TEXT_MUTED }}>
          {!d.configured ? 'Not set up (LICHESS_BOT_TOKEN)' : d.running ? `Online as ${d.username}${d.playingNow ? ` · playing ${d.playingNow} now` : ''}` : 'Set up, but not running (see the server log)'}
        </span>}
      </div>
      {err ? <p className="text-[12px]" style={{ color: TEXT_MUTED }}>Couldn't load the bot's numbers.</p> : !d ? <p className="text-[12px]" style={{ color: TEXT_MUTED }}>Loading…</p> : (<>
        {d.profile?.count && (
          <div>
            <p className="mb-1.5 text-[11px] font-bold" style={{ color: TEXT_MUTED }}>All time on Lichess {d.profile.url && <a href={d.profile.url} target="_blank" rel="noreferrer" className="underline">(profile)</a>}</p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {tile('Games', fmt(n(d.profile.count.all)), `${fmt(n(d.profile.count.rated))} rated`)}
              {tile('Bot won', fmt(n(d.profile.count.win)))}
              {tile('Bot lost', fmt(n(d.profile.count.loss)))}
              {tile('Draws', fmt(n(d.profile.count.draw)))}
            </div>
            {Object.keys(d.profile.perfs).length > 0 && <p className="mt-1.5 text-[11.5px]" style={{ color: TEXT_MUTED }}>Ratings: {Object.entries(d.profile.perfs).map(([k, v]) => `${k} ${v.rating ?? '?'} (${v.games ?? 0} games)`).join(' · ')}</p>}
          </div>
        )}
        {d.ours && n(d.ours.all_games) > 0 ? (
          <div>
            <p className="mb-1.5 text-[11px] font-bold" style={{ color: TEXT_MUTED }}>Logged by ChessScout since {new Date(String(d.ours.since)).toLocaleDateString()}</p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {tile('Last 24 h', fmt(n(d.ours.day)))}
              {tile('Last 7 days', fmt(n(d.ours.week)))}
              {tile('Last 30 days', fmt(n(d.ours.month)))}
              {tile('Humans / bots', `${fmt(n(d.ours.vs_humans))} / ${fmt(n(d.ours.vs_bots))}`, `${fmt(n(d.ours.unique_humans))} different people`)}
            </div>
          </div>
        ) : <p className="text-[12px]" style={{ color: TEXT_MUTED }}>No games logged yet. Games are logged from this update on.</p>}
        {d.traffic && (
          <div className="grid grid-cols-3 gap-2">
            {tile('Visits from its link', fmt(n(d.traffic.visitors)), 'all time')}
            {tile('Visits this week', fmt(n(d.traffic.visitors_week)))}
            {tile('Signed up after', fmt(n(d.traffic.signups)))}
          </div>
        )}
        {d.recent.length > 0 && (
          <div className="max-h-56 overflow-y-auto rounded-lg" style={{ background: 'rgba(0,0,0,0.15)' }}>
            {d.recent.map((g) => (
              <a key={g.game_id} href={`https://lichess.org/${g.game_id}`} target="_blank" rel="noreferrer" className="flex items-center justify-between gap-2 px-3 py-1.5 text-[12.5px]" style={{ borderTop: '1px solid rgba(255,255,255,0.04)', color: TEXT_LIGHT }}>
                <span className="truncate">{g.opponent_title && <span className="mr-1 rounded px-1 text-[10px] font-black" style={{ background: g.opponent_title === 'BOT' ? 'rgba(255,255,255,0.12)' : '#CA3431' }}>{g.opponent_title}</span>}{g.opponent ?? '?'} {g.opponent_rating ? <span style={{ color: TEXT_MUTED }}>{g.opponent_rating}</span> : null}</span>
                <span className="shrink-0" style={{ color: TEXT_MUTED }}>{g.speed ?? ''}{g.rated ? ' · rated' : ''} · <b style={{ color: g.result === 'win' ? CHESSCOM_GREEN : g.result === 'loss' ? '#ec6b6b' : TEXT_MUTED }}>{g.result === 'win' ? 'bot won' : g.result === 'loss' ? 'bot lost' : g.result ?? 'playing'}</b> · {new Date(g.started_at).toLocaleDateString()}</span>
              </a>
            ))}
          </div>
        )}
      </>)}
    </div>
  );
}

// PC vs mobile: people (browsers) per device, with members and app use.
function DevicesCard({ rows }: { rows: NonNullable<AdminStats['devices']> }) {
  const [win, setWin] = useState<'today' | '7d' | '30d'>('7d');
  const pick = rows.filter((r) => r.window === win);
  const get = (d: string) => pick.find((r) => r.device === d) ?? { visitors: 0, members: 0, views: 0, androidApp: 0, installed: 0 };
  const total = pick.reduce((n, r) => n + r.visitors, 0);
  const items = [
    { key: 'desktop', label: 'PC / laptop', color: '#4FA3E0' },
    { key: 'mobile', label: 'Phone', color: CHESSCOM_GREEN },
    { key: 'tablet', label: 'Tablet', color: '#E8B447' },
  ];
  const mob = get('mobile');
  return (
    <div className="rounded-xl p-4 flex flex-col gap-3 sm:col-span-2 lg:col-span-3" style={{ background: BG_CARD, border: '1px solid rgba(255,255,255,0.05)' }}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-[10px] font-black uppercase tracking-[0.18em]" style={{ color: TEXT_MUTED }}>PC vs mobile</p>
        <div className="flex gap-1">
          {(['today', '7d', '30d'] as const).map((w) => (
            <button key={w} onClick={() => setWin(w)} className="rounded-full px-2.5 py-1 text-[11px] font-bold"
              style={{ background: win === w ? `${CHESSCOM_GREEN}33` : 'transparent', color: win === w ? TEXT_LIGHT : TEXT_MUTED, border: '1px solid rgba(255,255,255,0.08)' }}>
              {w === 'today' ? 'Today' : w === '7d' ? '7 days' : '30 days'}
            </button>
          ))}
        </div>
      </div>
      {total === 0 ? <p className="text-[12px]" style={{ color: TEXT_MUTED }}>No visits recorded with a device yet.</p> : (
        <>
          <div className="flex h-3 w-full overflow-hidden rounded-full" style={{ background: 'rgba(255,255,255,0.06)' }}>
            {items.map((it) => { const v = get(it.key).visitors; return v ? <div key={it.key} style={{ width: `${(v / total) * 100}%`, background: it.color }} /> : null; })}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {items.map((it) => { const r = get(it.key); return (
              <div key={it.key}>
                <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide" style={{ color: TEXT_MUTED }}><span className="inline-block h-2 w-2 rounded-full" style={{ background: it.color }} />{it.label}</p>
                <p className="text-2xl font-black leading-none mt-1" style={{ color: TEXT_LIGHT }}>{fmt(r.visitors)} <span className="text-[13px] font-bold" style={{ color: TEXT_MUTED }}>{Math.round((r.visitors / total) * 100)}%</span></p>
                <p className="text-[11px] mt-1" style={{ color: TEXT_MUTED }}>{fmt(r.members)} signed-in members · {fmt(r.views)} page views</p>
              </div>
            ); })}
          </div>
          <p className="text-[11px]" style={{ color: TEXT_MUTED }}>People counted once per browser. Of the phone visitors, {fmt(mob.androidApp)} used the Android app and {fmt(mob.installed)} the installed web app. Recording started Nov 4, 2026.</p>
        </>
      )}
    </div>
  );
}

/** Phone vs computer: who signs up, links an account, comes back, or leaves after day one. */
function DeviceRetentionCard() {
  type G = { device: string; signups: number; inApp: number; linked: number; old3: number; back: number; back3: number; old8: number; week: number };
  const [days, setDays] = useState(30);
  const [data, setData] = useState<{ since: string; groups: G[] } | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    let live = true; setErr(false);
    apiFetch(`/api/admin/device-retention?days=${days}`, { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => { if (live) setData(d); }).catch(() => { if (live) setErr(true); });
    return () => { live = false; };
  }, [days]);
  const items = [
    { key: 'mobile_app', label: 'Phone app', color: CHESSCOM_GREEN },
    { key: 'mobile', label: 'Phone browser', color: '#B7E07A' },
    { key: 'desktop', label: 'PC / laptop', color: '#4FA3E0' },
    { key: 'tablet', label: 'Tablet', color: '#E8B447' },
  ];
  const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : '–');
  const g = (k: string): G => data?.groups.find((x) => x.device === k) ?? { device: k, signups: 0, inApp: 0, linked: 0, old3: 0, back: 0, back3: 0, old8: 0, week: 0 };
  const unknown = g('unknown').signups;
  const rows: { label: string; hint: string; val: (x: G) => [number, number] }[] = [
    { label: 'Linked Chess.com or Lichess', hint: 'of everyone who signed up', val: (x) => [x.linked, x.signups] },
    { label: 'Came back on another day', hint: 'joined 3+ days ago', val: (x) => [x.back, x.old3] },
    { label: 'Came back on 2+ more days', hint: 'joined 3+ days ago', val: (x) => [x.back3, x.old3] },
    { label: 'Still around a week later', hint: 'joined 8+ days ago', val: (x) => [x.week, x.old8] },
    { label: 'Left after day one', hint: 'joined 3+ days ago, never came back', val: (x) => [x.old3 - x.back, x.old3] },
  ];
  return (
    <div className="rounded-xl p-4 flex flex-col gap-3 sm:col-span-2 lg:col-span-3" style={{ background: BG_CARD, border: '1px solid rgba(255,255,255,0.05)' }}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-[10px] font-black uppercase tracking-[0.18em]" style={{ color: TEXT_MUTED }}>Phone vs PC: who stays</p>
        <div className="flex gap-1">
          {[14, 30, 60].map((d) => (
            <button key={d} onClick={() => setDays(d)} className="rounded-full px-2.5 py-1 text-[11px] font-bold"
              style={{ background: days === d ? `${CHESSCOM_GREEN}33` : 'transparent', color: days === d ? TEXT_LIGHT : TEXT_MUTED, border: '1px solid rgba(255,255,255,0.08)' }}>
              {d} days
            </button>
          ))}
        </div>
      </div>
      {err && <p className="text-[12px]" style={{ color: TEXT_MUTED }}>Couldn’t load this right now.</p>}
      {!data && !err && <p className="text-[12px]" style={{ color: TEXT_MUTED }}>Loading…</p>}
      {data && (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[12px]" style={{ color: TEXT_LIGHT }}>
              <thead>
                <tr style={{ color: TEXT_MUTED }}>
                  <th className="py-1.5 pr-3 font-bold">Signed up on</th>
                  {items.map((it) => (
                    <th key={it.key} className="py-1.5 px-2 font-bold whitespace-nowrap"><span className="mr-1.5 inline-block h-2 w-2 rounded-full" style={{ background: it.color }} />{it.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr style={{ borderTop: '1px solid rgba(255,255,255,0.06)' }}>
                  <td className="py-2 pr-3 font-bold">Sign-ups</td>
                  {items.map((it) => { const x = g(it.key); return (
                    <td key={it.key} className="py-2 px-2"><b className="text-[16px] font-black">{fmt(x.signups)}</b></td>
                  ); })}
                </tr>
                {rows.map((r) => (
                  <tr key={r.label} style={{ borderTop: '1px solid rgba(255,255,255,0.06)' }}>
                    <td className="py-2 pr-3"><span className="font-bold">{r.label}</span><span className="block text-[10.5px]" style={{ color: TEXT_MUTED }}>{r.hint}</span></td>
                    {items.map((it) => { const [a, b] = r.val(g(it.key)); return (
                      <td key={it.key} className="py-2 px-2"><b className="text-[16px] font-black">{pct(a, b)}</b><span className="block text-[10.5px]" style={{ color: TEXT_MUTED }}>{fmt(a)} of {fmt(b)}</span></td>
                    ); })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-[11px]" style={{ color: TEXT_MUTED }}>
            Members who signed up since {new Date(data.since).toLocaleDateString(undefined, { timeZone: 'UTC' })}, by the device of their first visit as a member. Phone app = the Android app or the installed web app; phone browser = Chrome, Safari and so on. “Came back” means they used ChessScout on a later day.
            {unknown > 0 ? ` ${fmt(unknown)} sign-ups had no device recorded and are left out.` : ''} Small numbers swing a lot; give it a few weeks.
          </p>
        </>
      )}
    </div>
  );
}

function StatCard({
  icon: Icon,
  label,
  primary,
  primaryLabel,
  secondary,
  secondaryLabel,
  accent,
  footnote,
  onClick,
}: {
  icon: React.ComponentType<{ className?: string; style?: React.CSSProperties }>;
  label: string;
  primary: number | undefined;
  primaryLabel: string;
  secondary?: number | undefined;
  secondaryLabel?: string;
  accent?: string;
  footnote?: string;
  onClick?: () => void;
}) {
  const color = accent ?? CHESSCOM_GREEN;
  const Wrapper = onClick ? 'button' : 'div';
  return (
    <Wrapper
      onClick={onClick}
      className={cn('rounded-xl p-4 flex flex-col gap-3 text-left w-full', onClick && 'hover:brightness-110 transition-all cursor-pointer')}
      style={{ background: BG_CARD, border: `1px solid rgba(255,255,255,0.05)` }}
    >
      <div className="flex items-center gap-2">
        <div
          className="w-8 h-8 rounded-xl flex items-center justify-center"
          style={{ background: '#121B1D', border: '1px solid rgba(255,255,255,0.06)' }}
        >
          <Icon className="w-4 h-4" style={{ color }} />
        </div>
        <p className={cn('text-[10px] font-black uppercase tracking-[0.18em]', onClick && 'underline decoration-dotted underline-offset-2')} style={{ color: TEXT_MUTED }}>
          {label}
        </p>
      </div>
      <div className="flex items-end gap-4">
        <div>
          <p className="text-2xl font-black leading-none" style={{ color: TEXT_LIGHT }}>
            {fmt(primary)}
          </p>
          <p className="text-[10px] font-bold uppercase tracking-wide mt-1" style={{ color: TEXT_MUTED }}>
            {primaryLabel}
          </p>
        </div>
        {secondary != null && secondaryLabel && (
          <div>
            <p className="text-base font-bold leading-none" style={{ color }}>
              {fmt(secondary)}
            </p>
            <p className="text-[10px] font-bold uppercase tracking-wide mt-1" style={{ color: TEXT_MUTED }}>
              {secondaryLabel}
            </p>
          </div>
        )}
      </div>
      {footnote && (
        <p className="text-[10px] pt-1" style={{ color: TEXT_MUTED, borderTop: '1px solid rgba(255,255,255,0.05)' }}>
          {footnote}
        </p>
      )}
    </Wrapper>
  );
}

// New = only ever seen on a single calendar day so far (they may still
// come back later). Returning = seen active on 2+ distinct days.
// Bounced = never signed up, regardless of how many times they've been
// back -- this can overlap with either of the above, since a visitor
// can return several times and still never convert. Shared between the
// site-wide stats panel and the landing-page funnel panel, which both
// return the same { new, returning, bounced } shape.
function VisitorBreakdownPanel({ title, subtitle, data }: { title: string; subtitle?: string; data: VisitorBreakdown }) {
  const items = [
    { label: 'New', sub: 'first time seen', value: data.new, color: CHESSCOM_GREEN },
    { label: 'Returning', sub: 'seen 2+ days', value: data.returning, color: '#5b9bd5' },
    { label: 'Bounced', sub: 'never signed up', value: data.bounced, color: '#dc4343' },
  ];
  return (
    <div
      className="rounded-xl p-4"
      style={{ background: BG_CARD, border: `1px solid rgba(255,255,255,0.05)` }}
    >
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-base font-black" style={{ color: TEXT_LIGHT }}>{title}</h2>
        {subtitle && (
          <p className="text-[10px] font-bold uppercase tracking-wider" style={{ color: TEXT_MUTED }}>{subtitle}</p>
        )}
      </div>
      <div className="grid grid-cols-3 gap-2">
        {items.map((item) => (
          <div key={item.label} className="rounded-lg p-3 text-center" style={{ background: 'rgba(255,255,255,0.03)' }}>
            <p className="text-2xl font-black" style={{ color: item.color }}>{fmt(item.value)}</p>
            <p className="text-[10px] font-bold uppercase tracking-wider mt-1" style={{ color: TEXT_MUTED }}>{item.label}</p>
            <p className="text-[10px]" style={{ color: TEXT_MUTED }}>{item.sub}</p>
          </div>
        ))}
      </div>
      <p className="text-[10px] mt-2" style={{ color: TEXT_MUTED }}>
        "Bounced" can overlap with "Returning" — someone can come back several times and still never sign up.
      </p>
    </div>
  );
}

export function Admin() {
  const { authUser, isAuthLoading } = useUser();
  const [, navigate] = useLocation();
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTabState] = useState<AdminTab>(() => {
    try {
      const q = new URLSearchParams(window.location.search).get('tab');
      const saved = q || localStorage.getItem('cs_admin_tab');
      const old: Record<string, AdminTab> = { traffic: 'funnel', growth: 'marketing' };
      const t = (saved && (old[saved] ?? saved)) as AdminTab | null;
      return t && ADMIN_TABS.some((x) => x.key === t) ? t : 'overview';
    } catch { return 'overview'; }
  });
  const setActiveTab = (t: AdminTab) => {
    setActiveTabState(t);
    try { localStorage.setItem('cs_admin_tab', t); window.history.replaceState(window.history.state, '', `${window.location.pathname}?tab=${t}`); } catch { /* ignore */ }
    window.scrollTo({ top: 0 });
  };
  const [showUsers, setShowUsers] = useState(false);
  const [showBots, setShowBots] = useState(false);
  const [showSubscribers, setShowSubscribers] = useState(false);
  const [showEmailModal, setShowEmailModal] = useState(false);
  const [emailRecipients, setEmailRecipients] = useState<string[]>([]);
  const [clearing, setClearing] = useState(false);
  const [clearResult, setClearResult] = useState<string | null>(null);
  const [clearingCourses, setClearingCourses] = useState(false);
  const [clearCoursesResult, setClearCoursesResult] = useState<string | null>(null);

  const handleEmailUsers = (emails: string[]) => {
    setEmailRecipients(emails);
    setShowUsers(false);
    setShowEmailModal(true);
  };

  const openComposer = () => {
    setEmailRecipients([]);
    setShowEmailModal(true);
  };

  const handleClearCache = async () => {
    if (!confirm('Clear ALL courses, reviews, and weaknesses for every user? Scout reports will be preserved.')) return;
    setClearing(true);
    setClearResult(null);
    try {
      const res = await apiFetch('/api/admin/clear-ai-cache', { method: 'POST', credentials: 'include' });
      const data = await res.json();
      if (res.ok) setClearResult('Cache cleared successfully');
      else setClearResult(data.error || 'Failed');
    } catch { setClearResult('Request failed'); }
    finally { setClearing(false); setTimeout(() => setClearResult(null), 4000); }
  };

  // Scoped to just courses/lessons -- unlike Clear Cache above, this
  // does NOT touch games' review data or weaknesses, so it doesn't force
  // every user's games through a full, expensive re-analysis. Only
  // courses themselves are affected by the recent narration-generation
  // fixes, so only courses need clearing to get everyone onto freshly
  // generated ones.
  const handleClearCourses = async () => {
    if (!confirm('Delete ALL courses and lessons for every user? The next time anyone opens Courses, generation will run fresh against their existing reviews/weaknesses -- those are NOT affected.')) return;
    setClearingCourses(true);
    setClearCoursesResult(null);
    try {
      const res = await apiFetch('/api/admin/clear-courses', { method: 'POST', credentials: 'include' });
      const data = await res.json();
      if (res.ok) setClearCoursesResult('Courses cleared successfully');
      else setClearCoursesResult(data.error || 'Failed');
    } catch { setClearCoursesResult('Request failed'); }
    finally { setClearingCourses(false); setTimeout(() => setClearCoursesResult(null), 4000); }
  };

  useEffect(() => {
    if (!isAuthLoading && !authUser?.isAdmin) {
      navigate('/', { replace: true } as never);
    }
  }, [isAuthLoading, authUser, navigate]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/api/admin/stats', { credentials: 'include' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as AdminStats;
      setStats(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load stats');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!authUser?.isAdmin) return;
    load();
    // Preserves the "auto-refreshes every 30s" behavior that used to live
    // in the now-removed AdminTicker component's own separate stats poll.
    const interval = setInterval(load, 30000);
    return () => clearInterval(interval);
  }, [authUser, load]);

  if (isAuthLoading || !authUser?.isAdmin) {
    return null;
  }

  return (
    <div className="cs-admin px-3 md:px-0 pt-4 md:pt-0 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-[26px] font-black leading-tight" style={{ color: TEXT_LIGHT }}>Admin</h1>
          <p className="text-[12.5px]" style={{ color: TEXT_MUTED }}>{ADMIN_TABS.find((t) => t.key === activeTab)?.blurb}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button onClick={openComposer} className="cs-admin-btn"><Mail className="w-4 h-4" /> <span className="hidden sm:inline">Email</span></button>
          <button onClick={load} disabled={loading} className="cs-admin-btn" aria-label="Refresh">
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /> <span className="hidden sm:inline">Refresh</span>
          </button>
        </div>
      </div>

      {/* Sections: every panel lives in exactly one, grouped by the question it answers. */}
      <nav className="cs-admin-nav sticky top-0 lg:top-[60px] z-20 -mx-3 px-3 py-2 md:mx-0 md:px-0">
        <div className="flex gap-1.5 overflow-x-auto">
          {ADMIN_TABS.map(({ key, label, icon: Icon }) => (
            <button key={key} onClick={() => setActiveTab(key)} className="flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-2 text-[13px] font-bold transition-colors"
              style={activeTab === key ? { background: CHESSCOM_GREEN, color: '#06110A' } : { background: '#121B1D', color: TEXT_MUTED, border: '1px solid rgba(255,255,255,.08)' }}>
              <Icon className="w-4 h-4" /> {label}
            </button>
          ))}
        </div>
      </nav>

      {error && (
        <div
          className="rounded-xl p-3 text-sm"
          style={{ background: 'rgba(220,67,67,0.35)', border: '1px solid rgba(220,67,67,0.6)', color: '#ffffff' }}
        >
          {error}
        </div>
      )}

      {activeTab === 'overview' && (
      <>
      {loading && !stats && (
        <div className="flex items-center justify-center py-16" style={{ color: TEXT_MUTED }}>
          Loading…
        </div>
      )}

      {stats && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <StatCard
            icon={Users}
            label="Users"
            primary={stats.users.total}
            primaryLabel="Total"
            secondary={stats.users.today}
            secondaryLabel="Today"
            onClick={() => setShowUsers(true)}
          />
          <StatCard
            icon={Eye}
            label="Page Views"
            primary={stats.pageViews.total}
            primaryLabel="Total"
            secondary={stats.pageViews.today}
            secondaryLabel="Today"
            footnote={stats.todayWho ? `Today: ${fmt(stats.todayWho.anonViews)} by people not signed in · ${fmt(stats.todayWho.memberViews)} by members · ${fmt(stats.todayWho.adminViews)} by admins (you).` : undefined}
          />
          <StatCard
            icon={UserCheck}
            label="Unique Visitors"
            primary={stats.uniqueVisitors.total}
            primaryLabel="Total"
            secondary={stats.uniqueVisitors.today}
            secondaryLabel="Today"
            footnote={`${stats.todayWho ? `Today: ${fmt(stats.todayWho.anonVisitors)} not signed in (could sign up) · ${fmt(stats.todayWho.activeMembers)} existing members. ` : ''}By IP address: ${fmt(stats.uniqueVisitors.totalByIp)} total, ${fmt(stats.uniqueVisitors.todayByIp)} today — often more accurate, since the number above double-counts anyone using multiple browsers or the installed app.`}
          />
          {stats.devices && <DevicesCard rows={stats.devices} />}
          <DeviceRetentionCard />
          <LichessBotCard />
          {stats.bots && (
            <StatCard
              icon={BotIcon}
              label="Bots & Crawlers"
              primary={stats.bots.total}
              primaryLabel="Total"
              secondary={stats.bots.today}
              secondaryLabel="Today"
              accent="#9e9b98"
              onClick={() => setShowBots(true)}
              footnote={`Tap to see who they are. Not counted in page views or visitors above. ${stats.bots.todayKinds.length
                ? `Today: ${stats.bots.todayKinds.map((k) => `${k.kind} ${fmt(k.views)}`).join(' · ')}.`
                : stats.bots.weekKinds.length ? `Last 7 days: ${stats.bots.weekKinds.map((k) => `${k.kind} ${fmt(k.views)}`).join(' · ')}.` : 'None recorded yet.'} Counting started Oct 16, 2026; earlier views may include some bots.`}
            />
          )}
          <StatCard
            icon={CreditCard}
            label="Subscriptions"
            primary={stats.subscriptions.total}
            primaryLabel="Total Paying"
            secondary={stats.subscriptions.active}
            secondaryLabel="Active"
            accent="#eaa631"
            onClick={() => setShowSubscribers(true)}
          />
          <StatCard
            icon={CreditCard}
            label="Past Due"
            primary={stats.subscriptions.pastDue}
            primaryLabel="Past Due"
            accent="#dc4343"
          />
          <StatCard
            icon={Gamepad2}
            label="Games Imported"
            primary={stats.games.total}
            primaryLabel="Total"
            secondary={stats.games.today}
            secondaryLabel="Today"
          />
          <StatCard
            icon={Brain}
            label="Games Analyzed"
            primary={stats.games.analyzed}
            primaryLabel="Analyzed"
          />
          <StatCard
            icon={Swords}
            label="Opponent Scout Jobs"
            primary={stats.activity.opponentsScoutedTotal}
            primaryLabel="All Jobs"
            secondary={stats.activity.uniqueOpponentsScouted}
            secondaryLabel="Unique Targets"
          />
          <StatCard
            icon={Camera}
            label="Scan Page Visits"
            primary={stats.activity.positionScans}
            primaryLabel="Visits"
          />
        </div>
      )}

      <AnimatePresence>
        {showUsers && <UserListPanel onClose={() => setShowUsers(false)} onEmailUsers={handleEmailUsers} />}
        {showBots && <BotVisitsPanel onClose={() => setShowBots(false)} />}
        {showSubscribers && <SubscribersPanel onClose={() => setShowSubscribers(false)} />}
      </AnimatePresence>

      {stats && stats.topPages && stats.topPages.length > 0 && (
        <div
          className="rounded-xl p-4"
          style={{ background: BG_CARD, border: `1px solid rgba(255,255,255,0.05)` }}
        >
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-base font-black" style={{ color: TEXT_LIGHT }}>
              Most Used Features
            </h2>
            <p className="text-[10px] font-bold uppercase tracking-wider" style={{ color: TEXT_MUTED }}>
              By page views (all time)
            </p>
          </div>
          <div className="space-y-1.5">
            {(() => {
              const max = Math.max(...stats.topPages.map((p) => p.views), 1);
              return stats.topPages.map((p) => {
                const pct = (p.views / max) * 100;
                return (
                  <div key={p.path} className="flex items-center gap-3 text-sm">
                    <div className="w-40 shrink-0 truncate font-bold" style={{ color: TEXT_LIGHT }}>
                      {labelForPath(p.path)}
                    </div>
                    <div className="flex-1 h-5 rounded relative overflow-hidden" style={{ background: 'rgba(255,255,255,0.04)' }}>
                      <div
                        className="absolute inset-y-0 left-0 rounded"
                        style={{ width: `${pct}%`, background: `${CHESSCOM_GREEN}33` }}
                      />
                      <div className="absolute inset-0 flex items-center justify-between px-2 text-[11px]">
                        <span className="font-mono truncate" style={{ color: TEXT_MUTED }}>
                          {p.path}
                        </span>
                        <span className="font-bold shrink-0 ml-2" style={{ color: CHESSCOM_GREEN }}>
                          {fmt(p.views)}
                        </span>
                      </div>
                    </div>
                    <div className="w-28 shrink-0 text-right text-[11px] font-bold" style={{ color: TEXT_MUTED }}>
                      {fmt(p.uniqueVisitors)} <span className="opacity-70">unique</span>
                      <br />
                      <span className="opacity-60">{fmt(p.uniqueByIp)} by IP</span>
                    </div>
                  </div>
                );
              });
            })()}
          </div>
        </div>
      )}
      <OnlineNowPanel labelForPath={labelForPath} />
      </>
      )}

      {activeTab === 'funnel' && (
        <>
          <AdminHeading title="Visitors" />
          <TrafficExportPanel />

          {(stats as unknown as { excluded?: { accounts: number; browsers: number; suspectedBotBrowsers: number; emails: string[] } } | null)?.excluded && (() => {
            const ex = (stats as unknown as { excluded: { accounts: number; browsers: number; suspectedBotBrowsers: number; emails: string[] } }).excluded;
            return (
              <p className="rounded-lg px-3 py-2 text-[11px]" style={{ background: 'rgba(255,255,255,0.04)', color: TEXT_MUTED }}>
                Not counted anywhere on this tab: your {ex.accounts} account{ex.accounts === 1 ? '' : 's'} ({ex.emails.join(', ')}) and every browser they've signed in on
                ({Math.max(0, ex.browsers - ex.suspectedBotBrowsers)} browsers), plus {ex.suspectedBotBrowsers} suspected bot browsers (5+ never-signed-in browsers from one IP in a day).
                Imported games are still counted.
              </p>
            );
          })()}

          {stats && stats.visitorBreakdown && (
            <VisitorBreakdownPanel
              title="Visitors, Site-Wide"
              subtitle="All time"
              data={stats.visitorBreakdown}
            />
          )}

          {stats && stats.funnel && (
            <div
              className="rounded-xl p-4"
              style={{ background: BG_CARD, border: `1px solid rgba(255,255,255,0.05)` }}
            >
              <h2 className="text-base font-black mb-1" style={{ color: TEXT_LIGHT }}>
                Conversion Funnel
              </h2>
              <p className="text-[11px] mb-3" style={{ color: TEXT_MUTED }}>
                Counted by unique IP through to a paying subscription — a different method than the more granular funnel below, which tracks individual visitor sessions through each step of the signup form specifically. The two won't match exactly; each answers a different question.
              </p>
              <div className="flex items-stretch gap-2">
                {[
                  { label: 'Landing Page Visitors', value: stats.funnel.landingPageUniqueIps, sub: 'unique IPs' },
                  { label: 'Signed Up', value: stats.funnel.signups, sub: 'accounts' },
                  { label: 'Paying', value: stats.funnel.paying, sub: 'subscriptions' },
                ].map((step, i, arr) => {
                  const prevValue = i === 0 ? step.value : arr[i - 1].value;
                  const pct = prevValue > 0 ? Math.round((step.value / prevValue) * 100) : 0;
                  return (
                    <div key={step.label} className="flex-1 flex items-center gap-2">
                      <div className="flex-1 rounded-lg p-3 text-center" style={{ background: 'rgba(255,255,255,0.03)' }}>
                        <p className="text-2xl font-black" style={{ color: CHESSCOM_GREEN }}>{step.value}</p>
                        <p className="text-[10px] font-bold uppercase tracking-wider mt-1" style={{ color: TEXT_MUTED }}>{step.label}</p>
                        <p className="text-[10px]" style={{ color: TEXT_MUTED }}>{step.sub}</p>
                        {i > 0 && (
                          <p className="text-[10px] font-bold mt-1" style={{ color: CHESSCOM_GREEN }}>{pct}% of previous step</p>
                        )}
                      </div>
                      {i < arr.length - 1 && (
                        <ChevronRight className="w-4 h-4 shrink-0" style={{ color: TEXT_MUTED }} />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <AdminHeading title="Sign-ups" />
          <LandingFunnelPanel />

          <AdminHeading title="Pro" />
          <TrialStatsPanel />
        </>
      )}

      {activeTab === 'engagement' && (
        <>
          <FeatureUsagePanel />
          <GamesPlayedPanel />
          <QuickReviewsPanel />
          <UserActivityPanel />
        </>
      )}

      {activeTab === 'settings' && (
        <>
          <AdminHeading title="Look" />
          <DashboardRedesignTogglePanel />
          <PhotoImagesTogglePanel />
          <DefaultLookPanel />
          <AdminHeading title="Notifications" />
          <PushNotificationPanel />
          <AdminHeading title="Shop" />
          <ShopManagementPanel />
        </>
      )}

      {activeTab === 'ai' && <><FreeAiPanel /><AiUsagePanel /></>}

      {activeTab === 'users' && (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <button onClick={() => setShowUsers(true)} className="cs-admin-row">
              <Users className="w-5 h-5 shrink-0" style={{ color: CHESSCOM_GREEN }} />
              <span className="min-w-0 flex-1 text-left"><b className="block text-[14.5px]" style={{ color: TEXT_LIGHT }}>All members{stats ? ` · ${fmt(stats.users.total)}` : ''}</b>
                <span className="block text-[12px]" style={{ color: TEXT_MUTED }}>Grant Pro or affiliate, see usage, filter, sort, delete</span></span>
              <ChevronRight className="w-4 h-4 shrink-0" style={{ color: TEXT_MUTED }} />
            </button>
            <button onClick={() => setShowSubscribers(true)} className="cs-admin-row">
              <CreditCard className="w-5 h-5 shrink-0" style={{ color: '#E8B447' }} />
              <span className="min-w-0 flex-1 text-left"><b className="block text-[14.5px]" style={{ color: TEXT_LIGHT }}>Subscribers{stats ? ` · ${fmt(stats.subscriptions.total)}` : ''}</b>
                <span className="block text-[12px]" style={{ color: TEXT_MUTED }}>Who pays, which plan, past due</span></span>
              <ChevronRight className="w-4 h-4 shrink-0" style={{ color: TEXT_MUTED }} />
            </button>
          </div>
          <AnimatePresence>
            {showUsers && <UserListPanel onClose={() => setShowUsers(false)} onEmailUsers={handleEmailUsers} />}
            {showSubscribers && <SubscribersPanel onClose={() => setShowSubscribers(false)} />}
          </AnimatePresence>
        </>
      )}

      {activeTab === 'marketing' && (
        <>
          <Link href="/admin/studio" className="cs-admin-row">
            <span className="text-2xl" aria-hidden>🎬</span>
            <span className="min-w-0 flex-1"><b className="block text-[14.5px]" style={{ color: TEXT_LIGHT }}>Content Studio</b><span className="block text-[12px]" style={{ color: TEXT_MUTED }}>Brilliant moves, traps, forks and mates from reviewed games, turned into vertical clips</span></span>
            <ChevronRight className="w-4 h-4 shrink-0" style={{ color: TEXT_MUTED }} />
          </Link>
          <AdminHeading title="Referrals & affiliates" />
          <ReferralCodesPanel />
          <ReferralSignupsPanel />
          <AffiliatesPanel />
          <AdminHeading title="Sharing & email" />
          <ShareKitPanel />
          <EmailTrackingPanel />
          <AdminHeading title="Outreach" />
          <ClubOutreachPanel />
          <DirectoryKitPanel />
          <BacklinkGapPanel />
          <OutreachStudio />
          <AdminHeading title="Search & social" />
          <SeoArticlesPanel />
          <FacebookAutoPostPanel />
        </>
      )}

      {activeTab === 'tournaments' && <TournamentsAdminPanel />}

      {activeTab === 'tools' && (
        <>
          <div className="rounded-xl p-4" style={{ background: BG_CARD, border: '1px solid rgba(255,255,255,0.08)' }}>
            <h2 className="text-base font-black" style={{ color: TEXT_LIGHT }}>Caches</h2>
            <p className="mb-3 text-[11.5px]" style={{ color: TEXT_MUTED }}>Clearing reviews makes every member's games go through a full (paid) re-analysis. Courses only touches courses.</p>
            <div className="flex flex-wrap items-center gap-2">
              <button onClick={handleClearCache} disabled={clearing} className="cs-admin-btn" style={{ color: '#FF7A80' }}>
                {clearing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />} {clearing ? 'Clearing…' : 'Clear review cache'}
              </button>
              <button onClick={handleClearCourses} disabled={clearingCourses} className="cs-admin-btn" style={{ color: '#E8B447' }}>
                {clearingCourses ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />} {clearingCourses ? 'Clearing…' : 'Clear courses only'}
              </button>
              {clearResult && <span className="text-[12px] font-bold" style={{ color: CHESSCOM_GREEN }}>{clearResult}</span>}
              {clearCoursesResult && <span className="text-[12px] font-bold" style={{ color: CHESSCOM_GREEN }}>{clearCoursesResult}</span>}
            </div>
          </div>
          <div
            className="rounded-xl p-4"
            style={{ background: BG_CARD, border: `1px solid rgba(255,255,255,0.05)` }}
          >
            <div className="flex items-center justify-between gap-3 mb-3">
              <div>
                <h2 className="text-base font-black" style={{ color: TEXT_LIGHT }}>Live Play (admin only)</h2>
                <p className="text-[11px] mt-0.5" style={{ color: TEXT_MUTED }}>Hidden from regular users for now. Use these links to test.</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link href="/live">
                <a className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl font-bold text-sm"
                  style={{ background: '#121B1D', color: CHESSCOM_GREEN, border: '1px solid rgba(255,255,255,0.08)' }}>
                  <Play className="w-4 h-4" /> Play Live
                </a>
              </Link>
              <Link href="/live/history">
                <a className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl font-bold text-sm"
                  style={{ background: 'rgba(255,255,255,0.04)', color: TEXT_LIGHT, border: '1px solid rgba(255,255,255,0.08)' }}>
                  <History className="w-4 h-4" /> Live History
                </a>
              </Link>
            </div>
          </div>

          <BulkReviewPanel />

          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="rounded-xl border border-border/40 bg-card overflow-hidden"
          >
            <div className="px-5 py-3 border-b border-border/30 bg-orange-500/5">
              <h3 className="text-sm font-bold text-orange-400 flex items-center gap-2">
                <Zap className="w-4 h-4" /> Admin Tools
              </h3>
            </div>
            <div className="p-4 space-y-2">
              <button
                onClick={async () => {
                  if (!confirm('This will normalize all Chess960 game FENs in the database and clear their cached reviews. Continue?')) return;
                  try {
                    const res = await apiFetch('/api/admin/fix-chess960', { method: 'POST' });
                    const data = await res.json() as { fixedPgns?: number; totalGames?: number; error?: string };
                    if (res.ok) alert(`Fixed ${data.fixedPgns} Chess960 games out of ${data.totalGames} total.`);
                    else alert(`Error: ${data.error || 'Unknown error'}`);
                  } catch { alert('Failed to run fix'); }
                }}
                className="w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium transition-all hover:bg-orange-500/25 text-left border border-orange-500/45"
              >
                <span className="text-lg">♜</span>
                <div>
                  <p className="text-foreground font-bold">Fix Chess960 Games</p>
                  <p className="text-xs text-muted-foreground">Normalize FENs for old imported Chess960 games &amp; clear stale reviews</p>
                </div>
              </button>
            </div>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="rounded-xl border border-border/40 bg-card overflow-hidden"
          >
            <div className="px-5 py-3 border-b border-border/30" style={{ background: 'rgba(224,160,58,0.08)' }}>
              <h3 className="text-sm font-bold flex items-center gap-2" style={{ color: '#e0a03a' }}>
                <Wrench className="w-4 h-4" /> Features in Development
              </h3>
              <p className="text-[11px] text-muted-foreground mt-0.5">Admin-only for now &mdash; not linked anywhere in the regular app.</p>
            </div>
            <div className="p-4 space-y-2">
              <Link href="/admin/streamer" className="w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium transition-all hover:bg-white/5 text-left border border-white/10">
                <span className="text-lg">🎥</span>
                <div className="flex-1">
                  <p className="text-foreground font-bold">Streamer Studio</p>
                  <p className="text-xs text-muted-foreground">Split-screen board + camera, avatars to stay anonymous, voice changer, record &mdash; in progress</p>
                </div>
                <ChevronRight className="w-4 h-4 text-muted-foreground" />
              </Link>
              <Link href="/admin/live-streams" className="w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium transition-all hover:bg-white/5 text-left border border-white/10">
                <span className="text-lg">📡</span>
                <div className="flex-1">
                  <p className="text-foreground font-bold">Live streams</p>
                  <p className="text-xs text-muted-foreground">Watch whoever is live from Streamer Studio &mdash; in progress</p>
                </div>
                <ChevronRight className="w-4 h-4 text-muted-foreground" />
              </Link>
              <Link href="/admin/traps" className="w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium transition-all hover:bg-white/5 text-left border border-white/10">
                <span className="text-lg">🗡️</span>
                <div className="flex-1">
                  <p className="text-foreground font-bold">Chess Traps Training</p>
                  <p className="text-xs text-muted-foreground">Set them and spot them &mdash; in progress</p>
                </div>
                <ChevronRight className="w-4 h-4 text-muted-foreground" />
              </Link>
              <Link href="/beginner" className="w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium transition-all hover:bg-white/5 text-left border border-white/10">
                <span className="text-lg">📖</span>
                <div className="flex-1">
                  <p className="text-foreground font-bold">Beginner Courses</p>
                  <p className="text-xs text-muted-foreground">Beginner Path: live for everyone at /beginner</p>
                </div>
                <ChevronRight className="w-4 h-4 text-muted-foreground" />
              </Link>
              <Link href="/kids" className="w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium transition-all hover:bg-white/5 text-left border border-white/10">
                <span className="text-lg">🧸</span>
                <div className="flex-1">
                  <p className="text-foreground font-bold">Chess for Kids</p>
                  <p className="text-xs text-muted-foreground">Chess Adventure + Benny the Bear: live for everyone at /kids</p>
                </div>
                <ChevronRight className="w-4 h-4 text-muted-foreground" />
              </Link>
            </div>
          </motion.div>
        </>
      )}

      <AnimatePresence>
        {showEmailModal && (
          <EmailComposerModal
            onClose={() => setShowEmailModal(false)}
            initialRecipients={emailRecipients}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

interface AdminUser {
  id: string;
  email: string | null;
  chesscomUsername: string | null;
  firstName: string | null;
  createdAt: string;
  tier: 'admin' | 'pro' | 'trial' | 'free';
  tierDetail: number | null;
  planInterval: string | null;
  daysSinceLogin: number | null;
}

type UserFilter = 'all' | 'admin' | 'pro' | 'trial' | 'free';
type UserSort = 'newest' | 'oldest' | 'recent-login' | 'name';

function TierBadge({ user }: { user: AdminUser }) {
  const interval = user.planInterval === 'week' ? '/wk' : user.planInterval === 'month' ? '/mo' : '';

  if (user.tier === 'admin') {
    return (
      <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-400 font-bold">
        Admin
      </span>
    );
  }

  if (user.tier === 'pro') {
    return (
      <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-400">
        Pro{interval ? ` ${interval}` : ''} {user.tierDetail !== null ? `${user.tierDetail}d` : ''}
      </span>
    );
  }

  if (user.tier === 'trial') {
    return (
      <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-400">
        Trial {user.tierDetail !== null ? `${user.tierDetail}d left` : ''}
      </span>
    );
  }

  return (
    <span className="text-[10px] px-1.5 py-0.5 rounded bg-neutral-500/20 text-neutral-400">
      Free {user.tierDetail !== null ? `${user.tierDetail}d` : ''}
    </span>
  );
}

const FILTER_TABS: { key: UserFilter; label: string; color: string }[] = [
  { key: 'all', label: 'All', color: 'text-amber-400' },
  { key: 'admin', label: 'Admin', color: 'text-amber-400' },
  { key: 'pro', label: 'Pro', color: 'text-emerald-400' },
  { key: 'trial', label: 'Trial', color: 'text-blue-400' },
  { key: 'free', label: 'Free', color: 'text-neutral-400' },
];

interface UserUsage {
  user: { id: string; email: string | null; firstName: string | null; chesscomUsername: string | null; inviteCode: string | null; referredByUserId: string | null; createdAt: string; lastLoginAt: string | null; isPremiumOverride: boolean; isAffiliate: boolean };
  usage: { gamesImported: number; gamesReviewed: number; opponentsScouted: number; puzzlesSolved: number; puzzlesFailed: number; coursesGenerated: number; lessonsCompleted: number; pageViews: number };
  payments: { totalPaidCents: number; currency: string; count: number; history: { id: string; amountCents: number; currency: string; status: string; description: string | null; createdAt: string }[] } | null;
  paymentsError: string | null;
  hasStripeCustomer: boolean;
  recentPages: { path: string; createdAt: string }[];
  referrals: { id: string; referredEmail: string | null; referredName: string | null; status: string; createdAt: string; convertedAt: string | null }[];
}

function formatCents(cents: number, currency: string): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: currency.toUpperCase() }).format(cents / 100);
}

function UserDetailPanel({ userId, onBack }: { userId: string; onBack: () => void }) {
  const [data, setData] = useState<UserUsage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [premiumOverride, setPremiumOverride] = useState(false);
  const [togglingPremium, setTogglingPremium] = useState(false);
  const [affiliateOverride, setAffiliateOverride] = useState(false);
  const [togglingAffiliate, setTogglingAffiliate] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  useEffect(() => {
    setLoading(true);
    setError('');
    apiFetch(`/api/admin/users/${userId}/usage`, { credentials: 'include' })
      .then(r => {
        if (!r.ok) throw new Error('Failed to load');
        return r.json();
      })
      .then(d => { setData(d); setPremiumOverride(Boolean(d?.user?.isPremiumOverride)); setAffiliateOverride(Boolean(d?.user?.isAffiliate)); })
      .catch(() => setError('Failed to load user stats'))
      .finally(() => setLoading(false));
  }, [userId]);

  const togglePremiumOverride = async () => {
    setTogglingPremium(true);
    const next = !premiumOverride;
    try {
      const res = await apiFetch(`/api/admin/users/${userId}/premium-override`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ enabled: next }),
      });
      if (res.ok) setPremiumOverride(next);
    } catch { /* leave state as-is on failure */ }
    setTogglingPremium(false);
  };

  const toggleAffiliateOverride = async () => {
    setTogglingAffiliate(true);
    const next = !affiliateOverride;
    try {
      const res = await apiFetch(`/api/admin/users/${userId}/affiliate-override`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ enabled: next }),
      });
      if (res.ok) setAffiliateOverride(next);
    } catch { /* leave state as-is on failure */ }
    setTogglingAffiliate(false);
  };

  const handleDeleteAccount = async () => {
    if (!confirmingDelete) {
      setConfirmingDelete(true);
      return;
    }
    setDeleting(true);
    setDeleteError('');
    try {
      const res = await apiFetch('/api/admin/users/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ userIds: [userId] }),
      });
      if (res.ok) {
        onBack();
      } else {
        const body = await res.json().catch(() => ({}));
        setDeleteError(body.error || 'Failed to delete account');
        setConfirmingDelete(false);
      }
    } catch {
      setDeleteError('Connection error — account was not deleted');
      setConfirmingDelete(false);
    }
    setDeleting(false);
  };

  if (loading) {
    return (
      <div className="p-6 text-center">
        <Loader2 className="w-5 h-5 animate-spin mx-auto text-amber-400" />
        <p className="text-xs text-muted-foreground mt-2">Loading stats...</p>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="p-4">
        <button onClick={onBack} className="text-xs text-amber-400 hover:text-amber-300 mb-3 flex items-center gap-1">
          <ChevronRight className="w-3 h-3 rotate-180" /> Back to users
        </button>
        <p className="text-xs text-red-400 text-center">{error || 'No data'}</p>
      </div>
    );
  }

  const { user, usage, payments, paymentsError, hasStripeCustomer, recentPages, referrals } = data;
  const statItems = [
    { label: 'Games Imported', value: usage.gamesImported, color: 'text-blue-400', bg: 'bg-blue-400/10', icon: Swords },
    { label: 'Games Reviewed', value: usage.gamesReviewed, color: 'text-emerald-400', bg: 'bg-emerald-400/10', icon: Eye },
    { label: 'Opponents Scouted', value: usage.opponentsScouted, color: 'text-purple-400', bg: 'bg-purple-400/10', icon: Target },
    { label: 'Puzzles Solved', value: usage.puzzlesSolved, color: 'text-primary', bg: 'bg-primary', icon: Trophy },
    { label: 'Puzzles Failed', value: usage.puzzlesFailed, color: 'text-red-400', bg: 'bg-red-400/10', icon: X },
    { label: 'Courses Generated', value: usage.coursesGenerated, color: 'text-amber-400', bg: 'bg-amber-400/10', icon: GraduationCap },
    { label: 'Lessons Done', value: usage.lessonsCompleted, color: 'text-cyan-400', bg: 'bg-cyan-400/10', icon: Check },
    { label: 'Page Views', value: usage.pageViews, color: 'text-indigo-400', bg: 'bg-indigo-400/10', icon: Activity },
  ];

  const daysSinceCreated = user.createdAt ? Math.floor((Date.now() - new Date(user.createdAt).getTime()) / 86400000) : null;

  return (
    <div className="max-h-[400px] overflow-y-auto">
      <div className="px-4 py-3 bg-amber-500/5 border-b border-amber-500/15 flex items-center justify-between sticky top-0 z-10">
        <button onClick={onBack} className="text-xs text-amber-400 hover:text-amber-300 flex items-center gap-1 font-bold">
          <ChevronRight className="w-3 h-3 rotate-180" /> Back
        </button>
        <span className="text-xs font-bold text-foreground truncate ml-2">
          {user.email || user.chesscomUsername || user.firstName || 'Unknown User'}
        </span>
      </div>

      <div className="px-4 py-3 border-b border-border/20 space-y-1">
        {user.email && <p className="text-xs text-muted-foreground flex items-center gap-1.5"><Mail className="w-3 h-3" /> {user.email}</p>}
        {user.chesscomUsername && <p className="text-xs text-muted-foreground flex items-center gap-1.5">♟ {user.chesscomUsername}</p>}
        <div className="flex items-center gap-3 text-[10px] text-muted-foreground/60 mt-1">
          {user.createdAt && <span>Joined {daysSinceCreated === 0 ? 'today' : `${daysSinceCreated}d ago`}</span>}
          {user.lastLoginAt && <span>Last login {new Date(user.lastLoginAt).toLocaleDateString()}</span>}
        </div>
        {user.inviteCode && <p className="text-[10px] text-amber-400/70 mt-1">Invite code: {user.inviteCode}</p>}
        {user.referredByUserId && <p className="text-[10px] text-emerald-400/70 mt-1">Referred by: {user.referredByUserId.slice(0, 8)}...</p>}
        <button
          onClick={togglePremiumOverride}
          disabled={togglingPremium}
          className={cn(
            'mt-2 px-3 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1.5 disabled:opacity-50',
            premiumOverride ? 'bg-amber-500/15 text-amber-400 border border-amber-500/30' : 'bg-primary text-primary-foreground border border-primary/20'
          )}
        >
          {togglingPremium ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
          {premiumOverride ? 'Pro access granted — click to revoke' : 'Grant free Pro access'}
        </button>

        {/* Toggled directly against this confirmed user row, unlike the
            separate "add affiliate by email" form -- no risk of a typo'd
            or mismatched email silently missing the intended account. */}
        <button
          onClick={toggleAffiliateOverride}
          disabled={togglingAffiliate}
          className={cn(
            'mt-2 ml-2 px-3 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1.5 disabled:opacity-50',
            affiliateOverride ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30' : 'bg-secondary/50 text-foreground border border-border/40'
          )}
        >
          {togglingAffiliate ? <Loader2 className="w-3 h-3 animate-spin" /> : <Users className="w-3 h-3" />}
          {affiliateOverride ? 'Affiliate — click to revoke' : 'Grant affiliate access'}
        </button>

        <div className="mt-2 flex items-center gap-2 flex-wrap">
          <button
            onClick={handleDeleteAccount}
            disabled={deleting}
            className={cn(
              'px-3 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1.5 disabled:opacity-50',
              confirmingDelete ? 'bg-red-500/20 text-red-400 border border-red-500/40' : 'bg-red-500/5 text-red-400/80 border border-red-500/15'
            )}
          >
            {deleting ? <Loader2 className="w-3 h-3 animate-spin" /> : <Trash2 className="w-3 h-3" />}
            {confirmingDelete ? 'Click again to confirm delete' : 'Delete account'}
          </button>
          {confirmingDelete && !deleting && (
            <button
              onClick={() => setConfirmingDelete(false)}
              className="px-3 py-1.5 rounded-lg text-[11px] font-bold bg-background/40 text-muted-foreground border border-border/30"
            >
              Cancel
            </button>
          )}
        </div>
        {deleteError && <p className="text-[10px] text-red-400 mt-1.5">{deleteError}</p>}
      </div>

      <div className="grid grid-cols-4 gap-px bg-border/10 border-b border-border/20">
        {statItems.map(s => (
          <div key={s.label} className="bg-card p-2.5 text-center">
            <div className={`w-6 h-6 ${s.bg} rounded-xl flex items-center justify-center mx-auto mb-1`}>
              <s.icon className={`w-3 h-3 ${s.color}`} />
            </div>
            <p className="text-sm font-black text-foreground">{s.value}</p>
            <p className="text-[9px] text-muted-foreground leading-tight">{s.label}</p>
          </div>
        ))}
      </div>

      <div className="px-4 py-3 border-b border-border/20">
        <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider mb-2">Payment History</p>
        {!hasStripeCustomer && (
          <p className="text-[11px] text-amber-400/80">
            No Stripe customer linked to this account — this user has never started checkout, or their account wasn't linked during a data migration.
          </p>
        )}
        {hasStripeCustomer && paymentsError && (
          <p className="text-[11px] text-red-400/80">Failed to load from Stripe: {paymentsError}</p>
        )}
        {hasStripeCustomer && !paymentsError && payments && payments.count === 0 && (
          <p className="text-[11px] text-muted-foreground">Stripe customer linked, but no successful payments on record.</p>
        )}
        {hasStripeCustomer && !paymentsError && payments && payments.count > 0 && (
          <>
            <div className="flex items-center justify-between mb-2">
              <p className="text-sm font-black text-primary">
                {formatCents(payments.totalPaidCents, payments.currency)}
                <span className="text-[10px] text-muted-foreground font-normal ml-1">({payments.count} payment{payments.count === 1 ? '' : 's'})</span>
              </p>
            </div>
            <div className="space-y-1 max-h-32 overflow-y-auto">
              {payments.history.map((p) => (
                <div key={p.id} className="flex items-center justify-between text-[11px]">
                  <span className="text-muted-foreground truncate flex-1">
                    {new Date(p.createdAt).toLocaleDateString()} — {p.description || 'Payment'}
                  </span>
                  <span className="text-foreground font-bold shrink-0 ml-2">{formatCents(p.amountCents, p.currency)}</span>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {recentPages.length > 0 && (
        <div className="px-4 py-3 border-b border-border/20">
          <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider mb-2">Recent Pages</p>
          <div className="space-y-1 max-h-28 overflow-y-auto">
            {recentPages.slice(0, 10).map((p, i) => (
              <div key={i} className="flex items-center justify-between text-[11px]">
                <span className="text-foreground/80 font-mono truncate mr-2">{p.path}</span>
                <span className="text-muted-foreground/50 whitespace-nowrap">{new Date(p.createdAt).toLocaleDateString()}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {referrals.length > 0 && (
        <div className="px-4 py-3">
          <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider mb-2">Referrals ({referrals.length})</p>
          <div className="space-y-1.5">
            {referrals.map(r => (
              <div key={r.id} className="flex items-center justify-between text-[11px] bg-background/30 rounded px-2 py-1.5">
                <span className="text-foreground/80">{r.referredEmail || r.referredName || 'Unknown'}</span>
                <span className={`text-[10px] px-1.5 py-0.5 rounded font-bold ${
                  r.status === 'converted' ? 'bg-emerald-500/15 text-emerald-400' : 'bg-blue-500/15 text-blue-400'
                }`}>
                  {r.status === 'converted' ? 'Pro' : 'Signed Up'}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

interface StripeSubscriber {
  customerId: string;
  customerName: string | null;
  customerEmail: string | null;
  status: string;
  planInterval: string | null;
  planAmountCents: number | null;
  created: number;
  totalPaidCents: number;
  paidCurrency: string;
  paymentCount: number;
  linkedToLocalAccount: boolean;
  localUserId: string | null;
  localEmail: string | null;
  localChesscomUsername: string | null;
  localFirstName: string | null;
}

function formatSubCents(cents: number, currency: string): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: currency.toUpperCase() }).format(cents / 100);
}

const SUB_STATUS_STYLE: Record<string, { label: string; color: string; bg: string }> = {
  active:   { label: 'Active',   color: 'text-emerald-400', bg: 'bg-emerald-400/10' },
  trialing: { label: 'Trial',    color: 'text-blue-400',    bg: 'bg-blue-400/10' },
  past_due: { label: 'Past Due', color: 'text-orange-400',  bg: 'bg-orange-400/10' },
  canceled: { label: 'Canceled', color: 'text-muted-foreground', bg: 'bg-white/5' },
  unpaid:   { label: 'Unpaid',   color: 'text-red-400',     bg: 'bg-red-400/10' },
};

// Separate, standalone section -- deliberately not merged into the
// existing Users/Subscriptions stats grid above. Tracks the landing page
// funnel specifically: view -> played Mia / skipped Mia -> clicked signup
// -> completed signup, plus how many visitors left without doing anything.
// Every pro user's unique referral code with how many people signed up
// through it and how many of those went Pro themselves.
function ReferralCodesPanel() {
  const [codes, setCodes] = useState<{ userId: string; email: string | null; displayName: string; inviteCode: string; referred: number; converted: number }[]>([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  const load = () => {
    apiFetch('/api/admin/referral-codes', { credentials: 'include' })
      .then(r => r.ok ? r.json() : null)
      .then(d => setCodes(d?.codes ?? []))
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, []);

  const startEdit = (userId: string, currentCode: string) => {
    setEditingId(userId);
    setEditValue(currentCode);
    setEditError(null);
  };

  const saveEdit = async (userId: string) => {
    setEditError(null);
    if (!editValue.trim()) {
      setEditError('Code cannot be empty.');
      return;
    }
    setEditSaving(true);
    try {
      const res = await apiFetch(`/api/admin/users/${userId}/invite-code`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: editValue.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setEditError(data.error || 'Failed to save.');
        setEditSaving(false);
        return;
      }
      setEditingId(null);
      load();
    } catch {
      setEditError('Something went wrong.');
    }
    setEditSaving(false);
  };

  const totalReferred = codes.reduce((sum, c) => sum + c.referred, 0);
  const totalConverted = codes.reduce((sum, c) => sum + c.converted, 0);
  const visibleCodes = expanded ? codes : codes.slice(0, 8);

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="rounded-xl border border-border/40 bg-card overflow-hidden"
    >
      <div className="px-5 py-3 border-b border-border/30 bg-blue-500/5 flex items-center justify-between">
        <h3 className="text-sm font-bold text-blue-400 flex items-center gap-2">
          <Gift className="w-4 h-4" /> Referral Codes
        </h3>
        {!loading && (
          <p className="text-[11px] text-muted-foreground">
            {codes.length} codes &middot; {totalReferred} referred &middot; {totalConverted} converted
          </p>
        )}
      </div>
      <div className="p-2">
        {loading ? (
          <div className="flex justify-center py-6"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
        ) : codes.length === 0 ? (
          <p className="text-xs text-muted-foreground text-center py-4">No referral codes issued yet — codes are created automatically when a user's subscription first goes active.</p>
        ) : (
          <>
            <div className="divide-y divide-border/20">
              {visibleCodes.map((c) => (
                <div key={c.userId} className="px-3 py-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-foreground truncate">{c.displayName}</p>
                      {editingId === c.userId ? (
                        <div className="flex items-center gap-1.5 mt-1">
                          <input
                            type="text"
                            value={editValue}
                            onChange={(e) => setEditValue(e.target.value)}
                            className="w-32 px-2 py-1 rounded-lg bg-secondary text-xs font-mono border border-border/40"
                            autoFocus
                          />
                          <button
                            onClick={() => saveEdit(c.userId)}
                            disabled={editSaving}
                            className="text-[10px] font-bold px-2 py-1 rounded-lg bg-primary text-primary-foreground disabled:opacity-50"
                          >
                            {editSaving ? '...' : 'Save'}
                          </button>
                          <button onClick={() => setEditingId(null)} className="text-[10px] font-bold px-2 py-1 rounded-lg bg-secondary text-muted-foreground">
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5">
                          <p className="text-[11px] font-mono text-muted-foreground">{c.inviteCode}</p>
                          <button
                            onClick={() => startEdit(c.userId, c.inviteCode)}
                            className="text-muted-foreground hover:text-primary transition-colors"
                            aria-label="Edit referral code"
                          >
                            <Edit3 className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-4 shrink-0 text-right">
                      <div>
                        <p className="text-sm font-black text-foreground">{c.referred}</p>
                        <p className="text-[9px] text-muted-foreground uppercase tracking-wide">Referred</p>
                      </div>
                      <div>
                        <p className="text-sm font-black text-primary">{c.converted}</p>
                        <p className="text-[9px] text-muted-foreground uppercase tracking-wide">Converted</p>
                      </div>
                    </div>
                  </div>
                  {editingId === c.userId && editError && (
                    <p className="text-[10px] text-destructive mt-1">{editError}</p>
                  )}
                </div>
              ))}
            </div>
            {codes.length > 8 && (
              <button
                onClick={() => setExpanded(v => !v)}
                className="w-full text-center text-xs font-bold text-primary py-2"
              >
                {expanded ? 'Show less' : `Show all ${codes.length}`}
              </button>
            )}
          </>
        )}
      </div>
    </motion.div>
  );
}

interface AffiliateRow {
  id: string;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  inviteCode: string | null;
  affiliateCommissionTiers: { maxDaysSinceSignup: number; cents: number }[] | null;
  affiliateProgramEndsAt: string | null;
  stripeConnectAccountId: string | null;
  conversionCount: number;
  owedUnpaidCents: number;
  paidCents: number;
}

function AffiliatesPanel() {
  const [affiliates, setAffiliates] = useState<AffiliateRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [formEmail, setFormEmail] = useState('');
  const [selectedUser, setSelectedUser] = useState<{ id: string; email: string | null; firstName: string | null; tier: string } | null>(null);
  const [userSearch, setUserSearch] = useState('');
  const [allUsers, setAllUsers] = useState<{ id: string; email: string | null; firstName: string | null; tier: string }[]>([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [usersLoaded, setUsersLoaded] = useState(false);
  const [tiers, setTiers] = useState<{ maxDaysSinceSignup: string; dollars: string }[]>([
    { maxDaysSinceSignup: '30', dollars: '1.00' },
    { maxDaysSinceSignup: '60', dollars: '0.50' },
  ]);
  const [programEndsAt, setProgramEndsAt] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [payoutState, setPayoutState] = useState<Record<string, 'sending' | 'done' | 'error'>>({});
  const [adjustingId, setAdjustingId] = useState<string | null>(null);
  const [adjustAmount, setAdjustAmount] = useState('');
  const [adjustReason, setAdjustReason] = useState('');
  const [adjustSaving, setAdjustSaving] = useState(false);
  const [adjustError, setAdjustError] = useState<string | null>(null);

  const handleAddAdjustment = async (id: string) => {
    setAdjustError(null);
    const dollars = parseFloat(adjustAmount);
    if (!Number.isFinite(dollars) || dollars === 0) {
      setAdjustError('Enter a non-zero amount (use a minus sign to subtract).');
      return;
    }
    setAdjustSaving(true);
    try {
      const res = await apiFetch(`/api/admin/affiliates/${id}/adjustments`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cents: Math.round(dollars * 100), reason: adjustReason.trim() || undefined }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAdjustError(data.error || 'Failed to save adjustment.');
        setAdjustSaving(false);
        return;
      }
      setAdjustingId(null);
      setAdjustAmount('');
      setAdjustReason('');
      load();
    } catch {
      setAdjustError('Something went wrong.');
    }
    setAdjustSaving(false);
  };

  const load = () => {
    setLoading(true);
    apiFetch('/api/admin/affiliates', { credentials: 'include' })
      .then(r => r.ok ? r.json() : null)
      .then(d => setAffiliates(d?.affiliates ?? []))
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, []);

  const openForm = () => {
    setShowForm(v => !v);
    if (!usersLoaded && !usersLoading) {
      setUsersLoading(true);
      apiFetch('/api/admin/users', { credentials: 'include' })
        .then(r => r.ok ? r.json() : null)
        .then(d => {
          setAllUsers((d?.users ?? []).map((u: any) => ({ id: u.id, email: u.email, firstName: u.firstName, tier: u.tier })));
          setUsersLoaded(true);
        })
        .finally(() => setUsersLoading(false));
    }
  };

  const selectUser = (u: { id: string; email: string | null; firstName: string | null; tier: string }) => {
    setSelectedUser(u);
    setFormEmail(u.email ?? '');
    setUserSearch('');
  };

  const filteredUsers = userSearch.trim().length === 0 ? [] : allUsers.filter(u => {
    const q = userSearch.toLowerCase();
    return (u.email?.toLowerCase().includes(q)) || (u.firstName?.toLowerCase().includes(q));
  }).slice(0, 8);

  const addTierRow = () => setTiers(t => [...t, { maxDaysSinceSignup: '', dollars: '' }]);
  const removeTierRow = (i: number) => setTiers(t => t.filter((_, idx) => idx !== i));
  const updateTier = (i: number, field: 'maxDaysSinceSignup' | 'dollars', value: string) =>
    setTiers(t => t.map((row, idx) => idx === i ? { ...row, [field]: value } : row));

  const handleSubmit = async () => {
    setFormError(null);
    if (!formEmail.trim()) {
      setFormError('Enter an email address.');
      return;
    }
    const parsedTiers = tiers
      .filter(t => t.maxDaysSinceSignup.trim() && t.dollars.trim())
      .map(t => ({
        maxDaysSinceSignup: parseInt(t.maxDaysSinceSignup, 10),
        cents: Math.round(parseFloat(t.dollars) * 100),
      }));
    if (parsedTiers.some(t => !Number.isFinite(t.maxDaysSinceSignup) || !Number.isFinite(t.cents))) {
      setFormError('Check that all tier rows have valid numbers.');
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch('/api/admin/affiliates/by-email', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: formEmail.trim(),
          isAffiliate: true,
          commissionTiers: parsedTiers,
          programEndsAt: programEndsAt || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFormError(data.error || 'Failed to save.');
        setSaving(false);
        return;
      }
      setShowForm(false);
      setFormEmail('');
      setSelectedUser(null);
      setUserSearch('');
      load();
    } catch {
      setFormError('Something went wrong.');
    }
    setSaving(false);
  };

  const handlePayout = async (id: string) => {
    setPayoutState(s => ({ ...s, [id]: 'sending' }));
    try {
      const res = await apiFetch(`/api/admin/affiliates/${id}/payout`, { method: 'POST', credentials: 'include' });
      const data = await res.json();
      if (!res.ok) {
        setPayoutState(s => ({ ...s, [id]: 'error' }));
        alert(data.error || 'Payout failed');
        return;
      }
      setPayoutState(s => ({ ...s, [id]: 'done' }));
      load();
    } catch {
      setPayoutState(s => ({ ...s, [id]: 'error' }));
    }
  };

  const usd = (cents: number) => `$${(cents / 100).toFixed(2)}`;

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="rounded-xl border border-border/40 bg-card overflow-hidden"
    >
      <div className="px-5 py-3 border-b border-border/30 bg-primary/10 flex items-center justify-between">
        <h3 className="text-sm font-bold text-primary flex items-center gap-2">
          <DollarSign className="w-4 h-4" /> Affiliates
        </h3>
        <button
          onClick={openForm}
          className="text-[11px] font-bold px-2.5 py-1.5 rounded-lg bg-primary text-primary-foreground"
        >
          {showForm ? 'Cancel' : '+ Add Affiliate'}
        </button>
      </div>

      {showForm && (
        <div className="p-4 border-b border-border/30 space-y-3">
          <div>
            <label className="text-[11px] font-bold text-muted-foreground block mb-1">User</label>
            {selectedUser ? (
              <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-secondary border border-border/40">
                <div className="min-w-0">
                  <p className="text-sm font-bold truncate">{selectedUser.firstName || selectedUser.email}</p>
                  <p className="text-[11px] text-muted-foreground truncate">{selectedUser.email}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-full ${selectedUser.tier === 'pro' ? 'bg-primary text-primary-foreground' : selectedUser.tier === 'admin' ? 'bg-amber-500 text-white' : 'bg-muted text-muted-foreground'}`}>
                    {selectedUser.tier}
                  </span>
                  <button onClick={() => { setSelectedUser(null); setFormEmail(''); }} className="text-xs text-destructive">✕</button>
                </div>
              </div>
            ) : (
              <div className="relative">
                <input
                  type="text"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder={usersLoading ? 'Loading users...' : 'Search by name or email...'}
                  disabled={usersLoading}
                  className="w-full px-3 py-2 rounded-lg bg-secondary text-sm border border-border/40 disabled:opacity-60"
                />
                {filteredUsers.length > 0 && (
                  <div className="absolute z-10 top-full left-0 right-0 mt-1 rounded-lg bg-card border border-border/40 shadow-lg max-h-56 overflow-y-auto">
                    {filteredUsers.map(u => (
                      <button
                        key={u.id}
                        onClick={() => selectUser(u)}
                        className="w-full flex items-center justify-between gap-2 px-3 py-2 text-left hover:bg-secondary/60 border-b border-border/20 last:border-0"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-bold truncate">{u.firstName || u.email}</p>
                          <p className="text-[11px] text-muted-foreground truncate">{u.email}</p>
                        </div>
                        <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-full shrink-0 ${u.tier === 'pro' ? 'bg-primary text-primary-foreground' : u.tier === 'admin' ? 'bg-amber-500 text-white' : 'bg-muted text-muted-foreground'}`}>
                          {u.tier}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <div>
            <label className="text-[11px] font-bold text-muted-foreground block mb-1">Commission tiers (days since their referred user signed up → commission)</label>
            <div className="space-y-2">
              {tiers.map((t, i) => (
                <div key={i} className="flex items-center gap-2">
                  <span className="text-xs text-muted-foreground shrink-0">Within</span>
                  <input
                    type="number"
                    value={t.maxDaysSinceSignup}
                    onChange={(e) => updateTier(i, 'maxDaysSinceSignup', e.target.value)}
                    placeholder="30"
                    className="w-16 px-2 py-1.5 rounded-lg bg-secondary text-sm border border-border/40"
                  />
                  <span className="text-xs text-muted-foreground shrink-0">days →</span>
                  <span className="text-xs text-muted-foreground shrink-0">$</span>
                  <input
                    type="number"
                    step="0.01"
                    value={t.dollars}
                    onChange={(e) => updateTier(i, 'dollars', e.target.value)}
                    placeholder="1.00"
                    className="w-20 px-2 py-1.5 rounded-lg bg-secondary text-sm border border-border/40"
                  />
                  <button onClick={() => removeTierRow(i)} className="text-xs text-destructive px-1">✕</button>
                </div>
              ))}
              <div className="flex flex-wrap gap-3">
                <button onClick={addTierRow} className="text-[11px] font-bold text-primary">+ Add tier</button>
                <button onClick={() => setTiers([{ maxDaysSinceSignup: '3650', dollars: '1.00' }])} className="text-[11px] font-bold text-primary">
                  Creator preset: $1 for every member who goes Pro (no time limit)
                </button>
              </div>
            </div>
          </div>

          <div>
            <label className="text-[11px] font-bold text-muted-foreground block mb-1">Program ends (optional)</label>
            <input
              type="date"
              value={programEndsAt}
              onChange={(e) => setProgramEndsAt(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-secondary text-sm border border-border/40"
            />
          </div>

          {formError && <p className="text-xs text-destructive">{formError}</p>}

          <button
            onClick={handleSubmit}
            disabled={saving}
            className="w-full py-2.5 rounded-lg font-bold text-sm bg-primary text-primary-foreground disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save Affiliate'}
          </button>
        </div>
      )}

      <div className="p-2">
        {loading ? (
          <div className="flex justify-center py-6"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
        ) : affiliates.length === 0 ? (
          <p className="text-xs text-muted-foreground text-center py-4">No affiliates yet.</p>
        ) : (
          <div className="divide-y divide-border/20">
            {affiliates.map((a) => (
              <div key={a.id} className="px-3 py-3">
                <div className="flex items-center justify-between gap-3 mb-2">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-foreground truncate">{a.firstName || a.email}</p>
                    <p className="text-[11px] font-mono text-muted-foreground">{a.inviteCode}</p>
                  </div>
                  <div className="flex items-center gap-4 shrink-0 text-right">
                    <div>
                      <p className="text-sm font-black text-primary">{usd(a.owedUnpaidCents)}</p>
                      <p className="text-[9px] text-muted-foreground uppercase tracking-wide">Owed</p>
                    </div>
                    <div>
                      <p className="text-sm font-black text-foreground">{usd(a.paidCents)}</p>
                      <p className="text-[9px] text-muted-foreground uppercase tracking-wide">Paid</p>
                    </div>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[10px] text-muted-foreground">
                    {a.stripeConnectAccountId ? 'Payout account connected' : 'Not connected yet'} &middot; {a.conversionCount} conversion{a.conversionCount === 1 ? '' : 's'}
                  </p>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      onClick={() => setAdjustingId(v => v === a.id ? null : a.id)}
                      className="text-[11px] font-bold px-2.5 py-1.5 rounded-lg bg-secondary text-foreground"
                    >
                      Adjust
                    </button>
                    {a.owedUnpaidCents > 0 && (
                      <button
                        onClick={() => handlePayout(a.id)}
                        disabled={!a.stripeConnectAccountId || payoutState[a.id] === 'sending'}
                        className="text-[11px] font-bold px-3 py-1.5 rounded-lg bg-primary text-primary-foreground disabled:opacity-40"
                      >
                        {payoutState[a.id] === 'sending' ? 'Sending...' : payoutState[a.id] === 'done' ? 'Paid ✓' : `Pay ${usd(a.owedUnpaidCents)}`}
                      </button>
                    )}
                  </div>
                </div>

                {adjustingId === a.id && (
                  <div className="mt-3 p-3 rounded-lg bg-secondary/40 space-y-2">
                    <p className="text-[10px] text-muted-foreground">Add or subtract from what's owed — use a minus sign to subtract (e.g. -0.50). Doesn't touch auto-calculated commission, this stacks on top as its own line item.</p>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-muted-foreground shrink-0">$</span>
                      <input
                        type="number"
                        step="0.01"
                        value={adjustAmount}
                        onChange={(e) => setAdjustAmount(e.target.value)}
                        placeholder="1.00 or -0.50"
                        className="w-24 px-2 py-1.5 rounded-lg bg-secondary text-sm border border-border/40"
                      />
                      <input
                        type="text"
                        value={adjustReason}
                        onChange={(e) => setAdjustReason(e.target.value)}
                        placeholder="Reason (optional)"
                        className="flex-1 px-2 py-1.5 rounded-lg bg-secondary text-sm border border-border/40 min-w-0"
                      />
                    </div>
                    {adjustError && <p className="text-xs text-destructive">{adjustError}</p>}
                    <button
                      onClick={() => handleAddAdjustment(a.id)}
                      disabled={adjustSaving}
                      className="w-full py-2 rounded-lg font-bold text-xs bg-primary text-primary-foreground disabled:opacity-50"
                    >
                      {adjustSaving ? 'Saving...' : 'Add Adjustment'}
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </motion.div>
  );
}

interface ReferralSignupRow {
  conversionId: string;
  referrerName: string;
  referrerInviteCode: string | null;
  referredUserId: string;
  referredEmail: string | null;
  referredName: string;
  signedUpAt: string;
  status: string;
  convertedAt: string | null;
  commissionOwedCents: number | null;
  commissionPaidAt: string | null;
}

function ReferralSignupsPanel() {
  const [signups, setSignups] = useState<ReferralSignupRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [expanded, setExpanded] = useState(false);
  const [showEmailModal, setShowEmailModal] = useState(false);

  useEffect(() => {
    apiFetch('/api/admin/referral-signups', { credentials: 'include' })
      .then(r => r.ok ? r.json() : null)
      .then(d => setSignups(d?.signups ?? []))
      .finally(() => setLoading(false));
  }, []);

  const toggle = (id: string) => {
    setSelected(s => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const visibleSignups = expanded ? signups : signups.slice(0, 10);
  const selectedEmails = signups
    .filter(s => selected.has(s.referredUserId) && s.referredEmail)
    .map(s => s.referredEmail as string);

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="rounded-xl border border-border/40 bg-card overflow-hidden"
    >
      <div className="px-5 py-3 border-b border-border/30 bg-blue-500/10 flex items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-blue-400 flex items-center gap-2">
          <UserPlus className="w-4 h-4" /> Referred Signups
        </h3>
        {selected.size > 0 && (
          <button
            onClick={() => setShowEmailModal(true)}
            className="text-[11px] font-bold px-2.5 py-1.5 rounded-lg bg-primary text-primary-foreground flex items-center gap-1 shrink-0"
          >
            <Mail className="w-3 h-3" /> Email {selected.size} selected
          </button>
        )}
      </div>
      <div className="p-2">
        {loading ? (
          <div className="flex justify-center py-6"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
        ) : signups.length === 0 ? (
          <p className="text-xs text-muted-foreground text-center py-4">No referral signups yet.</p>
        ) : (
          <>
            <div className="divide-y divide-border/20">
              {visibleSignups.map((s) => (
                <label key={s.conversionId} className="flex items-center gap-3 px-3 py-2.5 cursor-pointer hover:bg-secondary/40">
                  <input
                    type="checkbox"
                    checked={selected.has(s.referredUserId)}
                    onChange={() => toggle(s.referredUserId)}
                    disabled={!s.referredEmail}
                    className="shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-foreground truncate">{s.referredName}</p>
                    <p className="text-[11px] text-muted-foreground truncate">
                      referred by {s.referrerName} ({s.referrerInviteCode}) &middot; signed up {new Date(s.signedUpAt).toLocaleDateString()}
                    </p>
                  </div>
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${s.status === 'converted' ? 'bg-emerald-500 text-white' : 'bg-secondary text-muted-foreground'}`}>
                    {s.status === 'converted' ? 'Converted' : 'Signed up'}
                  </span>
                </label>
              ))}
            </div>
            {signups.length > 10 && (
              <button
                onClick={() => setExpanded(v => !v)}
                className="w-full text-center text-xs font-bold text-primary py-2"
              >
                {expanded ? 'Show less' : `Show all ${signups.length}`}
              </button>
            )}
          </>
        )}
      </div>

      <AnimatePresence>
        {showEmailModal && (
          <EmailComposerModal
            onClose={() => setShowEmailModal(false)}
            initialRecipients={selectedEmails}
          />
        )}
      </AnimatePresence>
    </motion.div>
  );
}

const SECTION_LABELS: Record<string, string> = {
  hero: 'Hero',
  pillars: 'Play / Scout / Improve strip',
  explore: 'Everything you need (bottom)',
  how_it_works: 'How It Works',
  differentiators: 'Only on ChessScout',
  features: 'Features',
  faq: 'FAQ',
  pricing: 'Pricing',
  final_cta: 'Final CTA',
};

function formatMs(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  const seconds = ms / 1000;
  if (seconds < 60) return `${seconds.toFixed(1)}s`;
  const minutes = Math.floor(seconds / 60);
  const remSeconds = Math.round(seconds % 60);
  return `${minutes}m ${remSeconds}s`;
}

type PlatformFunnelData = {
  landingViews: number; miaStarted: number; miaSkipped: number;
  signupClicked: number; signupFormSubmitted: number; signupError: number; signupCompleted: number;
  opponentScoutClicked: number; googleOauthClicked: number; googleSignupCompleted: number; googleSignupError: number; googleLoginCompleted?: number;
  totalSignedUp: number; leftWithoutAction: number;
  scrollDepth: { scroll25: number; scroll50: number; scroll75: number; scroll100: number };
  engaged10s: number;
  sectionViews: Record<string, number>;
  sectionExits: Record<string, number>;
  sectionExitTimingMs: Record<string, { medianMs: number; sampleSize: number }>;
  visitorBreakdown: VisitorBreakdown;
};

// The current landing page's sections always show; old-layout sections only
// when the chosen range still has data for them.
const CURRENT_SECTIONS = ['hero', 'pillars', 'explore'];
const sectionOrder = ['hero', 'pillars', 'explore', 'how_it_works', 'differentiators', 'features', 'faq', 'pricing', 'final_cta'];

// Everything that used to be the single LandingFunnelPanel body, now
// rendered once per platform (Website / App) under one shared date
// filter. Pulled into its own component specifically so "Website" and
// "App" are guaranteed to show identical metrics in identical order --
// no risk of one drifting from the other as this evolves.
function PlatformFunnelSection({ title, data }: { title: string; data: PlatformFunnelData }) {
  const rows = [
    { label: 'Landing page views', value: data.landingViews, color: 'text-foreground' },
    { label: 'Played Mia', value: data.miaStarted, color: 'text-emerald-400' },
    { label: 'Skipped Mia', value: data.miaSkipped, color: 'text-orange-400' },
    { label: 'Scout an opponent clicked', value: data.opponentScoutClicked, color: 'text-cyan-400' },
    { label: 'Left without any action', value: data.leftWithoutAction, color: 'text-red-400' },
  ];

  const signupFunnelRows = [
    { label: 'Opened sign up', value: data.signupClicked, color: 'text-blue-400' },
    { label: 'Submitted the form', value: data.signupFormSubmitted, color: 'text-indigo-400' },
    { label: 'Hit an error', value: data.signupError, color: 'text-red-400' },
    { label: 'Completed sign up', value: data.signupCompleted, color: 'text-primary' },
  ];

  // Separate funnel for the "Continue with Google" path specifically --
  // clicked vs completed vs errored is the only way to actually see
  // whether Google's OAuth screen (which the branding fix affects) is
  // costing real signups, rather than guessing from the email funnel
  // above, which never touches this path at all.
  const googleFunnelRows = [
    { label: 'Clicked "Continue with Google"', value: data.googleOauthClicked, color: 'text-blue-400' },
    { label: 'Completed sign up', value: data.googleSignupCompleted, color: 'text-primary' },
    { label: 'Signed in to an existing account', value: data.googleLoginCompleted ?? 0, color: 'text-cyan-400' },
    { label: 'Hit an error', value: data.googleSignupError, color: 'text-red-400' },
  ];

  const scrollRows = [
    { label: '25% scrolled', value: data.scrollDepth.scroll25 },
    { label: '50% scrolled', value: data.scrollDepth.scroll50 },
    { label: '75% scrolled', value: data.scrollDepth.scroll75 },
    { label: '100% scrolled', value: data.scrollDepth.scroll100 },
  ];

  const heroTiming = data.sectionExitTimingMs['hero'];

  return (
    <div className="rounded-xl border border-border/30 bg-white/[0.02] p-4">
      <h4 className="text-sm font-black text-foreground mb-3">{title}</h4>

      {/* Headline pair called out on its own, above everything else --
          "clicked sign up" vs "actually signed up" is the single most
          asked-about number here, so it shouldn't be buried inside the
          detailed sign-up-funnel breakdown further down. */}
      <div className="grid grid-cols-2 gap-3 mb-4">
        <div className="p-3 rounded-xl bg-blue-500/10 border border-blue-500/20">
          <p className="text-2xl font-black text-blue-400">{(data.signupClicked + data.googleOauthClicked).toLocaleString()}</p>
          <p className="text-[11px] text-muted-foreground mt-0.5">Clicked sign up (email + Google)</p>
        </div>
        <div className="p-3 rounded-xl bg-primary/10 border border-primary/20">
          <p className="text-2xl font-black text-primary">{data.totalSignedUp.toLocaleString()}</p>
          <p className="text-[11px] text-muted-foreground mt-0.5">Actually signed up (email + Google)</p>
        </div>
      </div>

      {/* Hero exit timing -- "where" they left the Hero was already
          tracked (sectionExits.hero below); this is "when": how long
          into the visit before they left, specifically for the Hero. */}
      <div className="mb-4 p-3 rounded-xl bg-red-500/5 border border-red-500/10">
        <p className="text-lg font-black text-red-400">
          {heroTiming ? formatMs(heroTiming.medianMs) : '—'}
        </p>
        <p className="text-[11px] text-muted-foreground mt-0.5">
          Median time on page before leaving the Hero{heroTiming ? ` (${heroTiming.sampleSize.toLocaleString()} exits)` : ' (no exits recorded here yet)'}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3">
        {rows.map((r) => (
          <div key={r.label} className="p-3 rounded-xl bg-white/5 border border-white/5">
            <p className={cn('text-xl font-black', r.color)}>{r.value.toLocaleString()}</p>
            <p className="text-[11px] text-muted-foreground mt-0.5">{r.label}</p>
          </div>
        ))}
      </div>

      <div className="mt-5 pt-4 border-t border-border/20">
        <p className="text-xs font-bold text-muted-foreground mb-2">
          Sign up funnel — where the {data.signupClicked.toLocaleString()} who opened the form actually go
        </p>
        <div className="grid grid-cols-2 gap-2">
          {signupFunnelRows.map((r) => (
            <div key={r.label} className="p-3 rounded-xl bg-white/5 border border-white/5">
              <p className={cn('text-lg font-black', r.color)}>{r.value.toLocaleString()}</p>
              <p className="text-[10px] text-muted-foreground mt-0.5">{r.label}</p>
            </div>
          ))}
        </div>
        <p className="text-[10px] text-muted-foreground mt-2">
          "Opened" minus "Submitted" is people who saw the form and closed it without trying. "Submitted" minus ("Errored" + "Completed") is a request that never got a clear result client-side — worth a look if it's non-zero.
        </p>
      </div>

      <div className="mt-5 pt-4 border-t border-border/20">
        <p className="text-xs font-bold text-muted-foreground mb-2">
          "Continue with Google" funnel — tracked separately from the email form above
        </p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {googleFunnelRows.map((r) => (
            <div key={r.label} className="p-3 rounded-xl bg-white/5 border border-white/5">
              <p className={cn('text-lg font-black', r.color)}>{r.value.toLocaleString()}</p>
              <p className="text-[10px] text-muted-foreground mt-0.5">{r.label}</p>
            </div>
          ))}
        </div>
        {data.googleOauthClicked > 0 && (
          <p className="text-[10px] text-muted-foreground mt-2">
            Completion rate: {Math.round(((data.googleSignupCompleted + (data.googleLoginCompleted ?? 0)) / data.googleOauthClicked) * 100)}% came back signed in (new accounts plus existing ones; existing sign-ins are counted from Oct 29, 2026) — compare against the email form's completion rate above (Completed ÷ Opened) to see whether one path is genuinely underperforming the other, rather than assuming it.
          </p>
        )}
      </div>

      {data.visitorBreakdown && (
        <div className="mt-5 pt-4 border-t border-border/20">
          <p className="text-xs font-bold text-muted-foreground mb-2">New vs. returning vs. bounced (landing page visitors only)</p>
          <div className="grid grid-cols-3 gap-2">
            {[
              { label: 'New', sub: 'first time seen', value: data.visitorBreakdown.new, color: 'text-primary' },
              { label: 'Returning', sub: 'seen 2+ days', value: data.visitorBreakdown.returning, color: 'text-blue-400' },
              { label: 'Bounced', sub: 'never signed up', value: data.visitorBreakdown.bounced, color: 'text-red-400' },
            ].map((r) => (
              <div key={r.label} className="p-2.5 rounded-lg bg-white/5 border border-white/5 text-center">
                <p className={cn('text-base font-black', r.color)}>{r.value.toLocaleString()}</p>
                <p className="text-[10px] text-muted-foreground">{r.label}</p>
                <p className="text-[9px] text-muted-foreground/70">{r.sub}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="mt-5 pt-4 border-t border-border/20">
        <p className="text-xs font-bold text-muted-foreground mb-2">Scroll depth &amp; engagement</p>
        <div className="grid grid-cols-2 gap-2">
          {scrollRows.map((r) => (
            <div key={r.label} className="p-2.5 rounded-lg bg-white/5 border border-white/5 text-center">
              <p className="text-base font-black text-foreground">{r.value.toLocaleString()}</p>
              <p className="text-[10px] text-muted-foreground">{r.label}</p>
            </div>
          ))}
          <div className="p-2.5 rounded-lg bg-white/5 border border-white/5 text-center">
            <p className="text-base font-black text-emerald-400">{data.engaged10s.toLocaleString()}</p>
            <p className="text-[10px] text-muted-foreground">Stayed 10s+</p>
          </div>
        </div>
        <p className="text-[10px] text-muted-foreground mt-2">
          Compare against landing page views ({data.landingViews.toLocaleString()}) to see how far people actually get before leaving.
        </p>
      </div>

      <div className="mt-5 pt-4 border-t border-border/20">
        <p className="text-xs font-bold text-muted-foreground mb-2">Section views, exits &amp; timing</p>
        <div className="space-y-1.5">
          {sectionOrder.filter((s) => CURRENT_SECTIONS.includes(s) || (data.sectionViews[s] ?? 0) > 0 || (data.sectionExits[s] ?? 0) > 0).map((s) => {
            const views = data.sectionViews[s] ?? 0;
            const exits = data.sectionExits[s] ?? 0;
            const timing = data.sectionExitTimingMs[s];
            return (
              <div key={s} className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg bg-white/5">
                <p className="text-xs font-bold text-foreground">{SECTION_LABELS[s] ?? s}</p>
                <div className="flex items-center gap-3 text-right shrink-0">
                  <div>
                    <p className="text-sm font-black text-foreground">{views.toLocaleString()}</p>
                    <p className="text-[9px] text-muted-foreground uppercase tracking-wide">Viewed</p>
                  </div>
                  <div>
                    <p className="text-sm font-black text-red-400">{exits.toLocaleString()}</p>
                    <p className="text-[9px] text-muted-foreground uppercase tracking-wide">Left here</p>
                  </div>
                  <div>
                    <p className="text-sm font-black text-orange-400">{timing ? formatMs(timing.medianMs) : '—'}</p>
                    <p className="text-[9px] text-muted-foreground uppercase tracking-wide">Median time</p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        <p className="text-[10px] text-muted-foreground mt-2">
          "Left here" is where the visitor's tab was last visible before they closed it or navigated away. "Median time" is how long they'd been on the page when that happened -- the section with the highest exit count plus the shortest median time is where you're losing people fastest, not just most often.
        </p>
      </div>
    </div>
  );
}

interface ShopItemAdmin {
  id: string;
  title: string;
  description: string | null;
  imageUrl: string | null;
  amazonUrl: string;
  priceLabel: string | null;
  sortOrder: number;
}

const EMPTY_SHOP_FORM = { title: '', description: '', imageUrl: '', amazonUrl: '', priceLabel: '', sortOrder: '0' };

const EMPTY_PUSH_FORM = {
  title: '', body: '', url: '', icon: '',
  lastLoginBefore: '', lastLoginAfter: '',
  signedUpBefore: '', signedUpAfter: '',
  hasImportedGameSince: '', noImportedGameSince: '',
};

// Moved here from Profile > Account on explicit instruction, then
// upgraded from a per-account preference to a true global flag on
// further instruction ("All users"). The value now lives server-side
// (app_config table, see appConfig.ts) and every client -- logged in or
// not -- reads the same one via useDashboardRedesignFlag(). Admin.tsx's
// own page-level access is already gated on authUser?.isAdmin (enforced
// both in App.tsx's ProtectedRoute wrapper and again in this page's own
// render guard), so this panel being admin-only is automatic; the
// backend route also independently enforces requireAdmin regardless of
// what calls it.
function DashboardRedesignTogglePanel() {
  const { enabled, loading, refetch } = useDashboardRedesignFlag();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const toggle = async () => {
    setSaving(true);
    setError('');
    const result = await setDashboardRedesignEnabled(!enabled);
    if (!result) {
      setError('Failed to update -- try again.');
      setSaving(false);
      return;
    }
    await refetch();
    setSaving(false);
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="rounded-xl border border-border/40 bg-card overflow-hidden"
    >
      <div className="px-5 py-3 border-b border-border/30 bg-emerald-500/5 flex items-center gap-2">
        <Sparkles className="w-4 h-4 text-emerald-400" />
        <h3 className="text-sm font-bold text-emerald-400">New Dashboard Design (all users)</h3>
      </div>
      <div className="p-4">
        <button
          onClick={toggle}
          disabled={loading || saving}
          className="w-full flex items-center justify-between disabled:opacity-50"
        >
          <div className="text-left">
            <p className="text-sm font-bold text-foreground">
              {loading ? 'Loading…' : enabled ? 'On — every user sees the new Home, Games, and Analysis' : 'Off — every user sees the current design'}
            </p>
            <p className="text-xs text-muted-foreground mt-0.5">
              This is global, not a personal preview -- flipping it changes what every signed-in and logged-out visitor sees immediately.
            </p>
          </div>
          <div className="w-10 h-6 rounded-full flex items-center px-0.5 transition-colors shrink-0"
            style={{ background: enabled ? '#81b64c' : 'rgba(255,255,255,.15)', justifyContent: enabled ? 'flex-end' : 'flex-start' }}>
            {saving ? <Loader2 className="w-4 h-4 animate-spin text-white" /> : <div className="w-5 h-5 rounded-full bg-white" />}
          </div>
        </button>
        {error && <p className="text-xs text-red-400 mt-2">{error}</p>}
      </div>
    </motion.div>
  );
}

// ── Games played (live and daily) ─────────────────────────────────────────
type GameWindows = { today: number; yesterday: number; week: number; d30: number; d90: number; all: number };
function GamesPlayedPanel() {
  const [data, setData] = useState<{ live: GameWindows; livePeople: GameWindows; daily: GameWindows; lichessLive?: GameWindows; lichessMoved?: GameWindows; lichessDaily?: GameWindows } | null>(null);
  const [error, setError] = useState('');
  const [win, setWin] = useState<keyof GameWindows>('week');
  const load = useCallback(() => {
    setError('');
    apiFetch('/api/admin/game-stats', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('failed'))))
      .then(setData)
      .catch(() => setError('Could not load game counts.'));
  }, []);
  useEffect(() => { load(); }, [load]);
  const cols: [keyof GameWindows, string][] = [['today', 'Today'], ['yesterday', 'Yesterday'], ['week', 'This week'], ['d30', '30 days'], ['d90', '90 days'], ['all', 'All time']];
  const rows: [string, string, GameWindows | undefined][] = [
    ['Live games', 'All finished live games, including vs bots', data?.live],
    ['Live vs people', 'Both players were real users', data?.livePeople],
    ['Daily games', 'Finished daily (correspondence) games', data?.daily],
    ['Live on Lichess', 'Started on ChessScout, played on Lichess through ChessScout', data?.lichessLive],
    ['↳ moved from a search', 'Searched on ChessScout, nobody free, went to Lichess', data?.lichessMoved],
    ['Daily on Lichess', 'A daily search that Lichess filled', data?.lichessDaily],
  ];
  const plain = (l: string) => l === 'Daily games' || l.includes('Lichess') || l.startsWith('↳');
  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="rounded-xl border border-border/40 bg-card overflow-hidden">
      <div className="px-5 py-3 border-b border-border/30 flex items-center gap-2">
        <Swords className="w-4 h-4 text-primary" />
        <h3 className="text-sm font-bold">Games played on ChessScout</h3>
        <button onClick={load} className="ml-auto p-1 rounded text-muted-foreground hover:text-foreground" aria-label="Refresh"><RefreshCw className="w-3.5 h-3.5" /></button>
      </div>
      <div className="p-4 overflow-x-auto">
        {error ? <p className="text-xs text-red-400">{error}</p> : (
          <table className="w-full min-w-[520px] text-sm">
            <thead>
              <tr className="text-[11px] uppercase tracking-wider text-muted-foreground">
                <th className="text-left font-bold pb-2"> </th>
                {cols.map(([k, l]) => <th key={k} className="text-right font-bold pb-2 px-2">{l}</th>)}
              </tr>
            </thead>
            <tbody>
              {rows.map(([label, sub, w]) => (
                <tr key={label} className="border-t border-border/30">
                  <td className="py-2.5 pr-2"><p className="font-bold">{label}</p><p className="text-[11px] text-muted-foreground">{sub}</p></td>
                  {cols.map(([k]) => (
                    <td key={k} className="py-2.5 px-2 text-right font-mono font-bold tabular-nums">
                      {plain(label)
                        ? (w ? (w[k] ?? 0).toLocaleString() : '…')
                        : <button onClick={() => setWin(k)} className={`underline-offset-2 hover:underline ${win === k ? 'underline' : ''}`}>{w ? (w[k] ?? 0).toLocaleString() : '…'}</button>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="text-[11px] text-muted-foreground mt-2">Days run midnight to midnight US Eastern; the week starts Monday. Counted when the game finished (Lichess rows: when it started). Tap a live-games number to see who played.</p>
        <LiveGamePlayers windowKey={win} onWindow={setWin} labels={cols} />
      </div>
    </motion.div>
  );
}

type LivePlayerRow = { username: string; user_id: string | null; games: number; vs_bots: number; vs_people: number; wins: number; losses: number; draws: number; last_played: string };
type LiveGameRow = { id: string; mode: string; time_control: string; white_username: string; black_username: string; white_bot: boolean; black_bot: boolean; result: string; termination: string; finished_at: string };
function LiveGamePlayers({ windowKey, onWindow, labels }: { windowKey: keyof GameWindows; onWindow: (w: keyof GameWindows) => void; labels: [keyof GameWindows, string][] }) {
  const [data, setData] = useState<{ players: LivePlayerRow[]; games: LiveGameRow[] } | null>(null);
  const [error, setError] = useState('');
  const [showGames, setShowGames] = useState(false);
  useEffect(() => {
    setData(null); setError('');
    apiFetch(`/api/admin/live-games?window=${windowKey}`, { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('failed'))))
      .then((d) => setData({ players: d.players ?? [], games: d.games ?? [] }))
      .catch(() => setError('Could not load who played.'));
  }, [windowKey]);
  const when = (iso: string) => new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const name = (n: string, bot: boolean) => <span className={bot ? 'text-muted-foreground' : 'font-bold'}>{n}{bot ? ' (bot)' : ''}</span>;
  return (
    <div className="mt-4 border-t border-border/30 pt-3">
      <div className="flex flex-wrap items-center gap-1.5 mb-3">
        <span className="text-xs font-bold mr-1">Who played live games:</span>
        {labels.map(([k, l]) => (
          <button key={k} onClick={() => onWindow(k)} className={`rounded-full px-2.5 py-1 text-[11px] font-bold border ${windowKey === k ? 'border-primary text-foreground bg-white/[0.06]' : 'border-border/40 text-muted-foreground'}`}>{l}</button>
        ))}
      </div>
      {error ? <p className="text-xs text-red-400">{error}</p> : !data ? <p className="text-xs text-muted-foreground">Loading…</p> : data.players.length === 0 ? (
        <p className="text-xs text-muted-foreground">No live games in this period.</p>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-[13px]">
              <thead>
                <tr className="text-[11px] uppercase tracking-wider text-muted-foreground">
                  <th className="text-left font-bold pb-1.5">Player</th>
                  <th className="text-right font-bold pb-1.5 px-2">Games</th>
                  <th className="text-right font-bold pb-1.5 px-2">vs people</th>
                  <th className="text-right font-bold pb-1.5 px-2">vs bots</th>
                  <th className="text-right font-bold pb-1.5 px-2">W / L / D</th>
                  <th className="text-right font-bold pb-1.5 pl-2">Last played</th>
                </tr>
              </thead>
              <tbody>
                {data.players.map((p) => (
                  <tr key={`${p.username}-${p.user_id ?? ''}`} className="border-t border-border/20">
                    <td className="py-1.5 font-bold">{p.username}{!p.user_id && <span className="ml-1 text-[11px] font-normal text-muted-foreground">(guest)</span>}</td>
                    <td className="py-1.5 px-2 text-right font-mono font-bold">{p.games}</td>
                    <td className="py-1.5 px-2 text-right font-mono">{p.vs_people}</td>
                    <td className="py-1.5 px-2 text-right font-mono">{p.vs_bots}</td>
                    <td className="py-1.5 px-2 text-right font-mono">{p.wins} / {p.losses} / {p.draws}</td>
                    <td className="py-1.5 pl-2 text-right text-muted-foreground">{when(p.last_played)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button onClick={() => setShowGames((v) => !v)} className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-muted-foreground hover:text-foreground">
            <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showGames ? 'rotate-180' : ''}`} /> {showGames ? 'Hide' : 'Show'} the games ({data.games.length}{data.games.length === 200 ? ', newest 200' : ''})
          </button>
          {showGames && (
            <div className="mt-2 overflow-x-auto">
              <table className="w-full min-w-[560px] text-[12.5px]">
                <tbody>
                  {data.games.map((g) => (
                    <tr key={g.id} className="border-t border-border/20">
                      <td className="py-1.5 pr-2 text-muted-foreground whitespace-nowrap">{when(g.finished_at)}</td>
                      <td className="py-1.5 pr-2">{name(g.white_username, g.white_bot)} <span className="text-muted-foreground">vs</span> {name(g.black_username, g.black_bot)}</td>
                      <td className="py-1.5 pr-2 font-mono whitespace-nowrap">{g.result === 'white' ? '1-0' : g.result === 'black' ? '0-1' : '½-½'}</td>
                      <td className="py-1.5 pr-2 text-muted-foreground whitespace-nowrap">{g.time_control} · {g.mode}</td>
                      <td className="py-1.5 text-muted-foreground whitespace-nowrap">{g.termination.replace(/_/g, ' ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}

// ── Default look for all users ───────────────────────────────────────────
// Sets the starting pieces, board and background theme. Each user only gets
// these for settings they haven't picked themselves; their own picks stay.
function DefaultLookPanel() {
  const saved = useDefaultLook();
  const [look, setLook] = useState<DefaultLook>(saved);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  useEffect(() => { setLook(saved); }, [saved]);
  const set = (patch: DefaultLook) => { setMsg(''); setLook((l) => { const n = { ...l, ...patch }; for (const k of Object.keys(n) as (keyof DefaultLook)[]) if (!n[k]) delete n[k]; return n; }); };
  const boardValue = look.boardTexture && look.boardTexture !== 'flat' ? `tex:${look.boardTexture}` : look.boardTheme ? `col:${look.boardTheme}` : '';
  const setBoard = (v: string) => {
    if (!v) set({ boardTexture: '', boardTheme: '' });
    else if (v.startsWith('tex:')) set({ boardTexture: v.slice(4) });
    else set({ boardTheme: v.slice(4), boardTexture: 'flat' });
  };
  const save = async () => {
    setBusy(true); setMsg('');
    const r = await saveDefaultLook(look);
    setBusy(false);
    setMsg(r ? 'Saved. Everyone who hasn’t picked their own now gets this look.' : 'Could not save — try again.');
  };
  const sel = 'w-full rounded-lg border border-border/50 bg-background px-3 py-2 text-sm';
  const label = 'block text-xs font-bold text-muted-foreground mb-1';
  const textureLabel = (k: string) => BOARD_TEXTURES[k as BoardTexture]?.label ?? k;
  const surfaceTextures = (Object.keys(BOARD_TEXTURES) as BoardTexture[]).filter((k) => !isPhotoBoard(k) && k !== 'flat');
  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="rounded-xl border border-border/40 bg-card overflow-hidden">
      <div className="px-5 py-3 border-b border-border/30 flex items-center gap-2">
        <Palette className="w-4 h-4 text-primary" />
        <h3 className="text-sm font-bold">Default look for all users</h3>
      </div>
      <div className="p-4 space-y-3">
        <p className="text-xs text-muted-foreground">The pieces, board and background new users start with. Anyone who has already picked their own keeps it — this only fills in what they haven&apos;t chosen. Leave a field on “Built-in default” to keep the app&apos;s usual choice.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <span className={label}>Pieces</span>
            <select className={sel} value={look.pieceShape ?? ''} onChange={(e) => set({ pieceShape: e.target.value })}>
              <option value="">Built-in default</option>
              {PIECE_THEME_TYPES.map((t) => (
                <optgroup key={t.id} label={t.label}>
                  {t.shapes.filter((k) => PIECE_SHAPES[k] && !PIECE_SHAPES[k].hidden).map((k) => <option key={k} value={k}>{PIECE_SHAPES[k].label}</option>)}
                </optgroup>
              ))}
            </select>
          </div>
          <div>
            <span className={label}>Piece colours (classic sets only)</span>
            <select className={sel} value={look.pieceStyle ?? ''} onChange={(e) => set({ pieceStyle: e.target.value })}>
              <option value="">Built-in default</option>
              {Object.entries(PIECE_STYLES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
          </div>
          <div>
            <span className={label}>Board</span>
            <select className={sel} value={boardValue} onChange={(e) => setBoard(e.target.value)}>
              <option value="">Built-in default</option>
              {BOARD_GROUPS.filter((g) => g.boards.length).map((g) => (
                <optgroup key={g.id} label={g.label}>
                  {g.boards.map((k) => <option key={k} value={`tex:${k}`}>{textureLabel(k)}</option>)}
                </optgroup>
              ))}
              <optgroup label="Classic colours">
                {Object.entries(BOARD_THEMES).map(([k, v]) => <option key={k} value={`col:${k}`}>{v.label}</option>)}
              </optgroup>
              {surfaceTextures.length > 0 && (
                <optgroup label="Surface textures">
                  {surfaceTextures.map((k) => <option key={k} value={`tex:${k}`}>{textureLabel(k)}</option>)}
                </optgroup>
              )}
            </select>
          </div>
          <div>
            <span className={label}>App look</span>
            <select className={sel} value={look.uiStyle ?? ''} onChange={(e) => set({ uiStyle: e.target.value })}>
              <option value="">Built-in default</option>
              <option value="standard">Standard (solid cards)</option>
              <option value="photo">Photo backdrop (see-through cards)</option>
            </select>
          </div>
          <div>
            <span className={label}>Background (photo backdrop look)</span>
            <select className={sel} value={look.bgPhoto ?? ''} onChange={(e) => set({ bgPhoto: e.target.value })}>
              <option value="">Built-in default</option>
              {(['photo', 'colour', 'board'] as const).map((g) => (
                <optgroup key={g} label={g === 'photo' ? 'Photos' : g === 'colour' ? 'Colours' : 'Chess boards'}>
                  {BG_PHOTOS.filter((p) => p.group === g).map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                </optgroup>
              ))}
            </select>
          </div>
          <div>
            <span className={label}>Card transparency (photo backdrop look)</span>
            <select className={sel} value={look.cardGlass ?? ''} onChange={(e) => set({ cardGlass: e.target.value })}>
              <option value="">Built-in default</option>
              {Object.entries(CARD_GLASS).map(([k, v]) => <option key={k} value={k}>{v.label} — {v.sub}</option>)}
            </select>
          </div>
        </div>
        <div className="flex items-center gap-2 pt-1">
          <button onClick={save} disabled={busy} className="rounded-lg bg-primary px-4 py-2 text-sm font-bold text-primary-foreground disabled:opacity-50">
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Save default look'}
          </button>
          <button onClick={() => { setLook({}); setMsg(''); }} disabled={busy} className="rounded-lg border border-border/50 px-4 py-2 text-sm font-bold text-muted-foreground">
            Reset all to built-in
          </button>
        </div>
        {msg && <p className="text-xs text-muted-foreground">{msg}</p>}
      </div>
    </motion.div>
  );
}

function PhotoImagesTogglePanel() {
  const enabled = usePhotoImagesFlag();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const toggle = async () => {
    setSaving(true);
    setError('');
    const result = await setPhotoImagesEnabled(!enabled);
    if (!result) setError('Failed to update -- try again.');
    setSaving(false);
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="rounded-xl border border-border/40 bg-card overflow-hidden"
    >
      <div className="px-5 py-3 border-b border-border/30 bg-amber-500/5 flex items-center gap-2">
        <Sparkles className="w-4 h-4 text-amber-400" />
        <h3 className="text-sm font-bold text-amber-400">Images: AI art vs real photos (all users)</h3>
      </div>
      <div className="p-4">
        <button
          onClick={toggle}
          disabled={saving}
          className="w-full flex items-center justify-between disabled:opacity-50"
        >
          <div className="text-left">
            <p className="text-sm font-bold text-foreground">
              {enabled ? 'Photos — real chess photography everywhere' : 'AI art — the original generated artwork'}
            </p>
            <p className="text-xs text-muted-foreground mt-0.5">
              Swaps the home hero and tiles, opening thumbnails, course art, landing hero and setup background. Global, like the design toggle. Boards, pieces and bot avatars are unaffected.
            </p>
          </div>
          <div className="w-10 h-6 rounded-full flex items-center px-0.5 transition-colors shrink-0"
            style={{ background: enabled ? '#E8B447' : 'rgba(255,255,255,.15)', justifyContent: enabled ? 'flex-end' : 'flex-start' }}>
            {saving ? <Loader2 className="w-4 h-4 animate-spin text-white" /> : <div className="w-5 h-5 rounded-full bg-white" />}
          </div>
        </button>
        {error && <p className="text-xs text-red-400 mt-2">{error}</p>}
      </div>
    </motion.div>
  );
}

function PushNotificationPanel() {
  const [form, setForm] = useState(EMPTY_PUSH_FORM);
  // Explicit toggle rather than relying on "leave every filter field
  // blank" to mean "everyone" -- that's what the backend already does
  // with an empty filter, but it wasn't obvious enough from the UI alone.
  const [audienceMode, setAudienceMode] = useState<'all' | 'filtered'>('all');
  const [recipientCount, setRecipientCount] = useState<number | null>(null);
  const [counting, setCounting] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ sent: number; failed: number; pruned: number } | null>(null);

  const filterFields = ['lastLoginBefore', 'lastLoginAfter', 'signedUpBefore', 'signedUpAfter', 'hasImportedGameSince', 'noImportedGameSince'] as const;

  const buildFilterBody = () => {
    // "All devices" always means literally everyone with a subscription,
    // full stop -- ignore whatever's sitting in the filter fields even
    // if the admin filled some in before switching modes back.
    if (audienceMode === 'all') return {};
    const body: Record<string, string> = {};
    for (const f of filterFields) {
      if (form[f]) body[f] = new Date(form[f]).toISOString();
    }
    return body;
  };

  const previewCount = async () => {
    setCounting(true);
    setError('');
    setResult(null);
    try {
      const res = await apiFetch('/api/admin/push/preview-count', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildFilterBody()),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.details ? `${data.error} — ${data.details}` : (data.error || 'Failed to count recipients.'));
        return;
      }
      setRecipientCount(data.recipientCount);
    } catch {
      setError('Connection error while counting recipients.');
    } finally {
      setCounting(false);
    }
  };

  const send = async () => {
    if (!form.title.trim() || !form.body.trim()) {
      setError('Title and body are both required.');
      return;
    }
    if (recipientCount === null) {
      setError('Preview the recipient count first, so you know who this is actually going to.');
      return;
    }
    if (!confirm(`Send this notification to ${recipientCount.toLocaleString()} device${recipientCount === 1 ? '' : 's'}? This can't be undone.`)) return;

    setSending(true);
    setError('');
    setResult(null);
    try {
      const res = await apiFetch('/api/admin/push/send', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: form.title.trim(),
          body: form.body.trim(),
          url: form.url.trim() || undefined,
          icon: form.icon.trim() || undefined,
          ...buildFilterBody(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.details ? `${data.error} — ${data.details}` : (data.error || 'Failed to send.'));
        return;
      }
      setResult(data);
      setRecipientCount(null);
    } catch {
      setError('Connection error while sending.');
    } finally {
      setSending(false);
    }
  };

  const inputStyle = 'w-full px-3 py-2 rounded-lg bg-white/5 border border-white/10 text-sm text-foreground placeholder:text-muted-foreground/50 focus:outline-none focus:border-primary/50';

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="rounded-xl border border-border/40 bg-card overflow-hidden"
    >
      <div className="px-5 py-3 border-b border-border/30 bg-blue-500/5 flex items-center gap-2">
        <Bell className="w-4 h-4 text-blue-400" />
        <h3 className="text-sm font-bold text-blue-400">Send Push Notification</h3>
      </div>
      <div className="p-4">
        <p className="text-xs text-muted-foreground mb-3">
          Requires VAPID keys configured on the server. Recipients are limited to users who have actually granted notification permission on at least one device — this can never reach someone who hasn't opted in.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-2">
          <input className={inputStyle} placeholder="Title *" value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} />
          <input className={inputStyle} placeholder="Link to open on tap (optional)" value={form.url} onChange={e => setForm(f => ({ ...f, url: e.target.value }))} />
        </div>
        <textarea className={cn(inputStyle, 'mb-3')} rows={2} placeholder="Body *" value={form.body} onChange={e => setForm(f => ({ ...f, body: e.target.value }))} />

        <div className="pt-3 border-t border-border/20">
          <p className="text-xs font-bold text-muted-foreground mb-2">Audience</p>
          <div className="flex gap-2 mb-3">
            <button
              onClick={() => { setAudienceMode('all'); setRecipientCount(null); }}
              className={cn('flex-1 px-3 py-2 rounded-lg text-xs font-bold border transition-colors',
                audienceMode === 'all' ? 'bg-primary text-primary-foreground border-primary' : 'bg-white/5 text-muted-foreground border-white/10')}
            >
              All devices
            </button>
            <button
              onClick={() => { setAudienceMode('filtered'); setRecipientCount(null); }}
              className={cn('flex-1 px-3 py-2 rounded-lg text-xs font-bold border transition-colors',
                audienceMode === 'filtered' ? 'bg-primary text-primary-foreground border-primary' : 'bg-white/5 text-muted-foreground border-white/10')}
            >
              Filtered audience
            </button>
          </div>

          {audienceMode === 'filtered' && (
          <div className="grid grid-cols-2 gap-2 mb-2">
            <div>
              <label className="text-[10px] text-muted-foreground block mb-1">Hasn't logged in since</label>
              <input type="date" className={inputStyle} value={form.lastLoginBefore} onChange={e => setForm(f => ({ ...f, lastLoginBefore: e.target.value }))} />
            </div>
            <div>
              <label className="text-[10px] text-muted-foreground block mb-1">Logged in since</label>
              <input type="date" className={inputStyle} value={form.lastLoginAfter} onChange={e => setForm(f => ({ ...f, lastLoginAfter: e.target.value }))} />
            </div>
            <div>
              <label className="text-[10px] text-muted-foreground block mb-1">Signed up before</label>
              <input type="date" className={inputStyle} value={form.signedUpBefore} onChange={e => setForm(f => ({ ...f, signedUpBefore: e.target.value }))} />
            </div>
            <div>
              <label className="text-[10px] text-muted-foreground block mb-1">Signed up since</label>
              <input type="date" className={inputStyle} value={form.signedUpAfter} onChange={e => setForm(f => ({ ...f, signedUpAfter: e.target.value }))} />
            </div>
            <div>
              <label className="text-[10px] text-muted-foreground block mb-1">Has imported a game since</label>
              <input type="date" className={inputStyle} value={form.hasImportedGameSince} onChange={e => setForm(f => ({ ...f, hasImportedGameSince: e.target.value }))} />
            </div>
            <div>
              <label className="text-[10px] text-muted-foreground block mb-1">No games imported since (inactive)</label>
              <input type="date" className={inputStyle} value={form.noImportedGameSince} onChange={e => setForm(f => ({ ...f, noImportedGameSince: e.target.value }))} />
            </div>
          </div>
          )}
        </div>

        {error && <p className="text-xs text-red-400 mt-2">{error}</p>}
        {result && (
          <p className="text-xs text-primary mt-2">
            Sent to {result.sent.toLocaleString()} device(s). {result.failed > 0 && `${result.failed} failed. `}{result.pruned > 0 && `${result.pruned} dead subscription(s) removed.`}
          </p>
        )}

        <div className="flex items-center gap-2 mt-3">
          <button
            onClick={previewCount}
            disabled={counting}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold bg-white/5 text-foreground border border-white/10 disabled:opacity-50"
          >
            {counting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
            Preview recipient count
          </button>
          {recipientCount !== null && (
            <span className="text-xs font-bold text-foreground">{recipientCount.toLocaleString()} recipient{recipientCount === 1 ? '' : 's'}</span>
          )}
          <button
            onClick={send}
            disabled={sending || recipientCount === null}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold bg-primary text-primary-foreground disabled:opacity-50 ml-auto"
          >
            {sending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
            Send
          </button>
        </div>
      </div>
    </motion.div>
  );
}

function ShopManagementPanel() {
  const [items, setItems] = useState<ShopItemAdmin[]>([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState(EMPTY_SHOP_FORM);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [fetchingPreview, setFetchingPreview] = useState(false);
  const [previewWarning, setPreviewWarning] = useState('');

  const load = useCallback(() => {
    setLoading(true);
    setLoadError('');
    apiFetch('/api/admin/shop-items', { credentials: 'include' })
      .then(async r => {
        const d = await r.json();
        if (!r.ok) {
          setLoadError(d.details ? `${d.error} — ${d.details}` : (d.error || 'Failed to load shop items.'));
          return { items: [] };
        }
        return d;
      })
      .then(d => setItems(d.items ?? []))
      .catch(() => setLoadError('Connection error while loading shop items.'))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => { load(); }, [load]);

  const startEdit = (item: ShopItemAdmin) => {
    setEditingId(item.id);
    setForm({
      title: item.title,
      description: item.description ?? '',
      imageUrl: item.imageUrl ?? '',
      amazonUrl: item.amazonUrl,
      priceLabel: item.priceLabel ?? '',
      sortOrder: String(item.sortOrder),
    });
    setError('');
  };

  const cancelEdit = () => {
    setEditingId(null);
    setForm(EMPTY_SHOP_FORM);
    setError('');
    setPreviewWarning('');
  };

  // Pulls title/description/image/price from the pasted Amazon link,
  // the same way a social-media link preview does -- Open Graph tags.
  // Amazon is known to block or rate-limit automated requests, so this
  // is best-effort: any field it can't find is left alone rather than
  // being blanked out, and a clear warning shows if the fetch came back
  // empty so the admin knows to fill things in by hand instead.
  const fetchPreview = async () => {
    if (!form.amazonUrl.trim()) {
      setError('Paste the Amazon link first, then fetch.');
      return;
    }
    setFetchingPreview(true);
    setError('');
    setPreviewWarning('');
    try {
      const res = await apiFetch('/api/admin/shop-items/fetch-preview', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: form.amazonUrl.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not fetch details from that link.');
        return;
      }
      if (data.warning) setPreviewWarning(data.warning);
      setForm(f => ({
        ...f,
        title: data.title || f.title,
        description: data.description || f.description,
        imageUrl: data.imageUrl || f.imageUrl,
        priceLabel: data.priceLabel || f.priceLabel,
      }));
    } catch {
      setError('Connection error while fetching preview.');
    } finally {
      setFetchingPreview(false);
    }
  };

  const submit = async () => {
    if (!form.title.trim() || !form.amazonUrl.trim()) {
      setError('Title and Amazon link are both required.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const body = {
        title: form.title.trim(),
        description: form.description.trim() || undefined,
        imageUrl: form.imageUrl.trim() || undefined,
        amazonUrl: form.amazonUrl.trim(),
        priceLabel: form.priceLabel.trim() || undefined,
        sortOrder: Number(form.sortOrder) || 0,
      };
      const res = await apiFetch(
        editingId ? `/api/admin/shop-items/${editingId}` : '/api/admin/shop-items',
        {
          method: editingId ? 'PUT' : 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        setError(data.details ? `${data.error} — ${data.details}` : (data.error || 'Failed to save.'));
        return;
      }
      cancelEdit();
      load();
    } catch {
      setError('Connection error.');
    } finally {
      setSaving(false);
    }
  };

  const remove = async (id: string) => {
    if (!confirm('Delete this shop item? This cannot be undone.')) return;
    await apiFetch(`/api/admin/shop-items/${id}`, { method: 'DELETE', credentials: 'include' });
    if (editingId === id) cancelEdit();
    load();
  };

  const inputStyle = 'w-full px-3 py-2 rounded-lg bg-white/5 border border-white/10 text-sm text-foreground placeholder:text-muted-foreground/50 focus:outline-none focus:border-primary/50';

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="rounded-xl border border-border/40 bg-card overflow-hidden"
    >
      <div className="px-5 py-3 border-b border-border/30 bg-emerald-500/5 flex items-center gap-2">
        <ShoppingBag className="w-4 h-4 text-emerald-400" />
        <h3 className="text-sm font-bold text-emerald-400">Shop — Amazon Affiliate Items</h3>
      </div>
      <div className="p-4">
        <div className="flex items-center gap-2 mb-2">
          <input
            className={cn(inputStyle, 'flex-1')}
            placeholder="Paste Amazon affiliate link, then Fetch *"
            value={form.amazonUrl}
            onChange={e => setForm(f => ({ ...f, amazonUrl: e.target.value }))}
          />
          <button
            onClick={fetchPreview}
            disabled={fetchingPreview || !form.amazonUrl.trim()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold bg-blue-500/20 text-blue-400 disabled:opacity-40 shrink-0"
          >
            {fetchingPreview ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            Fetch details
          </button>
        </div>
        {previewWarning && (
          <p className="text-[11px] text-orange-400 mb-2">{previewWarning}</p>
        )}
        <p className="text-[10px] text-muted-foreground mb-3">
          Fetch tries Microlink first (a real headless-browser service built to get past bot detection), then makes a best-effort attempt at price on top of that. Title, image, and description come through reliably; price is a bonus when it works, but Amazon doesn't expose it as standard page metadata, so it often still needs to be typed in by hand.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-2">
          <input className={inputStyle} placeholder="Title *" value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} />
          <input className={inputStyle} placeholder="Price label (e.g. $49.99)" value={form.priceLabel} onChange={e => setForm(f => ({ ...f, priceLabel: e.target.value }))} />
        </div>
        <textarea className={cn(inputStyle, 'mb-2')} rows={2} placeholder="Description" value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-2">
          <input className={inputStyle} placeholder="Image URL" value={form.imageUrl} onChange={e => setForm(f => ({ ...f, imageUrl: e.target.value }))} />
          <input className={inputStyle} placeholder="Sort order (lower shows first)" type="number" value={form.sortOrder} onChange={e => setForm(f => ({ ...f, sortOrder: e.target.value }))} />
        </div>

        {error && <p className="text-xs text-red-400 mb-2">{error}</p>}

        <div className="flex items-center gap-2">
          <button
            onClick={submit}
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold bg-primary text-primary-foreground disabled:opacity-50"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : editingId ? <Edit3 className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
            {editingId ? 'Save changes' : 'Add item'}
          </button>
          {editingId && (
            <button onClick={cancelEdit} className="px-3 py-2 rounded-lg text-xs font-bold bg-white/5 text-muted-foreground">
              Cancel
            </button>
          )}
        </div>

        <div className="mt-5 pt-4 border-t border-border/20">
          {loadError && <p className="text-xs text-red-400 mb-3">{loadError}</p>}
          {loading ? (
            <div className="flex justify-center py-6"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
          ) : items.length === 0 ? (
            <p className="text-xs text-muted-foreground text-center py-4">No shop items yet -- add one above.</p>
          ) : (
            <div className="space-y-2">
              {items.map((item) => (
                <div key={item.id} className="flex items-center gap-3 p-3 rounded-lg bg-white/5 border border-white/5">
                  {item.imageUrl ? (
                    <img src={item.imageUrl} alt="" className="w-10 h-10 rounded-md object-contain bg-black/30 shrink-0" />
                  ) : (
                    <div className="w-10 h-10 rounded-md bg-black/30 shrink-0 flex items-center justify-center"><ShoppingBag className="w-4 h-4 text-muted-foreground" /></div>
                  )}
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-bold text-foreground truncate">{item.title}</p>
                    <p className="text-[10px] text-muted-foreground truncate">{item.amazonUrl}</p>
                  </div>
                  {item.priceLabel && <span className="text-xs font-bold text-primary shrink-0">{item.priceLabel}</span>}
                  <button onClick={() => startEdit(item)} className="p-1.5 rounded-md hover:bg-white/10 shrink-0"><Edit3 className="w-3.5 h-3.5 text-blue-400" /></button>
                  <button onClick={() => remove(item.id)} className="p-1.5 rounded-md hover:bg-white/10 shrink-0"><Trash2 className="w-3.5 h-3.5 text-red-400" /></button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </motion.div>
  );
}

type DeviceStats = Record<'mobile' | 'tablet' | 'desktop', { visitors: number; signups: number }>;
type CheckoutClicks = Record<string, { total: number; mobile: number; tablet: number; desktop: number }>;

// Phone vs computer: landing visitors and new accounts (website + app), counted since Nov 14, 2026.
function DeviceSignupsSection({ data }: { data: DeviceStats }) {
  const rows: { key: keyof DeviceStats; label: string }[] = [
    { key: 'mobile', label: 'Phone' }, { key: 'desktop', label: 'Computer' }, { key: 'tablet', label: 'Tablet' },
  ];
  const totalSignups = rows.reduce((n, r) => n + data[r.key].signups, 0);
  return (
    <div className="rounded-xl border border-border/40 bg-secondary/40 p-4">
      <h4 className="text-sm font-bold mb-1">Sign-ups by device</h4>
      <p className="text-[11px] text-muted-foreground mb-3">Website and app together. Counted from Nov 14, 2026.</p>
      <div className="grid grid-cols-4 gap-2 text-[11px] text-muted-foreground pb-1 border-b border-border/30">
        <span>Device</span><span className="text-right">Visitors</span><span className="text-right">Sign-ups</span><span className="text-right">Rate</span>
      </div>
      {rows.map((r) => {
        const d = data[r.key];
        return (
          <div key={r.key} className="grid grid-cols-4 gap-2 text-sm py-1.5 border-b border-border/20 last:border-0">
            <span className="font-semibold">{r.label}</span>
            <span className="text-right">{d.visitors.toLocaleString()}</span>
            <span className="text-right font-bold">{d.signups.toLocaleString()}{totalSignups ? <span className="text-[10px] text-muted-foreground font-normal"> ({Math.round((d.signups / totalSignups) * 100)}%)</span> : null}</span>
            <span className="text-right">{d.visitors ? `${((d.signups / d.visitors) * 100).toFixed(1)}%` : '—'}</span>
          </div>
        );
      })}
    </div>
  );
}

// Pro checkout: which way people pressed to pay. Counted from Nov 14, 2026.
function CheckoutClicksSection({ data }: { data: CheckoutClicks }) {
  const LABELS: Record<string, string> = {
    stripe: 'Continue with Stripe', card: 'Card details (manual)', google_pay: 'Google Pay', apple_pay: 'Apple Pay',
    link: 'Link', amazon_pay: 'Amazon Pay', paypal: 'PayPal', other: 'Other wallet',
  };
  const rows = Object.entries(data).filter(([, v]) => v.total > 0).sort((a, b) => b[1].total - a[1].total);
  const max = Math.max(1, ...rows.map(([, v]) => v.total));
  return (
    <div className="rounded-xl border border-border/40 bg-secondary/40 p-4">
      <h4 className="text-sm font-bold mb-1">Pro checkout: how people pay</h4>
      <p className="text-[11px] text-muted-foreground mb-3">People who pressed each option (phone / computer). Counted from Nov 14, 2026.</p>
      {rows.length === 0 ? (
        <p className="text-xs text-muted-foreground">No checkout clicks in this range yet.</p>
      ) : rows.map(([k, v]) => (
        <div key={k} className="mb-2 last:mb-0">
          <div className="flex justify-between text-xs mb-1">
            <span className="font-semibold">{LABELS[k] ?? k}</span>
            <span><b>{v.total}</b> <span className="text-muted-foreground">({v.mobile + v.tablet} / {v.desktop})</span></span>
          </div>
          <div className="h-2 rounded-full bg-black/30 overflow-hidden">
            <div className="h-full rounded-full" style={{ width: `${(v.total / max) * 100}%`, background: '#635BFF' }} />
          </div>
        </div>
      ))}
    </div>
  );
}

function LandingFunnelPanel() {
  const [data, setData] = useState<{ days: number; web: PlatformFunnelData; app: PlatformFunnelData; byDevice?: DeviceStats; checkoutClicks?: CheckoutClicks } | null>(null);
  const [loading, setLoading] = useState(true);
  const [range, setRange] = useState<DateRange>({ startDate: '', endDate: '' });
  const [funnelError, setFunnelError] = useState('');

  useEffect(() => {
    if (!range.startDate || !range.endDate) return;
    setLoading(true);
    setFunnelError('');
    apiFetch(`/api/admin/landing-funnel?startDate=${range.startDate}&endDate=${range.endDate}${TZ_Q}`, { credentials: 'include' })
      .then(async r => {
        const d = await r.json().catch(() => null);
        if (!r.ok) { setFunnelError(d?.details || d?.error || `HTTP ${r.status}`); return null; }
        return d;
      })
      .then(d => setData(d))
      .catch(e => setFunnelError(e instanceof Error ? e.message : 'Network error'))
      .finally(() => setLoading(false));
  }, [range]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="rounded-xl border border-border/40 bg-card overflow-hidden"
    >
      <div className="px-5 py-3 border-b border-border/30 bg-purple-500/5 flex items-center justify-between">
        <h3 className="text-sm font-bold text-purple-400 flex items-center gap-2">
          <TrendingUp className="w-4 h-4" /> Landing Page Funnel
        </h3>
        <DateRangeFilter onChange={setRange} defaultPreset="30d" />
      </div>
      <div className="p-4">
        {loading ? (
          <div className="flex justify-center py-6"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
        ) : !data ? (
          <p className="text-xs text-muted-foreground text-center py-4">Failed to load funnel data.{funnelError ? ` (${funnelError})` : ''}</p>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <PlatformFunnelSection title="Website" data={data.web} />
            <PlatformFunnelSection title="App (installed PWA)" data={data.app} />
            {data.byDevice && <DeviceSignupsSection data={data.byDevice} />}
            {data.checkoutClicks && <CheckoutClicksSection data={data.checkoutClicks} />}
          </div>
        )}
      </div>
    </motion.div>
  );
}

type TrialStats = {
  path?: { saw: number; tapped: number; closedOnly: number; neither: number; tappedThenCheckout: number; checkoutPeople: number; checkoutFailed: number } | null;
  promo: { shown: number; start: number; dismiss: number; closeMedianSecs?: number | null; closedUnder4s?: number };
  inReview?: { shown: number; start: number; checkout: number };
  afterReview?: { shown: number; start: number; closed: number; checkout: number };
  freeReport?: { shown: number; start: number; checkout: number };
  cancelFlow?: { remind: number; discount: number; reasons: { expensive: number; unused: number; avoid_charge: number; missing: number; skip: number } };
  checkout: { total: number; promo: number; subscription: number; pricing: number; email: number; coach?: number };
  trials: { started: number; inTrial: number; cancelling: number; paid: number; paidCancelling: number; paymentFailed: number; ended: number };
  recent: { email: string | null; status: string; startedAt: string; trialEnd: string | null; outcome: string }[];
  stripeError: string | null;
};
const TRIAL_OUTCOME: Record<string, { label: string; color: string }> = {
  in_trial: { label: 'In trial', color: '#35C6F4' },
  cancelling: { label: 'Cancelling (in trial)', color: '#E8B447' },
  paid: { label: 'Paid', color: '#81B64C' },
  paid_cancelling: { label: 'Paid, cancelling', color: '#81B64C' },
  payment_failed: { label: 'Payment failed', color: '#FF5058' },
  ended: { label: 'Ended', color: '#87918E' },
  not_started: { label: 'Checkout not finished', color: '#87918E' },
};

// The 3-day Pro trial: the promo, trial checkout, and what Stripe says happened after.
type QuickStats = {
  caught: number; members: number; notified: number; pushed: number; emailed: number; opened: number;
  minutes: { caught: number | null; reviewed: number | null; notified: number | null; chesscom: number | null; lichess: number | null };
};

// Quick reviews: Chess.com / Lichess games caught minutes after they ended, reviewed,
// and the member told once they'd stopped playing.
function QuickReviewsPanel() {
  const [data, setData] = useState<QuickStats | null>(null);
  const [range, setRange] = useState<DateRange>({ startDate: '', endDate: '' });
  useEffect(() => {
    if (!range.startDate || !range.endDate) return;
    apiFetch(`/api/admin/quick-stats?startDate=${range.startDate}&endDate=${range.endDate}`, { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null)).then(setData).catch(() => setData(null));
  }, [range]);
  const [history, setHistory] = useState<{ accounts: number; done: number; errors: number; gamesAdded: number; noLinkedAccount: number; sizeMb: number | null; limitMb: number | null; paused: string | null } | null>(null);
  useEffect(() => {
    apiFetch('/api/admin/history-status', { credentials: 'include' }).then((r) => (r.ok ? r.json() : null)).then(setHistory).catch(() => {});
  }, [range]);
  const mins = (v: number | null) => (v == null ? '—' : v < 1 ? '<1 min' : `${v} min`);
  const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : '—');
  const Stat = ({ label, value, sub }: { label: string; value: number | string; sub?: string }) => (
    <div className="rounded-lg border border-border/30 bg-background/40 px-3 py-2.5">
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <p className="text-xl font-black leading-tight">{value}</p>
      {sub && <p className="text-[11px] text-muted-foreground">{sub}</p>}
    </div>
  );
  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="rounded-xl border border-border/40 bg-card overflow-hidden">
      <div className="px-5 py-3 border-b border-border/30 flex items-center justify-between">
        <h3 className="text-sm font-bold text-amber-400 flex items-center gap-2"><TrendingUp className="w-4 h-4" /> Quick reviews</h3>
        <DateRangeFilter onChange={setRange} defaultPreset="7d" />
      </div>
      <div className="p-4 space-y-3">
        {!data ? <p className="text-xs text-muted-foreground text-center py-4">Loading…</p> : (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <Stat label="Games caught" value={data.caught} sub={`${data.members} members`} />
              <Stat label="Told them" value={data.notified} sub={`${data.pushed} push · ${data.emailed} email`} />
              <Stat label="Opened" value={data.opened} sub={pct(data.opened, data.notified)} />
              <Stat label="Game end → message" value={mins(data.minutes.notified)} sub="median" />
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <Stat label="End → caught" value={mins(data.minutes.caught)} sub="median" />
              <Stat label="End → reviewed" value={mins(data.minutes.reviewed)} sub="median" />
              <Stat label="Chess.com publish" value={mins(data.minutes.chesscom)} sub="end → caught" />
              <Stat label="Lichess publish" value={mins(data.minutes.lichess)} sub="end → caught" />
            </div>
            {history && (
              <div className="rounded-lg border border-border/30 bg-background/40 px-3 py-2.5 text-xs">
                <p className="font-bold text-foreground">Full game history import</p>
                <p className="mt-1 text-muted-foreground">
                  {history.done} of {history.accounts} linked accounts done · {history.gamesAdded.toLocaleString()} older games added
                  {history.errors ? ` · ${history.errors} failed (retried daily)` : ''}
                  {history.noLinkedAccount ? ` · ${history.noLinkedAccount} members have no Chess.com or Lichess name linked` : ''}
                </p>
                {history.sizeMb != null && <p className="mt-1 text-muted-foreground">Database {history.sizeMb.toLocaleString()} MB · import pauses at {history.limitMb?.toLocaleString()} MB</p>}
                {history.paused && <p className="mt-1 font-bold text-amber-400">Paused: {history.paused}</p>}
              </div>
            )}
            <p className="text-xs text-muted-foreground">Members are told once they've stopped playing for 8 minutes, at most every 3 hours, about their latest game. "Opened" counts taps from the message.</p>
          </>
        )}
      </div>
    </motion.div>
  );
}

function TrialStatsPanel() {
  const [data, setData] = useState<TrialStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [range, setRange] = useState<DateRange>({ startDate: '', endDate: '' });
  const [err, setErr] = useState('');
  useEffect(() => {
    if (!range.startDate || !range.endDate) return;
    setLoading(true); setErr('');
    apiFetch(`/api/admin/trial-stats?startDate=${range.startDate}&endDate=${range.endDate}`, { credentials: 'include' })
      .then(async (r) => { const d = await r.json().catch(() => null); if (!r.ok) { setErr(d?.details || d?.error || `HTTP ${r.status}`); return null; } return d; })
      .then((d) => setData(d))
      .catch((e) => setErr(e instanceof Error ? e.message : 'Network error'))
      .finally(() => setLoading(false));
  }, [range]);
  const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : '—');
  const Stat = ({ label, value, sub }: { label: string; value: number | string; sub?: string }) => (
    <div className="rounded-lg border border-border/30 bg-background/40 px-3 py-2.5">
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <p className="text-xl font-black leading-tight">{value}</p>
      {sub && <p className="text-[11px] text-muted-foreground">{sub}</p>}
    </div>
  );
  const finished = data ? data.trials.paid + data.trials.paymentFailed + data.trials.ended : 0;
  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="rounded-xl border border-border/40 bg-card overflow-hidden">
      <div className="px-5 py-3 border-b border-border/30 flex items-center justify-between">
        <h3 className="text-sm font-bold text-amber-400 flex items-center gap-2"><TrendingUp className="w-4 h-4" /> 3-day Pro trial</h3>
        <DateRangeFilter onChange={setRange} defaultPreset="30d" />
      </div>
      <div className="p-4 space-y-4">
        {loading ? (
          <div className="flex justify-center py-6"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
        ) : !data ? (
          <p className="text-xs text-muted-foreground text-center py-4">Failed to load trial stats.{err ? ` (${err})` : ''}</p>
        ) : (
          <>
            {data.path && (() => {
              const p = data.path;
              const seg = (n: number, color: string) => (p.saw ? <div style={{ width: `${(n / p.saw) * 100}%`, background: color }} /> : null);
              return (
                <div>
                  <p className="mb-1 text-xs font-bold uppercase tracking-wider text-muted-foreground">The offer, per member</p>
                  <p className="mb-2 text-[11.5px] text-muted-foreground">Each member counted once, however many days they saw it. The three parts add up to everyone who saw it.</p>
                  <div className="mb-2 flex h-2.5 overflow-hidden rounded-full" style={{ background: '#121B1D' }}>
                    {seg(p.tapped, '#81B64C')}{seg(p.closedOnly, '#87918E')}{seg(p.neither, '#3A4446')}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <Stat label="Saw it" value={p.saw} sub="members" />
                    <Stat label="Tapped Start" value={p.tapped} sub={pct(p.tapped, p.saw)} />
                    <Stat label="Closed without tapping" value={p.closedOnly} sub={pct(p.closedOnly, p.saw)} />
                    <Stat label="Left it open" value={p.neither} sub={pct(p.neither, p.saw)} />
                  </div>
                  <div className="mt-2 grid grid-cols-2 sm:grid-cols-3 gap-2">
                    <Stat label="Tapped → checkout opened" value={p.tappedThenCheckout} sub={`${pct(p.tappedThenCheckout, p.tapped)} of those who tapped`} />
                    <Stat label="Checkout didn't open" value={p.checkoutFailed} sub="error or price not loaded" />
                    <Stat label="Trials started (Stripe)" value={data.trials.started} sub={`${pct(data.trials.started, p.checkoutPeople)} of ${p.checkoutPeople} who opened checkout`} />
                  </div>
                  {data.promo.closeMedianSecs != null && (
                    <p className="mt-2 text-xs text-muted-foreground">
                      Half of the closes came within {data.promo.closeMedianSecs}s of the offer appearing; {data.promo.closedUnder4s} within 4s.
                    </p>
                  )}
                </div>
              );
            })()}
            {data.inReview && (
              <div>
                <p className="mb-1 text-xs font-bold uppercase tracking-wider text-muted-foreground">The offer inside reviews</p>
                <p className="mb-2 text-[11.5px] text-muted-foreground">The locked coach card on a mistake and the first review's "What's next" (not a popup). Members, counted once.</p>
                <div className="grid grid-cols-3 gap-2">
                  <Stat label="Saw it" value={data.inReview.shown} />
                  <Stat label="Tapped Start" value={data.inReview.start} />
                  <Stat label="Checkout opened" value={data.inReview.checkout} />
                </div>
              </div>
            )}
            {data.freeReport && (
              <div>
                <p className="mb-1 text-xs font-bold uppercase tracking-wider text-muted-foreground">Free game report</p>
                <p className="mb-2 text-[11.5px] text-muted-foreground">Free members who opened the game report after a review (coach's parts locked), and who tapped the trial from it. Members, counted once.</p>
                <div className="grid grid-cols-3 gap-2">
                  <Stat label="Opened the report" value={data.freeReport.shown} />
                  <Stat label="Tapped the trial" value={data.freeReport.start} />
                  <Stat label="Opened checkout" value={data.freeReport.checkout} />
                </div>
              </div>
            )}
            {data.cancelFlow && (
              <div>
                <p className="mb-1 text-xs font-bold uppercase tracking-wider text-muted-foreground">Trial cancel screen</p>
                <p className="mb-2 text-[11.5px] text-muted-foreground">What trial members chose when they tapped cancel, and why the ones who cancelled left. Members, counted once.</p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <Stat label="Kept it: remind me" value={data.cancelFlow.remind} />
                  <Stat label="Kept it: first month off" value={data.cancelFlow.discount} />
                  <Stat label="Too expensive" value={data.cancelFlow.reasons.expensive} />
                  <Stat label="Didn't use it enough" value={data.cancelFlow.reasons.unused} />
                  <Stat label="Didn't want a charge" value={data.cancelFlow.reasons.avoid_charge} />
                  <Stat label="Missing something" value={data.cancelFlow.reasons.missing} />
                  <Stat label="Cancelled, no reason" value={data.cancelFlow.reasons.skip} />
                </div>
              </div>
            )}
            {data.afterReview && (
              <div>
                <p className="mb-1 text-xs font-bold uppercase tracking-wider text-muted-foreground">"What you get with Pro" after a review</p>
                <p className="mb-2 text-[11.5px] text-muted-foreground">Real Pro screens shown when a member without Pro leaves a review (once a day). Members, counted once.</p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <Stat label="Saw it" value={data.afterReview.shown} />
                  <Stat label="Tapped Try Pro" value={data.afterReview.start} />
                  <Stat label="Closed it" value={data.afterReview.closed} />
                  <Stat label="Checkout opened" value={data.afterReview.checkout} />
                </div>
              </div>
            )}
            <div>
              <p className="mb-1 text-xs font-bold uppercase tracking-wider text-muted-foreground">Where trial checkouts were opened</p>
              <p className="mb-2 text-[11.5px] text-muted-foreground">Members; one member can open it from more than one place.</p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <Stat label="Pro offer" value={data.checkout.promo} />
                <Stat label="Subscription page" value={data.checkout.subscription} />
                <Stat label="Pricing page" value={data.checkout.pricing} />
                <Stat label="Email offer" value={data.checkout.email} />
                <Stat label="Coach card on reviews" value={data.checkout.coach ?? 0} />
              </div>
            </div>
            <div>
              <p className="mb-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">Trials (from Stripe)</p>
              {data.stripeError && <p className="mb-2 text-xs text-red-400">Stripe: {data.stripeError}</p>}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                <Stat label="Started" value={data.trials.started} />
                <Stat label="In trial now" value={data.trials.inTrial} />
                <Stat label="Cancelling (in trial)" value={data.trials.cancelling} />
                <Stat label="Paid" value={data.trials.paid} sub={finished ? `${pct(data.trials.paid, finished)} of finished trials` : undefined} />
                <Stat label="Payment failed" value={data.trials.paymentFailed} />
                <Stat label="Ended" value={data.trials.ended} />
              </div>
            </div>
            {data.recent.length > 0 && (
              <div>
                <p className="mb-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">Latest trials</p>
                <div className="divide-y divide-border/30 rounded-lg border border-border/30">
                  {data.recent.map((t, i) => {
                    const o = TRIAL_OUTCOME[t.outcome] ?? { label: t.status, color: '#87918E' };
                    return (
                      <div key={i} className="flex items-center justify-between gap-3 px-3 py-2 text-xs">
                        <span className="truncate">{t.email ?? 'Unknown member'}</span>
                        <span className="shrink-0 text-muted-foreground">{new Date(t.startedAt).toLocaleDateString()}</span>
                        <span className="shrink-0 font-bold" style={{ color: o.color }}>{o.label}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </motion.div>
  );
}

function AiUsagePanel() {
  const [data, setData] = useState<{
    days: number;
    totals: { calls: number; tokens: number; costUsd: number; unknownRateTokens: number };
    byFeature: { feature: string; calls: number; tokens: number; costUsd: number }[];
    topUsers: { userId: string; label: string; calls: number; tokens: number; costUsd: number }[];
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [range, setRange] = useState<DateRange>({ startDate: '', endDate: '' });

  useEffect(() => {
    if (!range.startDate || !range.endDate) return;
    setLoading(true);
    apiFetch(`/api/admin/ai-usage?startDate=${range.startDate}&endDate=${range.endDate}${TZ_Q}`, { credentials: 'include' })
      .then(r => r.ok ? r.json() : null)
      .then(d => setData(d))
      .finally(() => setLoading(false));
  }, [range]);

  const FEATURE_LABELS: Record<string, string> = {
    game_analysis: 'Game Analysis (weaknesses)',
    single_move_analysis: 'Single Move Explanation',
    full_game_review: 'Full Game Review',
    scan_position: 'Scan Position',
    lesson_content: 'Lesson Content',
    opponent_exploit_course: 'Opponent Exploit Course',
    weakness_course: 'Weakness Course',
    endgame_course: 'Endgame Course',
    puzzle_explanation: 'Puzzle Explanation',
    seo_article: 'SEO Article',
    admin_marketing: 'Admin Marketing Copy',
    outreach_draft: 'Outreach Draft',
    outreach_discovery: 'Club Outreach Search',
  };
  const fmtUsd = (n: number) => n < 0.01 && n > 0 ? '<$0.01' : `$${n.toFixed(2)}`;

  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="rounded-2xl border border-border/40 bg-card/60 p-5">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-sm font-bold flex items-center gap-2"><Sparkles className="w-4 h-4 text-purple-400" /> AI Usage &amp; Cost</h2>
        <DateRangeFilter onChange={setRange} defaultPreset="30d" />
      </div>

      {loading && <p className="text-xs text-muted-foreground">Loading...</p>}

      {!loading && data && (
        <>
          <div className="grid grid-cols-3 gap-2 mb-5">
            <div className="p-2.5 rounded-lg bg-white/5 border border-white/5 text-center">
              <p className="text-lg font-black text-primary">{fmtUsd(data.totals.costUsd)}</p>
              <p className="text-[10px] text-muted-foreground">Est. cost</p>
            </div>
            <div className="p-2.5 rounded-lg bg-white/5 border border-white/5 text-center">
              <p className="text-lg font-black">{data.totals.calls.toLocaleString()}</p>
              <p className="text-[10px] text-muted-foreground">AI calls</p>
            </div>
            <div className="p-2.5 rounded-lg bg-white/5 border border-white/5 text-center">
              <p className="text-lg font-black">{(data.totals.tokens / 1000).toFixed(0)}k</p>
              <p className="text-[10px] text-muted-foreground">Tokens</p>
            </div>
          </div>

          {data.totals.unknownRateTokens > 0 && (
            <p className="text-[10px] text-muted-foreground mb-4">
              {(data.totals.unknownRateTokens / 1000).toFixed(0)}k tokens are on a model with no cost rate set yet, so the total above is a floor, not the full picture.
            </p>
          )}

          <p className="text-xs font-bold text-muted-foreground mb-2">By feature</p>
          <div className="space-y-1.5 mb-5">
            {data.byFeature.length === 0 && <p className="text-xs text-muted-foreground">No AI usage tracked yet in this window.</p>}
            {data.byFeature.map((f) => (
              <div key={f.feature} className="flex items-center justify-between text-xs p-2 rounded-lg bg-white/5">
                <span>{FEATURE_LABELS[f.feature] ?? f.feature}</span>
                <span className="flex items-center gap-3 text-muted-foreground">
                  <span>{f.calls.toLocaleString()} calls</span>
                  <span className="font-bold text-foreground">{fmtUsd(f.costUsd)}</span>
                </span>
              </div>
            ))}
          </div>

          <p className="text-xs font-bold text-muted-foreground mb-2">Top users by cost</p>
          <div className="space-y-1.5">
            {data.topUsers.length === 0 && <p className="text-xs text-muted-foreground">No per-user AI usage tracked yet in this window.</p>}
            {data.topUsers.map((u) => (
              <div key={u.userId} className="flex items-center justify-between text-xs p-2 rounded-lg bg-white/5">
                <span className="truncate">{u.label}</span>
                <span className="flex items-center gap-3 text-muted-foreground shrink-0">
                  <span>{u.calls.toLocaleString()} calls</span>
                  <span className="font-bold text-foreground">{fmtUsd(u.costUsd)}</span>
                </span>
              </div>
            ))}
          </div>
        </>
      )}
    </motion.div>
  );
}

function UserActivityPanel() {
  const [data, setData] = useState<{
    days: number;
    today: { newUsers: number; returningUsers: number; activeUsers: number };
    users: {
      id: string; label: string; email: string | null; signedUpAt: string; isNew: boolean; activeToday: boolean;
      lastActiveAt: string | null; totalPageViews: number; daysActive: number;
      topFeatures: { path: string; count: number }[]; aiCostUsd: number; aiCalls: number;
      name?: string | null; scoutUsername?: string | null; chesscomUsername?: string | null; lichessUsername?: string | null; authProvider?: string;
      allFeatures?: { path: string; count: number }[]; pageViewLog?: { path: string; at: string }[]; activities?: { label: string; count: number }[];
      pushDevices?: { device: string; since: string; lastDelivered: string | null }[];
      country?: string | null; region?: string | null; city?: string | null; timezone?: string | null;
      activeHoursTheirs?: number[] | null; activeHoursYours?: number[];
      usualTimeTheirs?: { start: number; end: number } | null; usualTimeYours?: { start: number; end: number } | null;
    }[];
  } | null>(null);
  const [q, setQ] = useState('');
  const [openLog, setOpenLog] = useState<Record<string, boolean>>({});
  const [pushFilter, setPushFilter] = useState<'all' | 'on' | 'off'>('all');
  const [tzFilter, setTzFilter] = useState('');
  const [countryFilter, setCountryFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [range, setRange] = useState<DateRange>({ startDate: '', endDate: '' });
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    if (!range.startDate || !range.endDate) return;
    setLoading(true);
    apiFetch(`/api/admin/user-activity?startDate=${range.startDate}&endDate=${range.endDate}${TZ_Q}`, { credentials: 'include' })
      .then(r => r.ok ? r.json() : null)
      .then(d => setData(d))
      .finally(() => setLoading(false));
  }, [range]);

  const fmtDate = (iso: string | null) => {
    if (!iso) return 'never';
    const d = new Date(iso);
    const today = new Date();
    if (d.toDateString() === today.toDateString()) return 'today';
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  };
  const hasPush = (u: { pushDevices?: unknown[] }) => (u.pushDevices?.length ?? 0) > 0;
  const pushOnCount = (data?.users ?? []).filter(hasPush).length;
  const countryName = (c?: string | null) => {
    if (!c) return '';
    try { return new Intl.DisplayNames(undefined, { type: 'region' }).of(c) ?? c; } catch { return c; }
  };
  const flag = (c?: string | null) => (c && /^[A-Z]{2}$/.test(c) ? String.fromCodePoint(...[...c].map((ch) => 0x1f1a5 + ch.charCodeAt(0))) : '');
  const hourLabel = (h: number) => `${((h + 11) % 12) + 1}${h < 12 ? 'am' : 'pm'}`;
  const windowLabel = (w?: { start: number; end: number } | null) => (w ? `${hourLabel(w.start)}–${hourLabel(w.end)}` : '');
  const theirNow = (tz?: string | null) => { if (!tz) return ''; try { return new Date().toLocaleTimeString(undefined, { timeZone: tz, hour: 'numeric', minute: '2-digit' }); } catch { return ''; } };
  const tzOptions = [...new Set((data?.users ?? []).map((u) => u.timezone).filter((t): t is string => !!t))].sort();
  const countryOptions = [...new Set((data?.users ?? []).map((u) => u.country).filter((c): c is string => !!c))].sort((a, b) => countryName(a).localeCompare(countryName(b)));
  const matching = (data?.users ?? [])
    .filter((u) => pushFilter === 'all' || (pushFilter === 'on') === hasPush(u))
    .filter((u) => !tzFilter || (tzFilter === '__none' ? !u.timezone : u.timezone === tzFilter))
    .filter((u) => !countryFilter || (countryFilter === '__none' ? !u.country : u.country === countryFilter))
    .filter((u) => !q || [u.label, u.email, u.name, u.scoutUsername, u.chesscomUsername, u.lichessUsername].some((v) => v && v.toLowerCase().includes(q.toLowerCase())));
  const filtering = !!q || pushFilter !== 'all' || !!tzFilter || !!countryFilter;
  const visibleUsers = expanded || filtering ? matching : matching.slice(0, 15);
  const fmtTime = (iso: string) => new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="rounded-2xl border border-border/40 bg-card/60 p-5">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-sm font-bold flex items-center gap-2"><Users className="w-4 h-4 text-blue-400" /> User Activity</h2>
        <DateRangeFilter onChange={setRange} defaultPreset="30d" />
      </div>

      {loading && <p className="text-xs text-muted-foreground">Loading...</p>}

      {!loading && data && (
        <>
          <div className="grid grid-cols-3 gap-2 mb-5">
            <div className="p-2.5 rounded-lg bg-white/5 border border-white/5 text-center">
              <p className="text-lg font-black text-primary">{data.today.newUsers}</p>
              <p className="text-[10px] text-muted-foreground">New today</p>
            </div>
            <div className="p-2.5 rounded-lg bg-white/5 border border-white/5 text-center">
              <p className="text-lg font-black text-blue-400">{data.today.returningUsers}</p>
              <p className="text-[10px] text-muted-foreground">Returning today</p>
            </div>
            <div className="p-2.5 rounded-lg bg-white/5 border border-white/5 text-center">
              <p className="text-lg font-black">{data.today.activeUsers}</p>
              <p className="text-[10px] text-muted-foreground">Active today</p>
            </div>
          </div>

          <p className="text-xs font-bold text-muted-foreground mb-2">Per user, sorted by last active — {data.users.length} total accounts</p>
          <div className="mb-2 flex flex-wrap items-center gap-1.5 text-[10.5px]">
            <span className="font-bold">Notifications on: {pushOnCount} of {data.users.length}</span>
            {(['all', 'on', 'off'] as const).map((f) => (
              <button key={f} onClick={() => setPushFilter(f)}
                className={cn('rounded-md px-2 py-0.5 font-bold', pushFilter === f ? 'bg-primary text-white' : 'bg-white/5 text-muted-foreground')}>
                {f === 'all' ? 'Everyone' : f === 'on' ? 'Notifications on' : 'Notifications off'}
              </button>
            ))}
          </div>
          <div className="mb-2 flex flex-wrap gap-1.5 text-[10.5px]">
            <select value={countryFilter} onChange={(e) => setCountryFilter(e.target.value)} className="rounded-md border border-white/10 bg-white/5 px-2 py-1">
              <option value="">All countries</option>
              {countryOptions.map((c) => <option key={c} value={c}>{flag(c)} {countryName(c)} ({(data.users ?? []).filter((u) => u.country === c).length})</option>)}
              <option value="__none">Not known yet</option>
            </select>
            <select value={tzFilter} onChange={(e) => setTzFilter(e.target.value)} className="rounded-md border border-white/10 bg-white/5 px-2 py-1">
              <option value="">All time zones</option>
              {tzOptions.map((t) => <option key={t} value={t}>{t.replace(/_/g, ' ')} ({(data.users ?? []).filter((u) => u.timezone === t).length})</option>)}
              <option value="__none">Not known yet</option>
            </select>
            {filtering && <span className="self-center font-bold">{matching.length} match{matching.length === 1 ? '' : 'es'}</span>}
          </div>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find by email, name or username"
            className="mb-2 w-full rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs outline-none" />
          <div className="space-y-2">
            {visibleUsers.map((u) => (
              <div key={u.id} className="p-3 rounded-lg bg-white/5 border border-white/5">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-bold truncate">{u.label}</span>
                  <span className={cn('text-[9px] font-bold px-1.5 py-0.5 rounded uppercase tracking-wide shrink-0',
                    u.isNew ? 'bg-primary/20 text-primary' : u.activeToday ? 'bg-blue-500/20 text-blue-400' : 'bg-white/10 text-muted-foreground')}>
                    {u.isNew ? 'New today' : u.activeToday ? 'Active today' : 'Not active today'}
                  </span>
                </div>
                <div className="mb-1.5 space-y-0.5 text-[10.5px]">
                  {u.email && <p className="truncate"><span className="text-muted-foreground">Email: </span><span className="font-semibold select-all">{u.email}</span>{u.authProvider ? <span className="text-muted-foreground"> · {u.authProvider.includes('google') ? 'Google' : 'email/password'}</span> : null}</p>}
                  {u.name && <p className="truncate"><span className="text-muted-foreground">Name: </span>{u.name}</p>}
                  {(u.scoutUsername || u.chesscomUsername || u.lichessUsername) && (
                    <p className="flex flex-wrap gap-x-3">
                      {u.scoutUsername && <span><span className="text-muted-foreground">ChessScout: </span>{u.scoutUsername}</span>}
                      {u.chesscomUsername && <span><span className="text-muted-foreground">Chess.com: </span>{u.chesscomUsername}</span>}
                      {u.lichessUsername && <span><span className="text-muted-foreground">Lichess: </span>{u.lichessUsername}</span>}
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] text-muted-foreground mb-1.5">
                  <span>Signed up {fmtDate(u.signedUpAt)}</span>
                  <span>Last active {fmtDate(u.lastActiveAt)}</span>
                  <span>{u.daysActive} day{u.daysActive === 1 ? '' : 's'} active</span>
                  <span>{u.totalPageViews} page views</span>
                  {u.aiCalls > 0 && <span className="text-foreground font-bold">{u.aiCalls} AI calls (${u.aiCostUsd.toFixed(2)})</span>}
                </div>
                <p className="mb-0.5 text-[10.5px]">
                  {u.country || u.timezone ? (
                    <>
                      {flag(u.country)} {[countryName(u.country), u.region, u.city].filter(Boolean).join(' · ')}
                      {u.timezone && <span className="text-muted-foreground"> · {u.timezone.replace(/_/g, ' ')}{theirNow(u.timezone) ? ` (${theirNow(u.timezone)} there now)` : ''}</span>}
                    </>
                  ) : <span className="text-muted-foreground">Location not known yet (shows after their next visit)</span>}
                </p>
                {u.usualTimeYours && (
                  <div className="mb-1 flex items-center gap-2">
                    <span className="text-[10px] text-muted-foreground">
                      Usually on {u.usualTimeTheirs ? `${windowLabel(u.usualTimeTheirs)} their time · ` : ''}{windowLabel(u.usualTimeYours)} your time
                    </span>
                    <span className="flex h-4 items-end gap-px" title="Page views by hour of day (your time)">
                      {(u.activeHoursYours ?? []).map((n, h) => {
                        const max = Math.max(1, ...(u.activeHoursYours ?? [1]));
                        return <span key={h} className="w-[3px] rounded-sm bg-primary/80" style={{ height: `${Math.max(n ? 15 : 4, (n / max) * 100)}%`, opacity: n ? 1 : 0.25 }} />;
                      })}
                    </span>
                  </div>
                )}
                <p className={cn('mb-1.5 text-[10px] font-semibold', hasPush(u) ? 'text-primary' : 'text-muted-foreground')}>
                  {hasPush(u)
                    ? `Notifications on · ${u.pushDevices!.map((d) => d.device).join(', ')}${u.pushDevices!.some((d) => d.lastDelivered) ? ` · last delivered ${fmtDate(u.pushDevices!.map((d) => d.lastDelivered).filter(Boolean).sort().pop() ?? null)}` : ''}`
                    : 'Notifications off'}
                </p>
                <div className="mb-1.5"><ChallengeUserButton userId={u.id} name={u.label} /></div>
                {(u.activities?.length ?? 0) > 0 && (
                  <div className="mb-1 flex flex-wrap gap-1">
                    {u.activities!.map((a) => (
                      <span key={a.label} className="text-[9px] px-1.5 py-0.5 rounded bg-primary/15 text-primary font-semibold">{a.label} · {a.count}</span>
                    ))}
                  </div>
                )}
                {(u.allFeatures ?? u.topFeatures).length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {(u.allFeatures ?? u.topFeatures).map((f) => (
                      <span key={f.path} className="text-[9px] px-1.5 py-0.5 rounded bg-white/5 text-muted-foreground">
                        {labelForPath(f.path)} · {f.count}
                      </span>
                    ))}
                  </div>
                )}
                {(u.pageViewLog?.length ?? 0) > 0 && (
                  <>
                    <button onClick={() => setOpenLog((o) => ({ ...o, [u.id]: !o[u.id] }))} className="mt-1.5 text-[10px] font-bold text-primary">
                      {openLog[u.id] ? 'Hide page views' : `Show all ${u.pageViewLog!.length} page views`}
                    </button>
                    {openLog[u.id] && (
                      <div className="mt-1 max-h-72 overflow-y-auto rounded border border-white/5">
                        {u.pageViewLog!.map((v, i) => (
                          <div key={i} className="flex justify-between gap-3 border-b border-white/5 px-2 py-1 text-[10px] last:border-0">
                            <span className="truncate">{labelForPath(v.path)} <span className="text-muted-foreground">{v.path}</span></span>
                            <span className="shrink-0 text-muted-foreground">{fmtTime(v.at)}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            ))}
          </div>

          {!q && data.users.length > 15 && (
            <button onClick={() => setExpanded((v) => !v)} className="w-full mt-3 text-xs font-bold text-primary py-2">
              {expanded ? 'Show fewer' : `Show all ${data.users.length} users`}
            </button>
          )}
        </>
      )}
    </motion.div>
  );
}

function BulkReviewPanel() {
  const [status, setStatus] = useState<{
    job: { id: string; status: string; error?: string | null; targetGames?: number; depth?: number; engineDelayMs?: number; gamesImported?: number; gamesReviewed?: number; usernamesProcessed?: number } | null;
    queuePending: number;
    queueDone: number;
  } | null>(null);
  const [targetGames, setTargetGames] = useState(1_000_000);
  // Depth 10 / 250ms delay (the old defaults) worked out to roughly 200
  // games in 16 hours in practice -- far too slow for something that
  // only feeds public landing-page counters, not real per-user analysis
  // quality. Depth 6 trades very little of that value for a large,
  // roughly-exponential speedup in Stockfish's per-position search time.
  const [depth, setDepth] = useState(6);
  const [engineDelayMs, setEngineDelayMs] = useState(20);
  const [busy, setBusy] = useState(false);

  const load = () => {
    apiFetch('/api/admin/bulk-review/status', { credentials: 'include' })
      .then(r => r.ok ? r.json() : null)
      .then(d => { if (d) setStatus(d); });
  };

  useEffect(() => {
    load();
    const id = setInterval(load, 15000);
    return () => clearInterval(id);
  }, []);

  const isRunning = status?.job?.status === 'pending' || status?.job?.status === 'stopping';

  const start = async () => {
    setBusy(true);
    try {
      await apiFetch('/api/admin/bulk-review/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ targetGames, depth, engineDelayMs }),
      });
      load();
    } finally {
      setBusy(false);
    }
  };

  const stop = async () => {
    setBusy(true);
    try {
      await apiFetch('/api/admin/bulk-review/stop', { method: 'POST', credentials: 'include' });
      load();
    } finally {
      setBusy(false);
    }
  };

  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="rounded-2xl border border-border/40 bg-card/60 p-5">
      <h2 className="text-sm font-bold flex items-center gap-2 mb-1"><RefreshCw className="w-4 h-4 text-emerald-400" /> Bulk Game Review (Admin Only)</h2>
      <p className="text-[11px] text-muted-foreground mb-4">
        Pulls games from Chess.com's public API and reviews them with a second, isolated Stockfish process — no OpenAI calls, so it's free to run. Meant to run slowly in the background for as long as it takes; feeds the landing page's real games-imported/analyzed counters over time.
      </p>

      {status?.job?.status === 'error' && (
        <p className="text-xs text-red-400 mb-3">Last run ended with an error: {status.job.error}</p>
      )}

      {isRunning && status?.job ? (
        <>
          <div className="grid grid-cols-3 gap-2 mb-3">
            <div className="p-2.5 rounded-lg bg-white/5 border border-white/5 text-center">
              <p className="text-lg font-black text-primary">{(status.job.gamesImported ?? 0).toLocaleString()}</p>
              <p className="text-[10px] text-muted-foreground">Games imported</p>
            </div>
            <div className="p-2.5 rounded-lg bg-white/5 border border-white/5 text-center">
              <p className="text-lg font-black">{(status.job.gamesReviewed ?? 0).toLocaleString()}</p>
              <p className="text-[10px] text-muted-foreground">Games reviewed</p>
            </div>
            <div className="p-2.5 rounded-lg bg-white/5 border border-white/5 text-center">
              <p className="text-lg font-black">{status.queuePending.toLocaleString()}</p>
              <p className="text-[10px] text-muted-foreground">Usernames queued</p>
            </div>
          </div>
          <p className="text-[10px] text-muted-foreground mb-3">
            {status.job.status === 'stopping' ? 'Stopping — will finish the current game, then stop.' : `Running toward a target of ${(status.job.targetGames ?? 0).toLocaleString()} games, depth ${status.job.depth}.`}
          </p>
          <button onClick={stop} disabled={busy || status.job.status === 'stopping'}
            className="w-full py-2.5 rounded-xl text-xs font-black bg-red-500/20 text-red-400 disabled:opacity-50">
            {status.job.status === 'stopping' ? 'Stopping…' : 'Stop'}
          </button>
        </>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2 mb-3">
            <label className="text-[10px] text-muted-foreground">
              Target games
              <input type="number" value={targetGames} onChange={(e) => setTargetGames(Number(e.target.value))}
                className="w-full mt-1 text-xs bg-background border border-border/40 rounded-lg px-2 py-1.5" />
            </label>
            <label className="text-[10px] text-muted-foreground">
              Engine depth
              <input type="number" value={depth} onChange={(e) => setDepth(Number(e.target.value))}
                className="w-full mt-1 text-xs bg-background border border-border/40 rounded-lg px-2 py-1.5" />
            </label>
            <label className="text-[10px] text-muted-foreground">
              Delay/move (ms)
              <input type="number" value={engineDelayMs} onChange={(e) => setEngineDelayMs(Number(e.target.value))}
                className="w-full mt-1 text-xs bg-background border border-border/40 rounded-lg px-2 py-1.5" />
            </label>
          </div>
          <p className="text-[10px] text-muted-foreground mb-3">
            Lower depth and higher delay = slower per game, but gentler on the shared CPU. Depth 18 is what paid per-user reviews use — this doesn't need to match that.
          </p>
          <button onClick={start} disabled={busy}
            className="w-full py-2.5 rounded-xl text-xs font-black bg-primary text-primary-foreground disabled:opacity-50">
            Start
          </button>
        </>
      )}
    </motion.div>
  );
}

function SubscribersPanel({ onClose }: { onClose: () => void }) {
  const [subscribers, setSubscribers] = useState<StripeSubscriber[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch('/api/admin/subscribers', { credentials: 'include' })
      .then(async (r) => {
        const d = await r.json().catch(() => null);
        if (r.ok && d?.subscribers) {
          setSubscribers(d.subscribers);
        } else {
          setError(d?.details || d?.error || 'Failed to load subscribers');
        }
      })
      .catch(() => setError('Failed to load subscribers'))
      .finally(() => setLoading(false));
  }, []);

  const totalRevenueCents = subscribers.reduce((sum, s) => sum + s.totalPaidCents, 0);

  return (
    <motion.div
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: 'auto' }}
      exit={{ opacity: 0, height: 0 }}
      className="overflow-hidden border-t border-border/20"
    >
      <div className="px-4 py-3 bg-primary border-b border-primary/15 flex items-center justify-between sticky top-0 z-10">
        <div>
          <p className="text-xs font-bold text-primary-foreground">Subscribers (from Stripe)</p>
          <p className="text-[10px] text-primary-foreground/70">
            {subscribers.length} customer{subscribers.length === 1 ? '' : 's'} · {formatSubCents(totalRevenueCents, subscribers[0]?.paidCurrency ?? 'usd')} total lifetime revenue
          </p>
        </div>
        <button onClick={onClose} className="text-muted-foreground hover:text-foreground">
          <X className="w-4 h-4" />
        </button>
      </div>

      {loading ? (
        <div className="p-8 flex justify-center"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
      ) : error ? (
        <p className="p-4 text-xs text-red-400">{error}</p>
      ) : subscribers.length === 0 ? (
        <p className="p-4 text-xs text-muted-foreground text-center">No subscribers found in Stripe.</p>
      ) : (
        <div className="max-h-[420px] overflow-y-auto divide-y divide-border/10">
          {subscribers.map((s) => {
            const statusStyle = SUB_STATUS_STYLE[s.status] ?? { label: s.status, color: 'text-muted-foreground', bg: 'bg-white/5' };
            const displayName = s.customerName || s.localFirstName || s.localChesscomUsername || s.customerEmail || s.localEmail || 'Unnamed Customer';
            return (
              <div key={s.customerId} className="px-4 py-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-foreground truncate">{displayName}</p>
                    {(s.customerEmail || s.localEmail) && (
                      <p className="text-[11px] text-muted-foreground truncate">{s.customerEmail || s.localEmail}</p>
                    )}
                  </div>
                  <span className={cn('shrink-0 px-2 py-0.5 rounded-lg text-[10px] font-bold', statusStyle.color, statusStyle.bg)}>
                    {statusStyle.label}
                  </span>
                </div>
                <div className="flex items-center justify-between mt-1.5 text-[11px]">
                  <span className="text-muted-foreground">
                    {s.planAmountCents ? formatSubCents(s.planAmountCents, s.paidCurrency) : '—'}
                    {s.planInterval ? `/${s.planInterval}` : ''}
                    {' · since '}{new Date(s.created * 1000).toLocaleDateString()}
                  </span>
                  <span className="font-bold text-primary">
                    {formatSubCents(s.totalPaidCents, s.paidCurrency)} paid
                  </span>
                </div>
                {!s.linkedToLocalAccount && (
                  <p className="text-[10px] text-amber-400/80 mt-1">
                    ⚠ Not linked to a local account — this customer exists in Stripe but doesn't match any user's stripeCustomerId.
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </motion.div>
  );
}

function UserListPanel({ onClose, onEmailUsers }: { onClose: () => void; onEmailUsers: (emails: string[]) => void }) {
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<UserFilter>('all');
  const [sortBy, setSortBy] = useState<UserSort>('newest');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [deleting, setDeleting] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [viewingUserId, setViewingUserId] = useState<string | null>(null);

  useEffect(() => {
    apiFetch('/api/admin/users', { credentials: 'include' })
      .then(r => r.ok ? r.json() : null)
      .then(d => { if (d?.users) setUsers(d.users); })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const filtered = useMemo(() => {
    const base = filter === 'all' ? users : users.filter(u => u.tier === filter);
    const sorted = [...base];
    switch (sortBy) {
      case 'oldest':
        sorted.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
        break;
      case 'recent-login':
        // Never-logged-in users (null) sort last regardless of direction --
        // "most recently active" should surface real activity first.
        sorted.sort((a, b) => (a.daysSinceLogin ?? Infinity) - (b.daysSinceLogin ?? Infinity));
        break;
      case 'name':
        sorted.sort((a, b) => (a.email || a.chesscomUsername || a.firstName || '').localeCompare(b.email || b.chesscomUsername || b.firstName || ''));
        break;
      case 'newest':
      default:
        sorted.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        break;
    }
    return sorted;
  }, [users, filter, sortBy]);

  const counts = users.reduce((acc, u) => {
    acc[u.tier] = (acc[u.tier] || 0) + 1;
    return acc;
  }, {} as Record<string, number>);

  const emailableUsers = filtered.filter(u => u.email);
  const allSelected = emailableUsers.length > 0 && emailableUsers.every(u => selected.has(u.id));

  const toggleUser = (id: string) => {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAll = () => {
    if (allSelected) {
      setSelected(new Set());
    } else {
      setSelected(new Set(emailableUsers.map(u => u.id)));
    }
  };

  const handleEmailSelected = () => {
    const emails = users.filter(u => selected.has(u.id) && u.email).map(u => u.email!);
    if (emails.length > 0) {
      onEmailUsers(emails);
    }
  };

  const handleDeleteSelected = async () => {
    if (!deleteConfirm) {
      setDeleteConfirm(true);
      return;
    }
    setDeleting(true);
    try {
      const ids = Array.from(selected);
      const r = await apiFetch('/api/admin/users/delete', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userIds: ids }),
      });
      const d = await r.json();
      if (r.ok && d.success) {
        setUsers(prev => prev.filter(u => !selected.has(u.id)));
        setSelected(new Set());
      } else {
        alert(d.error || 'Failed to delete users');
      }
    } catch {
      alert('Failed to delete users');
    } finally {
      setDeleting(false);
      setDeleteConfirm(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: 'auto' }}
      exit={{ opacity: 0, height: 0 }}
      className="border-t border-amber-500/15 overflow-hidden"
    >
      <div className="px-4 py-3 flex items-center justify-between bg-amber-500/5">
        <span className="text-xs font-bold text-amber-400">Registered Users</span>
        <div className="flex items-center gap-2">
          {selected.size > 0 && (
            <>
              <button
                onClick={handleEmailSelected}
                className="text-[10px] font-bold px-2.5 py-1 rounded bg-amber-500/15 text-amber-400 hover:bg-amber-500/25 transition-colors flex items-center gap-1"
              >
                <Mail className="w-3 h-3" /> Email {selected.size}
              </button>
              <button
                onClick={handleDeleteSelected}
                disabled={deleting}
                className={`text-[10px] font-bold px-2.5 py-1 rounded flex items-center gap-1 transition-colors ${deleteConfirm ? 'bg-red-500/30 text-red-300 hover:bg-red-500/40' : 'bg-red-500/15 text-red-400 hover:bg-red-500/25'}`}
              >
                {deleting ? <Loader2 className="w-3 h-3 animate-spin" /> : <Trash2 className="w-3 h-3" />}
                {deleteConfirm ? 'Confirm Delete?' : `Delete ${selected.size}`}
              </button>
              {deleteConfirm && (
                <button
                  onClick={() => setDeleteConfirm(false)}
                  className="text-[10px] font-bold px-1.5 py-1 rounded bg-neutral-500/15 text-neutral-400 hover:bg-neutral-500/25 transition-colors"
                >
                  Cancel
                </button>
              )}
            </>
          )}
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground transition-colors">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
      {!loading && users.length > 0 && (
        <div className="px-3 py-2 flex items-center gap-1 overflow-x-auto border-b border-border/20">
          <button
            onClick={toggleAll}
            className={`text-[11px] font-bold px-2 py-1 rounded transition-colors mr-1 ${allSelected ? 'bg-amber-500/20 text-amber-400' : 'bg-secondary/30 text-muted-foreground hover:text-foreground'}`}
          >
            {allSelected ? 'Deselect All' : 'Select All'}
          </button>
          <div className="w-px h-4 bg-border/30 mx-1" />
          {FILTER_TABS.map(tab => {
            const c = tab.key === 'all' ? users.length : (counts[tab.key] || 0);
            if (tab.key !== 'all' && c === 0) return null;
            const active = filter === tab.key;
            return (
              <button
                key={tab.key}
                onClick={() => setFilter(tab.key)}
                className={`text-[11px] font-bold px-2.5 py-1 rounded-full transition-colors whitespace-nowrap ${active ? 'bg-amber-500/15' : 'hover:bg-secondary/50'}`}
                style={{ color: active ? undefined : 'var(--muted-foreground)' }}
              >
                <span className={active ? tab.color : ''}>{tab.label}</span>
                <span className="ml-1 opacity-60">{c}</span>
              </button>
            );
          })}
          <div className="w-px h-4 bg-border/30 mx-1 shrink-0" />
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as UserSort)}
            className="text-[11px] font-bold bg-secondary/30 text-muted-foreground hover:text-foreground rounded px-2 py-1 outline-none shrink-0 cursor-pointer"
          >
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="recent-login">Recently active</option>
            <option value="name">Name / email</option>
          </select>
        </div>
      )}
      {viewingUserId ? (
        <UserDetailPanel userId={viewingUserId} onBack={() => setViewingUserId(null)} />
      ) : (
        <div className="max-h-72 overflow-y-auto">
          {loading ? (
            <p className="text-xs text-muted-foreground text-center py-4">Loading...</p>
          ) : filtered.length === 0 ? (
            <p className="text-xs text-muted-foreground text-center py-4">No users found</p>
          ) : (
            <div className="divide-y divide-border/20">
              {filtered.map(u => {
                const isSelected = selected.has(u.id);
                const hasEmail = !!u.email;
                return (
                  <div
                    key={u.id}
                    className={`w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left transition-colors ${isSelected ? 'bg-amber-500/8' : ''}`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <button
                        onClick={(e) => { e.stopPropagation(); if (hasEmail) toggleUser(u.id); }}
                        disabled={!hasEmail}
                        className={`w-4 h-4 rounded border-2 flex items-center justify-center shrink-0 transition-colors ${!hasEmail ? 'opacity-30 cursor-default' : 'cursor-pointer'} ${isSelected ? 'border-amber-400 bg-amber-400' : 'border-border/50 hover:border-amber-400/50'}`}
                      >
                        {isSelected && <Check className="w-3 h-3 text-black" />}
                      </button>
                      <button
                        onClick={() => setViewingUserId(u.id)}
                        className="min-w-0 text-left hover:underline decoration-dotted underline-offset-2"
                      >
                        <p className="text-sm font-medium text-foreground truncate">
                          {u.email || (u.chesscomUsername ? `♟ ${u.chesscomUsername}` : u.firstName || 'Unknown')}
                        </p>
                        {u.email && u.chesscomUsername && (
                          <p className="text-[11px] text-muted-foreground/60 truncate">♟ {u.chesscomUsername}</p>
                        )}
                      </button>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <TierBadge user={u} />
                      <span className="text-[10px] text-muted-foreground/50 whitespace-nowrap leading-tight text-right">
                        {u.daysSinceLogin !== null ? (
                          u.daysSinceLogin === 0 ? 'today' : `${u.daysSinceLogin}d ago`
                        ) : 'never'}
                      </span>
                      <button
                        onClick={() => setViewingUserId(u.id)}
                        className="p-0.5 text-muted-foreground/40 hover:text-amber-400 transition-colors"
                        title="View stats"
                      >
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </motion.div>
  );
}

const CHESS_IMAGES = {
  board: 'https://images.unsplash.com/photo-1529699211952-734e80c4d42b?w=600&h=300&fit=crop&q=80',
  pieces: 'https://images.unsplash.com/photo-1586165368502-1bad197a6461?w=600&h=300&fit=crop&q=80',
  strategy: 'https://images.unsplash.com/photo-1560174038-da43ac74f01b?w=600&h=300&fit=crop&q=80',
  king: 'https://images.unsplash.com/photo-1528819622765-d6bcf132f793?w=600&h=300&fit=crop&q=80',
  opening: 'https://images.unsplash.com/photo-1604948501466-4e9c339b9c24?w=600&h=300&fit=crop&q=80',
  tournament: 'https://images.unsplash.com/photo-1580541832626-2a7131ee809f?w=600&h=300&fit=crop&q=80',
  clock: 'https://images.unsplash.com/photo-1611195974226-a6a9be9dd763?w=600&h=300&fit=crop&q=80',
  checkmate: 'https://images.unsplash.com/photo-1495639015237-e9d0e tried4?w=600&h=300&fit=crop&q=80',
  study: 'https://images.unsplash.com/photo-1523875194681-bedd468c58bf?w=600&h=300&fit=crop&q=80',
  grandmaster: 'https://images.unsplash.com/photo-1538221566857-f4d2be2b69c2?w=600&h=300&fit=crop&q=80',
};

const imgStyle = 'width:100%;height:auto;border-radius:14px;margin-bottom:20px;display:block;';
const btnStyle = 'display:inline-block;background:#81B64C;color:#FFFFFF;padding:14px 30px;border-radius:12px;text-decoration:none;font-weight:800;font-size:15px;';
const btnAlt = 'display:inline-block;background:#121B1D;color:#F5F7F6;padding:12px 28px;border-radius:12px;text-decoration:none;font-weight:700;font-size:14px;border:1px solid #1E2829;';
const divider = '<div style="height:1px;background:#1E2829;margin:24px 0;line-height:1px;font-size:1px;">&nbsp;</div>';
// Neutral chip with a green dot (no green-on-green).
const badge = (text: string) => `<span style="display:inline-block;background:#16201F;border:1px solid #1E2829;color:#F5F7F6;padding:5px 12px;border-radius:999px;font-size:11px;font-weight:700;letter-spacing:0.6px;text-transform:uppercase;"><span style="display:inline-block;width:7px;height:7px;border-radius:7px;background:#81B64C;margin-right:6px;vertical-align:1px;"></span>${text}</span>`;
// Solid green tile with a white glyph, then title and description.
const featureRow = (glyph: string, title: string, text: string) => `<tr><td style="padding:8px 0;vertical-align:top;width:44px;"><div style="width:34px;height:34px;border-radius:10px;background:#81B64C;color:#FFFFFF;font-size:21px;line-height:34px;text-align:center;">${glyph}</div></td><td style="padding:8px 0 8px 6px;"><strong style="color:#F5F7F6;font-size:14.5px;">${title}</strong><br/><span style="color:#87918E;font-size:13px;line-height:1.5;">${text}</span></td></tr>`;

const EMAIL_TEMPLATES = [
  {
    name: '👋 Welcome',
    subject: 'Welcome to ChessScout.net: Play. Scout. Improve.',
    html: `div style="text-align:center;margin-bottom:18px;">${badge('Account ready')}</div>
<h2 style="color:#F5F7F6;text-align:center;margin:0 0 6px;font-size:24px;font-weight:900;">Welcome to ChessScout.net!</h2>
<p style="color:#87918E;text-align:center;font-size:14px;margin:0 0 22px;">Play. Scout. Improve. All in one place.</p>
<p style="color:#87918E;margin:0 0 6px;">Here's what you can do on ChessScout.net:</p>
<table style="width:100%;border-collapse:collapse;margin:0 0 22px;">
${featureRow('&#9822;', 'Play', 'Live and daily games against real players, or practice against bots at your level.')}
${featureRow('&#9819;', 'Improve', 'Every game reviewed by your coach: the key moments, your mistakes and what to play instead.')}
${featureRow('&#9820;', 'Scout', 'Look up any Chess.com or Lichess player and see their openings and habits before you face them.')}
${featureRow('&#9821;', 'Train', 'Puzzles, the opening trainer, chess traps and courses built from your own games.')}
</table>
<div style="background:#121B1D;border:1px solid #1E2829;border-radius:14px;padding:18px 20px;margin:0 0 22px;text-align:center;">
<p style="color:#F5F7F6;font-size:14px;font-weight:800;margin:0 0 4px;">Play on Chess.com or Lichess too?</p>
<p style="color:#87918E;font-size:13px;margin:0;">Link your account in Profile and we'll import your games so your coach can find the patterns.</p>
</div>
<p style="text-align:center;"><a href="https://chessscout.net/play" style="${btnStyle}">Play your first game →</a></p>
<p style="text-align:center;margin-top:12px;"><a href="https://chessscout.net/opponents" style="color:#81B64C;font-weight:700;text-decoration:none;font-size:13px;">or scout an opponent</a></p>`,
  },
  {
    name: '⭐ Upgrade to Pro',
    subject: 'Unlock the Full Power of ChessScout.net Pro',
    html: `<img src="${CHESS_IMAGES.king}" alt="Chess king" style="${imgStyle}" />
<div style="text-align:center;margin-bottom:20px;">${badge('PRO')}</div>
<h2 style="color:#81b64c;text-align:center;margin:0 0 8px;">Level Up Your Game</h2>
<p style="text-align:center;color:#87918E;margin:0 0 24px;">You've been using ChessScout.net — here's what you're missing.</p>
<div style="background:#121B1D;border-radius:8px;padding:20px;margin-bottom:20px;">
<h3 style="color:#F5F7F6;margin:0 0 16px;font-size:15px;">Pro members get:</h3>
<table style="width:100%;border-collapse:collapse;">
<tr><td style="padding:6px 0;color:#81b64c;">✓</td><td style="padding:6px 0;"><strong>Unlimited puzzles</strong> — No daily cap</td></tr>
<tr><td style="padding:6px 0;color:#81b64c;">✓</td><td style="padding:6px 0;"><strong>Opponent Scouting</strong> — Deep weakness reports</td></tr>
<tr><td style="padding:6px 0;color:#81b64c;">✓</td><td style="padding:6px 0;"><strong>Deep Game Analysis</strong> — Move-by-move engine eval</td></tr>
<tr><td style="padding:6px 0;color:#81b64c;">✓</td><td style="padding:6px 0;"><strong>Personalized Courses</strong> — Built from your games</td></tr>
<tr><td style="padding:6px 0;color:#81b64c;">✓</td><td style="padding:6px 0;"><strong>Endgame Trainer</strong> — Targeted drills</td></tr>
<tr><td style="padding:6px 0;color:#81b64c;">✓</td><td style="padding:6px 0;"><strong>Coach Explanations</strong> — Understand every puzzle</td></tr>
</table>
</div>
<div style="text-align:center;background:linear-gradient(135deg,rgba(129,182,76,0.1),rgba(129,182,76,0.05));border:1px solid rgba(129,182,76,0.2);border-radius:8px;padding:20px;margin-bottom:20px;">
<p style="color:#F5F7F6;font-size:22px;font-weight:700;margin:0;">$5<span style="font-size:14px;font-weight:400;color:#87918E;">/month</span></p>
<p style="color:#87918E;font-size:13px;margin:4px 0 0;">Cancel anytime.</p>
</div>
<p style="text-align:center;"><a href="https://chessscout.net/subscription" style="${btnStyle}">See Pro →</a></p>`,
  },
  {
    name: '🚀 New Feature',
    subject: 'New on ChessScout.net: [Feature Name]',
    html: `<img src="${CHESS_IMAGES.strategy}" alt="Chess strategy" style="${imgStyle}" />
<div style="margin-bottom:16px;">${badge('NEW')}</div>
<h2 style="color:#81b64c;margin:0 0 8px;">Introducing [Feature Name]</h2>
<p style="color:#87918E;font-size:13px;margin:0 0 20px;">Just shipped — available now for all ChessScout.net users</p>
<p>We've been working on something we think will change how you prepare for games:</p>
${divider}
<h3 style="color:#F5F7F6;font-size:16px;margin:0 0 8px;">[Feature Name]</h3>
<p>[Describe the feature — what it does, why it matters, how it helps their chess]</p>
<p>[Optional: Add a screenshot or demo image here using the image button]</p>
${divider}
<p style="text-align:center;"><a href="https://chessscout.net" style="${btnStyle}">Try [Feature Name] →</a></p>`,
  },
  {
    name: '🧩 Weekly Puzzle Challenge',
    subject: 'This Week\'s Puzzle Challenge — Can You Solve It?',
    html: `<img src="${CHESS_IMAGES.pieces}" alt="Chess pieces" style="${imgStyle}" />
<h2 style="color:#81b64c;margin:0 0 8px;">Weekly Puzzle Challenge ♜</h2>
<p style="color:#87918E;font-size:13px;margin:0 0 20px;">Test your tactical vision</p>
<div style="background:#121B1D;border-radius:8px;padding:20px;text-align:center;margin-bottom:20px;">
<p style="font-size:48px;margin:0;line-height:1;">♚♛♜♝♞♟</p>
<p style="color:#F5F7F6;font-size:15px;margin:12px 0 0;">This week's puzzles focus on:<br/><strong style="color:#81b64c;font-size:18px;">[Theme: e.g. Knight Forks, Back Rank Mates]</strong></p>
</div>
<p>We've curated a special set of puzzles this week targeting one of the most common tactical patterns. Whether you're rated 800 or 2000, these puzzles will sharpen your pattern recognition.</p>
${divider}
<table style="width:100%;border-collapse:collapse;">
<tr><td style="padding:6px 0;color:#81b64c;">🥉</td><td style="padding:6px 0;"><strong>Beginner</strong> — 5 puzzles (800-1200)</td></tr>
<tr><td style="padding:6px 0;color:#81b64c;">🥈</td><td style="padding:6px 0;"><strong>Intermediate</strong> — 5 puzzles (1200-1600)</td></tr>
<tr><td style="padding:6px 0;color:#81b64c;">🥇</td><td style="padding:6px 0;"><strong>Advanced</strong> — 5 puzzles (1600+)</td></tr>
</table>
${divider}
<p style="text-align:center;"><a href="https://chessscout.net/puzzles" style="${btnStyle}">Solve Today's Puzzles →</a></p>
<p style="text-align:center;margin-top:8px;color:#87918E;font-size:12px;">Unlimited puzzles for everyone &nbsp;|&nbsp; Pro adds coach explanations</p>`,
  },
  {
    name: '📊 Your Weekly Stats',
    subject: 'Your ChessScout.net Week in Review',
    html: `<img src="${CHESS_IMAGES.study}" alt="Chess study" style="${imgStyle}" />
<h2 style="color:#81b64c;margin:0 0 8px;">Your Week in Review ♜</h2>
<p style="color:#87918E;font-size:13px;margin:0 0 20px;">Here's how you've been improving</p>
<div style="display:flex;gap:12px;margin-bottom:20px;">
<div style="flex:1;background:#121B1D;border-radius:8px;padding:16px;text-align:center;">
<p style="color:#81b64c;font-size:28px;font-weight:700;margin:0;">[X]</p>
<p style="color:#87918E;font-size:11px;margin:4px 0 0;text-transform:uppercase;">Puzzles Solved</p>
</div>
<div style="flex:1;background:#121B1D;border-radius:8px;padding:16px;text-align:center;">
<p style="color:#81b64c;font-size:28px;font-weight:700;margin:0;">[X]</p>
<p style="color:#87918E;font-size:11px;margin:4px 0 0;text-transform:uppercase;">Games Reviewed</p>
</div>
<div style="flex:1;background:#121B1D;border-radius:8px;padding:16px;text-align:center;">
<p style="color:#81b64c;font-size:28px;font-weight:700;margin:0;">[X]</p>
<p style="color:#87918E;font-size:11px;margin:4px 0 0;text-transform:uppercase;">Scouts Run</p>
</div>
</div>
<p>Keep up the momentum! Consistency is the key to chess improvement. Even solving just a few puzzles a day builds pattern recognition that transfers directly to your games.</p>
${divider}
<p style="text-align:center;"><a href="https://chessscout.net" style="${btnStyle}">Continue Training →</a></p>`,
  },
  {
    name: '🏆 Tournament Prep',
    subject: 'Prepare Like a Pro — Tournament Prep with ChessScout.net',
    html: `<img src="${CHESS_IMAGES.tournament}" alt="Chess tournament" style="${imgStyle}" />
<h2 style="color:#81b64c;margin:0 0 8px;">Tournament Prep Mode ♜</h2>
<p style="color:#87918E;font-size:13px;margin:0 0 20px;">Get the edge before your next rated game</p>
<p>Got a tournament coming up? Here's how ChessScout.net gives you the preparation edge that GMs use:</p>
${divider}
<h3 style="color:#F5F7F6;font-size:15px;margin:0 0 12px;">Your Pre-Game Checklist:</h3>
<table style="width:100%;border-collapse:collapse;">
<tr><td style="padding:8px 0;vertical-align:top;width:30px;color:#81b64c;font-size:16px;">1.</td><td style="padding:8px 0;"><strong style="color:#F5F7F6;">Scout Your Opponent</strong><br/><span style="color:#87918E;font-size:13px;">Enter their username → get a full opening repertoire breakdown, weaknesses, and tendencies</span></td></tr>
<tr><td style="padding:8px 0;vertical-align:top;width:30px;color:#81b64c;font-size:16px;">2.</td><td style="padding:8px 0;"><strong style="color:#F5F7F6;">Review Their Recent Games</strong><br/><span style="color:#87918E;font-size:13px;">Use Game Lookup to see their latest games and how they handle critical positions</span></td></tr>
<tr><td style="padding:8px 0;vertical-align:top;width:30px;color:#81b64c;font-size:16px;">3.</td><td style="padding:8px 0;"><strong style="color:#F5F7F6;">Warm Up with Puzzles</strong><br/><span style="color:#87918E;font-size:13px;">Sharpen your tactical vision right before the round</span></td></tr>
<tr><td style="padding:8px 0;vertical-align:top;width:30px;color:#81b64c;font-size:16px;">4.</td><td style="padding:8px 0;"><strong style="color:#F5F7F6;">Review Your Own Games</strong><br/><span style="color:#87918E;font-size:13px;">Analyze your recent losses to avoid repeating mistakes</span></td></tr>
</table>
${divider}
<p style="text-align:center;"><a href="https://chessscout.net/scout" style="${btnStyle}">Scout an Opponent Now →</a></p>`,
  },
  {
    name: '💡 Chess Tips',
    subject: 'Chess Tip: [Topic] — Improve Your Game Today',
    html: `<img src="${CHESS_IMAGES.opening}" alt="Chess opening" style="${imgStyle}" />
<div style="margin-bottom:16px;">${badge('CHESS TIP')}</div>
<h2 style="color:#81b64c;margin:0 0 8px;">[Topic Title]</h2>
<p style="color:#87918E;font-size:13px;margin:0 0 20px;">A quick lesson to boost your rating</p>
<p>[Write 2-3 paragraphs about the chess concept. Keep it practical and actionable.]</p>
<div style="background:#121B1D;border-radius:8px;padding:16px;margin:20px 0;border-left:3px solid #81b64c;">
<p style="color:#81b64c;font-size:13px;font-weight:600;margin:0 0 6px;">💡 KEY TAKEAWAY</p>
<p style="color:#F5F7F6;margin:0;font-size:14px;">[One sentence summary of the tip that's easy to remember]</p>
</div>
<p>Want to put this into practice? Head to ChessScout.net and look for positions where this concept applies in your own games.</p>
${divider}
<p style="text-align:center;"><a href="https://chessscout.net" style="${btnStyle}">Apply This in Your Games →</a></p>
<p style="text-align:center;margin-top:8px;"><a href="https://chessscout.net/puzzles" style="${btnAlt}">Practice Puzzles →</a></p>`,
  },
  {
    name: '🔥 Trial Ending',
    subject: 'Your Free Trial Ends Soon — Don\'t Lose Access',
    html: `<img src="${CHESS_IMAGES.clock}" alt="Chess clock" style="${imgStyle}" />
<h2 style="color:#81b64c;margin:0 0 8px;">Your Free Trial is Almost Over ♜</h2>
<p style="color:#87918E;font-size:13px;margin:0 0 20px;">Keep your edge — upgrade before it expires</p>
<p>You've been using ChessScout.net Pro features during your trial. Here's what you'll lose access to if you don't subscribe:</p>
<div style="background:#121B1D;border-radius:8px;padding:16px;margin:20px 0;">
<table style="width:100%;border-collapse:collapse;">
<tr><td style="padding:6px 0;color:#ff6b6b;">✗</td><td style="padding:6px 0;color:#87918E;">Unlimited puzzles → Back to 5/day</td></tr>
<tr><td style="padding:6px 0;color:#ff6b6b;">✗</td><td style="padding:6px 0;color:#87918E;">Opponent scouting reports</td></tr>
<tr><td style="padding:6px 0;color:#ff6b6b;">✗</td><td style="padding:6px 0;color:#87918E;">Coach move explanations</td></tr>
<tr><td style="padding:6px 0;color:#ff6b6b;">✗</td><td style="padding:6px 0;color:#87918E;">Personalized courses</td></tr>
<tr><td style="padding:6px 0;color:#ff6b6b;">✗</td><td style="padding:6px 0;color:#87918E;">Endgame training drills</td></tr>
</table>
</div>
<div style="text-align:center;background:linear-gradient(135deg,rgba(129,182,76,0.1),rgba(129,182,76,0.05));border:1px solid rgba(129,182,76,0.2);border-radius:8px;padding:20px;margin-bottom:20px;">
<p style="color:#F5F7F6;font-size:14px;margin:0 0 4px;">Plans start at just</p>
<p style="color:#F5F7F6;font-size:28px;font-weight:700;margin:0;">$5<span style="font-size:14px;font-weight:400;color:#87918E;">/month</span></p>
<p style="color:#87918E;font-size:12px;margin:4px 0 0;">Less than a coffee. Cancel anytime.</p>
</div>
<p style="text-align:center;"><a href="https://chessscout.net/subscription" style="${btnStyle}">Keep Pro Access →</a></p>`,
  },
  {
    name: '📬 Win of the Week',
    subject: 'Win of the Week — Brilliant Games from ChessScout.net Users',
    html: `<img src="${CHESS_IMAGES.grandmaster}" alt="Chess grandmaster" style="${imgStyle}" />
<div style="margin-bottom:16px;">${badge('WIN OF THE WEEK')}</div>
<h2 style="color:#81b64c;margin:0 0 8px;">Community Spotlight ♜</h2>
<p style="color:#87918E;font-size:13px;margin:0 0 20px;">Brilliant games from ChessScout.net players</p>
<div style="background:#121B1D;border-radius:8px;padding:20px;margin-bottom:20px;">
<h3 style="color:#F5F7F6;font-size:15px;margin:0 0 8px;">🏅 [Player Username]</h3>
<p style="color:#87918E;font-size:13px;margin:0 0 12px;">[Rating] | [Time Control] | [Result]</p>
<p>[Describe the game — what made it brilliant, key moments, the decisive combination]</p>
<p style="color:#81b64c;font-size:13px;margin:12px 0 0;">Key moment: [Describe the critical position or move]</p>
</div>
<p>Want your game featured? Play your best chess and analyze your games on ChessScout.net — we pick our favorites each week!</p>
${divider}
<p style="text-align:center;">
<a href="https://chessscout.net/game-lookup" style="${btnStyle}">Review Your Games →</a>
</p>`,
  },
  {
    name: '🎯 Re-engagement',
    subject: 'Your board is set up ♟',
    html: `<div style="text-align:center;margin-bottom:18px;">${badge("It's been a while")}</div>
<h2 style="color:#F5F7F6;text-align:center;margin:0 0 6px;font-size:24px;font-weight:900;">Your board is set up</h2>
<p style="color:#87918E;text-align:center;font-size:14px;margin:0 0 22px;">Here's what's waiting for you on ChessScout.net.</p>
<p style="color:#87918E;margin:0 0 6px;">Pick up where you left off:</p>
<table style="width:100%;border-collapse:collapse;margin:0 0 22px;">
${featureRow('&#9822;', 'Play', 'Start a live game in seconds, or warm up against a bot at your level.')}
${featureRow('&#9820;', 'Scout', "See your next opponent's openings and habits before you sit down.")}
${featureRow('&#9819;', 'Improve', 'Get your recent games reviewed: the key moments and what to play instead.')}
${featureRow('&#9821;', 'Train', "Today's puzzles are ready.")}
</table>
<p style="text-align:center;"><a href="https://chessscout.net/play" style="${btnStyle}">Play a game →</a></p>
<p style="text-align:center;margin-top:12px;font-size:13px;"><a href="https://chessscout.net/opponents" style="color:#81B64C;font-weight:700;text-decoration:none;">Scout an opponent</a> &nbsp;·&nbsp; <a href="https://chessscout.net/puzzles" style="color:#81B64C;font-weight:700;text-decoration:none;">Puzzles</a> &nbsp;·&nbsp; <a href="https://chessscout.net/games" style="color:#81B64C;font-weight:700;text-decoration:none;">My games</a></p>`,
  },
  {
    name: '📚 Opening Guide',
    subject: 'Master This Opening — Free Guide Inside',
    html: `<img src="${CHESS_IMAGES.opening}" alt="Chess opening position" style="${imgStyle}" />
<div style="margin-bottom:16px;">${badge('OPENING GUIDE')}</div>
<h2 style="color:#81b64c;margin:0 0 8px;">[Opening Name]: A Complete Guide</h2>
<p style="color:#87918E;font-size:13px;margin:0 0 20px;">Learn the key ideas, traps, and plans</p>
<p>[Introduction — why this opening is worth learning, who plays it, what level it's appropriate for]</p>
${divider}
<h3 style="color:#F5F7F6;font-size:15px;margin:0 0 12px;">Key Ideas:</h3>
<table style="width:100%;border-collapse:collapse;">
<tr><td style="padding:6px 0;color:#81b64c;">♟</td><td style="padding:6px 0;"><strong>[Idea 1]</strong> — [Brief explanation]</td></tr>
<tr><td style="padding:6px 0;color:#81b64c;">♟</td><td style="padding:6px 0;"><strong>[Idea 2]</strong> — [Brief explanation]</td></tr>
<tr><td style="padding:6px 0;color:#81b64c;">♟</td><td style="padding:6px 0;"><strong>[Idea 3]</strong> — [Brief explanation]</td></tr>
</table>
<div style="background:#121B1D;border-radius:8px;padding:16px;margin:20px 0;border-left:3px solid #81b64c;">
<p style="color:#81b64c;font-size:13px;font-weight:600;margin:0 0 6px;">⚠️ COMMON TRAP</p>
<p style="color:#F5F7F6;margin:0;font-size:14px;">[Describe a common trap or mistake in this opening]</p>
</div>
<p>Use ChessScout.net's Opponent Scout to see if your opponents play this opening — and how well they handle the key positions.</p>
${divider}
<p style="text-align:center;"><a href="https://chessscout.net/scout" style="${btnStyle}">Scout Opponents Playing This →</a></p>`,
  },
  {
    name: '🎄 Holiday / Seasonal',
    subject: 'Happy Holidays from ChessScout.net ♜',
    html: `<img src="${CHESS_IMAGES.pieces}" alt="Chess pieces" style="${imgStyle}" />
<h2 style="color:#81b64c;margin:0 0 8px;">Happy Holidays! 🎉♜</h2>
<p style="color:#87918E;font-size:13px;margin:0 0 20px;">From the ChessScout.net team to you</p>
<p>Wishing you a wonderful holiday season! While you're relaxing, why not squeeze in some chess?</p>
<div style="background:#121B1D;border-radius:8px;padding:20px;margin:20px 0;text-align:center;">
<p style="font-size:36px;margin:0;">♜ 🎁 ♝</p>
<p style="color:#81b64c;font-size:16px;font-weight:600;margin:12px 0 4px;">Holiday Special</p>
<p style="color:#F5F7F6;font-size:14px;margin:0;">[Describe any special offer, discount, or holiday puzzle set]</p>
</div>
<p>From all of us at ChessScout.net — thank you for being part of our community. Here's to more brilliant moves in the new year!</p>
${divider}
<p style="text-align:center;"><a href="https://chessscout.net" style="${btnStyle}">Play Some Chess →</a></p>`,
  },
  {
    name: '📢 Announcement',
    subject: '[Announcement Title] — Important Update from ChessScout.net',
    html: `<div style="text-align:center;margin-bottom:20px;">${badge('ANNOUNCEMENT')}</div>
<h2 style="color:#81b64c;text-align:center;margin:0 0 8px;">[Announcement Title]</h2>
<p style="color:#87918E;font-size:13px;text-align:center;margin:0 0 24px;">[Subtitle or date]</p>
${divider}
<p>[Main announcement content. Keep it clear and concise.]</p>
<p>[What this means for users — how it affects them, what they need to do]</p>
<div style="background:#121B1D;border-radius:8px;padding:16px;margin:20px 0;border-left:3px solid #81b64c;">
<p style="color:#81b64c;font-size:13px;font-weight:600;margin:0 0 6px;">WHAT YOU NEED TO KNOW</p>
<p style="color:#F5F7F6;margin:0;font-size:14px;">[Key takeaway or action item]</p>
</div>
<p>Questions? Just reply to this email — we read every message.</p>
${divider}
<p style="text-align:center;"><a href="https://chessscout.net" style="${btnStyle}">Visit ChessScout.net →</a></p>`,
  },
  {
    name: '🧪 Feedback Request',
    subject: 'Quick Question — Help Us Make ChessScout.net Better',
    html: `<img src="${CHESS_IMAGES.study}" alt="Chess study" style="${imgStyle}" />
<h2 style="color:#81b64c;margin:0 0 8px;">We'd Love Your Feedback ♜</h2>
<p style="color:#87918E;font-size:13px;margin:0 0 20px;">Help us build the chess tool you actually want</p>
<p>Hey there! We're always working to make ChessScout.net better, and your input matters more than you know.</p>
<p>We have a quick question:</p>
<div style="background:#121B1D;border-radius:8px;padding:20px;margin:20px 0;text-align:center;">
<p style="color:#81b64c;font-size:16px;font-weight:600;margin:0 0 8px;">[Your Question Here]</p>
<p style="color:#87918E;font-size:13px;margin:0;">Just reply to this email with your answer — it takes 30 seconds!</p>
</div>
<p>Some ideas we're considering:</p>
<table style="width:100%;border-collapse:collapse;">
<tr><td style="padding:6px 0;color:#81b64c;">→</td><td style="padding:6px 0;">[Idea 1]</td></tr>
<tr><td style="padding:6px 0;color:#81b64c;">→</td><td style="padding:6px 0;">[Idea 2]</td></tr>
<tr><td style="padding:6px 0;color:#81b64c;">→</td><td style="padding:6px 0;">[Idea 3]</td></tr>
</table>
${divider}
<p style="color:#87918E;font-size:13px;">Your feedback directly shapes what we build next. Thank you!</p>
<p style="text-align:center;"><a href="https://chessscout.net" style="${btnAlt}">Visit ChessScout.net →</a></p>`,
  },
  {
    name: '🏆 Raffle Entry',
    subject: "You're entered to win a ChessNut Air!",
    html: `<img src="${CHESS_IMAGES.tournament}" alt="Chess tournament" style="${imgStyle}" />
${badge("You're entered")}
<h2 style="color:#81b64c;margin:12px 0 8px;">You're in the running! 🏆</h2>
<p style="color:#87918E;font-size:13px;margin:0 0 20px;">Your Pro subscription just earned you an entry to win</p>
<div style="background:#121B1D;border-radius:8px;padding:20px;margin:0 0 20px;text-align:center;">
<p style="color:#F5F7F6;font-size:16px;font-weight:700;margin:0 0 4px;">1 raffle entry — ChessNut Air electronic chessboard</p>
<p style="color:#87918E;font-size:13px;margin:0;">Drawing on November 17, 2026</p>
</div>
<p>Thanks for subscribing to ChessScout.net Pro. You've been automatically entered into our raffle for a chance to win a ChessNut Air.</p>
${divider}
<p style="color:#87918E;font-size:12px;">The prize is only awarded if we reach 500 qualifying subscriptions by the drawing date. Your subscription needs to still be active at the time of the drawing to win. No purchase necessary — a free entry method is available. <a href="https://chessscout.net/raffle-rules" style="color:#81b64c;">Read the full official rules →</a></p>
<p style="text-align:center;"><a href="https://chessscout.net/raffle" style="${btnStyle}">View Raffle Details →</a></p>`,
  },
  {
    name: '🏆 Host a Pro Tournament',
    subject: 'Host a Pro tournament and earn $1 per new Pro member',
    html: `<div style="text-align:center;margin-bottom:18px;">${badge('New for Pro members')}</div>
<h2 style="color:#F5F7F6;text-align:center;margin:0 0 6px;font-size:24px;font-weight:900;">Host your own Pro tournament</h2>
<p style="color:#87918E;text-align:center;font-size:14px;margin:0 0 22px;">Run tournaments for your friends or club, and earn from every new Pro member they bring.</p>
<table style="width:100%;border-collapse:collapse;margin:0 0 22px;">
${featureRow('&#9819;', 'Create it in a minute', 'Arena or knockout, live or daily, your time control, up to 500 players, with your club name and logo.')}
${featureRow('&#9820;', 'For Pro members', 'Pro members join free. Everyone else joins by going Pro ($5/month).')}
${featureRow('&#9822;', 'You earn $1 per new Pro', 'For every player who goes Pro to join your tournament, you earn $1, paid out to you.')}
${featureRow('&#9821;', 'Yours to use', 'Spend it however you like: club costs, prizes or the next event.')}
</table>
<p style="text-align:center;"><a href="https://chessscout.net/tournaments/new" style="${btnStyle}">Create a tournament →</a></p>
<p style="text-align:center;margin-top:12px;font-size:13px;"><a href="https://chessscout.net/tournaments" style="color:#81B64C;font-weight:700;text-decoration:none;">See current tournaments</a></p>`,
  },
];

function EmailComposerModal({ onClose, initialRecipients }: { onClose: () => void; initialRecipients?: string[] }) {
  const editorRef = useRef<HTMLDivElement>(null);
  const [subject, setSubject] = useState('');
  const [recipients, setRecipients] = useState<string[]>(initialRecipients || []);
  const [recipientInput, setRecipientInput] = useState('');
  const [mode, setMode] = useState<'compose' | 'preview'>('compose');
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [showTemplates, setShowTemplates] = useState(false);
  const [broadcastAll, setBroadcastAll] = useState(false);

  const execCmd = useCallback((cmd: string, value?: string) => {
    document.execCommand(cmd, false, value);
    editorRef.current?.focus();
  }, []);

  const insertImage = () => {
    const url = prompt('Enter image URL:');
    if (url) {
      execCmd('insertHTML', `<img src="${url}" style="max-width:100%;height:auto;border-radius:8px;margin:8px 0;" />`);
    }
  };

  const insertLink = () => {
    const url = prompt('Enter URL:');
    if (url) {
      const text = window.getSelection()?.toString() || url;
      execCmd('insertHTML', `<a href="${url}" style="color:#81b64c;text-decoration:underline;">${text}</a>`);
    }
  };

  const insertButton = () => {
    const url = prompt('Button URL:', 'https://chessscout.net');
    const text = prompt('Button text:', 'Visit ChessScout.net');
    if (url && text) {
      execCmd('insertHTML', `<p><a href="${url}" style="display:inline-block;background:#81b64c;color:#fff;padding:12px 28px;border-radius:8px;text-decoration:none;font-weight:600;">${text}</a></p>`);
    }
  };

  const addRecipient = () => {
    const trimmed = recipientInput.trim();
    if (trimmed && !recipients.includes(trimmed)) {
      setRecipients(prev => [...prev, trimmed]);
      setRecipientInput('');
    }
  };

  const removeRecipient = (email: string) => {
    setRecipients(prev => prev.filter(e => e !== email));
  };

  const applyTemplate = (tpl: typeof EMAIL_TEMPLATES[0]) => {
    setSubject(tpl.subject);
    if (editorRef.current) {
      editorRef.current.innerHTML = tpl.html;
    }
    setShowTemplates(false);
  };

  const getEditorHtml = () => {
    return editorRef.current?.innerHTML || '';
  };

  const sanitizeForEmail = (html: string, forPreview = false): string => {
    const div = document.createElement('div');
    div.innerHTML = html;

    div.querySelectorAll('script,style,link,meta').forEach(el => el.remove());

    div.querySelectorAll('img').forEach(img => {
      const src = img.getAttribute('src') || '';
      if (src.startsWith('data:')) {
        if (forPreview) {
          const notice = document.createElement('div');
          notice.setAttribute('style', 'color:#ff6b6b;font-size:13px;font-style:italic;margin:8px 0;padding:8px 12px;border:1px dashed #ff6b6b;border-radius:6px;background:rgba(255,107,107,0.08);');
          notice.textContent = '\u26a0 This pasted image won\'t appear in the email. Use the image button (\ud83d\uddbc) to insert a hosted URL.';
          img.replaceWith(notice);
        } else {
          img.remove();
        }
        return;
      }
      img.setAttribute('style', 'max-width:100%;height:auto;border-radius:8px;margin:8px 0;display:block;');
      img.removeAttribute('class');
    });

    const inlineStyles: Record<string, string> = {
      'h1': 'color:#81b64c;font-size:24px;font-weight:bold;margin:0 0 12px;line-height:1.3;',
      'h2': 'color:#81b64c;font-size:20px;font-weight:bold;margin:0 0 10px;line-height:1.3;',
      'h3': 'color:#F5F7F6;font-size:17px;font-weight:600;margin:0 0 8px;line-height:1.4;',
      'h4': 'color:#F5F7F6;font-size:15px;font-weight:600;margin:0 0 6px;line-height:1.4;',
      'p': 'color:#F5F7F6;font-size:15px;line-height:1.7;margin:0 0 12px;',
      'ul': 'color:#F5F7F6;font-size:15px;line-height:1.7;margin:0 0 12px;padding-left:20px;',
      'ol': 'color:#F5F7F6;font-size:15px;line-height:1.7;margin:0 0 12px;padding-left:20px;',
      'li': 'color:#F5F7F6;margin-bottom:4px;',
      'strong': 'color:#F5F7F6;font-weight:bold;',
      'b': 'color:#F5F7F6;font-weight:bold;',
      'em': 'color:#F5F7F6;font-style:italic;',
      'i': 'color:#F5F7F6;font-style:italic;',
      'hr': 'border:none;border-top:1px solid #444;margin:16px 0;',
      'blockquote': 'border-left:3px solid #81b64c;padding-left:12px;margin:12px 0;color:#87918E;font-style:italic;',
    };

    Object.entries(inlineStyles).forEach(([tag, style]) => {
      div.querySelectorAll(tag).forEach(el => {
        const existing = el.getAttribute('style') || '';
        if (tag === 'a') return;
        el.setAttribute('style', style + existing);
        el.removeAttribute('class');
      });
    });

    div.querySelectorAll('a').forEach(a => {
      const existing = a.getAttribute('style') || '';
      if (existing.includes('background')) {
        a.setAttribute('style', existing);
      } else {
        a.setAttribute('style', 'color:#81b64c;text-decoration:underline;' + existing);
      }
      a.removeAttribute('class');
    });

    div.querySelectorAll('div,span,section,article,header,footer,main,figure,figcaption').forEach(el => {
      if (!el.getAttribute('style')) {
        el.setAttribute('style', 'color:#F5F7F6;');
      }
      el.removeAttribute('class');
    });

    return div.innerHTML;
  };

  const wrapInEmailTemplate = (bodyHtml: string): string => {
    const sanitized = sanitizeForEmail(bodyHtml);
    return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"><meta name="color-scheme" content="dark"><meta name="supported-color-schemes" content="dark"></head>
<body style="margin:0;padding:0;background-color:#050A0B;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;" bgcolor="#050A0B">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#050A0B" style="background:#050A0B;"><tr><td align="center" style="padding:32px 14px 40px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:580px;">
<tr><td align="center" style="padding:0 0 22px;"><a href="https://chessscout.net" style="text-decoration:none;"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td valign="middle" style="padding-right:10px;"><img src="https://chessscout.net/icons/icon-192.png" width="40" height="40" alt="ChessScout.net" style="display:block;border:0;border-radius:10px;"></td><td valign="middle" style="font-size:22px;font-weight:900;color:#F5F7F6;">ChessScout<span style="color:#81B64C;">.net</span></td></tr></table></a></td></tr>
<tr><td bgcolor="#0D1516" style="background:#0D1516;border:1px solid #1E2829;border-radius:22px;padding:32px 28px;color:#F5F7F6;font-size:15px;line-height:1.7;">
${sanitized}
</td></tr>
<tr><td align="center" style="padding:22px 10px 0;"><div style="font-size:13px;font-weight:800;color:#F5F7F6;margin:0 0 6px;">Play smarter. <span style="color:#81B64C;">Win more.</span></div><div style="font-size:12px;color:#5C6664;"><a href="https://chessscout.net" style="color:#5C6664;">chessscout.net</a></div></td></tr>
</table></td></tr></table>
</body>
</html>`;
  };

  const handleSend = async () => {
    const html = getEditorHtml();
    if (!subject.trim()) {
      setResult({ type: 'error', message: 'Subject is required' });
      return;
    }
    if (!html.trim()) {
      setResult({ type: 'error', message: 'Email body is required' });
      return;
    }
    if (!broadcastAll && recipients.length === 0) {
      setResult({ type: 'error', message: 'Add at least one recipient or select "All Users"' });
      return;
    }

    const hasDataImages = html.includes('src="data:');
    if (hasDataImages) {
      setResult({ type: 'error', message: 'Some images are still uploading. Wait for "Uploading image..." to finish, then try again.' });
      return;
    }

    if (broadcastAll && !confirm('Send this email to ALL users right now? This cannot be undone.')) {
      return;
    }

    setSending(true);
    setResult(null);

    const wrappedHtml = wrapInEmailTemplate(html);

    try {
      let res: Response;
      if (broadcastAll) {
        res = await apiFetch('/api/admin/email/broadcast', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ subject: subject.trim(), html: wrappedHtml, recipientFilter: 'all' }),
        });
      } else if (recipients.length === 1) {
        res = await apiFetch('/api/admin/email/send', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ to: recipients[0], subject: subject.trim(), html: wrappedHtml }),
        });
      } else {
        res = await apiFetch('/api/admin/email/broadcast', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ subject: subject.trim(), html: wrappedHtml, recipientFilter: 'specific', emails: recipients }),
        });
      }

      if (res.status === 413) {
        setResult({ type: 'error', message: 'Email content is too large. Try removing images or shortening the content.' });
      } else {
        let data: any;
        try { data = await res.json(); } catch { data = {}; }
        if (res.ok) {
          const isBulk = broadcastAll || recipients.length > 1;
          if (isBulk) {
            let msg = `Sent to ${data.sent ?? 0} recipient${(data.sent ?? 0) !== 1 ? 's' : ''}`;
            if (data.failed) {
              msg += `, ${data.failed} failed`;
              if (data.failedEmails?.length) {
                msg += ':\n' + data.failedEmails.join('\n');
              }
            }
            setResult({ type: data.failed ? 'error' : 'success', message: msg });
          } else {
            setResult({ type: 'success', message: 'Email sent successfully!' });
          }
        } else {
          setResult({ type: 'error', message: data.error || `Server error (${res.status})` });
        }
      }
    } catch (err: any) {
      setResult({ type: 'error', message: err?.message || 'Network error — check your connection' });
    } finally {
      setSending(false);
    }
  };

  const handleTestEmail = async () => {
    setSending(true);
    setResult(null);
    const html = getEditorHtml();
    const wrappedHtml = html.trim() ? wrapInEmailTemplate(html) : undefined;
    try {
      const res = await apiFetch('/api/admin/email/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          subject: subject.trim() || undefined,
          html: wrappedHtml,
        }),
      });
      if (res.status === 413) {
        setResult({ type: 'error', message: 'Email content is too large. Try removing images or shortening the content.' });
      } else {
        let data: any;
        try { data = await res.json(); } catch { data = {}; }
        if (res.ok) {
          setResult({ type: 'success', message: `Test sent to ${data.sentTo}` });
        } else {
          setResult({ type: 'error', message: data.error || `Server error (${res.status})` });
        }
      }
    } catch (err: any) {
      setResult({ type: 'error', message: err?.message || 'Network error — check your connection' });
    } finally {
      setSending(false);
    }
  };

  const toolbarBtn = (active: boolean = false) =>
    `p-1.5 rounded transition-colors ${active ? 'bg-amber-500/20 text-amber-400' : 'text-muted-foreground hover:text-foreground hover:bg-secondary/50'}`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(0,0,0,0.7)' }}>
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 20 }}
        className="w-full max-w-2xl max-h-[90vh] bg-[#302e2b] border border-amber-500/20 rounded-xl flex flex-col overflow-hidden shadow-2xl"
      >
        <div className="px-5 py-4 border-b border-amber-500/15 bg-amber-500/5 flex items-center justify-between shrink-0">
          <h2 className="text-base font-bold text-amber-400 flex items-center gap-2">
            <Mail className="w-5 h-5" /> Compose Email
          </h2>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowTemplates(v => !v)}
              className={`text-xs px-2.5 py-1.5 rounded transition-colors flex items-center gap-1 ${showTemplates ? 'bg-amber-500/30 text-amber-300' : 'bg-amber-500/20 text-amber-300 hover:bg-amber-500/30'}`}
            >
              <Sparkles className="w-3.5 h-3.5" /> Templates
            </button>
            <button onClick={onClose} className="text-muted-foreground hover:text-foreground transition-colors p-1">
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <AnimatePresence>
          {showTemplates && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="border-b border-amber-500/10 overflow-hidden"
            >
              <div className="p-3 flex gap-2 overflow-x-auto">
                {EMAIL_TEMPLATES.map(tpl => (
                  <button
                    key={tpl.name}
                    onClick={() => applyTemplate(tpl)}
                    className="shrink-0 bg-[#262421] border border-border/30 rounded-xl px-4 py-3 text-left hover:border-amber-500/30 transition-colors"
                  >
                    <p className="text-xs font-bold text-amber-400">{tpl.name}</p>
                    <p className="text-[10px] text-muted-foreground mt-0.5 max-w-[140px] truncate">{tpl.subject}</p>
                  </button>
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <div className="flex-1 overflow-y-auto">
          <div className="p-4 space-y-3">
            <div>
              <label className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider mb-1.5 block">To</label>
              <div className="bg-[#262421] border border-border/40 rounded-xl p-2 min-h-[40px]">
                <div className="flex flex-wrap gap-1.5 mb-1">
                  {broadcastAll && (
                    <span className="inline-flex items-center gap-1 text-xs bg-amber-500/15 text-amber-400 px-2 py-1 rounded-xl font-medium">
                      All Users
                      <button onClick={() => setBroadcastAll(false)} className="hover:text-amber-200 transition-colors">
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  )}
                  {!broadcastAll && recipients.map(email => (
                    <span key={email} className="inline-flex items-center gap-1 text-xs bg-secondary/50 text-foreground px-2 py-1 rounded-xl">
                      {email}
                      <button onClick={() => removeRecipient(email)} className="hover:text-red-400 transition-colors">
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
                {!broadcastAll && (
                  <div className="flex gap-2">
                    <input
                      value={recipientInput}
                      onChange={e => setRecipientInput(e.target.value)}
                      onKeyDown={e => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addRecipient(); } }}
                      placeholder="Type email and press Enter"
                      className="flex-1 bg-transparent text-sm text-foreground placeholder:text-muted-foreground/40 focus:outline-none min-w-[150px]"
                    />
                    <button
                      onClick={() => setBroadcastAll(true)}
                      className="text-[10px] px-2 py-1 rounded bg-amber-500/25 text-amber-300 hover:bg-amber-500/35 hover:text-amber-200 transition-colors whitespace-nowrap"
                    >
                      All Users
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div>
              <label className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider mb-1.5 block">Subject</label>
              <input
                value={subject}
                onChange={e => setSubject(e.target.value)}
                placeholder="Email subject line"
                className="w-full bg-[#262421] border border-border/40 rounded-xl px-3 py-2.5 text-sm text-foreground placeholder:text-muted-foreground/40 focus:outline-none focus:border-amber-500/40"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">Body</label>
                <div className="flex gap-1 p-0.5 bg-[#262421] rounded-xl">
                  <button
                    onClick={() => setMode('compose')}
                    className={`text-[10px] font-bold px-2 py-1 rounded transition-colors ${mode === 'compose' ? 'bg-amber-500/15 text-amber-400' : 'text-muted-foreground'}`}
                  >
                    Compose
                  </button>
                  <button
                    onClick={() => setMode('preview')}
                    className={`text-[10px] font-bold px-2 py-1 rounded transition-colors ${mode === 'preview' ? 'bg-amber-500/15 text-amber-400' : 'text-muted-foreground'}`}
                  >
                    Preview
                  </button>
                </div>
              </div>

              {mode === 'compose' ? (
                <>
                  <div className="flex flex-wrap gap-0.5 bg-[#262421] border border-border/40 border-b-0 rounded-t-lg px-2 py-1.5">
                    <button onClick={() => execCmd('bold')} className={toolbarBtn()} title="Bold">
                      <Bold className="w-4 h-4" />
                    </button>
                    <button onClick={() => execCmd('italic')} className={toolbarBtn()} title="Italic">
                      <Italic className="w-4 h-4" />
                    </button>
                    <div className="w-px h-5 bg-border/30 mx-1 self-center" />
                    <button onClick={() => execCmd('formatBlock', 'h2')} className={toolbarBtn()} title="Heading 1">
                      <Heading1 className="w-4 h-4" />
                    </button>
                    <button onClick={() => execCmd('formatBlock', 'h3')} className={toolbarBtn()} title="Heading 2">
                      <Heading2 className="w-4 h-4" />
                    </button>
                    <button onClick={() => execCmd('formatBlock', 'p')} className={toolbarBtn()} title="Paragraph">
                      <Type className="w-4 h-4" />
                    </button>
                    <div className="w-px h-5 bg-border/30 mx-1 self-center" />
                    <button onClick={() => execCmd('insertUnorderedList')} className={toolbarBtn()} title="Bullet List">
                      <List className="w-4 h-4" />
                    </button>
                    <button onClick={() => execCmd('insertOrderedList')} className={toolbarBtn()} title="Numbered List">
                      <ListOrdered className="w-4 h-4" />
                    </button>
                    <div className="w-px h-5 bg-border/30 mx-1 self-center" />
                    <button onClick={insertLink} className={toolbarBtn()} title="Insert Link">
                      <LinkIcon className="w-4 h-4" />
                    </button>
                    <button onClick={insertImage} className={toolbarBtn()} title="Insert Image">
                      <Image className="w-4 h-4" />
                    </button>
                    <button onClick={insertButton} className={toolbarBtn()} title="Insert CTA Button">
                      <FileText className="w-4 h-4" />
                    </button>
                    <div className="w-px h-5 bg-border/30 mx-1 self-center" />
                    <button onClick={() => execCmd('insertHorizontalRule')} className={toolbarBtn()} title="Horizontal Rule">
                      <Minus className="w-4 h-4" />
                    </button>
                    <button onClick={() => execCmd('undo')} className={toolbarBtn()} title="Undo">
                      <Undo2 className="w-4 h-4" />
                    </button>
                    <button onClick={() => execCmd('redo')} className={toolbarBtn()} title="Redo">
                      <Redo2 className="w-4 h-4" />
                    </button>
                  </div>
                  <div
                    ref={editorRef}
                    contentEditable
                    className="bg-[#262421] border border-border/40 rounded-b-lg px-4 py-3 min-h-[200px] max-h-[350px] overflow-y-auto text-sm text-[#e8e6e3] focus:outline-none focus:border-amber-500/40 [&_h2]:text-lg [&_h2]:font-bold [&_h2]:text-[#81b64c] [&_h2]:mb-2 [&_h3]:text-base [&_h3]:font-bold [&_h3]:text-[#e8e6e3] [&_h3]:mb-1 [&_p]:mb-2 [&_a]:text-[#81b64c] [&_a]:underline [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:mb-2 [&_ol]:list-decimal [&_ol]:pl-5 [&_ol]:mb-2 [&_li]:mb-1 [&_img]:max-w-full [&_img]:rounded-xl [&_img]:my-2 [&_hr]:border-border/30 [&_hr]:my-3"
                    data-placeholder="Start typing your email..."
                    onPaste={(e) => {
                      const items = e.clipboardData.items;
                      for (let i = 0; i < items.length; i++) {
                        if (items[i].type.startsWith('image/')) {
                          e.preventDefault();
                          const file = items[i].getAsFile();
                          if (file) {
                            const placeholderId = `img-upload-${Date.now()}`;
                            document.execCommand('insertHTML', false,
                              `<span id="${placeholderId}" style="display:inline-block;background:#302e2b;color:#9e9b98;padding:8px 14px;border-radius:6px;font-size:13px;margin:4px 0;">Uploading image...</span>`);
                            const reader = new FileReader();
                            reader.onload = async (ev) => {
                              const dataUrl = ev.target?.result as string;
                              try {
                                const res = await apiFetch('/api/admin/email/upload-image', {
                                  method: 'POST',
                                  headers: { 'Content-Type': 'application/json' },
                                  credentials: 'include',
                                  body: JSON.stringify({ dataUrl }),
                                });
                                const data = await res.json();
                                const placeholder = document.getElementById(placeholderId);
                                if (data.success && data.url && placeholder) {
                                  const img = document.createElement('img');
                                  img.src = data.url;
                                  img.style.cssText = 'max-width:100%;height:auto;border-radius:8px;margin:8px 0;';
                                  placeholder.replaceWith(img);
                                } else if (placeholder) {
                                  placeholder.textContent = `Image upload failed: ${data.error || 'Unknown error'}`;
                                  placeholder.style.color = '#ff6b6b';
                                }
                              } catch {
                                const placeholder = document.getElementById(placeholderId);
                                if (placeholder) {
                                  placeholder.textContent = 'Image upload failed — check connection';
                                  placeholder.style.color = '#ff6b6b';
                                }
                              }
                            };
                            reader.readAsDataURL(file);
                          }
                          return;
                        }
                      }
                      const clipHtml = e.clipboardData.getData('text/html');
                      if (clipHtml) {
                        e.preventDefault();
                        const tmp = document.createElement('div');
                        tmp.innerHTML = clipHtml;
                        tmp.querySelectorAll('script,style,link,meta,svg').forEach(el => el.remove());
                        tmp.querySelectorAll('img').forEach(img => {
                          const src = img.getAttribute('src') || '';
                          if (src.startsWith('data:')) {
                            const placeholderId = `img-upload-${Date.now()}-${Math.random().toString(36).slice(2,6)}`;
                            const span = document.createElement('span');
                            span.id = placeholderId;
                            span.setAttribute('style', 'display:inline-block;background:#302e2b;color:#9e9b98;padding:8px 14px;border-radius:6px;font-size:13px;margin:4px 0;');
                            span.textContent = 'Uploading image...';
                            img.replaceWith(span);
                            (async () => {
                              try {
                                const res = await apiFetch('/api/admin/email/upload-image', {
                                  method: 'POST',
                                  headers: { 'Content-Type': 'application/json' },
                                  credentials: 'include',
                                  body: JSON.stringify({ dataUrl: src }),
                                });
                                const data = await res.json();
                                const el = document.getElementById(placeholderId);
                                if (data.success && data.url && el) {
                                  const newImg = document.createElement('img');
                                  newImg.src = data.url;
                                  newImg.style.cssText = 'max-width:100%;height:auto;border-radius:8px;margin:8px 0;';
                                  el.replaceWith(newImg);
                                } else if (el) {
                                  el.textContent = `Image upload failed`;
                                  el.style.color = '#ff6b6b';
                                }
                              } catch {
                                const el = document.getElementById(placeholderId);
                                if (el) {
                                  el.textContent = 'Image upload failed';
                                  el.style.color = '#ff6b6b';
                                }
                              }
                            })();
                          }
                        });
                        tmp.querySelectorAll('*').forEach(el => el.removeAttribute('class'));
                        document.execCommand('insertHTML', false, tmp.innerHTML);
                      }
                    }}
                    suppressContentEditableWarning
                  />
                </>
              ) : (
                <div className="bg-[#262421] border border-border/40 rounded-xl overflow-hidden">
                  <div className="bg-[#1a1917] px-3 py-2 border-b border-border/20">
                    <p className="text-[10px] text-muted-foreground">Email Preview (as recipient will see it)</p>
                  </div>
                  <div style={{ backgroundColor: '#050A0B', padding: '20px' }}>
                    <div style={{ maxWidth: '600px', margin: '0 auto' }}>
                      <div style={{ textAlign: 'center', marginBottom: '16px' }}>
                        <h1 style={{ color: '#F5F7F6', fontSize: '22px', fontWeight: 900, margin: 0 }}>ChessScout<span style={{ color: '#81B64C' }}>.net</span></h1>
                      </div>
                      <div
                        style={{ backgroundColor: '#0D1516', border: '1px solid #1E2829', borderRadius: '22px', padding: '28px', color: '#F5F7F6', fontSize: '15px', lineHeight: '1.7' }}
                        dangerouslySetInnerHTML={{ __html: (() => { const raw = getEditorHtml(); return raw.trim() ? sanitizeForEmail(raw, true) : '<p style="color:#9e9b98;">Your email content will appear here...</p>'; })() }}
                      />
                      <p style={{ color: '#F5F7F6', fontSize: '13px', fontWeight: 800, textAlign: 'center', marginTop: '16px' }}>
                        Play smarter. <span style={{ color: '#81B64C' }}>Win more.</span>
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="px-5 py-4 border-t border-amber-500/15 bg-amber-500/5 shrink-0 space-y-3">
          {result && (
            <div className={`flex items-center gap-2 text-xs font-bold px-3 py-2 rounded-xl ${result.type === 'success' ? 'bg-emerald-500/20 border bg-emerald-500 text-white' : 'bg-red-500/20 border bg-red-500 text-white'}`}>
              {result.type === 'success' ? <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> : <AlertCircle className="w-3.5 h-3.5 shrink-0" />}
              {result.message}
            </div>
          )}
          <div className="flex items-center gap-2">
            <button
              onClick={handleTestEmail}
              disabled={sending}
              className="text-xs px-3 py-2.5 rounded-xl bg-[#262421] border border-border/40 text-muted-foreground hover:text-foreground hover:border-amber-500/30 disabled:opacity-50 transition-colors"
            >
              Send Test to Me
            </button>
            <button
              onClick={handleSend}
              disabled={sending}
              className="flex-1 bg-amber-500/15 text-amber-400 hover:bg-amber-500/25 disabled:opacity-50 text-sm font-bold py-2.5 rounded-xl transition-colors flex items-center justify-center gap-2"
            >
              <Send className="w-4 h-4" />
              {sending ? 'Sending...' : broadcastAll ? 'Send to All Users' : `Send to ${recipients.length} Recipient${recipients.length !== 1 ? 's' : ''}`}
            </button>
          </div>
        </div>
      </motion.div>
    </div>
  );
}


const MARKETING_THEMES = ["Free Trial", "Opponent Scouting", "Game Analysis", "New Feature", "General Promo", "ELO Improvement"];

function MarketingPanel() {
  const [theme, setTheme] = useState(MARKETING_THEMES[0]);
  const [customNote, setCustomNote] = useState('');
  const [loading, setLoading] = useState(false);
  const [posts, setPosts] = useState<Array<{ platform: string; title?: string; content: string }>>([]);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const [error, setError] = useState('');

  const generate = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch('/api/admin/marketing/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ theme, customNote: customNote.trim() || undefined }),
      });
      const data = await res.json();
      if (!res.ok) { setError(data.error || 'Generation failed'); return; }
      if (data.posts && Array.isArray(data.posts)) setPosts(data.posts);
      else setError('Unexpected response format');
    } catch { setError('Network error — could not reach server'); }
    finally { setLoading(false); }
  };

  const copyToClipboard = (text: string, idx: number) => {
    navigator.clipboard.writeText(text);
    setCopiedIdx(idx);
    setTimeout(() => setCopiedIdx(null), 2000);
  };

  const platformIcon = (p: string) => {
    if (p.includes('Twitter')) return '𝕏';
    if (p.includes('Reddit')) return '🟠';
    if (p.includes('Facebook')) return '📘';
    if (p.includes('Instagram')) return '📸';
    if (p.includes('Discord')) return '💬';
    return '📝';
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="rounded-xl border border-border/40 bg-card overflow-hidden"
    >
      <div className="px-5 py-3 border-b border-border/30 bg-purple-500/5">
        <h3 className="text-sm font-bold text-purple-400 flex items-center gap-2">
          <Megaphone className="w-4 h-4" /> Marketing Copy Generator
        </h3>
      </div>
      <div className="p-4 space-y-3">
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <select
              value={theme}
              onChange={e => setTheme(e.target.value)}
              className="w-full appearance-none bg-background border border-border/40 rounded-xl px-3 py-2 text-sm text-foreground pr-8 focus:outline-none focus:border-purple-500/40"
            >
              {MARKETING_THEMES.map(t => <option key={t} value={t}>{t}</option>)}
            </select>
            <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
          </div>
          <button
            onClick={generate}
            disabled={loading}
            className="flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-purple-500/15 border bg-purple-500 text-white text-xs font-bold hover:bg-purple-500/25 transition-colors disabled:opacity-50 shrink-0"
          >
            {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            {loading ? 'Generating...' : 'Generate Ads'}
          </button>
        </div>
        <input
          type="text"
          value={customNote}
          onChange={e => setCustomNote(e.target.value)}
          placeholder="Optional: custom note or specific angle..."
          className="w-full bg-background border border-border/30 rounded-xl px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground/50 focus:outline-none focus:border-purple-500/30"
        />

        {error && (
          <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-red-500/20 border bg-red-500 text-white text-xs font-bold">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            {error}
          </div>
        )}

        {posts.length > 0 && (
          <div className="space-y-2 mt-2">
            {posts.map((post, i) => {
              const fullText = post.title ? `${post.title}\n\n${post.content}` : post.content;
              return (
                <div key={i} className="rounded-xl border border-border/30 overflow-hidden">
                  <div className="flex items-center justify-between px-3 py-2 bg-background/50 border-b border-border/20">
                    <div className="flex items-center gap-2">
                      <span className="text-sm">{platformIcon(post.platform)}</span>
                      <span className="text-xs font-bold text-foreground">{post.platform}</span>
                      <span className="text-[10px] text-muted-foreground/60">{fullText.length} chars</span>
                    </div>
                    <button
                      onClick={() => copyToClipboard(fullText, i)}
                      className="flex items-center gap-1 px-2 py-1 rounded text-[10px] font-medium transition-colors hover:bg-purple-500/10 text-purple-400"
                    >
                      {copiedIdx === i ? <><Check className="w-3 h-3" /> Copied!</> : <><Copy className="w-3 h-3" /> Copy</>}
                    </button>
                  </div>
                  <div className="px-3 py-2.5">
                    {post.title && (
                      <p className="text-xs font-bold text-foreground mb-1">{post.title}</p>
                    )}
                    <p className="text-xs text-muted-foreground whitespace-pre-wrap leading-relaxed">{post.content}</p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </motion.div>
  );
}

const OUTREACH_STATUS_COLORS: Record<string, string> = {
  new: '#9e9b98',
  drafted: '#e8c830',
  posted: CHESSCOM_GREEN,
  skipped: '#6b6864',
};

interface OutreachLead {
  id: string;
  platform: string;
  sourceUrl: string | null;
  context: string;
  draftContent: string | null;
  status: string;
  notes: string | null;
  createdAt: string;
}

interface RedditCandidate {
  title: string;
  selftext: string;
  permalink: string;
  author: string;
  subreddit: string;
  createdUtc: number;
  numComments: number;
}

function OutreachStudio() {
  const [leads, setLeads] = useState<OutreachLead[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAddForm, setShowAddForm] = useState(false);
  const [newPlatform, setNewPlatform] = useState('reddit');
  const [newUrl, setNewUrl] = useState('');
  const [newContext, setNewContext] = useState('');
  const [generatingId, setGeneratingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [filter, setFilter] = useState<string>('all');
  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState('why do I keep losing');
  const [searchSubreddit, setSearchSubreddit] = useState('chess');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<RedditCandidate[]>([]);
  const [searchError, setSearchError] = useState('');
  const [addedUrls, setAddedUrls] = useState<Set<string>>(new Set());

  const loadLeads = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/admin/outreach/leads', { credentials: 'include' });
      const data = await res.json();
      if (res.ok && Array.isArray(data.leads)) setLeads(data.leads);
    } catch { /* leave leads as-is on failure */ }
    setLoading(false);
  }, []);

  useEffect(() => { loadLeads(); }, [loadLeads]);

  const addLead = async () => {
    if (!newContext.trim()) return;
    try {
      const res = await apiFetch('/api/admin/outreach/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ platform: newPlatform, sourceUrl: newUrl.trim() || undefined, context: newContext.trim() }),
      });
      if (res.ok) {
        setNewUrl('');
        setNewContext('');
        setShowAddForm(false);
        loadLeads();
      }
    } catch { /* form stays populated so the admin can retry */ }
  };

  const searchReddit = async () => {
    if (!searchQuery.trim()) return;
    setSearching(true);
    setSearchError('');
    setSearchResults([]);
    try {
      const params = new URLSearchParams({ query: searchQuery.trim(), subreddit: searchSubreddit.trim() || 'chess' });
      const res = await apiFetch(`/api/admin/outreach/search-reddit?${params}`, { credentials: 'include' });
      const data = await res.json();
      if (res.ok && Array.isArray(data.candidates)) {
        setSearchResults(data.candidates);
        if (data.candidates.length === 0) setSearchError('No matching posts found — try a different search term or subreddit.');
      } else {
        setSearchError(data.error || 'Search failed');
      }
    } catch {
      setSearchError('Search failed — network error');
    }
    setSearching(false);
  };

  const addCandidateAsLead = async (candidate: RedditCandidate) => {
    try {
      const res = await apiFetch('/api/admin/outreach/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          platform: 'reddit',
          sourceUrl: candidate.permalink,
          context: candidate.selftext ? `${candidate.title}\n\n${candidate.selftext}` : candidate.title,
        }),
      });
      if (res.ok) {
        setAddedUrls((prev) => new Set(prev).add(candidate.permalink));
        loadLeads();
      }
    } catch { /* candidate stays in results, admin can retry */ }
  };

  const generateDraft = async (id: string) => {
    setGeneratingId(id);
    try {
      const res = await apiFetch(`/api/admin/outreach/leads/${id}/generate-draft`, {
        method: 'POST',
        credentials: 'include',
      });
      const data = await res.json();
      if (res.ok && data.lead) {
        setLeads((prev) => prev.map((l) => (l.id === id ? data.lead : l)));
      }
    } catch { /* leave lead as-is, admin can retry */ }
    setGeneratingId(null);
  };

  const updateStatus = async (id: string, status: string) => {
    setLeads((prev) => prev.map((l) => (l.id === id ? { ...l, status } : l)));
    try {
      await apiFetch(`/api/admin/outreach/leads/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ status }),
      });
    } catch { /* optimistic update already applied; a refresh will resync */ }
  };

  const deleteLead = async (id: string) => {
    setLeads((prev) => prev.filter((l) => l.id !== id));
    try {
      await apiFetch(`/api/admin/outreach/leads/${id}`, { method: 'DELETE', credentials: 'include' });
    } catch { /* optimistic removal already applied */ }
  };

  const copyDraft = (id: string, text: string) => {
    navigator.clipboard.writeText(text).then(() => {
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    }).catch(() => {});
  };

  const filteredLeads = filter === 'all' ? leads : leads.filter((l) => l.status === filter);

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      className="rounded-2xl p-5"
      style={{ background: BG_CARD, border: `1px solid rgba(255,255,255,0.08)` }}
    >
      <div className="flex items-center justify-between mb-1">
        <h2 className="text-lg font-bold flex items-center gap-2" style={{ color: TEXT_LIGHT }}>
          <Send className="w-5 h-5" style={{ color: CHESSCOM_GREEN }} />
          Outreach Studio
        </h2>
        <div className="flex gap-2">
          <button
            onClick={() => setShowSearch((v) => !v)}
            className="px-3 py-1.5 rounded-lg text-xs font-bold"
            style={{ background: 'rgba(255,255,255,0.06)', color: TEXT_LIGHT, border: '1px solid rgba(255,255,255,0.1)' }}
          >
            {showSearch ? 'Hide search' : '🔍 Search Reddit'}
          </button>
          <button
            onClick={() => setShowAddForm((v) => !v)}
            className="px-3 py-1.5 rounded-lg text-xs font-bold"
            style={{ background: CHESSCOM_GREEN, color: '#000' }}
          >
            {showAddForm ? 'Cancel' : '+ Add lead'}
          </button>
        </div>
      </div>
      <p className="text-xs mb-4" style={{ color: TEXT_MUTED }}>
        Paste a real thread, tweet, or message where someone's asking a question your product actually answers. Generate a tailored reply, review it, copy it, and post it yourself — nothing here posts anything automatically.
      </p>

      {showSearch && (
        <div className="mb-5 p-4 rounded-xl" style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)' }}>
          <p className="text-xs mb-3" style={{ color: TEXT_MUTED }}>
            Read-only search of Reddit's public posts — nothing gets added to your queue until you click "Add as lead" on a specific result.
          </p>
          <div className="flex flex-col sm:flex-row gap-2 mb-3">
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') searchReddit(); }}
              placeholder="Search terms, e.g. 'why do I keep losing'"
              className="flex-1 px-3 py-2 rounded-lg text-sm"
              style={{ background: 'rgba(0,0,0,0.25)', color: TEXT_LIGHT, border: '1px solid rgba(255,255,255,0.1)' }}
            />
            <div className="flex gap-2">
              <input
                value={searchSubreddit}
                onChange={(e) => setSearchSubreddit(e.target.value)}
                placeholder="subreddit"
                className="w-32 px-3 py-2 rounded-lg text-sm"
                style={{ background: 'rgba(0,0,0,0.25)', color: TEXT_LIGHT, border: '1px solid rgba(255,255,255,0.1)' }}
              />
              <button
                onClick={searchReddit}
                disabled={searching || !searchQuery.trim()}
                className="px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-1.5 disabled:opacity-40 shrink-0"
                style={{ background: CHESSCOM_GREEN, color: '#000' }}
              >
                {searching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                Search
              </button>
            </div>
          </div>

          {searchError && <p className="text-xs mb-2" style={{ color: '#e88930' }}>{searchError}</p>}

          {searchResults.length > 0 && (
            <div className="space-y-2 mt-3">
              {searchResults.map((c) => {
                const alreadyAdded = addedUrls.has(c.permalink);
                return (
                  <div key={c.permalink} className="p-3 rounded-lg" style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.05)' }}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold" style={{ color: TEXT_LIGHT }}>{c.title}</p>
                        <p className="text-[11px] mt-0.5" style={{ color: TEXT_MUTED }}>
                          r/{c.subreddit} · u/{c.author} · {c.numComments} comments
                        </p>
                        {c.selftext && (
                          <p className="text-xs mt-1.5 line-clamp-2" style={{ color: TEXT_MUTED }}>{c.selftext}</p>
                        )}
                      </div>
                      <button
                        onClick={() => addCandidateAsLead(c)}
                        disabled={alreadyAdded}
                        className="px-3 py-1.5 rounded-lg text-xs font-bold shrink-0 disabled:opacity-50"
                        style={{ background: alreadyAdded ? 'rgba(255,255,255,0.06)' : `${CHESSCOM_GREEN}18`, color: alreadyAdded ? TEXT_MUTED : CHESSCOM_GREEN }}
                      >
                        {alreadyAdded ? 'Added ✓' : '+ Add as lead'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {showAddForm && (
        <div className="mb-5 p-4 rounded-xl space-y-3" style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)' }}>
          <select
            value={newPlatform}
            onChange={(e) => setNewPlatform(e.target.value)}
            className="w-full px-3 py-2 rounded-lg text-sm"
            style={{ background: 'rgba(0,0,0,0.25)', color: TEXT_LIGHT, border: '1px solid rgba(255,255,255,0.1)' }}
          >
            <option value="reddit">Reddit</option>
            <option value="twitter">Twitter/X</option>
            <option value="discord">Discord</option>
            <option value="forum">Forum</option>
            <option value="other">Other</option>
          </select>
          <input
            value={newUrl}
            onChange={(e) => setNewUrl(e.target.value)}
            placeholder="Link to the post (optional)"
            className="w-full px-3 py-2 rounded-lg text-sm"
            style={{ background: 'rgba(0,0,0,0.25)', color: TEXT_LIGHT, border: '1px solid rgba(255,255,255,0.1)' }}
          />
          <textarea
            value={newContext}
            onChange={(e) => setNewContext(e.target.value)}
            placeholder="Paste what they actually said/asked, verbatim..."
            rows={4}
            className="w-full px-3 py-2 rounded-lg text-sm resize-none"
            style={{ background: 'rgba(0,0,0,0.25)', color: TEXT_LIGHT, border: '1px solid rgba(255,255,255,0.1)' }}
          />
          <button
            onClick={addLead}
            disabled={!newContext.trim()}
            className="px-4 py-2 rounded-lg text-sm font-bold disabled:opacity-40"
            style={{ background: CHESSCOM_GREEN, color: '#000' }}
          >
            Add to queue
          </button>
        </div>
      )}

      <div className="flex gap-1.5 mb-3">
        {['all', 'new', 'drafted', 'posted', 'skipped'].map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className="px-2.5 py-1 rounded-md text-[11px] font-bold capitalize"
            style={filter === f
              ? { background: CHESSCOM_GREEN, color: '#000' }
              : { background: 'rgba(255,255,255,0.05)', color: TEXT_MUTED }}
          >
            {f}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="py-8 text-center"><Loader2 className="w-5 h-5 animate-spin mx-auto" style={{ color: TEXT_MUTED }} /></div>
      ) : filteredLeads.length === 0 ? (
        <p className="text-sm py-6 text-center" style={{ color: TEXT_MUTED }}>No leads {filter !== 'all' ? `with status "${filter}"` : 'yet'}.</p>
      ) : (
        <div className="space-y-3">
          {filteredLeads.map((lead) => (
            <div key={lead.id} className="p-3.5 rounded-xl" style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.06)' }}>
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full" style={{ background: 'rgba(255,255,255,0.06)', color: TEXT_MUTED }}>{lead.platform}</span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full" style={{ background: `${OUTREACH_STATUS_COLORS[lead.status]}18`, color: OUTREACH_STATUS_COLORS[lead.status] }}>{lead.status}</span>
                  {lead.sourceUrl && (
                    <a href={lead.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-[10px] underline" style={{ color: TEXT_MUTED }}>source ↗</a>
                  )}
                </div>
                <button onClick={() => deleteLead(lead.id)} className="p-1 rounded hover:bg-white/5" style={{ color: TEXT_MUTED }}>
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
              <p className="text-xs mb-3" style={{ color: TEXT_MUTED }}>{lead.context}</p>

              {lead.draftContent && (
                <div className="p-3 rounded-lg mb-3" style={{ background: 'rgba(129,182,76,0.06)', border: '1px solid rgba(129,182,76,0.15)' }}>
                  <p className="text-sm whitespace-pre-wrap" style={{ color: TEXT_LIGHT }}>{lead.draftContent}</p>
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                <button
                  onClick={() => generateDraft(lead.id)}
                  disabled={generatingId === lead.id}
                  className="px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
                  style={{ background: 'rgba(255,255,255,0.06)', color: TEXT_LIGHT, border: '1px solid rgba(255,255,255,0.1)' }}
                >
                  {generatingId === lead.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
                  {lead.draftContent ? 'Regenerate draft' : 'Generate draft'}
                </button>
                {lead.draftContent && (
                  <button
                    onClick={() => copyDraft(lead.id, lead.draftContent!)}
                    className="px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5"
                    style={{ background: 'rgba(255,255,255,0.06)', color: TEXT_LIGHT, border: '1px solid rgba(255,255,255,0.1)' }}
                  >
                    <Copy className="w-3 h-3" /> {copiedId === lead.id ? 'Copied!' : 'Copy'}
                  </button>
                )}
                {lead.status !== 'posted' && (
                  <button onClick={() => updateStatus(lead.id, 'posted')} className="px-3 py-1.5 rounded-lg text-xs font-bold" style={{ background: `${CHESSCOM_GREEN}18`, color: CHESSCOM_GREEN }}>
                    Mark posted
                  </button>
                )}
                {lead.status !== 'skipped' && (
                  <button onClick={() => updateStatus(lead.id, 'skipped')} className="px-3 py-1.5 rounded-lg text-xs font-bold" style={{ color: TEXT_MUTED }}>
                    Skip
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </motion.div>
  );
}

interface SeoArticle {
  id: string;
  slug: string;
  title: string;
  targetKeyword: string;
  metaDescription: string;
  published: boolean;
  createdAt: string;
}

function SeoArticlesPanel() {
  const [articles, setArticles] = useState<SeoArticle[]>([]);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [generateMsg, setGenerateMsg] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const loadArticles = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/admin/seo-articles', { credentials: 'include' });
      const data = await res.json();
      if (res.ok && Array.isArray(data.articles)) setArticles(data.articles);
    } catch { /* leave articles as-is on failure */ }
    setLoading(false);
  }, []);

  useEffect(() => { loadArticles(); }, [loadArticles]);

  // IndexNow (Bing and others): last full submission + a manual "submit now".
  const [indexNow, setIndexNow] = useState<{ lastFullAt: string | null; lastCount: number | null } | null>(null);
  const [indexNowBusy, setIndexNowBusy] = useState(false);
  const [indexNowMsg, setIndexNowMsg] = useState('');
  const loadIndexNow = useCallback(async () => {
    try {
      const res = await apiFetch('/api/admin/indexnow/status', { credentials: 'include' });
      if (res.ok) setIndexNow(await res.json());
    } catch { /* ignore */ }
  }, []);
  useEffect(() => { loadIndexNow(); }, [loadIndexNow]);
  const submitIndexNow = async () => {
    setIndexNowBusy(true);
    setIndexNowMsg('');
    try {
      const res = await apiFetch('/api/admin/indexnow/submit-all', { method: 'POST', credentials: 'include' });
      const d = await res.json();
      if (res.ok && d.submitted) setIndexNowMsg(`Submitted ${d.submitted} pages to Bing (IndexNow)${d.status === 202 ? ', key check pending' : ''}.`);
      else setIndexNowMsg(d.skipped ? `Not sent: ${d.skipped}` : `IndexNow rejected the request${d.status ? ` (HTTP ${d.status})` : ''}.`);
      loadIndexNow();
    } catch {
      setIndexNowMsg('Submission failed — network error');
    }
    setIndexNowBusy(false);
  };

  const generateNow = async () => {
    setGenerating(true);
    setGenerateMsg('');
    try {
      const res = await apiFetch('/api/admin/seo-articles/generate', { method: 'POST', credentials: 'include' });
      const data = await res.json();
      if (res.ok && data.published) {
        setGenerateMsg(`Published: ${data.slug}`);
        loadArticles();
      } else {
        setGenerateMsg(data.reason || 'Nothing generated');
      }
    } catch {
      setGenerateMsg('Generation failed — network error');
    }
    setGenerating(false);
  };

  const togglePublished = async (id: string, published: boolean) => {
    setArticles((prev) => prev.map((a) => (a.id === id ? { ...a, published } : a)));
    try {
      await apiFetch(`/api/admin/seo-articles/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ published }),
      });
    } catch { /* optimistic update already applied */ }
  };

  const deleteArticle = async (id: string) => {
    setArticles((prev) => prev.filter((a) => a.id !== id));
    try {
      await apiFetch(`/api/admin/seo-articles/${id}`, { method: 'DELETE', credentials: 'include' });
    } catch { /* optimistic removal already applied */ }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      className="rounded-2xl p-5"
      style={{ background: BG_CARD, border: `1px solid rgba(255,255,255,0.08)` }}
    >
      <div className="flex items-center justify-between mb-1">
        <h2 className="text-lg font-bold flex items-center gap-2" style={{ color: TEXT_LIGHT }}>
          <FileText className="w-5 h-5" style={{ color: CHESSCOM_GREEN }} />
          SEO Articles
        </h2>
        <button
          onClick={generateNow}
          disabled={generating}
          className="px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
          style={{ background: CHESSCOM_GREEN, color: '#000' }}
        >
          {generating ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
          Generate now
        </button>
      </div>
      <p className="text-xs mb-4" style={{ color: TEXT_MUTED }}>
        Runs automatically once a week from a curated keyword queue. Use "Generate now" to publish the next one immediately instead of waiting.
      </p>
      {generateMsg && (
        <p className="text-xs mb-3 px-3 py-2 rounded-lg" style={{ background: 'rgba(129,182,76,0.08)', color: CHESSCOM_GREEN }}>{generateMsg}</p>
      )}

      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl px-3.5 py-3" style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)' }}>
        <div className="min-w-0">
          <p className="text-sm font-semibold" style={{ color: TEXT_LIGHT }}>Bing IndexNow</p>
          <p className="text-[11px]" style={{ color: TEXT_MUTED }}>
            New articles and refreshed player pages are sent automatically; every public page is re-sent weekly.
            {indexNow?.lastFullAt ? ` Last full submission: ${new Date(indexNow.lastFullAt).toLocaleString()} (${indexNow.lastCount ?? 0} pages).` : ' No full submission yet.'}
          </p>
          {indexNowMsg && <p className="text-[11px] mt-1 font-semibold" style={{ color: TEXT_LIGHT }}>{indexNowMsg}</p>}
        </div>
        <button
          onClick={submitIndexNow}
          disabled={indexNowBusy}
          className="px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
          style={{ background: 'rgba(255,255,255,0.08)', color: TEXT_LIGHT, border: '1px solid rgba(255,255,255,0.12)' }}
        >
          {indexNowBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
          Submit all now
        </button>
      </div>

      {loading ? (
        <div className="py-8 text-center"><Loader2 className="w-5 h-5 animate-spin mx-auto" style={{ color: TEXT_MUTED }} /></div>
      ) : articles.length === 0 ? (
        <p className="text-sm py-6 text-center" style={{ color: TEXT_MUTED }}>No articles generated yet.</p>
      ) : (
        <div className="space-y-2">
          {articles.map((a) => (
            <div key={a.id} className="p-3.5 rounded-xl" style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.06)' }}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1 cursor-pointer" onClick={() => setExpandedId(expandedId === a.id ? null : a.id)}>
                  <p className="text-sm font-semibold truncate" style={{ color: TEXT_LIGHT }}>{a.title}</p>
                  <p className="text-[11px] mt-0.5" style={{ color: TEXT_MUTED }}>targeting: "{a.targetKeyword}"</p>
                </div>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0" style={{
                  background: a.published ? `${CHESSCOM_GREEN}18` : 'rgba(255,255,255,0.06)',
                  color: a.published ? CHESSCOM_GREEN : TEXT_MUTED,
                }}>
                  {a.published ? 'Live' : 'Unpublished'}
                </span>
              </div>
              {expandedId === a.id && (
                <p className="text-xs mt-2 pt-2" style={{ color: TEXT_MUTED, borderTop: '1px solid rgba(255,255,255,0.06)' }}>{a.metaDescription}</p>
              )}
              <div className="flex flex-wrap gap-2 mt-3">
                <a
                  href={`/learn/${a.slug}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1.5 rounded-lg text-xs font-bold"
                  style={{ background: 'rgba(255,255,255,0.06)', color: TEXT_LIGHT, border: '1px solid rgba(255,255,255,0.1)' }}
                >
                  View live ↗
                </a>
                <button
                  onClick={() => togglePublished(a.id, !a.published)}
                  className="px-3 py-1.5 rounded-lg text-xs font-bold"
                  style={{ color: TEXT_MUTED, border: '1px solid rgba(255,255,255,0.1)' }}
                >
                  {a.published ? 'Unpublish' : 'Republish'}
                </button>
                <button onClick={() => deleteArticle(a.id)} className="p-1.5 rounded-lg hover:bg-white/5" style={{ color: TEXT_MUTED }}>
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </motion.div>
  );
}

function FacebookAutoPostPanel() {
  const [posting, setPosting] = useState(false);
  const [postMsg, setPostMsg] = useState('');

  const postNow = async () => {
    setPosting(true);
    setPostMsg('');
    try {
      const res = await apiFetch('/api/admin/facebook/post-now', { method: 'POST', credentials: 'include' });
      const data = await res.json();
      if (res.ok && data.posted) {
        setPostMsg(`Posted a ${data.type}.`);
      } else {
        setPostMsg(data.reason || data.error || 'Nothing posted');
      }
    } catch {
      setPostMsg('Post failed \u2014 network error');
    }
    setPosting(false);
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      className="rounded-2xl p-5"
      style={{ background: BG_CARD, border: `1px solid rgba(255,255,255,0.08)` }}
    >
      <div className="flex items-center justify-between mb-1">
        <h2 className="text-lg font-bold flex items-center gap-2" style={{ color: TEXT_LIGHT }}>
          <span>\ud83d\udcd8</span> Facebook Auto-Post
        </h2>
        <button
          onClick={postNow}
          disabled={posting}
          className="px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
          style={{ background: CHESSCOM_GREEN, color: '#000' }}
        >
          {posting ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
          Post now
        </button>
      </div>
      <p className="text-xs mb-3" style={{ color: TEXT_MUTED }}>
        Runs automatically Mon/Wed/Fri at 2pm \u2014 mostly mate-in-2/3 puzzles from the curated set, occasionally promoting a published article. Requires FACEBOOK_PAGE_ID and FACEBOOK_PAGE_ACCESS_TOKEN to be set.
      </p>
      {postMsg && (
        <p className="text-xs px-3 py-2 rounded-lg" style={{ background: 'rgba(129,182,76,0.08)', color: CHESSCOM_GREEN }}>{postMsg}</p>
      )}
    </motion.div>
  );
}
