import { useState, useEffect, useRef } from 'react';
import { PieceTile } from '@/components/DesignSystem';
import { useUser } from '@/hooks/use-user';
import { useLocation } from 'wouter';
import { Crown, Check, Zap, BrainCircuit, GraduationCap, Swords, Volume2, Loader2, ExternalLink, Clock, CreditCard, Sparkles } from 'lucide-react';
import { motion } from 'framer-motion';
import { apiFetch, apiFetchLocal } from '@/lib/api';
import { axonTrack } from '@/lib/axon';
import { EmbeddedCheckoutForm } from '@/components/EmbeddedCheckoutForm';
import { trackFunnelEvent } from '@/lib/funnelTracking';

const PREMIUM_FEATURES = [
  { icon: BrainCircuit, label: 'Your Coach on Every Game', desc: 'Plain-English explanations for every move, plus a summary of what decided the game' },
  { icon: GraduationCap, label: 'Personalized Courses', desc: 'Lessons built from the real mistakes in your own games' },
  { icon: Swords, label: 'Coach Scouting Reports', desc: 'Your opponent\'s weaknesses and how to exploit them' },
  { icon: Volume2, label: 'Natural Coach Voice', desc: 'Lessons read aloud in a natural voice, plus coach puzzle explanations and board scanning from a photo' },
  { icon: Crown, label: 'Pro Tournaments', desc: 'Join every Pro tournament, and host your own: earn $1 for each player who goes Pro to join' },
];

const FREE_FEATURES = [
  'Import unlimited games from Chess.com & Lichess',
  'Stockfish review of every game (labels, accuracy, best moves)',
  'Weaknesses and stats from your reviewed games',
  'Unlimited opponent scouts (record, openings, head-to-head)',
  'Unlimited puzzles, practice bots and Opening Trainer',
];

interface PriceInfo {
  id: string;
  unit_amount: number;
  currency: string;
  recurring: { interval: string } | null;
  active: boolean;
}

interface ProductInfo {
  id: string;
  name: string;
  description: string;
  prices: PriceInfo[];
}

export function Subscription() {
  const { isAuthenticated, subscription, refreshSubscription, isPremium } = useUser();
  const [, setLocation] = useLocation();
  const afterReview = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('after') === 'review';
  const [products, setProducts] = useState<ProductInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedPriceId, setSelectedPriceId] = useState<string | null>(null);
  const [showManualCard, setShowManualCard] = useState(false);
  const [portalLoading, setPortalLoading] = useState(false);

  const searchParams = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  const isSuccess = searchParams?.get('success') === 'true';
  const isCanceled = searchParams?.get('canceled') === 'true';
  // AppLovin Axon: one purchase event per completed checkout (not again on reload).
  useEffect(() => {
    if (!isSuccess) return;
    const key = `cs_axon_purchase_${window.location.search}`;
    let plan: Record<string, unknown> | null = null;
    try {
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, '1');
      plan = JSON.parse(sessionStorage.getItem('cs_axon_plan') || 'null');
    } catch { /* ignore */ }
    // The plan chosen at checkout (monthly or yearly); monthly Pro if it wasn't recorded.
    axonTrack('purchase', plan ?? { currency: 'USD', value: 5, items: [{ item_id: 'pro_monthly', item_name: 'ChessScout.net Pro (monthly)', price: 5, quantity: 1 }] });
  }, [isSuccess]);

  useEffect(() => {
    if (isSuccess) {
      refreshSubscription();
    }
  }, [isSuccess, refreshSubscription]);

  useEffect(() => {
    // NOTE: uses apiFetchLocal (always same-origin/Vercel), not apiFetch
    // (which points at Render). This route is a Vercel serverless function
    // added to work around Render free tier's outbound-connectivity issue
    // reaching Stripe. See artifacts/chess-coach/api/stripe/products.ts.
    apiFetchLocal('/api/stripe/products', { credentials: 'include' })
      .then(res => res.ok ? res.json() : null)
      .then(data => {
        if (data?.data) setProducts(data.data);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, []);

  // From the "finish going Pro" email: ?price=<id> opens that plan's payment form.
  const linkedPrice = searchParams?.get('price') ?? null;
  const linkedPriceUsed = useRef(false);
  useEffect(() => {
    if (linkedPriceUsed.current || !linkedPrice || !isAuthenticated || isPremium || !products.length) return;
    if (products[0]?.prices?.some((p: PriceInfo) => p.id === linkedPrice)) {
      linkedPriceUsed.current = true;
      setSelectedPriceId(linkedPrice);
      setShowManualCard(false);
    }
  }, [linkedPrice, isAuthenticated, isPremium, products]);

  // The "N days of Pro free" trial (card required), for members who have never paid.
  const [trialOffer, setTrialOffer] = useState<{ eligible: boolean; days: number } | null>(null);
  const [trialLoading, setTrialLoading] = useState(false);
  const [trialError, setTrialError] = useState('');
  const isTrialStart = searchParams?.get('trial') === '1';
  // A trial just started: open the member's most recent loss with the Pro coach on it,
  // so the first thing they see is what Pro does with their own game.
  const [firstPick, setFirstPick] = useState<number | null>(null);
  useEffect(() => {
    if (!isSuccess || !isTrialStart || isPremium) return;
    let n = 0;
    const t = window.setInterval(() => { if (++n > 10) window.clearInterval(t); else refreshSubscription(); }, 2500);
    return () => window.clearInterval(t);
  }, [isSuccess, isTrialStart, isPremium, refreshSubscription]);
  useEffect(() => {
    if (!isSuccess || !isTrialStart || !isPremium || firstPick !== null) return;
    let go: number | undefined;
    apiFetch('/api/games/first-coach-pick', { credentials: 'include' }).then(r => r.json()).then(d => {
      if (!d?.id) return;
      setFirstPick(d.id);
      go = window.setTimeout(() => setLocation(`/games/${d.id}`), 3500);
    }).catch(() => {});
    return () => { if (go) window.clearTimeout(go); };
  }, [isSuccess, isTrialStart, isPremium, firstPick, setLocation]);
  useEffect(() => {
    if (!isAuthenticated || isPremium) { setTrialOffer(null); return; }
    apiFetch('/api/stripe/trial-offer', { credentials: 'include' })
      .then(r => r.ok ? r.json() : null)
      .then(d => setTrialOffer(d?.eligible ? { eligible: true, days: Number(d.days) || 3 } : null))
      .catch(() => {});
  }, [isAuthenticated, isPremium]);
  const startTrial = async (priceId: string) => {
    setTrialLoading(true);
    setTrialError('');
    try {
      const res = await apiFetch('/api/stripe/checkout-trial', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
        body: JSON.stringify({ priceId, source: searchParams?.get('from') ?? 'subscription' }),
      });
      const data = await res.json();
      if (data.url) window.location.href = data.url;
      else setTrialError(data.error || 'Could not start the free trial. Please try again.');
    } catch {
      setTrialError('Connection error. Please try again.');
    } finally {
      setTrialLoading(false);
    }
  };

  const [portalError, setPortalError] = useState('');
  // A trial on the "cancelling ends it" terms: confirm before Stripe's page, which can't say so
  const [trialTerms, setTrialTerms] = useState<{ trialEnd: number } | null>(null);
  const [trialAsk, setTrialAsk] = useState(false);
  const [trialCancelBusy, setTrialCancelBusy] = useState(false);
  useEffect(() => {
    if (!isAuthenticated || !isPremium) { setTrialTerms(null); return; }
    apiFetch('/api/stripe/trial-status', { credentials: 'include' }).then(r => r.json())
      .then(d => setTrialTerms(d?.trialing && d.cancelEndsTrial ? { trialEnd: Number(d.trialEnd) } : null)).catch(() => {});
  }, [isAuthenticated, isPremium]);
  // "Before you go": what they've used, remind me / first-month offer, then one question.
  type TrialUsage = { reviews: number; scouts: number; coached: number; reminded: boolean; discount: { percent: number; price: number } | null };
  const [usage, setUsage] = useState<TrialUsage | null>(null);
  const [saveStep, setSaveStep] = useState<'save' | 'reason' | 'reminded' | 'discounted'>('save');
  const [saveBusy, setSaveBusy] = useState<string | null>(null);
  useEffect(() => {
    if (!trialAsk) return;
    setSaveStep('save');
    apiFetch('/api/stripe/trial-usage', { credentials: 'include' }).then(r => r.json())
      .then(d => { if (d?.trialing) setUsage(d); }).catch(() => {});
  }, [trialAsk]);
  const saveAction = async (path: string, next: 'reminded' | 'discounted') => {
    setSaveBusy(path); setPortalError('');
    try {
      const r = await apiFetch(path, { method: 'POST', credentials: 'include' });
      const d = await r.json();
      if (d.ok) setSaveStep(next); else setPortalError(d.error || 'Something went wrong. Please try again.');
    } catch { setPortalError('Connection error. Please try again.'); }
    finally { setSaveBusy(null); }
  };
  const cancelTrialNow = async (reason = 'skip') => {
    setTrialCancelBusy(true); setPortalError('');
    try {
      const r = await apiFetch('/api/stripe/cancel-trial', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason }) });
      const d = await r.json();
      if (d.canceled) window.location.reload();
      else setPortalError(d.error || 'Could not cancel the trial. Please try again.');
    } catch { setPortalError('Connection error. Please try again.'); }
    finally { setTrialCancelBusy(false); }
  };
  const [checkoutLoading, setCheckoutLoading] = useState<string | null>(null);
  const [checkoutError, setCheckoutError] = useState('');

  // AppLovin Axon: the Pro plan as an "item" (view_item, add_to_cart, begin_checkout, purchase).
  const axonPlan = (p: PriceInfo) => {
    const price = p.unit_amount / 100;
    const yearly = p.recurring?.interval === 'year';
    return { currency: p.currency.toUpperCase(), value: price, items: [{ item_id: p.id, item_name: `ChessScout.net Pro (${yearly ? 'yearly' : 'monthly'})`, price, quantity: 1 }] };
  };
  const axonBeginCheckout = (priceId: string) => {
    const p = products[0]?.prices?.find((x: PriceInfo) => x.id === priceId);
    if (!p) return;
    const data = axonPlan(p);
    try { sessionStorage.setItem('cs_axon_plan', JSON.stringify(data)); } catch { /* ignore */ }
    axonTrack('add_to_cart', data);
    axonTrack('begin_checkout', data);
  };
  useEffect(() => {
    if (isSuccess || isPremium) return;
    const p = products[0]?.prices?.find((x: PriceInfo) => x.recurring?.interval === 'month') ?? products[0]?.prices?.[0];
    if (p) axonTrack('view_item', axonPlan(p));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [products]);
  useEffect(() => { if (selectedPriceId) axonBeginCheckout(selectedPriceId); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedPriceId]);

  const handleCheckout = async (priceId: string) => {
    if (!isAuthenticated) {
      setLocation('/setup');
      return;
    }
    axonBeginCheckout(priceId);
    setCheckoutLoading(priceId);
    setCheckoutError('');
    try {
      const res = await apiFetch('/api/stripe/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ priceId }),
      });
      const data = await res.json();
      if (data.url) {
        window.location.href = data.url;
      } else {
        setCheckoutError(data.error || 'Could not start checkout. Please try again.');
      }
    } catch (err) {
      console.error('Checkout error:', err);
      setCheckoutError('Connection error. Please try again.');
    } finally {
      setCheckoutLoading(null);
    }
  };

  const handlePortal = async () => {
    setPortalLoading(true);
    setPortalError('');
    try {
      const res = await apiFetch('/api/stripe/portal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
      });
      const data = await res.json();
      if (data.url) {
        window.location.href = data.url;
      } else {
        setPortalError(data.error || 'Could not open subscription management. Please try again.');
      }
    } catch (err) {
      console.error('Portal error:', err);
      setPortalError('Connection error. Please try again.');
    } finally {
      setPortalLoading(false);
    }
  };


  const product = products[0];
  const yearlyPrice = product?.prices?.find((p: PriceInfo) => p.recurring?.interval === 'year');
  const monthlyPrice = product?.prices?.find((p: PriceInfo) => p.recurring?.interval === 'month');

  return (
    <div className="p-4 md:p-0">
      {isSuccess && (
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          className="mb-6 p-4 rounded-xl text-center font-semibold" style={{ background: '#302e2b', border: '1px solid rgba(255,255,255,.08)', color: '#95C45A' }}
        >
          <Check className="w-5 h-5 inline-block mr-2" />
          {isTrialStart
            ? (firstPick ? 'Your free Pro trial has started. Opening your last loss with the Pro coach…' : 'Your free Pro trial has started. Enjoy every Pro feature!')
            : 'Welcome to ChessScout.net Pro! Your subscription is now active.'}
          {isTrialStart && firstPick && (
            <button onClick={() => setLocation(`/games/${firstPick}`)} className="mt-3 block w-full rounded-lg bg-primary px-3 py-2.5 font-bold text-primary-foreground">Open my coached review now</button>
          )}
        </motion.div>
      )}
      {isCanceled && (
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          className="mb-6 p-4 rounded-xl bg-yellow-500/20 border bg-yellow-500 text-white text-center font-medium"
        >
          Checkout was canceled. You can try again anytime.
        </motion.div>
      )}

      <div className="flex flex-col items-center text-center mb-8">
        <PieceTile piece="♛" size={56} />
        <h1 className="text-2xl md:text-3xl font-black mt-3 mb-2" style={{ letterSpacing: '-0.02em' }}>
          {isPremium ? 'Your Pro Plan' : 'Upgrade to Pro'}
        </h1>
        <p className="text-muted-foreground max-w-lg mx-auto">
          {isPremium
            ? 'You have access to all Pro features.'
            : "You're on the Free plan. Subscribe to ChessScout.net Pro to unlock unlimited opponent scouting and courses."}
        </p>
        {/* Came from "Review with Coach" on the Games page: the server starts the
            Coach review as soon as the subscription is active. */}
        {afterReview && (
          <div className="mt-4 flex max-w-lg items-center gap-3 rounded-xl px-4 py-3 text-left text-sm" style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(129,182,76,0.4)' }}>
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg" style={{ background: '#81B64C' }}><Sparkles className="h-4 w-4 text-white" /></span>
            <span>{isPremium
              ? <>You're Pro. Your coach is reviewing all your games now. <a href="/games" className="font-bold underline">See progress</a></>
              : "As soon as you upgrade, your coach reviews all your games, and we'll let you know when they're done."}</span>
          </div>
        )}
      </div>

      {isPremium ? (
        <div className="max-w-md mx-auto">
          <div className="glass-panel rounded-xl p-6 mb-6">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 rounded-full bg-primary flex items-center justify-center">
                <Crown className="w-5 h-5 text-white" />
              </div>
              <div>
                <h3 className="font-bold text-lg">ChessScout.net Pro</h3>
                <p className="text-sm text-muted-foreground capitalize">
                  Status: <span className="text-primary font-bold">{subscription.status}</span>
                </p>
              </div>
            </div>

            <div className="space-y-2 mb-6">
              {PREMIUM_FEATURES.map((f) => (
                <div key={f.label} className="flex items-center gap-2 text-sm">
                  <Check className="w-4 h-4 text-primary shrink-0" />
                  <span>{f.label}</span>
                </div>
              ))}
            </div>

            {trialAsk && trialTerms ? (() => {
              const endDay = new Date(trialTerms.trialEnd * 1000).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
              const remindDay = new Date((trialTerms.trialEnd - 86400) * 1000).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
              const box = { background: '#302e2b', border: '1px solid rgba(255,255,255,.08)' };
              const used: string[] = [];
              if (usage) {
                const coached = usage.coached;
                if (coached > 0) used.push(`${coached} game${coached === 1 ? '' : 's'} reviewed with the Pro coach`);
                if (usage.scouts > 0) used.push(`${usage.scouts} opponent${usage.scouts === 1 ? '' : 's'} scouted`);
              }
              if (saveStep === 'reminded') return (
                <div className="mb-3 rounded-xl p-4 text-sm" style={box}>
                  <p className="font-bold">You're all set</p>
                  <p className="mt-1 text-muted-foreground">Your trial keeps running until {endDay}. We'll email you and send a notification on {remindDay}, the day before it ends.</p>
                  <button onClick={() => setTrialAsk(false)} className="mt-3 w-full rounded-lg bg-primary px-3 py-2.5 font-bold text-primary-foreground">Back to Pro</button>
                </div>
              );
              if (saveStep === 'discounted') return (
                <div className="mb-3 rounded-xl p-4 text-sm" style={box}>
                  <p className="font-bold">Done: your first month is {usage?.discount?.percent ?? 50}% off</p>
                  <p className="mt-1 text-muted-foreground">Your trial keeps running until {endDay}. After that, your first month is ${usage?.discount ? (usage.discount.price * (100 - usage.discount.percent) / 100).toFixed(2) : '2.50'}, then the regular price. You can still cancel any time in Settings.</p>
                  <button onClick={() => setTrialAsk(false)} className="mt-3 w-full rounded-lg bg-primary px-3 py-2.5 font-bold text-primary-foreground">Back to Pro</button>
                </div>
              );
              if (saveStep === 'reason') return (
                <div className="mb-3 rounded-xl p-4 text-sm" style={box}>
                  <p className="font-bold">One quick question before you go</p>
                  <p className="mt-1 text-muted-foreground">Why are you cancelling? Tap one; it cancels your trial. Cancelling ends Pro right away, and you won't be charged.</p>
                  <div className="mt-3 grid gap-2">
                    {([['expensive', "It's too expensive"], ['unused', "I didn't use it enough"], ['avoid_charge', "I didn't want to be charged later"], ['missing', "It's missing something I need"]] as const).map(([k, label]) => (
                      <button key={k} onClick={() => cancelTrialNow(k)} disabled={trialCancelBusy} className="rounded-lg bg-secondary px-3 py-2.5 text-left font-bold disabled:opacity-60">{label}</button>
                    ))}
                  </div>
                  <div className="mt-3 flex items-center justify-between text-xs font-bold text-muted-foreground">
                    <button onClick={() => setSaveStep('save')}>&larr; Back</button>
                    <button onClick={() => cancelTrialNow('skip')} disabled={trialCancelBusy}>{trialCancelBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Skip and cancel'}</button>
                  </div>
                </div>
              );
              return (
                <div className="mb-3 rounded-xl p-4 text-sm" style={box}>
                  <p className="font-bold">Before you cancel your free trial</p>
                  {used.length > 0 ? (
                    <>
                      <p className="mt-1 text-muted-foreground">During your trial so far:</p>
                      <ul className="mt-1.5 space-y-1">{used.map((u) => <li key={u} className="flex items-center gap-2"><Check className="h-4 w-4 shrink-0 text-primary" />{u}</li>)}</ul>
                    </>
                  ) : (
                    <p className="mt-1 text-muted-foreground">You haven't tried the Pro coach yet. Open any game and tap Start review: the coach explains every move, then gives you a full Pro Report.</p>
                  )}
                  <p className="mt-2 text-muted-foreground">Your trial runs until {endDay}. You won't be charged before then.</p>
                  <div className="mt-3 grid gap-2">
                    {usage?.reminded ? (
                      <button onClick={() => setTrialAsk(false)} className="rounded-lg bg-primary px-3 py-2.5 font-bold text-primary-foreground">Keep my trial (reminder already set for {remindDay})</button>
                    ) : (
                      <button onClick={() => saveAction('/api/stripe/trial-remind', 'reminded')} disabled={!!saveBusy} className="rounded-lg bg-primary px-3 py-2.5 font-bold text-primary-foreground disabled:opacity-60">
                        {saveBusy === '/api/stripe/trial-remind' ? <Loader2 className="mx-auto h-4 w-4 animate-spin" /> : 'Keep my trial, remind me the day before it ends'}
                      </button>
                    )}
                    {usage?.discount && (
                      <button onClick={() => saveAction('/api/stripe/trial-discount', 'discounted')} disabled={!!saveBusy} className="rounded-lg bg-secondary px-3 py-2.5 font-bold disabled:opacity-60">
                        {saveBusy === '/api/stripe/trial-discount' ? <Loader2 className="mx-auto h-4 w-4 animate-spin" /> : `Keep Pro: first month $${(usage.discount.price * (100 - usage.discount.percent) / 100).toFixed(2)} instead of $${usage.discount.price.toFixed(2)}`}
                      </button>
                    )}
                    <button onClick={() => setSaveStep('reason')} className="rounded-lg px-3 py-2 text-xs font-bold text-muted-foreground">Cancel anyway</button>
                  </div>
                  <button onClick={handlePortal} disabled={portalLoading} className="mt-1 w-full text-center text-xs font-bold text-muted-foreground">Update card or billing details instead</button>
                </div>
              );
            })() : null}
            <button
              onClick={trialTerms && !trialAsk ? () => setTrialAsk(true) : handlePortal}
              disabled={portalLoading}
              className="w-full flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-secondary hover:bg-secondary/80 transition-colors font-bold text-sm"
            >
              {portalLoading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <>
                  Manage Subscription
                  <ExternalLink className="w-4 h-4" />
                </>
              )}
            </button>
            {portalError && (
              <p className="mt-2 text-xs text-red-400 text-center">{portalError}</p>
            )}
          </div>
        </div>
      ) : (
        <div className="max-w-3xl mx-auto">
          {trialOffer?.eligible && monthlyPrice && (
            <div className="mb-6 rounded-xl p-5 text-left" style={{ background: '#0D1516', border: '2px solid #81B64C' }}>
              <p className="text-[11px] font-extrabold uppercase tracking-[0.16em]" style={{ color: '#E8B447' }}>Free trial</p>
              <h3 className="mt-1 text-xl font-black">Try Pro free for {trialOffer.days} days</h3>
              <p className="mt-1.5 text-sm text-muted-foreground">
                Add a card to start. You won't be charged during the {trialOffer.days} days. After that, Pro continues at ${(monthlyPrice.unit_amount / 100).toFixed(0)}/month and your card is billed automatically, unless you cancel before the trial ends. Cancelling during the trial ends Pro right away.
              </p>
              <button onClick={() => startTrial(monthlyPrice.id)} disabled={trialLoading}
                className="mt-4 w-full sm:w-auto inline-flex items-center justify-center gap-2 btn-primary text-sm py-3 px-6 disabled:opacity-60">
                {trialLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <><Crown className="w-4 h-4" /> Start my {trialOffer.days} free days</>}
              </button>
              {trialError && <p className="mt-2 text-xs text-red-400">{trialError}</p>}
            </div>
          )}
          <div className="grid md:grid-cols-2 gap-6 mb-8">
            <div className="glass-panel rounded-xl p-6 border-2 border-border/60">
              <h3 className="text-lg font-bold mb-1">Free Plan</h3>
              <p className="text-3xl font-bold mb-4">$0<span className="text-sm font-normal text-muted-foreground">/forever</span></p>
              <div className="space-y-2.5 mb-6">
                {FREE_FEATURES.map((f) => (
                  <div key={f} className="flex items-center gap-2 text-sm">
                    <Check className="w-4 h-4 text-muted-foreground shrink-0" />
                    <span className="text-muted-foreground">{f}</span>
                  </div>
                ))}
              </div>
              <div className="px-4 py-3 rounded-xl bg-secondary/50 text-center text-sm text-muted-foreground font-medium">
                Current Plan
              </div>
            </div>

            <div className="glass-panel rounded-xl p-6 border-2 border-primary/40 relative overflow-hidden">
              <h3 className="text-lg font-bold mb-1 flex items-center gap-2">
                <Crown className="w-5 h-5 text-primary" />
                Pro Plan
              </h3>

              <div className="space-y-3 mb-6">
                {PREMIUM_FEATURES.map((f) => (
                  <div key={f.label} className="flex items-start gap-2.5">
                    <f.icon className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                    <div>
                      <p className="text-sm font-bold">{f.label}</p>
                      <p className="text-xs text-muted-foreground">{f.desc}</p>
                    </div>
                  </div>
                ))}
              </div>

              {loading ? (
                <div className="flex justify-center py-4">
                  <Loader2 className="w-6 h-6 animate-spin text-primary" />
                </div>
              ) : selectedPriceId ? (
                <div className="space-y-3">
                  {/* Express Checkout (Apple Pay / Google Pay) renders here
                      unconditionally, sharing the same subscription/clientSecret
                      as manual card entry below rather than creating a second
                      one -- it's the prominent, fastest option, and hides
                      itself automatically if no wallet is available for this
                      browser/device. */}
                  <EmbeddedCheckoutForm
                    priceId={selectedPriceId}
                    showManualCard={showManualCard}
                    onSuccess={() => {
                      setSelectedPriceId(null);
                      setShowManualCard(false);
                      refreshSubscription();
                      // Upgraded to get a Coach review: start it now (the server
                      // would also pick it up within a minute) and show progress.
                      if (afterReview) {
                        apiFetch('/api/games/review-after-upgrade', { method: 'POST', credentials: 'include' })
                          .catch(() => {})
                          .finally(() => setLocation('/games'));
                      }
                    }}
                    onCancel={() => setShowManualCard(false)}
                  />

                  {!showManualCard && (
                    <>
                      <div className="flex items-center gap-2">
                        <div className="flex-1 h-px bg-border/40" />
                        <span className="text-[11px] text-muted-foreground">or</span>
                        <div className="flex-1 h-px bg-border/40" />
                      </div>
                      <button
                        onClick={() => { trackFunnelEvent('pro_checkout_stripe'); handleCheckout(selectedPriceId); }}
                        disabled={!!checkoutLoading}
                        className="w-full flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl font-bold text-sm transition-colors hover:brightness-110 disabled:opacity-60"
                        style={{ background: '#635BFF', color: '#fff' }}
                      >
                        {checkoutLoading === selectedPriceId ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <>
                            <ExternalLink className="w-4 h-4" />
                            Continue with Stripe
                          </>
                        )}
                      </button>
                      {checkoutError && (
                        <p className="text-xs text-red-400 text-center">{checkoutError}</p>
                      )}

                      <div className="flex items-center gap-2">
                        <div className="flex-1 h-px bg-border/40" />
                        <span className="text-[11px] text-muted-foreground">or</span>
                        <div className="flex-1 h-px bg-border/40" />
                      </div>
                      <button
                        onClick={() => { trackFunnelEvent('pro_checkout_card'); setShowManualCard(true); }}
                        className="w-full flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-secondary hover:bg-secondary/80 transition-colors font-bold text-sm"
                      >
                        <CreditCard className="w-4 h-4" />
                        Enter card details manually
                      </button>
                    </>
                  )}
                </div>
              ) : (
                <div className="space-y-2">
                  {monthlyPrice && (
                    <button
                      onClick={() => { if (isAuthenticated) { setSelectedPriceId(monthlyPrice.id); setShowManualCard(false); } else setLocation('/setup'); }}
                      className="w-full flex items-center justify-center gap-2 btn-primary text-sm py-3"
                    >
                      <Zap className="w-4 h-4" />
                      ${(monthlyPrice.unit_amount / 100).toFixed(0)}/month
                    </button>
                  )}
                  {yearlyPrice && (
                    <button
                      onClick={() => { if (isAuthenticated) { setSelectedPriceId(yearlyPrice.id); setShowManualCard(false); } else setLocation('/setup'); }}
                      className="w-full flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-secondary hover:bg-secondary/80 transition-colors font-bold text-sm"
                    >
                      ${(yearlyPrice.unit_amount / 100).toFixed(0)}/year
                    </button>
                  )}
                  {!yearlyPrice && !monthlyPrice && (
                    <p className="text-sm text-muted-foreground text-center">Pricing plans coming soon.</p>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
