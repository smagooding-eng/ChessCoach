// One-time note for members who joined before the December update: what changed, with a
// way straight into the Learn Path. Shown once per member (any device), never during setup
// or a game. Server: GET /me/whats-new; "shown" is recorded as a feature event.
import { useEffect, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Zap } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useUser } from '@/hooks/use-user';
import { AppIcon } from '@/components/AppIcon';
import { fe } from '@/lib/featureEvents';

const ITEMS: [string, string, string][] = [
  ['trail', 'Learn Path', 'Ten levels from Pawn to Emerald King: lessons, puzzles, openings and a bot to beat at each.'],
  ['analysis', 'Faster reviews', 'A new, more powerful engine server. Your reviews start right away.'],
  ['skill-map', 'Skill Map & Report card', 'See your openings, tactics and endgames grow week by week.'],
  ['badge', 'Badges', 'Earn badges for openings you play and tactics you pull off in your games.'],
];
const OK = /^\/($|games$|progress|play$|puzzles\/hub|analysis$|openings$|tactics$)/;
const KEY = 'cs_whats_new_dec26';

export function WhatsNew() {
  const { authUser } = useUser();
  const [location] = useLocation();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!authUser || !OK.test(location)) return;
    try { if (localStorage.getItem(KEY)) return; } catch { /* */ }
    let off = false;
    const t = window.setTimeout(() => {
      apiFetch('/api/me/whats-new', { credentials: 'include' }).then((r) => (r.ok ? r.json() : { show: false })).then((d: { show?: boolean }) => {
        try { localStorage.setItem(KEY, '1'); } catch { /* */ }
        if (off || !d.show) return;
        setOpen(true); fe('whats_new', 'shown');
      }).catch(() => {});
    }, 2500);
    return () => { off = true; window.clearTimeout(t); };
  }, [authUser, location]);

  const close = (how: string) => { setOpen(false); fe('whats_new', how); };
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-[115] flex items-end justify-center p-4 sm:items-center" style={{ background: 'rgba(3,7,8,.6)' }}
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => close('dismiss')}>
          <motion.div initial={{ y: 30 }} animate={{ y: 0 }} exit={{ y: 20, opacity: 0 }} onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-[440px] rounded-[22px] p-5" style={{ background: '#141C1E', border: '1px solid rgba(255,255,255,.09)', color: '#F5F7F6', boxShadow: '0 30px 70px -20px rgba(0,0,0,.9)' }}>
            <button onClick={() => close('dismiss')} aria-label="Close" className="absolute right-3 top-3 grid h-9 w-9 place-items-center rounded-full hover:bg-white/5" style={{ color: '#9AA5A3' }}><X size={18} /></button>
            <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-black uppercase tracking-[.14em]" style={{ background: '#212B2D', color: '#E8B447' }}><Zap size={13} /> Big update</span>
            <h2 className="mt-2.5 text-[22px] font-black leading-tight">ChessScout.net just got a major upgrade</h2>
            <div className="mt-3.5 space-y-2.5">
              {ITEMS.map(([icon, t, d]) => (
                <div key={t} className="flex items-start gap-3 rounded-[14px] p-2.5" style={{ background: '#1B2426' }}>
                  <AppIcon name={icon} size={34} />
                  <span className="min-w-0"><b className="block text-[14.5px]">{t}</b><span className="block text-[12.5px] leading-snug" style={{ color: '#AEB8B6' }}>{d}</span></span>
                </div>
              ))}
            </div>
            <Link href="/path" onClick={() => close('open_path')} className="mt-4 block rounded-[14px] py-3 text-center text-[15.5px] font-extrabold text-white" style={{ background: '#81B64C' }}>Start the Learn Path</Link>
            <button onClick={() => close('later')} className="mt-2 block w-full py-1.5 text-center text-[13px] font-bold" style={{ color: '#9AA5A3' }}>Maybe later</button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
