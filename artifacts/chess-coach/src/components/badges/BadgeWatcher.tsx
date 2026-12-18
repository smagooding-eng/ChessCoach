// When a member earns a badge, it pops up on the screen (one at a time), then sits in their
// badge list on Progress. Game badges are shown on the game-over screen instead (GameBadges).
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { motion, AnimatePresence } from 'framer-motion';
import { X } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useUser } from '@/hooks/use-user';
import { AppIcon } from '@/components/AppIcon';
import { fe } from '@/lib/featureEvents';

export type BadgeItem = { id: string; name: string; desc: string; icon: string; kind: string };

export const kindLabel = (k: string) => (k === 'opening' ? 'Opening badge' : k === 'tactic' ? 'Tactic badge' : 'Badge earned');

export function BadgeCard({ b, onClose, onOpen }: { b: BadgeItem; onClose: () => void; onOpen: () => void }) {
  return (
    <div className="pointer-events-auto relative w-full max-w-[380px] overflow-hidden rounded-[20px] p-4 text-center"
      style={{ background: '#182123', border: '1px solid rgba(242,193,78,.45)', boxShadow: '0 24px 60px -18px rgba(0,0,0,.85)', color: '#F5F7F6' }}>
      <button onClick={onClose} aria-label="Close" className="absolute right-2.5 top-2.5 grid h-8 w-8 place-items-center rounded-full hover:bg-white/5" style={{ color: '#9AA5A3' }}><X size={17} /></button>
      <motion.div initial={{ scale: 0.4, rotate: -12 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 260, damping: 14 }}
        className="mx-auto grid h-[78px] w-[78px] place-items-center rounded-full" style={{ background: 'radial-gradient(circle at 35% 30%, #2A3436, #141B1C)', boxShadow: '0 0 0 3px #E8B447, 0 0 28px rgba(232,180,71,.45)' }}>
        <AppIcon name={b.icon} size={46} />
      </motion.div>
      <p className="mt-3 text-[11px] font-black uppercase tracking-[.16em]" style={{ color: '#E8B447' }}>{kindLabel(b.kind)}</p>
      <b className="mt-0.5 block text-[20px] font-black leading-tight">{b.name}</b>
      <p className="mt-1 text-[13.5px]" style={{ color: '#B5BFBD' }}>{b.desc}</p>
      <Link href="/progress#badges" onClick={onOpen} className="mt-3.5 inline-block rounded-[12px] px-5 py-2.5 text-[14px] font-extrabold text-white" style={{ background: '#81B64C' }}>See your badges</Link>
    </div>
  );
}

const QUIET = /^\/(welcome|setup|live\/|practice|play-now|path\/step|puzzles(\?|$)|daily(\/|$|\?)|sprint|studio)/;

export function BadgeWatcher() {
  const { authUser } = useUser();
  const [location] = useLocation();
  const [queue, setQueue] = useState<BadgeItem[]>([]);
  const last = useRef(0);
  const busy = useRef(false);

  const check = useCallback(async (force = false) => {
    if (!authUser || busy.current) return;
    if (!force && Date.now() - last.current < 60_000) return;
    last.current = Date.now(); busy.current = true;
    try {
      const r = await apiFetch('/api/me/badges/unseen', { credentials: 'include' });
      const d = r.ok ? await r.json() as { badges?: BadgeItem[] } : { badges: [] };
      const got = d.badges ?? [];
      if (got.length) {
        setQueue((q) => [...q, ...got.filter((b) => !q.some((x) => x.id === b.id))]);
        void apiFetch('/api/me/badges/seen', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: got.map((b) => b.id) }) }).catch(() => {});
      }
    } catch { /* next time */ } finally { busy.current = false; }
  }, [authUser]);

  useEffect(() => { const t = window.setTimeout(() => void check(), 4000); return () => window.clearTimeout(t); }, [check, location]);
  useEffect(() => {
    const onCheck = () => { window.setTimeout(() => void check(true), 2500); };
    window.addEventListener('cs:badges-check', onCheck);
    const i = window.setInterval(() => void check(), 3 * 60_000);
    return () => { window.removeEventListener('cs:badges-check', onCheck); window.clearInterval(i); };
  }, [check]);

  const cur = !QUIET.test(location) ? queue[0] : undefined;
  useEffect(() => { if (cur) fe('badges', 'popup_shown', cur.id); }, [cur]);
  const next = () => setQueue((q) => q.slice(1));
  return (
    <AnimatePresence>
      {cur && (
        <motion.div key={cur.id} className="fixed inset-0 z-[120] flex items-center justify-center px-5" style={{ background: 'rgba(3,7,8,.55)' }}
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={next}>
          <motion.div initial={{ y: 24, scale: 0.94 }} animate={{ y: 0, scale: 1 }} exit={{ y: 12, opacity: 0 }} onClick={(e) => e.stopPropagation()} className="w-full max-w-[380px]">
            <BadgeCard b={cur} onClose={next} onOpen={() => { fe('badges', 'popup_open', cur.id); setQueue([]); }} />
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
