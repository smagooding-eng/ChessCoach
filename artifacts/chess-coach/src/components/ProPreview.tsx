// "What you get with Pro": real screens from a member's Pro review (names hidden, stored as
// images, so no AI is used), shown to members without Pro when they leave a game review,
// finished or closed early. At most once a day. The trial is under the slides.
import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useUser } from '@/hooks/use-user';
import { startTrial } from '@/lib/startTrial';

const BASE = import.meta.env.BASE_URL.replace(/\/$/, '');
const SLIDES: [string, string][] = [
  ['Your coach on every move', 'Every move graded, with what it did well, in plain English.'],
  ['It shows you what you missed', '25.Qf3 was a missed win: the coach shows why, on the board.'],
  ['And what you should have played', "The better move, why it's better, and the line to play it out."],
  ['A full report on every game', 'Accuracy, game rating, and the game flow at a glance.'],
  ["Your coach's summary", 'What happened, the key mistakes, and what you did well.'],
  ['Where the game was decided', 'The turning point, and the mistake patterns to work on.'],
];
const DAY_KEY = 'cs_pro_preview_day';
const track = (event: 'preview_shown' | 'preview_start' | 'preview_close') => {
  void apiFetch('/api/trial/track', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ event }) }).catch(() => {});
};

/** Call when a member leaves a game review (the host decides whether to show the preview). */
export function reviewClosed(): void {
  try { window.dispatchEvent(new Event('cs:review-closed')); } catch { /* */ }
}

export function ProPreviewHost() {
  const { authUser, isPremium, isSubscriptionLoaded } = useUser();
  const [open, setOpen] = useState(false);
  const [i, setI] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const track_ = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const on = () => {
      if (!authUser || !isSubscriptionLoaded || isPremium) return;
      const today = new Date().toISOString().slice(0, 10);
      try { if (localStorage.getItem(DAY_KEY) === today) return; localStorage.setItem(DAY_KEY, today); } catch { /* */ }
      window.setTimeout(() => { setI(0); setErr(''); setBusy(false); setOpen(true); track('preview_shown'); }, 450);
    };
    window.addEventListener('cs:review-closed', on);
    return () => window.removeEventListener('cs:review-closed', on);
  }, [authUser, isPremium, isSubscriptionLoaded]);

  const close = () => { setOpen(false); track('preview_close'); };
  const go = async () => {
    track('preview_start'); setBusy(true); setErr('');
    const e = await startTrial('preview');
    if (e) { setErr(e); setBusy(false); }
  };
  const onScroll = () => {
    const t = track_.current; if (!t || !t.firstElementChild) return;
    const w = (t.firstElementChild as HTMLElement).getBoundingClientRect().width + 12;
    setI(Math.max(0, Math.min(SLIDES.length - 1, Math.round(t.scrollLeft / w))));
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-[118] flex justify-center" style={{ background: 'rgba(3,7,8,.7)' }}
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <motion.div initial={{ y: 40 }} animate={{ y: 0 }} exit={{ y: 30, opacity: 0 }}
            className="flex h-full w-full max-w-[460px] flex-col overflow-hidden sm:my-6 sm:h-auto sm:max-h-[calc(100vh-48px)] sm:rounded-[22px]" style={{ background: '#0E1517', color: '#F5F7F6' }}>
            <div className="flex items-center gap-2 px-4 pb-1 pt-[max(14px,env(safe-area-inset-top))]">
              <h2 className="flex-1 text-[19px] font-black">What you get with Pro</h2>
              <button onClick={close} aria-label="Close" className="grid h-9 w-9 place-items-center rounded-full" style={{ background: '#212B2D', color: '#9AA5A3' }}><X size={18} /></button>
            </div>
            <p className="px-4 pb-2.5 text-[12.5px]" style={{ color: '#9AA5A3' }}>Real screens from a member's Pro review, names hidden. Swipe →</p>
            <div ref={track_} onScroll={onScroll} className="flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {SLIDES.map(([t, c], k) => (
                <div key={t} className="flex-[0_0_82%] snap-center overflow-hidden rounded-[22px]" style={{ background: '#182123', border: '1px solid rgba(255,255,255,.08)' }}>
                  <img src={`${BASE}/pro-preview/${k + 1}.webp`} alt="" loading={k < 2 ? 'eager' : 'lazy'} className="block max-h-[58vh] w-full object-cover object-top" />
                  <div className="px-3 pb-3 pt-2.5">
                    <b className="block text-[15.5px]">{t}</b>
                    <span className="mt-0.5 block text-[12.5px]" style={{ color: '#AEB8B6' }}>{c}</span>
                  </div>
                </div>
              ))}
            </div>
            <div className="flex justify-center gap-1.5 py-2.5">
              {SLIDES.map((_, k) => <i key={k} className="block h-[7px] rounded" style={{ width: k === i ? 18 : 7, background: k === i ? '#81B64C' : '#3A4547' }} />)}
            </div>
            <div className="mt-auto px-4 pb-[max(18px,env(safe-area-inset-bottom))]">
              <button onClick={() => void go()} disabled={busy} className="w-full rounded-[14px] py-3.5 text-[16px] font-black disabled:opacity-60" style={{ background: '#81B64C', color: '#06110A' }}>
                {busy ? 'Opening…' : 'Try Pro free for 3 days'}
              </button>
              <p className="mt-1.5 text-center text-[11.5px]" style={{ color: '#9AA5A3' }}>Then $5/month. Card needed; cancel anytime in Settings.</p>
              {err && <p className="mt-1 text-center text-[12px] font-bold" style={{ color: '#FF7A80' }}>{err}</p>}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
