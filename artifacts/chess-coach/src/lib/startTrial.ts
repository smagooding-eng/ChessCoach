// Straight to the 3-day Pro trial checkout (Stripe), from wherever the offer was made.
// source is logged so the admin trial panel can show where trials start.
import { apiFetch } from '@/lib/api';

export async function startTrial(source: 'promo' | 'coach' | 'subscription' | 'preview' | 'report'): Promise<string | null> {
  // One request: the server picks the monthly price (and has it ready while the offer shows).
  try {
    const r = await apiFetch('/api/stripe/checkout-trial', {
      method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source }),
    });
    const j = await r.json().catch(() => ({}));
    if (j.url) { window.location.href = j.url; return null; }
    if (r.status === 400 && /plan is not available/i.test(j.error ?? '')) {
      window.location.href = `${import.meta.env.BASE_URL.replace(/\/$/, '')}/subscription?offer=trial&from=${source}`;
      return null;
    }
    return j.error || 'Couldn’t start the free trial. Please try again.';
  } catch { return 'Connection error. Please try again.'; }
}
