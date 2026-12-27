import { Router, type IRouter, type Request, type Response } from 'express';
import { storage } from '../lib/storage';
import { stripeService } from '../lib/stripeService';
import { getUncachableStripeClient, getStripeSync } from '../lib/stripeClient';
import { db, referralConversionsTable, usersTable, affiliateAdjustmentsTable } from '@workspace/db';
import { eq, and, sql } from 'drizzle-orm';
import crypto from 'crypto';

function generateInviteCode(): string {
  return crypto.randomBytes(4).toString('hex').toUpperCase();
}

const router: IRouter = Router();

function getOrigin(req: Request): string {
  const proto = req.headers["x-forwarded-proto"] || "https";
  const host =
    req.headers["x-forwarded-host"] || req.headers["host"] || "localhost";
  return `${proto}://${host}`;
}

// The customer saved on the account, or a new one when it's missing or no longer exists
// in this Stripe account (deleted, or saved under a different Stripe account or test mode).
async function checkoutCustomer(userId: string, user: { email?: string | null; stripeCustomerId?: string | null } | undefined): Promise<string> {
  const saved = user?.stripeCustomerId;
  if (saved) {
    try {
      const stripe = await getUncachableStripeClient();
      const c = await stripe.customers.retrieve(saved);
      if (!(c as any).deleted) return saved;
    } catch (err: any) {
      if (err?.code !== 'resource_missing' && err?.statusCode !== 404) throw err;
    }
  }
  const customer = await stripeService.createCustomer(user?.email || `${userId}@chess-coach.app`, userId);
  await storage.updateUserStripeInfo(userId, { stripeCustomerId: customer.id });
  return customer.id;
}

// The monthly Pro price for the trial checkout, looked up once and kept for 10
// minutes, so starting the trial is one request instead of the full product list
// (several Stripe calls in a row) first.
let monthlyPrice: { id: string; at: number } | null = null;
async function trialPriceId(): Promise<string | null> {
  if (monthlyPrice && Date.now() - monthlyPrice.at < 10 * 60_000) return monthlyPrice.id;
  const stripe = await getUncachableStripeClient();
  // Same choice the app made before: the first active product's monthly price.
  const products = await stripe.products.list({ active: true, limit: 10 });
  const first = products.data[0];
  if (!first) return null;
  const prices = await stripe.prices.list({ product: first.id, active: true, limit: 10 });
  const p = prices.data.find((x: any) => x.recurring?.interval === 'month');
  if (!p) return null;
  monthlyPrice = { id: p.id, at: Date.now() };
  return p.id;
}
/** While the offer is on screen: have the price, the member's Stripe customer and the checkout itself ready. */
export function warmTrialCheckout(userId: string): void {
  void (async () => {
    try {
      const priceId = await trialPriceId();
      const user = await storage.getUser(userId);
      if (!user?.stripeCustomerId) await checkoutCustomer(userId, user);
      const have = preparedTrial.get(userId);
      const origin = process.env.CORS_ORIGIN;
      if (priceId && origin && !(have && have.priceId === priceId && Date.now() - have.at < PREPARED_MS - 5 * 60_000)) {
        const url = await createTrialSession(userId, priceId, origin, '');
        if (url) preparedTrial.set(userId, { url, priceId, at: Date.now() });
      }
    } catch { /* it'll be done on the tap instead */ }
  })();
}

router.get('/stripe/config', async (_req: Request, res: Response) => {
  try {
    const publishableKey = await stripeService.getPublishableKey();
    res.json({ publishableKey });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to get Stripe config' });
  }
});

const FREE_TRIAL_DAYS = 3;

function getTrialInfo(createdAt: Date | string) {
  const created = new Date(createdAt);
  const now = new Date();
  const elapsed = now.getTime() - created.getTime();
  const totalMs = FREE_TRIAL_DAYS * 24 * 60 * 60 * 1000;
  const remaining = totalMs - elapsed;
  const daysLeft = Math.max(0, Math.ceil(remaining / (24 * 60 * 60 * 1000)));
  return { isActive: remaining > 0, daysLeft, endsAt: new Date(created.getTime() + totalMs).toISOString() };
}

// Returns the commission (in cents) the referrer earns for this specific
// conversion, or null if they earn nothing -- not an affiliate, the
// affiliate program has ended, or this conversion fell outside every
// configured tier. Computed once at conversion time and stored as a
// snapshot (see referralConversionsTable.commissionOwedCents), not
// recomputed live, so later edits to an affiliate's tiers don't
// retroactively change amounts already earned.
async function computeAffiliateCommissionCents(referrerUserId: string, referredUserId: string): Promise<number | null> {
  const [referrer] = await db.select().from(usersTable).where(eq(usersTable.id, referrerUserId));
  if (!referrer?.isAffiliate) return null;
  if (referrer.affiliateProgramEndsAt && new Date() > new Date(referrer.affiliateProgramEndsAt)) return null;

  const tiers = referrer.affiliateCommissionTiers;
  if (!tiers || tiers.length === 0) return null;

  const [referred] = await db.select().from(usersTable).where(eq(usersTable.id, referredUserId));
  if (!referred?.createdAt) return null;

  const daysSinceSignup = (Date.now() - new Date(referred.createdAt).getTime()) / (24 * 60 * 60 * 1000);

  // Tiers are matched in ascending maxDaysSinceSignup order -- the first
  // tier whose window the conversion falls within wins. A conversion
  // past every tier's window earns nothing.
  const sorted = [...tiers].sort((a, b) => a.maxDaysSinceSignup - b.maxDaysSinceSignup);
  for (const tier of sorted) {
    if (daysSinceSignup <= tier.maxDaysSinceSignup) return tier.cents;
  }
  return null;
}

router.get('/stripe/subscription', async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: 'Not authenticated' });
    return;
  }

  try {
    const user = await storage.getUser(req.user.id);

    if (user?.isPremiumOverride) {
      res.json({ subscription: null, status: 'active', premiumOverride: true });
      return;
    }

    if (user?.stripeCustomerId) {
      let subscription: any = null;
      try {
        subscription = await storage.getSubscriptionByCustomerId(user.stripeCustomerId);
      } catch {
        try {
          const stripe = await getUncachableStripeClient();
          const subs = await stripe.subscriptions.list({
            customer: user.stripeCustomerId,
            status: 'all',
            limit: 1,
          });
          if (subs.data.length > 0) {
            subscription = subs.data[0];
          }
        } catch {}
      }
      if (subscription && ['active', 'trialing'].includes(subscription.status as string)) {
        if (subscription.status === 'active') {
          try {
            const [pending] = await db.select().from(referralConversionsTable)
              .where(and(
                eq(referralConversionsTable.referredUserId, req.user.id),
                eq(referralConversionsTable.status, 'signed_up')
              ));
            if (pending) {
              const commissionOwedCents = await computeAffiliateCommissionCents(pending.referrerUserId, req.user.id);
              await db.update(referralConversionsTable)
                .set({ status: 'converted', convertedAt: new Date(), commissionOwedCents })
                .where(eq(referralConversionsTable.id, pending.id));
            }
          } catch {}
        }
        if (subscription.status === 'active' && !user?.inviteCode) {
          try {
            await db.update(usersTable)
              .set({ inviteCode: generateInviteCode() })
              .where(eq(usersTable.id, req.user.id));
          } catch {}
        }
        res.json({ subscription, status: subscription.status });
        return;
      }
    }

    res.json({ subscription: null, status: 'free' });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to get subscription' });
  }
});

router.post('/stripe/checkout', async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: 'Not authenticated' });
    return;
  }

  const { priceId } = req.body;
  if (!priceId) {
    res.status(400).json({ error: 'priceId is required' });
    return;
  }

  try {
    if (!priceId.startsWith('price_')) {
      res.status(400).json({ error: 'Invalid price ID' });
      return;
    }

    const user = await storage.getUser(req.user.id);
    const customerId = await checkoutCustomer(req.user.id, user);

    const frontendUrl = process.env.CORS_ORIGIN;
    const origin = frontendUrl || getOrigin(req);
    const basePath = frontendUrl ? '' : '/chess-coach';
    const session = await stripeService.createCheckoutSession(
      customerId,
      priceId,
      `${origin}${basePath}/subscription?success=true`,
      `${origin}${basePath}/subscription?canceled=true`,
    );

    res.json({ url: session.url });
  } catch (err: any) {
    console.error('Checkout error:', err.message);
    res.status(500).json({ error: 'Failed to create checkout session' });
  }
});

// Embedded checkout -- creates a subscription in "incomplete" status and
// returns the client secret of its first invoice's payment intent, so
// the frontend can collect card details and confirm payment entirely
// in-page via Stripe Elements (PaymentElement), with no redirect to a
// Stripe-hosted page. This is Stripe's own recommended pattern for
// embedded subscription checkout -- see docs.stripe.com/billing/subscriptions/build-subscriptions.
router.post('/stripe/checkout-embedded', async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: 'Not authenticated' });
    return;
  }

  const { priceId } = req.body;
  if (!priceId || typeof priceId !== 'string' || !priceId.startsWith('price_')) {
    res.status(400).json({ error: 'Valid priceId is required' });
    return;
  }

  try {
    const user = await storage.getUser(req.user.id);
    const customerId = await checkoutCustomer(req.user.id, user);

    const stripe = await getUncachableStripeClient();

    // Reopening the payment form reuses the person's still-unpaid checkout for
    // the same plan instead of leaving another "incomplete" subscription in
    // Stripe each time.
    try {
      const open = await stripe.subscriptions.list({ customer: customerId, status: 'incomplete', limit: 10, expand: ['data.latest_invoice.payment_intent', 'data.latest_invoice.confirmation_secret'] });
      const same = open.data.find((s) => s.items.data.some((it) => it.price?.id === priceId));
      if (same) {
        const inv: any = same.latest_invoice;
        const secret = inv?.confirmation_secret?.client_secret ?? inv?.payment_intent?.client_secret;
        if (secret) {
          res.json({ subscriptionId: same.id, clientSecret: secret });
          return;
        }
      }
    } catch { /* fall through and start a fresh checkout */ }

    const subscription = await stripe.subscriptions.create({
      customer: customerId,
      items: [{ price: priceId }],
      payment_behavior: 'default_incomplete',
      payment_settings: {
        save_default_payment_method: 'on_subscription',
        // No explicit payment_method_types -- Stripe automatically offers
        // whichever methods are enabled in the Dashboard (Settings ->
        // Payment methods), which is what lets Apple Pay/Google Pay show
        // up in ExpressCheckoutElement. Hardcoding ['card'] here worked
        // for the manual card form, but would have quietly excluded any
        // wallet method even after enabling it in the Dashboard.
      },
      expand: ['latest_invoice.payment_intent', 'latest_invoice.confirmation_secret'],
    });

    const invoice: any = subscription.latest_invoice;
    // Stripe's newer "flexible" billing mode no longer reliably populates
    // invoice.payment_intent the way it used to -- the client secret is
    // now more consistently found on invoice.confirmation_secret instead.
    // Check both so this works regardless of which billing mode this
    // Stripe account is on.
    const clientSecret = invoice?.confirmation_secret?.client_secret ?? invoice?.payment_intent?.client_secret;

    if (!clientSecret) {
      res.status(500).json({ error: 'Could not initialize payment. Please try again.' });
      return;
    }

    res.json({
      subscriptionId: subscription.id,
      clientSecret,
    });
  } catch (err: any) {
    console.error('Embedded checkout error:', err.message);
    res.status(500).json({ error: err?.message || 'Failed to start checkout' });
  }
});

// Confirms Pro access immediately after a payment succeeds on the
// frontend, independent of the Stripe webhook. hasFullAccess() reads
// straight from the stripe.subscriptions table (kept in sync by the
// webhook in normal operation) -- if the webhook is down, delayed, or
// simply hasn't fired yet by the time the page redirects, a customer who
// was just charged sees no Pro access at all. This checks the
// subscription's real status directly against Stripe's API (not the
// local synced copy) and writes the same row the webhook would have
// written, so it's a same-source-of-truth fallback, not a separate
// "override" flag: a later webhook event (e.g. a cancellation) still
// overwrites it normally, nothing gets stuck.
router.post('/stripe/confirm-subscription', async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: 'Not authenticated' });
    return;
  }

  const { subscriptionId } = req.body;
  if (!subscriptionId || typeof subscriptionId !== 'string' || !subscriptionId.startsWith('sub_')) {
    res.status(400).json({ error: 'Valid subscriptionId is required' });
    return;
  }

  try {
    const user = await storage.getUser(req.user.id);
    if (!user?.stripeCustomerId) {
      res.status(400).json({ error: 'No Stripe customer on file for this account' });
      return;
    }

    const stripe = await getUncachableStripeClient();
    const subscription = await stripe.subscriptions.retrieve(subscriptionId, {
      expand: ['customer'],
    });

    // Make sure the subscription being confirmed actually belongs to the
    // signed-in user -- without this check, anyone could pass any
    // subscriptionId and get themselves marked Pro off someone else's
    // payment.
    const customerId = typeof subscription.customer === 'string' ? subscription.customer : subscription.customer?.id;
    if (customerId !== user.stripeCustomerId) {
      res.status(403).json({ error: 'This subscription does not belong to your account' });
      return;
    }

    if (!['active', 'trialing'].includes(subscription.status)) {
      // Not an error -- e.g. still `incomplete` because 3D Secure hasn't
      // finished. The webhook will pick it up once it does.
      res.json({ confirmed: false, status: subscription.status });
      return;
    }

    // Ensure the stripe.* schema/tables exist before writing to them --
    // they're created lazily on first use by the sync library, and this
    // endpoint can in principle be the very first thing that touches
    // Stripe data after a fresh deploy.
    await getStripeSync();

    const item: any = subscription.items.data[0];
    // Newer Stripe API versions moved current_period_start/end from the
    // subscription object down to each subscription item; falling back
    // to the subscription-level field keeps this working either way.
    const periodStart = item?.current_period_start ?? (subscription as any).current_period_start ?? null;
    const periodEnd = item?.current_period_end ?? (subscription as any).current_period_end ?? null;

    await db.execute(sql`
      INSERT INTO stripe.customers (id, object)
      VALUES (${customerId}, 'customer')
      ON CONFLICT (id) DO NOTHING
    `);
    await db.execute(sql`
      INSERT INTO stripe.subscriptions (
        id, object, customer, status, items,
        current_period_start, current_period_end, cancel_at_period_end, created, livemode
      )
      VALUES (
        ${subscription.id}, 'subscription', ${customerId}, ${subscription.status}::stripe.subscription_status, ${JSON.stringify(subscription.items)}::jsonb,
        ${periodStart}, ${periodEnd}, ${subscription.cancel_at_period_end}, ${subscription.created}, ${subscription.livemode}
      )
      ON CONFLICT (id) DO UPDATE SET
        status = excluded.status,
        items = excluded.items,
        current_period_start = excluded.current_period_start,
        current_period_end = excluded.current_period_end,
        cancel_at_period_end = excluded.cancel_at_period_end
    `);

    await storage.updateUserStripeInfo(user.id, { stripeSubscriptionId: subscription.id }).catch(() => {});
    res.json({ confirmed: true, status: subscription.status });
  } catch (err: any) {
    console.error('Confirm subscription error:', err.message);
    // Deliberately still 200 with confirmed:false rather than 500 --
    // the payment already succeeded on Stripe's side regardless of
    // whether this fallback write works, and the real webhook (once
    // healthy) will reconcile this subscription on its own. The
    // frontend shouldn't show the customer an error for a charge that
    // actually went through.
    res.json({ confirmed: false, error: 'Could not confirm access yet — this will sync automatically shortly.' });
  }
});

// The "3 days of Pro free" offer from the unfinished-checkout emails
// (lib/checkoutRecovery.ts). Only people who were sent that offer, within the
// last two weeks, and have never paid, can start it. Stripe's hosted checkout
// collects the card; the subscription starts in "trialing" and is billed
// automatically when the trial ends unless it's canceled first.
router.get('/stripe/trial-offer', async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) { res.json({ eligible: false }); return; }
  try {
    const { trialOfferEligible, TRIAL_DAYS } = await import('../lib/checkoutRecovery');
    const eligible = await trialOfferEligible(req.user.id);
    if (eligible) warmTrialCheckout(req.user.id);
    res.json({ eligible, days: TRIAL_DAYS });
  } catch {
    res.json({ eligible: false });
  }
});

// The trial checkout (Stripe's hosted page) for one member.
async function createTrialSession(userId: string, priceId: string, origin: string, basePath: string): Promise<string | null> {
  const { TRIAL_DAYS } = await import('../lib/checkoutRecovery');
  const stripe = await getUncachableStripeClient();
  const user = await storage.getUser(userId);
  const customerId = await checkoutCustomer(userId, user);
  const session = await stripe.checkout.sessions.create({
    customer: customerId,
    mode: 'subscription',
    line_items: [{ price: priceId, quantity: 1 }],
    payment_method_collection: 'always',
    subscription_data: {
      trial_period_days: TRIAL_DAYS,
      trial_settings: { end_behavior: { missing_payment_method: 'cancel' } },
      // trials started from here end as soon as they're cancelled (see cancelEndsTrial)
      metadata: { offer: 'free_trial', cancel_ends_trial: '1' },
    },
    custom_text: { submit: { message: `Free for ${TRIAL_DAYS} days, then billed automatically. Cancelling during the trial ends Pro right away.` } },
    success_url: `${origin}${basePath}/subscription?success=true&trial=1`,
    cancel_url: `${origin}${basePath}/subscription?offer=trial`,
  });
  return session.url;
}
// Checkouts made ahead while the offer is on screen (the tap then opens Stripe at once).
// Unused ones simply expire on Stripe's side; only a tap counts as a checkout in the stats.
const PREPARED_MS = 20 * 60_000;
const preparedTrial = new Map<string, { url: string; priceId: string; at: number }>();

router.post('/stripe/checkout-trial', async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) { res.status(401).json({ error: 'Not authenticated' }); return; }
  try {
    // The app no longer sends the price (the server picks the monthly one); older versions still do.
    const sent = req.body?.priceId;
    const priceId = typeof sent === 'string' && sent.startsWith('price_') ? sent : await trialPriceId();
    if (!priceId) { res.status(400).json({ error: 'That plan is not available.' }); return; }
    const { trialOfferEligible } = await import('../lib/checkoutRecovery');
    if (!(await trialOfferEligible(req.user.id))) {
      res.status(403).json({ error: 'This free trial offer is not available on your account.' });
      return;
    }
    if (priceId !== monthlyPrice?.id) {
      const stripe = await getUncachableStripeClient();
      const price = await stripe.prices.retrieve(priceId);
      if (!price.active || !price.recurring) {
        res.status(400).json({ error: 'That plan is not available.' });
        return;
      }
    }
    // Made ahead while the offer was on screen? Then the tap only has to open it.
    const ready = preparedTrial.get(req.user.id);
    const frontendUrl = process.env.CORS_ORIGIN;
    const origin = frontendUrl || getOrigin(req);
    const basePath = frontendUrl ? '' : '/chess-coach';
    const url = ready && ready.priceId === priceId && Date.now() - ready.at < PREPARED_MS ? ready.url : await createTrialSession(req.user.id, priceId, origin, basePath);
    if (!url) { res.status(500).json({ error: 'Could not start the free trial. Please try again.' }); return; }
    if (ready?.url === url) warmTrialCheckout(req.user.id); // keep one ready in case they come back and tap again
    res.json({ url });
    const { logTrialEvent, trialSource } = await import('./trialTracking');
    void logTrialEvent(req.user.id, 'checkout', trialSource(req.body?.source)).catch(() => {});
  } catch (err: any) {
    console.error('Trial checkout error:', err?.message);
    res.status(500).json({ error: 'Could not start the free trial. Please try again.' });
  }
});

// A trial on the "cancelling ends it" terms (new trials from Nov 22, 2026), for the in-app
// confirmation before Manage Subscription.
async function currentTrial(userId: string) {
  const user = await storage.getUser(userId);
  if (!user?.stripeCustomerId) return null;
  const stripe = await getUncachableStripeClient();
  const subs = await stripe.subscriptions.list({ customer: user.stripeCustomerId, status: 'trialing', limit: 5 });
  return subs.data.find((x) => x.metadata?.cancel_ends_trial === '1') ?? null;
}

router.get('/stripe/trial-status', async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) { res.json({ trialing: false }); return; }
  try {
    const t = await currentTrial(req.user.id);
    res.json(t ? { trialing: true, cancelEndsTrial: true, trialEnd: t.trial_end } : { trialing: false });
  } catch {
    res.json({ trialing: false });
  }
});

// ── Keeping trial members: what they've used, "remind me", a first-month discount ──
const rowsOfAny = <T,>(r: any): T[] => (Array.isArray(r) ? r : (r?.rows ?? []));
let remindReady: Promise<void> | null = null;
export function ensureTrialReminders(): Promise<void> {
  return remindReady ??= db.execute(sql`CREATE TABLE IF NOT EXISTS trial_reminders (
    user_id VARCHAR PRIMARY KEY, subscription_id VARCHAR NOT NULL, trial_end TIMESTAMPTZ NOT NULL,
    requested_at TIMESTAMPTZ NOT NULL DEFAULT now(), sent_at TIMESTAMPTZ)`).then(() => undefined)
    .catch((e) => { remindReady = null; throw e; });
}
const SAVE_COUPON = 'cs_trial_save_50';
const SAVE_PERCENT = 50;

// What a trial member has used since the trial began, for the "before you go" screen.
router.get('/stripe/trial-usage', async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) { res.status(401).json({ error: 'Not authenticated' }); return; }
  try {
    const t = await currentTrial(req.user.id);
    if (!t) { res.json({ trialing: false }); return; }
    const since = new Date(((t.trial_start ?? t.created) as number) * 1000).toISOString();
    const r = rowsOfAny<{ reviews: number; scouts: number }>(await db.execute(sql`
      SELECT COUNT(DISTINCT target_username) FILTER (WHERE type IN ('review', 'bulk_review'))::int AS reviews,
             COUNT(DISTINCT target_username) FILTER (WHERE type = 'scout')::int AS scouts
      FROM background_jobs WHERE user_id = ${req.user.id} AND created_at >= ${since}`))[0];
    const coached = rowsOfAny<{ n: number }>(await db.execute(sql`
      SELECT COUNT(*)::int AS n FROM games WHERE user_id = ${req.user.id} AND review_data::jsonb->>'aiCoach' = 'true'`))[0]?.n ?? 0;
    await ensureTrialReminders();
    const reminded = rowsOfAny<{ n: number }>(await db.execute(sql`SELECT COUNT(*)::int AS n FROM trial_reminders WHERE user_id = ${req.user.id} AND subscription_id = ${t.id}`))[0]?.n > 0;
    const { trialEventCount } = await import('./trialTracking');
    const discountUsed = (await trialEventCount(req.user.id, 'save_discount')) > 0;
    res.json({ trialing: true, trialEnd: t.trial_end, reviews: r?.reviews ?? 0, scouts: r?.scouts ?? 0, coached, reminded,
      discount: discountUsed ? null : { percent: SAVE_PERCENT, price: (t.items.data[0]?.price?.unit_amount ?? 500) / 100 } });
  } catch (err: any) {
    console.error('Trial usage error:', err?.message);
    res.json({ trialing: false });
  }
});

// "Keep my trial; remind me the day before it ends."
router.post('/stripe/trial-remind', async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) { res.status(401).json({ error: 'Not authenticated' }); return; }
  try {
    const t = await currentTrial(req.user.id);
    if (!t?.trial_end) { res.status(400).json({ error: 'No free trial found.' }); return; }
    await ensureTrialReminders();
    await db.execute(sql`INSERT INTO trial_reminders (user_id, subscription_id, trial_end) VALUES (${req.user.id}, ${t.id}, to_timestamp(${t.trial_end}))
      ON CONFLICT (user_id) DO UPDATE SET subscription_id = EXCLUDED.subscription_id, trial_end = EXCLUDED.trial_end, requested_at = now(), sent_at = NULL`);
    const { logTrialEvent } = await import('./trialTracking');
    await logTrialEvent(req.user.id, 'save_remind', 'cancel');
    res.json({ ok: true, remindAt: t.trial_end - 86400 });
  } catch (err: any) {
    console.error('Trial remind error:', err?.message);
    res.status(500).json({ error: 'Could not set the reminder. Please try again.' });
  }
});

// "Keep Pro: first month at half price." Once per member.
router.post('/stripe/trial-discount', async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) { res.status(401).json({ error: 'Not authenticated' }); return; }
  try {
    const t = await currentTrial(req.user.id);
    if (!t) { res.status(400).json({ error: 'No free trial found.' }); return; }
    const { logTrialEvent, trialEventCount } = await import('./trialTracking');
    if ((await trialEventCount(req.user.id, 'save_discount')) > 0) { res.status(400).json({ error: 'This offer has already been used.' }); return; }
    const stripe = await getUncachableStripeClient();
    try { await stripe.coupons.retrieve(SAVE_COUPON); }
    catch { await stripe.coupons.create({ id: SAVE_COUPON, percent_off: SAVE_PERCENT, duration: 'once', name: `First month ${SAVE_PERCENT}% off` }); }
    await stripe.subscriptions.update(t.id, { discounts: [{ coupon: SAVE_COUPON }] });
    await logTrialEvent(req.user.id, 'save_discount', 'cancel');
    res.json({ ok: true });
  } catch (err: any) {
    console.error('Trial discount error:', err?.message);
    res.status(500).json({ error: 'Could not apply the offer. Please try again.' });
  }
});

const CANCEL_REASONS = new Set(['expensive', 'unused', 'avoid_charge', 'missing', 'skip']);
router.post('/stripe/cancel-trial', async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) { res.status(401).json({ error: 'Not authenticated' }); return; }
  try {
    const t = await currentTrial(req.user.id);
    if (!t) { res.status(400).json({ error: 'No free trial to cancel.' }); return; }
    const reason = typeof req.body?.reason === 'string' && CANCEL_REASONS.has(req.body.reason) ? req.body.reason : 'skip';
    const stripe = await getUncachableStripeClient();
    await stripe.subscriptions.cancel(t.id);
    const { logTrialEvent } = await import('./trialTracking');
    await logTrialEvent(req.user.id, 'cancel_reason', reason);
    res.json({ canceled: true });
  } catch (err: any) {
    console.error('Cancel trial error:', err?.message);
    res.status(500).json({ error: 'Could not cancel the trial. Please try again.' });
  }
});

router.post('/stripe/portal', async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: 'Not authenticated' });
    return;
  }

  try {
    const user = await storage.getUser(req.user.id);
    if (!user?.stripeCustomerId) {
      res.status(400).json({ error: 'No Stripe customer found' });
      return;
    }

    const frontendUrl = process.env.CORS_ORIGIN;
    const origin = frontendUrl || getOrigin(req);
    const basePath = frontendUrl ? '' : '/chess-coach';
    const session = await stripeService.createCustomerPortalSession(
      user.stripeCustomerId,
      `${origin}${basePath}/subscription`,
    );

    res.json({ url: session.url });
  } catch (err: any) {
    console.error('Portal session error:', err.message, err.code);
    res.status(500).json({ error: err.message || 'Failed to create portal session' });
  }
});

router.get('/stripe/products', async (_req: Request, res: Response) => {
  try {
    try {
      const stripe = await getUncachableStripeClient();
      const products = await stripe.products.list({ active: true, limit: 10 });
      if (products.data.length > 0) {
        const result = [];
        for (const product of products.data) {
          const prices = await stripe.prices.list({ product: product.id, active: true, limit: 10 });
          result.push({
            id: product.id,
            name: product.name,
            description: product.description,
            active: product.active,
            prices: prices.data.map((p: any) => ({
              id: p.id,
              unit_amount: p.unit_amount,
              currency: p.currency,
              recurring: p.recurring,
              active: p.active,
            })),
          });
        }
        res.json({ data: result });
        return;
      }
    } catch (stripeErr: any) {
      console.error('Live Stripe products fetch failed:', stripeErr.message);
    }

    let rows: any[] = [];
    try {
      rows = await storage.listProductsWithPrices();
    } catch (cacheErr: any) {
      console.error('Cached products fetch failed:', cacheErr.message);
    }

    if (rows.length > 0) {
      const productsMap = new Map<string, any>();
      for (const row of rows) {
        if (!productsMap.has(row.product_id as string)) {
          productsMap.set(row.product_id as string, {
            id: row.product_id,
            name: row.product_name,
            description: row.product_description,
            active: row.product_active,
            prices: []
          });
        }
        if (row.price_id) {
          productsMap.get(row.product_id as string).prices.push({
            id: row.price_id,
            unit_amount: row.unit_amount,
            currency: row.currency,
            recurring: row.recurring,
            active: row.price_active,
          });
        }
      }
      res.json({ data: Array.from(productsMap.values()) });
      return;
    }

    res.json({ data: [] });
  } catch (err: any) {
    console.error('Products list error:', err.message);
    res.status(500).json({ error: 'Failed to list products' });
  }
});

// Creates a Stripe Connect Express account for the current user if they
// don't have one yet, then returns a one-time onboarding link URL.
// Express accounts are the lightest-weight Connect option -- Stripe's
// own hosted UI handles bank details and identity verification, so
// there's no custom onboarding form to build or maintain here.
router.post('/affiliate/connect/onboard', async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: 'Not authenticated' });
    return;
  }
  try {
    const [user] = await db.select().from(usersTable).where(eq(usersTable.id, req.user.id));
    if (!user?.isAffiliate) {
      res.status(403).json({ error: 'Not an affiliate' });
      return;
    }

    const stripe = await getUncachableStripeClient();
    let accountId = user.stripeConnectAccountId;

    if (!accountId) {
      const account = await stripe.accounts.create({
        type: 'express',
        email: user.email ?? undefined,
        capabilities: { transfers: { requested: true } },
      });
      accountId = account.id;
      await db.update(usersTable).set({ stripeConnectAccountId: accountId }).where(eq(usersTable.id, user.id));
    }

    const origin = getOrigin(req);
    const accountLink = await stripe.accountLinks.create({
      account: accountId,
      refresh_url: `${origin}/affiliate?connect=refresh`,
      return_url: `${origin}/affiliate?connect=complete`,
      type: 'account_onboarding',
    });

    res.json({ url: accountLink.url });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to start onboarding' });
  }
});

// The current user's own affiliate status: whether they're an
// affiliate at all, their Connect payout-readiness, and their personal
// commission totals (owed-unpaid and lifetime-paid).
router.get('/affiliate/status', async (req: Request, res: Response) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: 'Not authenticated' });
    return;
  }
  try {
    const [user] = await db.select().from(usersTable).where(eq(usersTable.id, req.user.id));
    if (!user?.isAffiliate) {
      res.json({ isAffiliate: false });
      return;
    }

    let payoutsEnabled = false;
    if (user.stripeConnectAccountId) {
      try {
        const stripe = await getUncachableStripeClient();
        const account = await stripe.accounts.retrieve(user.stripeConnectAccountId);
        payoutsEnabled = !!account.payouts_enabled;
      } catch { /* account may still be mid-onboarding */ }
    }

    const conversions = await db.select().from(referralConversionsTable)
      .where(eq(referralConversionsTable.referrerUserId, user.id));
    let owedUnpaidCents = 0;
    let paidCents = 0;
    for (const c of conversions) {
      const cents = c.commissionOwedCents ?? 0;
      if (!cents) continue;
      if (c.commissionPaidAt) paidCents += cents;
      else owedUnpaidCents += cents;
    }
    // Adjustments: manual ones plus Pro tournament entry earnings.
    const adjustments = await db.select().from(affiliateAdjustmentsTable).where(eq(affiliateAdjustmentsTable.affiliateUserId, user.id));
    let tournamentCents = 0;
    for (const a of adjustments) {
      if (a.paidAt) paidCents += a.cents;
      else owedUnpaidCents += a.cents;
      if ((a.reason ?? '').startsWith('Tournament entry') || (a.reason ?? '').startsWith('Refunded entry')) tournamentCents += a.cents;
    }

    res.json({
      isAffiliate: true,
      connected: !!user.stripeConnectAccountId,
      payoutsEnabled,
      inviteCode: user.inviteCode,
      affiliateProgramEndsAt: user.affiliateProgramEndsAt,
      owedUnpaidCents,
      paidCents,
      tournamentCents,
    });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to load affiliate status' });
  }
});

export default router;
