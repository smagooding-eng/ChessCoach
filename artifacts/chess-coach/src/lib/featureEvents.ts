// Feature usage: what people do inside the newer features (opened the Learn Path from the
// update note, finished a step, saw a badge...). Read in Admin > Features (/admin/feature-usage).
import { apiFetch } from '@/lib/api';

function visitor(): string | null {
  try { return localStorage.getItem('chess_coach_visitor_id'); } catch { return null; }
}
export function fe(feature: string, action: string, meta?: string): void {
  try {
    void apiFetch('/api/fe', {
      method: 'POST', credentials: 'include', keepalive: true,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ f: feature, a: action, m: meta?.slice(0, 80), v: visitor() }),
    }).catch(() => {});
  } catch { /* best effort */ }
}

/** Ask the badge watcher to look for new badges now (after finishing something). */
export function checkBadgesSoon(): void {
  try { window.dispatchEvent(new Event('cs:badges-check')); } catch { /* */ }
}
