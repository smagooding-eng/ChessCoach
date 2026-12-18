// "Badges from this game" on a game-over screen: the opening and tactics the member earned
// in the game (each badge only once ever). source = live:<gameId> or bot:<gameKey>.
import { useEffect, useState } from 'react';
import { Link } from 'wouter';
import { motion } from 'framer-motion';
import { apiFetch } from '@/lib/api';
import { AppIcon } from '@/components/AppIcon';
import { fe, checkBadgesSoon } from '@/lib/featureEvents';
import type { BadgeItem } from './BadgeWatcher';
import { kindLabel } from './BadgeWatcher';

export function GameBadges({ source, className = '', max = 4 }: { source: string | null; className?: string; max?: number }) {
  const [list, setList] = useState<BadgeItem[] | null>(null);
  useEffect(() => {
    if (!source) return;
    let off = false, tries = 0;
    // the server saves them a moment after the game ends: ask a few times
    const ask = async () => {
      tries++;
      try {
        const r = await apiFetch(`/api/me/badges/game?source=${encodeURIComponent(source)}`, { credentials: 'include' });
        const d = r.ok ? await r.json() as { badges?: BadgeItem[] } : { badges: [] };
        if (off) return;
        if (d.badges?.length) { setList(d.badges); fe('badges', 'game_list_shown', String(d.badges.length)); checkBadgesSoon(); return; }
      } catch { /* try again */ }
      if (!off && tries < 5) window.setTimeout(ask, 1500); else if (!off) { setList([]); checkBadgesSoon(); }
    };
    const t = window.setTimeout(ask, 900);
    return () => { off = true; window.clearTimeout(t); };
  }, [source]);
  if (!list?.length) return null;
  return (
    <div className={`rounded-[16px] p-3 text-left ${className}`} style={{ background: '#182123', border: '1px solid rgba(242,193,78,.35)', color: '#F5F7F6' }}>
      <div className="mb-2 flex items-center justify-between">
        <b className="text-[14px] font-black">Badges from this game</b>
        <Link href="/progress#badges" className="text-[12px] font-bold" style={{ color: '#81B64C' }}>All badges</Link>
      </div>
      <div className="space-y-1.5">
        {list.slice(0, max).map((b, i) => (
          <motion.div key={b.id} initial={{ opacity: 0, x: -10, scale: 0.96 }} animate={{ opacity: 1, x: 0, scale: 1 }} transition={{ delay: 0.15 + i * 0.12 }}
            className="flex items-center gap-2.5 rounded-[12px] px-2.5 py-2" style={{ background: '#212B2D' }}>
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full" style={{ background: '#141B1C', boxShadow: '0 0 0 2px #E8B447' }}><AppIcon name={b.icon} size={24} /></span>
            <span className="min-w-0 flex-1">
              <b className="block truncate text-[13.5px]">{b.name}</b>
              <span className="block truncate text-[11.5px]" style={{ color: '#9AA5A3' }}>{kindLabel(b.kind)} · {b.desc}</span>
            </span>
          </motion.div>
        ))}
        {list.length > max && <Link href="/progress#badges" className="block pt-0.5 text-center text-[12px] font-bold" style={{ color: '#81B64C' }}>+{list.length - max} more</Link>}
      </div>
    </div>
  );
}
