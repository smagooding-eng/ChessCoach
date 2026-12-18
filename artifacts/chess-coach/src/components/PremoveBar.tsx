// Under a live board: the queued pre-moves (in order) with Cancel, and a short note when a
// pre-move couldn't be played. Solid dark card.
import { X } from 'lucide-react';

export function PremoveBar({ queue, notice, onCancel }: { queue: { from: string; to: string }[]; notice: string | null; onCancel: () => void }) {
  if (!queue.length && !notice) return null;
  return (
    <div className="flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs" style={{ background: '#212B2D', color: '#F5F7F6', border: '1px solid rgba(255,140,90,0.55)' }}>
      {queue.length ? (
        <>
          <span className="min-w-0 truncate">
            <b style={{ color: '#FF9A6A' }}>{queue.length === 1 ? 'Pre-move' : `${queue.length} pre-moves`}:</b>{' '}
            {queue.map((p) => `${p.from}→${p.to}`).join(', ')}
            <span className="ml-1.5 hidden sm:inline" style={{ color: '#9AA5A3' }}>· right-click or Esc to cancel</span>
          </span>
          <button onClick={onCancel} className="inline-flex shrink-0 items-center gap-1 font-bold"><X className="h-3.5 w-3.5" /> Cancel</button>
        </>
      ) : <span style={{ color: '#FFB08A' }}>{notice}</span>}
    </div>
  );
}
